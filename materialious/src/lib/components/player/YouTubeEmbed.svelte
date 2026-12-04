<script module lang="ts">
	interface EmbedPlayer {
		getCurrentTime(): number;
		seekTo(seconds: number, allowSeekAhead: boolean): void;
		destroy(): void;
	}

	type PlayerConstructor = new (
		iframe: HTMLIFrameElement,
		options: {
			events: {
				onReady: () => void;
				onStateChange: (event: { data: number }) => void;
				onError: (event: { data: number }) => void;
			};
		}
	) => EmbedPlayer;

	type YouTubeWindow = Window & {
		YT?: { Player?: PlayerConstructor };
		onYouTubeIframeAPIReady?: () => void;
	};

	let apiRequest: Promise<PlayerConstructor> | undefined;

	function loadPlayerApi(): Promise<PlayerConstructor> {
		const youtube = window as YouTubeWindow;
		if (youtube.YT?.Player) return Promise.resolve(youtube.YT.Player);
		if (apiRequest) return apiRequest;

		apiRequest = new Promise<PlayerConstructor>((resolve, reject) => {
			const script = document.createElement('script');
			const previousCallback = youtube.onYouTubeIframeAPIReady;
			const timeout = window.setTimeout(fail, 15_000);

			function cleanup() {
				window.clearTimeout(timeout);
				youtube.onYouTubeIframeAPIReady = previousCallback;
			}

			function fail() {
				cleanup();
				script.remove();
				reject(new Error('YouTube IFrame API unavailable'));
			}

			youtube.onYouTubeIframeAPIReady = () => {
				const Player = youtube.YT?.Player;
				if (Player) {
					cleanup();
					resolve(Player);
				} else {
					fail();
				}
				previousCallback?.();
			};
			script.src = 'https://www.youtube.com/iframe_api';
			script.async = true;
			script.onerror = fail;
			document.head.append(script);
		}).catch((error: unknown) => {
			apiRequest = undefined;
			throw error;
		});
		return apiRequest;
	}
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';

	interface Props {
		videoId: string;
		title: string;
		startTime: number;
		autoplay: boolean;
		focusOnReady: boolean;
		onPlaybackTime: (time: number, seek: (seconds: number) => void) => void;
		onError: (code?: number) => void;
	}

	let { videoId, title, startTime, autoplay, focusOnReady, onPlaybackTime, onError }: Props =
		$props();
	let iframe = $state<HTMLIFrameElement>();
	let src = $state<string>();

	onMount(() => {
		let player: EmbedPlayer | undefined;
		let disposed = false;
		let readyTimeout: number | undefined;
		let poll: number | undefined;
		let seekAt = 0;

		const url = new URL(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`);
		url.searchParams.set('enablejsapi', '1');
		url.searchParams.set('playsinline', '1');
		if (location.protocol === 'https:' || location.protocol === 'http:') {
			url.searchParams.set('origin', location.origin);
		}
		if (startTime > 0) url.searchParams.set('start', String(Math.floor(startTime)));
		if (autoplay) url.searchParams.set('autoplay', '1');

		const stopPolling = () => window.clearInterval(poll);
		const fail = (code?: number) => {
			if (!disposed) onError(code);
		};

		void loadPlayerApi()
			.then(async (Player) => {
				if (disposed) return;
				src = url.href;
				await tick();
				if (disposed || !iframe) return;

				readyTimeout = window.setTimeout(fail, 15_000);
				player = new Player(iframe, {
					events: {
						onReady: () => {
							window.clearTimeout(readyTimeout);
							if (focusOnReady && !disposed) iframe?.focus();
						},
						onStateChange: ({ data }) => {
							stopPolling();
							if (disposed || data !== 1) return;
							poll = window.setInterval(() => {
								if (!player || Date.now() - seekAt < 750) return;
								onPlaybackTime(player.getCurrentTime(), (seconds) => {
									if (disposed) return;
									seekAt = Date.now();
									player?.seekTo(seconds, true);
								});
							}, 250);
						},
						onError: ({ data }) => fail(data)
					}
				});
			})
			.catch(() => fail());

		return () => {
			disposed = true;
			window.clearTimeout(readyTimeout);
			stopPolling();
			player?.destroy();
		};
	});
</script>

<div class="youtube-embed">
	{#if src}
		<iframe
			bind:this={iframe}
			{src}
			{title}
			allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
			referrerpolicy="strict-origin-when-cross-origin"
			allowfullscreen
		></iframe>
	{:else}
		<progress class="circle" aria-label={title}></progress>
	{/if}
</div>

<style>
	.youtube-embed {
		display: grid;
		place-items: center;
		width: 100%;
		aspect-ratio: 16 / 9;
		min-height: 200px;
		background: black;
	}

	iframe {
		width: 100%;
		height: 100%;
		border: 0;
	}
</style>
