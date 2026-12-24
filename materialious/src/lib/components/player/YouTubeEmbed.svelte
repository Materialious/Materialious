<script lang="ts">
	import { onDestroy } from 'svelte';
	import {
		createEmbedSession,
		YOUTUBE_EMBED_ORIGIN,
		youtubeEmbedUrl
	} from '#lib/player/youtubeEmbed';

	interface Props {
		videoId: string;
		title: string;
		startTime: number;
		autoplay: boolean;
		focusOnReady: boolean;
		onPlaybackTime: (time: number, seek: (seconds: number) => void) => void;
		onEnded: () => void;
		onError: (code?: number) => void;
	}

	let {
		videoId,
		title,
		startTime,
		autoplay,
		focusOnReady,
		onPlaybackTime,
		onEnded,
		onError
	}: Props = $props();

	const HANDSHAKE_INTERVAL_MS = 250;
	const MAX_HANDSHAKE_ATTEMPTS = 60;

	let iframe = $state<HTMLIFrameElement>();
	let handshake: ReturnType<typeof setInterval> | undefined;
	const src = $derived(
		youtubeEmbedUrl(videoId, { startTime, autoplay, pageOrigin: location.origin })
	);

	const session = createEmbedSession({
		send: (message) => iframe?.contentWindow?.postMessage(message, YOUTUBE_EMBED_ORIGIN),
		onPlaybackTime: (time, seek) => onPlaybackTime(time, seek),
		onEnded: () => onEnded(),
		onError: (code) => onError(code)
	});

	export function play() {
		session.play();
	}

	export function pause() {
		session.pause();
	}

	function stopHandshake() {
		clearInterval(handshake);
		handshake = undefined;
	}

	function onLoad() {
		if (focusOnReady) iframe?.focus();

		// If YouTube never answers, the iframe simply stays a plain embed.
		stopHandshake();
		session.reset();
		let attempts = 1;
		session.listen();
		handshake = setInterval(() => {
			if (session.connected || attempts >= MAX_HANDSHAKE_ATTEMPTS) {
				stopHandshake();
				return;
			}
			attempts++;
			session.listen();
		}, HANDSHAKE_INTERVAL_MS);
	}

	function onMessage(event: MessageEvent) {
		if (!iframe || event.source !== iframe.contentWindow || event.origin !== YOUTUBE_EMBED_ORIGIN)
			return;
		session.receive(event.data);
	}

	onDestroy(stopHandshake);
</script>

<svelte:window onmessage={onMessage} />

<div class="youtube-embed">
	<iframe
		bind:this={iframe}
		{src}
		{title}
		onload={onLoad}
		allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
		referrerpolicy="strict-origin-when-cross-origin"
		allowfullscreen
	></iframe>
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
