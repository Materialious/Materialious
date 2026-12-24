<script lang="ts">
	import { Capacitor } from '@capacitor/core';
	import { addToast } from '#lib/components/Toast.svelte';
	import {
		getDownloadFormats,
		isDownloadSupported,
		startDownload,
		type AvailableFormats,
		type DownloadSelection
	} from '#lib/api/index';
	import { _, locale } from '#lib/i18n/index';
	import { isOwnBackend } from '#lib/shared/index';
	import type { VideoPlay } from '#lib/api/model';
	import { Progress } from 'melt/builders';
	import { SvelteSet } from 'svelte/reactivity';
	import { audioTrackName } from '#lib/languages';
	import Popup from '#lib/components/popup/Popup.svelte';
	import Segmented from '#lib/components/popup/Segmented.svelte';
	import { PUBLIC_DOWNLOAD_DISABLED, PUBLIC_REQUIRE_BROWSER_COMPANION } from '$app/env/public';

	let { video }: { video: VideoPlay } = $props();

	let popup: Popup | undefined = $state();
	let formats: AvailableFormats | null = $state(null);
	let loading = $state(false);
	let loadError = $state(false);
	let downloading = $state(false);
	let progress = $state(-1);

	let downloadType = $state<'merged' | 'audio'>('merged');
	let selectedQuality = $state<string | undefined>(undefined);
	let selectedContainer = $state<'mp4' | 'webm'>('mp4');
	let selectedAudioKey = $state<string | undefined>(undefined);

	const downloadProgress = new Progress({
		value: () => (progress >= 0 ? progress : undefined),
		max: 100
	});

	type FormatRow = AvailableFormats['formats'][number];

	const WEBM_VIDEO_CODECS = ['vp8', 'vp9', 'vp09', 'av01'];
	const WEBM_AUDIO_CODECS = ['opus', 'vorbis'];

	function formatFamily(format: FormatRow): 'mp4' | 'webm' | null {
		const codec = format.codec?.toLowerCase() ?? '';

		if (codec) {
			if (codec.startsWith('avc') || codec.startsWith('mp4a')) return 'mp4';
			if (
				WEBM_VIDEO_CODECS.some((prefix) => codec.startsWith(prefix)) ||
				WEBM_AUDIO_CODECS.some((prefix) => codec.startsWith(prefix))
			) {
				return 'webm';
			}
			return null;
		}

		if (format.container === 'mp4') return 'mp4';
		if (format.container === 'webm') return 'webm';
		return null;
	}

	const containerOptions = $derived.by(() => {
		const all: ('mp4' | 'webm')[] = ['mp4', 'webm'];
		if (!formats) return all;

		const options = all.filter((container) =>
			formats!.formats.some(
				(format) => format.hasVideo && format.qualityLabel && formatFamily(format) === container
			)
		);

		return options.length > 0 ? options : all;
	});

	const qualityOptions: string[] = $derived.by(() => {
		if (!formats) return [];

		return Array.from(
			new Set(
				formats.formats
					.filter((format) => format.hasVideo && format.qualityLabel)
					.filter((format) => formatFamily(format) === selectedContainer)
					.map((format) => format.qualityLabel as string)
			)
		).sort((a, b) => {
			const aHeight = parseInt(a, 10);
			const bHeight = parseInt(b, 10);
			if (Number.isFinite(aHeight) && Number.isFinite(bHeight)) {
				return bHeight - aHeight;
			}
			return b.localeCompare(a);
		});
	});

	const audioOptions = $derived.by(() => {
		if (!formats) return [];

		const candidates = formats.formats.filter((format) => format.hasAudio && !format.hasVideo);
		const compatible = candidates.filter((format) => formatFamily(format) === selectedContainer);

		const seen = new SvelteSet<string>();

		return (compatible.length > 0 ? compatible : candidates)
			.filter((format) => {
				const key = `${format.audioTrackId ?? format.language ?? 'x'}-${format.container}-${Math.round((format.bitrate ?? 0) / 1000)}`;
				if (seen.has(key)) return false;
				seen.add(key);
				return true;
			})
			.sort((a, b) => {
				const langCompare = (a.language ?? '').localeCompare(b.language ?? '');
				if (langCompare !== 0) return langCompare;
				return (b.bitrate ?? 0) - (a.bitrate ?? 0);
			});
	});

	$effect(() => {
		if (!formats) return;

		if (!containerOptions.includes(selectedContainer)) {
			selectedContainer = containerOptions[0];
		}
		if (selectedQuality !== undefined && !qualityOptions.includes(selectedQuality)) {
			selectedQuality = undefined;
		}
		if (
			selectedAudioKey !== undefined &&
			!audioOptions.some((format) => audioFormatKey(format) === selectedAudioKey)
		) {
			selectedAudioKey = undefined;
		}
	});

	function audioFormatKey(format: AvailableFormats['formats'][number]): string {
		return `${format.itag}-${format.audioTrackId ?? ''}-${format.language ?? ''}-${format.container}-${Math.round((format.bitrate ?? 0) / 1000)}`;
	}

	function audioLabel(format: AvailableFormats['formats'][number]): string {
		const parts: string[] = [];

		const name = audioTrackName(
			{ language: format.language, label: format.audioTrackName },
			$locale
		);
		if (name) parts.push(name);
		if (format.bitrate) parts.push(`${Math.round(format.bitrate / 1000)} kbps`);
		if (format.container && format.container !== 'unknown') {
			parts.push(format.container.toUpperCase());
		}

		return parts.join(' · ');
	}

	async function loadFormats() {
		if (formats || loading || downloading) return;

		loading = true;
		loadError = false;

		try {
			formats = await getDownloadFormats(video);
		} catch {
			loadError = true;
		} finally {
			loading = false;
		}
	}

	function buildSelection(): DownloadSelection {
		const audioFormat = selectedAudioKey
			? formats?.formats.find((format) => audioFormatKey(format) === selectedAudioKey)
			: undefined;

		if (downloadType === 'audio') {
			return {
				type: 'audio',
				itag: audioFormat?.itag,
				language: audioFormat?.language ?? undefined,
				audioTrackId: audioFormat?.audioTrackId,
				format: selectedContainer
			};
		}

		return {
			type: 'merged',
			quality: selectedQuality,
			itag: audioFormat?.itag,
			language: audioFormat?.language ?? undefined,
			audioTrackId: audioFormat?.audioTrackId,
			format: selectedContainer,
			codec: selectedContainer === 'webm' ? 'vp9' : 'avc1'
		};
	}

	async function openDownloads() {
		downloadType = 'merged';
		selectedQuality = undefined;
		selectedContainer = 'mp4';
		selectedAudioKey = undefined;

		popup?.show();
		await loadFormats();
	}

	async function startDialogDownload() {
		if (downloading || !formats) return;

		popup?.close();

		await download(buildSelection());
	}

	async function download(selection: DownloadSelection) {
		if (downloading) return;

		downloading = true;
		progress = -1;

		try {
			const result = await startDownload(video, selection, (value) => {
				progress = value;
			});

			const platform = Capacitor.getPlatform();
			if (platform === 'android' || platform === 'electron' || isOwnBackend()) {
				if (result.error) {
					addToast({ data: { text: result.error, icon: 'error' } });
				} else if (result.canceled) {
					addToast({ data: { text: $_('player.downloadCanceled'), icon: 'close' } });
				} else {
					const text =
						platform === 'android'
							? $_('downloadedCompletedAndroid')
							: $_('player.downloadComplete');
					addToast({ data: { text, icon: 'download_done' } });
				}
			}
		} catch (err) {
			addToast({
				data: {
					text: err instanceof Error ? err.message : $_('player.downloadFailed'),
					icon: 'error'
				}
			});
		} finally {
			downloading = false;
		}
	}
