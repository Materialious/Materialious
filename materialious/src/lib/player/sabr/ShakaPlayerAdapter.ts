import shaka from 'shaka-player/dist/shaka-player.ui';

import {
	createSegmentCacheKeyFromMetadata,
	getUniqueFormatId,
	type CacheManager,
	type RequestMetadataManager
} from 'googlevideo/utils';

import type { SabrFormat } from 'googlevideo/shared-types';

import {
	SabrUmpProcessor,
	type RequestFilter,
	type ResponseFilter,
	type SabrPlayerAdapter,
	type SabrRequestMetadata,
	type UmpProcessingResult
} from 'googlevideo/sabr-streaming-adapter';

import {
	asMap,
	createRecoverableError,
	headersToGenericObject,
	makeResponse
} from '#lib/player/sabr/helpers';

interface ShakaResponseArgs {
	uri: string;
	request: shaka.extern.Request;
	requestType: shaka.net.NetworkingEngine.RequestType;
	response: Response;
	arrayBuffer?: Uint8Array | ArrayBuffer;
}

const MAX_SABR_FOLLOWUPS = 3;

function isGoogleVideoURL(url: string): boolean {
	if (url.startsWith('sabr://')) {
		return true;
	}

	const [urlPart, queryPart = ''] = url.split('?');

	if (urlPart.endsWith('/videoplayback')) {
		const params = new URLSearchParams(queryPart);
		return (
			params.get('source') === 'youtube' ||
			params.has('sabr') ||
			params.has('lsig') ||
			params.has('expire')
		);
	} else if (urlPart.includes('/videoplayback/')) {
		const pathParts = urlPart.split('/');
		return ['videoplayback', 'sabr', 'lsig', 'expire'].some((part) => pathParts.includes(part));
	}

	return false;
}

export class ShakaPlayerAdapter implements SabrPlayerAdapter {
	constructor(private readonly onSegmentActivity?: (active: boolean) => void) {}

	private activeSegments = 0;
	protected player: shaka.Player | null = null;
	private requestMetadataManager?: RequestMetadataManager;
	private cacheManager?: CacheManager | null;
	private abortControllers = new Set<AbortController>();
	private followupOperations = new Set<shaka.net.NetworkingEngine.PendingRequest>();
	private followupBudgets = new WeakMap<shaka.extern.Request, { remaining: number }>();
	private originalRequests = new WeakMap<shaka.extern.Request, { uri: string; range?: string }>();
	private policyOnlyRequests = new WeakSet<shaka.extern.Request>();
	private backoffUntil = 0;
	private streamProtectionHandler?: (status: number) => Promise<void> | void;
	private mediaDeliveredHandler?: (bytes: number) => void;
	private isDisposed = false;

	public isBackingOff(): boolean {
		return Date.now() < this.backoffUntil;
	}

	private requestFilter?: (
		type: shaka.net.NetworkingEngine.RequestType,
		request: shaka.extern.Request,
		context?: shaka.extern.RequestContext
	) => Promise<void>;
	private responseFilter?: (
		type: shaka.net.NetworkingEngine.RequestType,
		response: shaka.extern.Response,
		context?: shaka.extern.RequestContext
	) => Promise<void>;

	public initialize(
		player: shaka.Player,
		requestMetadataManager: RequestMetadataManager,
		cacheManager: CacheManager | null
	): void {
		this.player = player;
		this.requestMetadataManager = requestMetadataManager;
		this.cacheManager = cacheManager;
		this.isDisposed = false;

		const networkingEngine = shaka.net.NetworkingEngine;
		const schemes = ['http', 'https', 'sabr'];

		if (!shaka.net.HttpFetchPlugin.isSupported())
			throw new Error('The Fetch API is not supported in this browser.');

		schemes.forEach((scheme) => {
			networkingEngine.registerScheme(
				scheme,
				this.parseRequest.bind(this),
				networkingEngine.PluginPriority.PREFERRED
			);
		});
	}

	/**
	 * Registers a callback invoked when the SABR server reports a stream
	 * protection status. Status 3 means YouTube requires fresh attestation.
	 */
	public setStreamProtectionHandler(handler: (status: number) => Promise<void> | void): void {
		this.streamProtectionHandler = handler;
	}

