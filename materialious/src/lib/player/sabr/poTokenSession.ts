// Playback PoToken state for a single SABR session. Kept free of player and
// YouTube.js imports so it can be unit tested in isolation.

export type PoTokenSource = 'initial' | 'refreshed';

/**
 * SABR stream protection status, as reported in UMP responses:
 * 1 = attested (or no PoToken required),
 * 2 = attestation pending: media is served for a limited time only,
 * 3 = attestation rejected: no more media without a valid token.
 */
export type StreamProtectionStatus = 1 | 2 | 3;

export interface PlaybackPoTokenSessionOptions {
	videoId: string;
	/** Token minted before playback started, if any. */
	initialToken?: string;
	/** When `initialToken` was minted (epoch ms). */
	initialTokenMintedAt?: number;
	/** Mints a new content-bound token for `videoId`. */
	mint: (forceRefresh: boolean) => Promise<string>;
	signal: AbortSignal;
	refreshCooldownMs?: number;
	now?: () => number;
	log?: (message: string, details?: Record<string, unknown>) => void;
}

export interface PoTokenSessionDiagnostics {
	videoId: string;
	tokenSource?: PoTokenSource;
	tokenGeneration: number;
	tokenAgeAtFirstRequestMs?: number;
	requestsWithToken: number;
	requestsWithoutToken: number;
	mintFailures: number;
	refreshes: number;
	firstStatusAtMs: Partial<Record<StreamProtectionStatus, number>>;
	lastStatus?: StreamProtectionStatus;
	segmentsDelivered: number;
	bytesDelivered: number;
	segmentsBeforeRejection?: number;
	bytesBeforeRejection?: number;
}

const DEFAULT_REFRESH_COOLDOWN_MS = 15_000;

function abortError(): DOMException {
	return new DOMException('Playback ended', 'AbortError');
}

export class PlaybackPoTokenSession {
	private token: string | undefined;
	private tokenSource: PoTokenSource | undefined;
	private tokenMintedAt: number | undefined;
	private generation = 0;
	private pendingMint: Promise<string> | undefined;
	private lastRefreshAt = 0;
	private disposed = false;
	private readonly startedAt: number;
	// Status 2 means the server has not accepted the token it was sent yet. One
	// refresh per token is enough; minting again on every pending response
	// would only hide a token that is invalid from the start.
	private pendingRefreshForGeneration = -1;
	private readonly diag: PoTokenSessionDiagnostics;

	private readonly now: () => number;
	private readonly refreshCooldownMs: number;
	private readonly log: NonNullable<PlaybackPoTokenSessionOptions['log']>;

	private readonly options: PlaybackPoTokenSessionOptions;

	// No parameter properties: this file must stay runnable with Node's type
	// stripping for the unit tests.
	constructor(options: PlaybackPoTokenSessionOptions) {
		this.options = options;
		this.now = options.now ?? Date.now;
		this.refreshCooldownMs = options.refreshCooldownMs ?? DEFAULT_REFRESH_COOLDOWN_MS;
		this.log = options.log ?? (() => {});
		this.startedAt = this.now();
		this.diag = {
			videoId: options.videoId,
			tokenGeneration: 0,
			requestsWithToken: 0,
			requestsWithoutToken: 0,
			mintFailures: 0,
			refreshes: 0,
			firstStatusAtMs: {},
			segmentsDelivered: 0,
			bytesDelivered: 0
		};
		if (options.initialToken) {
			this.token = options.initialToken;
			this.tokenSource = 'initial';
			this.tokenMintedAt = options.initialTokenMintedAt ?? this.startedAt;
			this.diag.tokenSource = 'initial';
		}
	}

	get isActive(): boolean {
		return !this.disposed && !this.options.signal.aborted;
	}

	private checkActive(): void {
		this.options.signal.throwIfAborted();
		if (this.disposed) throw abortError();
	}

	/** The token currently used for SABR requests, if one is ready. */
	get currentToken(): string | undefined {
		return this.token;
	}

	get diagnostics(): Readonly<PoTokenSessionDiagnostics> {
		return { ...this.diag, firstStatusAtMs: { ...this.diag.firstStatusAtMs } };
	}