</script>

{#if PUBLIC_DOWNLOAD_DISABLED !== 'true' && PUBLIC_REQUIRE_BROWSER_COMPANION !== 'true' && isDownloadSupported() && !video.liveNow}
	<button
		class="surface-container-highest"
		onclick={openDownloads}
		aria-haspopup="dialog"
		disabled={downloading}
	>
		{#if downloading}
			<div class="download-progress" class:indeterminate={progress < 0} {...downloadProgress.root}>
				<div {...downloadProgress.progress}></div>
			</div>
			{#if progress >= 0}
				<span class="small-text">{Math.round(progress)}%</span>
			{/if}
		{:else}
			<i>download</i>
			<div class="tooltip">
				{$_('player.download')}
			</div>
		{/if}
	</button>

	<Popup bind:this={popup} title={$_('player.download')} footer={formats ? footer : undefined}>
		{#if loading}
			<div class="center-align padding">
				<progress class="circle" aria-label={$_('player.downloadLoading')}></progress>
			</div>
		{:else if loadError}
			<nav>
				<i>error</i>
				<span class="max">{$_('player.downloadFailed')}</span>
				<button type="button" class="border" onclick={loadFormats}>
					<i>refresh</i>
					<span>{$_('player.retry')}</span>
				</button>
			</nav>
		{:else if formats}
			<div class="options">
				<Segmented
					label={$_('player.downloadType')}
					options={[
						{ value: 'merged', label: $_('player.downloadVideoAudio'), icon: 'movie' },
						{ value: 'audio', label: $_('player.downloadAudio'), icon: 'music_note' }
					]}
					bind:value={downloadType}
				/>

				{#if downloadType === 'merged' && qualityOptions.length > 0}
					<section>
						<span class="option-label">{$_('player.controls.quality')}</span>
						<div class="qualities">
							{@render qualityButton(undefined, $_('player.downloadBest'))}
							{#each qualityOptions as quality (quality)}
								{@render qualityButton(quality, quality)}
							{/each}
						</div>
					</section>
				{/if}

				{#if containerOptions.length > 1}
					<section>
						<span class="option-label">{$_('player.downloadFormat')}</span>
						<Segmented
							label={$_('player.downloadFormat')}
							options={containerOptions.map((container) => ({
								value: container,
								label: container.toUpperCase()
							}))}
							bind:value={selectedContainer}
						/>
					</section>
				{/if}

				{#if audioOptions.length > 0}
					<section>
						<label class="option-label" for="download-language">
							{$_('player.controls.language')}
						</label>
						<div class="field suffix border no-margin">
							<select id="download-language" bind:value={selectedAudioKey}>
								<option value={undefined}>{$_('player.downloadBest')}</option>
								{#each audioOptions as format (audioFormatKey(format))}
									<option value={audioFormatKey(format)}>{audioLabel(format)}</option>
								{/each}
							</select>
							<i>arrow_drop_down</i>
						</div>
					</section>
				{/if}
			</div>
		{/if}
	</Popup>
{/if}

{#snippet qualityButton(quality: string | undefined, label: string)}
	<button
		type="button"
		class={[
			'no-margin',
			selectedQuality === quality ? 'primary' : 'surface-container-highest',
			{ best: quality === undefined }
		]}
		aria-pressed={selectedQuality === quality}
		onclick={() => (selectedQuality = quality)}
	>
		{label}
	</button>
{/snippet}

{#snippet footer()}
	<button
		type="button"
		class="responsive large no-margin"
		onclick={startDialogDownload}
		disabled={downloading}
	>
		<i>download</i>
		<span>{$_('player.download')}</span>
	</button>
{/snippet}

<style>
	.download-progress {
		position: relative;
		inline-size: 1.5rem;
		block-size: 1.5rem;
		flex: none;
		color: inherit;
	}

	.download-progress [data-melt-progress-progress] {
		position: absolute;
		inset: 0;
		border-radius: 50%;
		background: conic-gradient(currentColor calc(100% - var(--progress)), var(--active) 0);
		mask-image: radial-gradient(circle at center, transparent 57%, currentColor 60%);
	}

	.download-progress.indeterminate [data-melt-progress-progress] {
		background: conic-gradient(currentColor 25%, transparent 0);
		animation: to-rotate 1s infinite linear;
	}

	.options {
		display: grid;
		gap: 1.25rem;
	}

	.option-label {
		display: block;
		margin-block-end: 0.5rem;
		font-size: 0.875rem;
		font-weight: 500;
	}

	.qualities {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
		gap: 0.5rem;
	}

	.qualities button {
		min-inline-size: 0;
		padding-inline: 0.5rem;
	}

	.qualities .best {
		grid-column: span 2;
	}
</style>