	/** Registers a callback invoked for each SABR response that delivers media. */
	public setMediaDeliveredHandler(handler: (bytes: number) => void): void {
		this.mediaDeliveredHandler = handler;
	}

	private reportMediaDelivered(
		requestMetadata: SabrRequestMetadata,
		data?: ArrayBuffer | ArrayBufferView
	): void {
		if (!requestMetadata.isSABR || !data?.byteLength) return;
		try {
			this.mediaDeliveredHandler?.(data.byteLength);
		} catch {
			// Diagnostics must never break segment delivery.
		}
	}

	private parseRequest(
		uri: string,
		request: shaka.extern.Request,
		requestType: shaka.net.NetworkingEngine.RequestType,
		progressUpdated: shaka.extern.ProgressUpdated,
		headersReceived: shaka.extern.HeadersReceived,
		config: shaka.extern.SchemePluginConfig
	): shaka.extern.IAbortableOperation<shaka.extern.Response> {
		const headers = new Headers();
		asMap(request.headers).forEach((value, key) => {
			headers.append(key as string, value);
		});

		const controller = new AbortController();
		this.abortControllers.add(controller);

		const init: RequestInit = {
			body: (request.body as any) || undefined,
			headers,
			method: request.method,
			signal: controller.signal,
			credentials: request.allowCrossSiteCredentials ? 'include' : undefined
		};

		const abortStatus = { canceled: false, timedOut: false };

		const minBytes = config.minBytesForProgressEvents || 0;

		const trackSegment =
			requestType === shaka.net.NetworkingEngine.RequestType.SEGMENT && isGoogleVideoURL(uri);
		if (trackSegment && ++this.activeSegments === 1) this.onSegmentActivity?.(true);
		const pendingRequest = this.request(
			uri,
			request,
			requestType,
			init,
			controller,
			abortStatus,
			progressUpdated,
			headersReceived,
			minBytes
		).finally(() => {
			if (trackSegment && --this.activeSegments === 0) this.onSegmentActivity?.(false);
		});

		const operation = new shaka.util.AbortableOperation(pendingRequest, () => {
			abortStatus.canceled = true;
			controller.abort();
			return Promise.resolve();
		});

		const timeoutMs = request.retryParameters.timeout;
		if (timeoutMs) {
			const timer = new shaka.util.Timer(() => {
				abortStatus.timedOut = true;
				controller.abort();
				console.warn('[ShakaPlayerAdapter] Request timed out', { requestType });
			});
			timer.tickAfter(timeoutMs / 1000);
			operation.finally(() => {
				timer.stop();
				this.abortControllers.delete(controller);
			});
		} else {
			operation.finally(() => this.abortControllers.delete(controller));
		}

		return operation;
	}

	private async handleCachedRequest(
		requestMetadata: SabrRequestMetadata,
		uri: string,
		request: shaka.extern.Request,
		progressUpdated: shaka.extern.ProgressUpdated,
		headersReceived: shaka.extern.HeadersReceived,
		requestType: shaka.net.NetworkingEngine.RequestType
	): Promise<shaka.extern.Response | null> {
		if (!requestMetadata.byteRange || !this.cacheManager) {
			return null;
		}

		const segmentKey = createSegmentCacheKeyFromMetadata(requestMetadata);

		const cachedSegment = requestMetadata.isInit
			? this.cacheManager.getInitSegment(segmentKey)
			: this.cacheManager.getSegment(segmentKey);

		if (!cachedSegment) {
			return null;
		}

		// Cache entries are Uint8Array views; preserve their view boundaries in
		// case the backing buffer contains bytes outside the cached segment.
		let arrayBuffer = cachedSegment.buffer.slice(
			cachedSegment.byteOffset,
			cachedSegment.byteOffset + cachedSegment.byteLength
		) as ArrayBuffer;

		if (requestMetadata.isInit) {
			const { start, end } = requestMetadata.byteRange;
			const endExclusive = end + 1;

			// A bad or stale cache entry must not be served as a successful init
			// segment. Fall through to the network so Shaka can receive fresh data.
			if (start < 0 || endExclusive > arrayBuffer.byteLength || endExclusive <= start) {
				return null;
			}

			arrayBuffer = arrayBuffer.slice(start, endExclusive);
		}

		const headers = {
			'content-type': requestMetadata.format?.mimeType?.split(';')[0] || '',
			'content-length': arrayBuffer.byteLength.toString(),
			'x-shaka-from-cache': 'true'
		};

		headersReceived(headers);
		progressUpdated(0, arrayBuffer.byteLength, 0);

		return makeResponse(headers, arrayBuffer, 200, uri, uri, request, requestType);
	}