	/**
	 * Returns the token for a SABR request: the current one, the one being
	 * minted, or a new one. Rejects rather than returning an empty token.
	 */
	async getTokenForRequest(): Promise<string> {
		this.checkActive();
		const token = this.token ?? (await (this.pendingMint ?? this.mint(false)));
		this.checkActive();
		if (!token) {
			this.diag.requestsWithoutToken++;
			throw new Error('No playback token available');
		}
		if (this.diag.requestsWithToken === 0 && this.tokenMintedAt !== undefined) {
			this.diag.tokenAgeAtFirstRequestMs = this.now() - this.tokenMintedAt;
			this.log('First SABR request carries a token', {
				source: this.tokenSource,
				tokenAgeMs: this.diag.tokenAgeAtFirstRequestMs
			});
		}
		this.diag.requestsWithToken++;
		return token;
	}

	private mint(forceRefresh: boolean): Promise<string> {
		this.checkActive();
		if (this.pendingMint) return this.pendingMint;

		const generation = ++this.generation;
		const source: PoTokenSource = this.tokenSource ? 'refreshed' : 'initial';
		// A token that is being replaced must not keep going out on requests.
		this.token = undefined;

		const pending = this.options.mint(forceRefresh).then(
			(token) => {
				this.checkActive();
				if (!token) throw new Error('Minted an empty playback token');
				// Only the newest mint may install its token.
				if (generation !== this.generation) return this.token ?? token;
				this.token = token;
				this.tokenSource = source;
				this.tokenMintedAt = this.now();
				this.diag.tokenSource = source;
				this.diag.tokenGeneration = generation;
				return token;
			},
			(error) => {
				if (this.isActive) this.diag.mintFailures++;
				throw error;
			}
		);
		this.pendingMint = pending;
		const clear = () => {
			if (this.pendingMint === pending) this.pendingMint = undefined;
		};
		pending.then(clear, clear);
		return pending;
	}

	/** Mints a replacement token, deduplicated and rate limited. */
	async refresh(): Promise<void> {
		if (!this.isActive) return;
		if (this.pendingMint) {
			await this.pendingMint;
			return;
		}
		if (this.now() - this.lastRefreshAt < this.refreshCooldownMs) return;

		this.diag.refreshes++;
		await this.mint(true);
		// As before: only a successful refresh starts the cooldown, so a failed
		// recovery can be retried on the next rejection.
		this.lastRefreshAt = this.now();
		this.log('Playback token refreshed', { generation: this.generation });
	}

	/**
	 * Records a stream protection status from a SABR response and decides
	 * whether a refresh is needed. Status 3 always refreshes; status 2 only
	 * once per token.
	 */
	async onStreamProtectionStatus(status: number): Promise<void> {
		if (!this.isActive || (status !== 1 && status !== 2 && status !== 3)) return;

		if (this.diag.firstStatusAtMs[status] === undefined) {
			this.diag.firstStatusAtMs[status] = this.now() - this.startedAt;
		}
		if (status !== this.diag.lastStatus) {
			this.diag.lastStatus = status;
			const details: Record<string, unknown> = {
				status,
				tokenSource: this.tokenSource,
				tokenGeneration: this.generation,
				sinceStartMs: this.now() - this.startedAt,
				segments: this.diag.segmentsDelivered,
				bytes: this.diag.bytesDelivered
			};
			if (status === 3 && this.diag.segmentsBeforeRejection === undefined) {
				this.diag.segmentsBeforeRejection = this.diag.segmentsDelivered;
				this.diag.bytesBeforeRejection = this.diag.bytesDelivered;
			}
			this.log(
				status === 1
					? 'Attestation accepted'
					: status === 2
						? 'Attestation pending'
						: 'Attestation rejected',
				details
			);
		}

		if (status === 3) {
			await this.refresh();
		} else if (
			status === 2 &&
			!this.pendingMint &&
			this.now() - this.lastRefreshAt >= this.refreshCooldownMs &&
			this.pendingRefreshForGeneration !== this.diag.tokenGeneration
		) {
			// Keyed on the installed token, so late responses to requests that
			// carried an older token cannot use up the new token's refresh.
			this.pendingRefreshForGeneration = this.diag.tokenGeneration;
			void this.refresh().catch(() => {});
		}
	}

	/** Records media delivered by a SABR response. */
	onMediaDelivered(bytes: number): void {
		if (!this.isActive) return;
		this.diag.segmentsDelivered++;
		this.diag.bytesDelivered += bytes;
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.token = undefined;
		this.pendingMint = undefined;
	}
}