	private async handleUmpResponse(
		response: Response,
		requestMetadata: SabrRequestMetadata,
		uri: string,
		request: shaka.extern.Request,
		requestType: shaka.net.NetworkingEngine.RequestType,
		progressUpdated: shaka.extern.ProgressUpdated,
		abortController: AbortController,
		minBytes: number
	): Promise<shaka.extern.Response> {
		let lastTime = Date.now();

		const sabrUmpReader = new SabrUmpProcessor(requestMetadata, this.cacheManager ?? undefined);
		let reportedProtectionStatus: number | undefined;

		const checkResultIntegrity = async (result: UmpProcessingResult | null | undefined) => {
			if (this.isDisposed) {
				throw new shaka.util.Error(
					shaka.util.Error.Severity.RECOVERABLE,
					shaka.util.Error.Category.NETWORK,
					shaka.util.Error.Code.OPERATION_ABORTED,
					uri,
					requestType
				);
			}

			const streamProtectionStatus = requestMetadata.streamInfo?.streamProtectionStatus?.status;

			if (
				streamProtectionStatus !== undefined &&
				streamProtectionStatus !== reportedProtectionStatus
			) {
				reportedProtectionStatus = streamProtectionStatus;
				try {
					await this.streamProtectionHandler?.(streamProtectionStatus);
				} catch {
					// The recovery path reports its outcome. Keep the segment error retryable.
				}
			}

			if (
				!result?.data &&
				(!!requestMetadata.error || streamProtectionStatus === 3) &&
				!requestMetadata.streamInfo?.sabrContextUpdate
			) {
				throw createRecoverableError('Server streaming error', { streamProtectionStatus });
			}
		};

		const shouldReturnEmptyResponse = () => {
			const info = requestMetadata.streamInfo;
			if (!requestMetadata.isSABR || !info) return false;
			if (info.redirect || info.sabrContextUpdate || info.reloadPlaybackContext) return true;
			if (!info.nextRequestPolicy) return false;

			this.policyOnlyRequests.add(request);
			return true;
		};

		try {
			// Fetch returning a ReadableStream response body is not currently
			// supported by all browsers.
			// Browser compatibility:
			// https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API
			// If it is not supported, returning the whole segment when
			// it's ready (as xhr)
			if (!response.body) {
				const arrayBuffer = await response.arrayBuffer();
				const currentTime = Date.now();

				progressUpdated(currentTime - lastTime, arrayBuffer.byteLength, 0);

				const result = await sabrUmpReader.processChunk(new Uint8Array(arrayBuffer));

				await checkResultIntegrity(result);

				if (result) {
					this.reportMediaDelivered(requestMetadata, result.data);
					return this.createShakaResponse({
						uri,
						request,
						requestType,
						response,
						arrayBuffer: result.data
					});
				}

				if (shouldReturnEmptyResponse()) {
					return this.createShakaResponse({
						uri,
						request,
						requestType,
						response,
						arrayBuffer: undefined
					});
				}

				throw createRecoverableError(
					'Empty response with no redirect information',
					requestMetadata
				);
			} else {
				const reader = response.body.getReader();

				let loaded = 0;
				let lastLoaded = 0;
				let contentLength;

				while (!abortController.signal.aborted) {
					// Let the request layer classify aborts and preserve genuine network
					// errors instead of reporting every failed read as a protocol error.
					const readObj = await reader.read();

					const { value, done } = readObj;

					if (done) {
						// If we got here, we read the whole response but there was no segment data; it means we must follow a
						// redirect, or handle protocol updates.
						if (shouldReturnEmptyResponse()) {
							return this.createShakaResponse({
								uri,
								request,
								requestType,
								response,
								arrayBuffer: undefined
							});
						}
						throw createRecoverableError(
							'Empty response with no redirect information',
							requestMetadata
						);
					}

					const result = await sabrUmpReader.processChunk(value);

					const segmentInfo = sabrUmpReader.getSegmentInfo();

					if (segmentInfo) {
						if (!contentLength) {
							contentLength = segmentInfo.mediaHeader.segmentLengthBytes;
						}

						loaded += segmentInfo.lastChunkSize || 0;
						segmentInfo.lastChunkSize = 0;
					}

					const currentTime = Date.now();
					const chunkSize = loaded - lastLoaded;

					await checkResultIntegrity(result);

					// If the time between last time and this time we got
					// progress event is long enough, or if a whole segment
					// is downloaded, call progressUpdated().
					if ((currentTime - lastTime > 100 && chunkSize >= minBytes) || result) {
						if (contentLength) {
							const numBytesRemaining = result ? 0 : parseInt(contentLength) - loaded;
							try {
								progressUpdated(currentTime - lastTime, chunkSize, numBytesRemaining);
							} catch {
								/** no-op */
							} finally {
								lastLoaded = loaded;
								lastTime = currentTime;
							}
						}
					}

					if (result) {
						abortController.abort();
						this.reportMediaDelivered(requestMetadata, result.data);
						return this.createShakaResponse({
							uri,
							request,
							requestType,
							response,
							arrayBuffer: result.data
						});
					}
				}

				// Unreachable if the loop is aborted correctly.
				if (this.isDisposed) {
					throw new shaka.util.Error(
						shaka.util.Error.Severity.RECOVERABLE,
						shaka.util.Error.Category.NETWORK,
						shaka.util.Error.Code.OPERATION_ABORTED,
						uri,
						requestType
					);
				}

				throw createRecoverableError(
					'UMP stream processing was aborted but did not produce a result.',
					requestMetadata
				);
			}
		} finally {
			// Terminal protocol errors and redirects can finish before the HTTP
			// body does. Always release that fetch, including on failed recovery.
			abortController.abort();
			sabrUmpReader.dispose();
		}
	}

	private async request(
		uri: string,
		request: shaka.extern.Request,
		requestType: shaka.net.NetworkingEngine.RequestType,
		init: RequestInit,
		abortController: AbortController,
		abortStatus: { canceled: boolean; timedOut: boolean },
		progressUpdated: shaka.extern.ProgressUpdated,
		headersReceived: shaka.extern.HeadersReceived,
		minBytes: number
	): Promise<shaka.extern.Response> {
		try {
			const requestMetadata = this.requestMetadataManager?.getRequestMetadata(uri);

			// Check the cache first.
			if (requestMetadata) {
				const cachedResponse = await this.handleCachedRequest(
					requestMetadata,
					uri,
					request,
					progressUpdated,
					headersReceived,
					requestType
				);
				if (cachedResponse) {
					return cachedResponse;
				}
			}

			const response = await fetch(uri, init);
			headersReceived(headersToGenericObject(response.headers));

			if (
				requestMetadata &&
				init.method !== 'HEAD' &&
				response.ok &&
				response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ===
					'application/vnd.yt-ump'
			) {
				return await this.handleUmpResponse(
					response,
					requestMetadata,
					uri,
					request,
					requestType,
					progressUpdated,
					abortController,
					minBytes
				);
			}

			// Handle other requests normally.
			const lastTime = Date.now();

			const arrayBuffer = await response.arrayBuffer();
			const currentTime = Date.now();

			progressUpdated(currentTime - lastTime, arrayBuffer.byteLength, 0);

			return this.createShakaResponse({
				uri,
				request,
				requestType,
				response,
				arrayBuffer
			});
		} catch (error) {
			if (abortStatus.canceled || this.isDisposed) {
				throw new shaka.util.Error(
					shaka.util.Error.Severity.RECOVERABLE,
					shaka.util.Error.Category.NETWORK,
					shaka.util.Error.Code.OPERATION_ABORTED,
					uri,
					requestType
				);
			} else if (abortStatus.timedOut) {
				throw new shaka.util.Error(
					shaka.util.Error.Severity.RECOVERABLE,
					shaka.util.Error.Category.NETWORK,
					shaka.util.Error.Code.TIMEOUT,
					uri,
					requestType
				);
			}
			// Preserve HTTP status and protocol errors used by session recovery.
			if (error instanceof shaka.util.Error) throw error;
			throw new shaka.util.Error(
				shaka.util.Error.Severity.RECOVERABLE,
				shaka.util.Error.Category.NETWORK,
				shaka.util.Error.Code.HTTP_ERROR,
				uri,
				error,
				requestType
			);
		}
	}

	public checkPlayerStatus(): asserts this is { player: shaka.Player } & this {
		if (!this.player) {
			throw new Error('Player not initialized');
		}
	}

	public getPlayerTime() {
		this.checkPlayerStatus();
		return this.player.getMediaElement()?.currentTime || 0;
	}

	public getPlaybackRate() {
		this.checkPlayerStatus();
		return this.player.getPlaybackRate();
	}

	public getBandwidthEstimate() {
		this.checkPlayerStatus();
		return this.player.getStats().estimatedBandwidth;
	}

	public getActiveTrackFormats(
		activeFormat: SabrFormat,
		sabrFormats: SabrFormat[]
	): {
		videoFormat?: SabrFormat;
		audioFormat?: SabrFormat;
	} {
		this.checkPlayerStatus();

		const activeVariant = this.player
			.getVariantTracks()
			.find(
				(track) =>
					getUniqueFormatId(activeFormat) ===
					(activeFormat.width ? track.originalVideoId : track.originalAudioId)
			);

		if (!activeVariant) {
			return { videoFormat: undefined, audioFormat: undefined };
		}

		const formatMap = new Map(sabrFormats.map((format) => [getUniqueFormatId(format), format]));

		return {
			videoFormat: activeVariant.originalVideoId
				? formatMap.get(activeVariant.originalVideoId)
				: undefined,
			audioFormat: activeVariant.originalAudioId
				? formatMap.get(activeVariant.originalAudioId)
				: undefined
		};
	}

	public registerRequestInterceptor(interceptor: RequestFilter): void {
		this.checkPlayerStatus();

		const networkingEngine = this.player.getNetworkingEngine();
		if (!networkingEngine) return;

		// Shaka reruns filters on the same request for each network retry. Keep
		// the logical URI: the HTTPS URL we wrote on the previous attempt would
		// otherwise be interpreted as plain UMP, losing the SABR request body.
		this.requestFilter = async (type, request, context) => {
			const originalUri = this.originalRequests.get(request)?.uri ?? request.uris[0];
			if (type !== shaka.net.NetworkingEngine.RequestType.SEGMENT || !isGoogleVideoURL(originalUri))
				return;

			this.originalRequests.set(request, { uri: originalUri, range: request.headers.Range });

			const modifiedRequest = await (async () => {
				try {
					return await interceptor({
						headers: request.headers,
						url: originalUri,
						method: request.method,
						segment: {
							getStartTime: () => context?.segment?.getStartTime() ?? null,
							isInit: () => !context?.segment
						},
						body: request.body
					});
				} catch (error) {
					if (error instanceof shaka.util.Error) throw error;

					throw createRecoverableError('SABR request processing failed', {
						message: error instanceof Error ? error.message : String(error)
					});
				}
			})();

			if (modifiedRequest) {
				request.uris = modifiedRequest.url ? [modifiedRequest.url] : request.uris;
				request.method = modifiedRequest.method || request.method;
				request.headers = modifiedRequest.headers || request.headers;
				request.body = modifiedRequest.body || request.body;
			}
		};

		networkingEngine.registerRequestFilter(this.requestFilter);
	}

	public registerResponseInterceptor(interceptor: ResponseFilter): void {
		this.checkPlayerStatus();
		const networkingEngine = this.player.getNetworkingEngine();
		if (!networkingEngine) return;

		this.responseFilter = async (type, response, context) => {
			// Response.url can identify the local HTTP proxy instead of YouTube.
			// Match the upstream request so protocol updates and reloads still run.
			const requestUri = response.originalRequest?.uris[0] ?? response.originalUri ?? response.uri;
			if (type !== shaka.net.NetworkingEngine.RequestType.SEGMENT || !isGoogleVideoURL(requestUri))
				return;

			const streamInfo = this.requestMetadataManager?.getRequestMetadata(requestUri)?.streamInfo;
			const delay = streamInfo?.nextRequestPolicy?.backoffTimeMs;
			if (delay && delay > 0) this.backoffUntil = Math.max(this.backoffUntil, Date.now() + delay);

			const modifiedResponse = await (async () => {
				try {
					const originalRequest = response.originalRequest;
					const policyOnly = this.policyOnlyRequests.delete(originalRequest);
					if (
						streamInfo?.reloadPlaybackContext &&
						this.followupBudgets.get(originalRequest)?.remaining === 0
					) {
						throw createRecoverableError('SABR segment follow-up limit reached');
					}
					const makeRequest = async (url: string, headers: Record<string, string>) => {
						if (this.isDisposed) {
							throw new shaka.util.Error(
								shaka.util.Error.Severity.RECOVERABLE,
								shaka.util.Error.Category.NETWORK,
								shaka.util.Error.Code.OPERATION_ABORTED
							);
						}

						const budget = this.followupBudgets.get(originalRequest) ?? {
							remaining: MAX_SABR_FOLLOWUPS
						};
						this.followupBudgets.set(originalRequest, budget);
						if (budget.remaining <= 0) {
							throw createRecoverableError('SABR segment follow-up limit reached');
						}
						budget.remaining--;

						const followup = shaka.net.NetworkingEngine.makeRequest([url], {
							...originalRequest.retryParameters,
							maxAttempts: 1
						});
						Object.assign(followup.headers, headers);
						this.followupBudgets.set(followup, budget);

						const operation = networkingEngine.request(type, followup, context);
						this.followupOperations.add(operation);
						try {
							const result = await operation.promise;
							return {
								url: result.uri,
								method: result.originalRequest.method,
								headers: result.headers,
								data: result.data
							};
						} finally {
							this.followupOperations.delete(operation);
						}
					};
					const processed = await interceptor({
						url: requestUri,
						method: originalRequest.method,
						headers: response.headers,
						data: response.data,
						makeRequest
					});
					if (!policyOnly) return processed;

					// googlevideo applies the policy above and waits before constructing
					// the next SABR request. Shaka needs media for this logical request.
					const original = this.originalRequests.get(originalRequest);
					if (!original)
						throw createRecoverableError('SABR policy response has no original request');
					return makeRequest(original.uri, original.range ? { Range: original.range } : {});
				} catch (error) {
					if (error instanceof shaka.util.Error) throw error;

					throw createRecoverableError('SABR response processing failed', {
						message: error instanceof Error ? error.message : String(error)
					});
				}
			})();

			if (modifiedResponse) {
				response.data = modifiedResponse.data ?? response.data;
				Object.assign(response.headers, modifiedResponse.headers);
			}
		};

		networkingEngine.registerResponseFilter(this.responseFilter);
	}

	public createShakaResponse(args: ShakaResponseArgs): shaka.extern.Response {
		return makeResponse(
			headersToGenericObject(args.response.headers),
			(args.arrayBuffer as any) || new ArrayBuffer(0),
			args.response.status,
			args.uri,
			args.response.url,
			args.request,
			args.requestType
		);
	}

	public dispose(): void {
		this.isDisposed = true;

		for (const controller of this.abortControllers) {
			controller.abort();
		}
		this.abortControllers.clear();
		for (const operation of this.followupOperations) {
			void operation.abort();
		}
		this.followupOperations.clear();

		this.streamProtectionHandler = undefined;
		this.mediaDeliveredHandler = undefined;

		if (this.player) {
			const networkingEngine = this.player.getNetworkingEngine();

			if (networkingEngine && this.requestFilter && this.responseFilter) {
				networkingEngine.unregisterRequestFilter(this.requestFilter);
				networkingEngine.unregisterResponseFilter(this.responseFilter);
			}

			shaka.net.NetworkingEngine.unregisterScheme('http');
			shaka.net.NetworkingEngine.unregisterScheme('https');
			shaka.net.NetworkingEngine.unregisterScheme('sabr');
			// Scheme registrations replace Shaka's built-in handlers. Restore
			// native fetching so the next HLS stream works without this adapter.
			for (const scheme of ['http', 'https']) {
				shaka.net.NetworkingEngine.registerScheme(
					scheme,
					shaka.net.HttpFetchPlugin.parse,
					shaka.net.NetworkingEngine.PluginPriority.PREFERRED,
					true
				);
			}

			this.player = null;
		}
	}
}
