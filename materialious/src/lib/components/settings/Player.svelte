<script lang="ts">
	import { titleCase } from '#lib/letterCasing';
	import { Capacitor } from '@capacitor/core';
	import ISO6391 from 'iso-639-1';
	import { _ } from '#lib/i18n/index';
	import {
		autoSleepEnabledStore,
		autoSleepVideosStore,
		autoSleepMinutesStore,
		backendInUseStore,
		interfaceWatchOnYouTubeButton,
		playerAlwaysLoopStore,
		playerAudioOnlyByDefault,
		playerAndroidAutoFullscreen,
		playerAndroidRotateOnTilt,
		playerAndroidLockOrientation,
		playerAndroidPauseOnNetworkChange,
		playerAndroidAutoPip,
		playerAutoPlayStore,
		playerAutoplayNextByDefaultStore,
		playerCCByDefault,
		playerDefaultLanguage,
		playerDefaultSubtitleLanguage,
		playerDefaultPlaybackSpeed,
		playerDefaultQualityStore,
		playerAndroidTvAllowOtherCodecs,
		playerMiniplayerEnabled,
		playerProxyVideosStore,
		playerSavePlaybackPositionStore,
		playerTheatreModeByDefaultStore,
		playerFitScreenByDefaultStore,
		playerYouTubeEmbedFallback,
		playerYouTubeJsAlways,
		playerYouTubeJsFallback
	} from '../../store';
	import { playbackRates } from '#lib/player/index';
	import { isUnrestrictedPlatform } from '#lib/backend';
	import { isAndroidTv } from '#lib/platform';
	import ComboBox from '../ComboBox.svelte';
	import Select from '../Select.svelte';

	const canChooseLocal = $derived($backendInUseStore === 'ivg' && isUnrestrictedPlatform());
	const playbackFallback = $derived.by(() => {
		if (!canChooseLocal) return $playerYouTubeEmbedFallback ? 'embed' : 'disabled';
		if ($playerYouTubeJsAlways) {
			return $playerYouTubeEmbedFallback ? 'alwaysEmbed' : 'always';
		}
		if ($playerYouTubeEmbedFallback) return 'localEmbed';
		return $playerYouTubeJsFallback ? 'local' : 'disabled';
	});

	/** Reads a whole number of at least 0, and shows what was actually saved. */
	function readLimit(event: Event & { currentTarget: HTMLInputElement }) {
		const limit = Math.max(0, Math.floor(event.currentTarget.valueAsNumber || 0));
		event.currentTarget.value = limit.toString();
		return limit;
	}

	const languageNames = ISO6391.getAllCodes().map((code) =>
		ISO6391.getName(code).toLocaleLowerCase()
	);

	languageNames.unshift('original');

	function setPlaybackFallback(value: string) {
		if (canChooseLocal) {
			playerYouTubeJsFallback.set(value !== 'disabled');
			playerYouTubeJsAlways.set(value === 'always' || value === 'alwaysEmbed');
		}
		playerYouTubeEmbedFallback.set(
			value === 'embed' || value === 'localEmbed' || value === 'alwaysEmbed'
		);
	}
</script>

<div class="margin"></div>
<ComboBox
	label={$_('player.defaultLanguage')}
	defaultValue={$playerDefaultLanguage}
	options={languageNames.map((language) => {
		return {
			label: titleCase(language),
			value: language
		};
	})}
	onChange={(value) => playerDefaultLanguage.set(value)}
/>

<ComboBox
	label={$_('player.defaultSubtitleLanguage')}
	defaultValue={$playerDefaultSubtitleLanguage}
	options={languageNames.map((language) => {
		return {
			label: titleCase(language),
			value: language
		};
	})}
	onChange={(value) => playerDefaultSubtitleLanguage.set(value)}
/>

<Select
	label={$_('player.preferredQuality')}
	defaultValue={$playerDefaultQualityStore}
	onChange={(value) => playerDefaultQualityStore.set(value)}
	options={[
		{ label: 'Auto (Recommended)', value: 'auto' },
		{ label: '144p (Ultra low)', value: '144' },
		{ label: '240p (Low)', value: '240' },
		{ label: '360p (SD)', value: '360' },
		{ label: '480p (SD+)', value: '480' },
		{ label: '720p (HD)', value: '720' },
		{ label: '1080p (Full HD)', value: '1080' },
		{ label: '1440p (2K)', value: '1440' },
		{ label: '2160p (4K UHD)', value: '2160' }
	]}
/>

{#if isAndroidTv()}
	<Select
		label={$_('layout.player.videoCodecs')}
		defaultValue={$playerAndroidTvAllowOtherCodecs ? 'auto' : 'h264'}
		options={[
			{ label: $_('layout.player.preferH264'), value: 'h264' },
			{ label: $_('layout.player.allowOtherVideoCodecs'), value: 'auto' }
		]}
		onChange={(value) => playerAndroidTvAllowOtherCodecs.set(value === 'auto')}
	/>
{/if}

<Select
	label={$_('layout.player.defaultPlaybackSpeed')}
	defaultValue={$playerDefaultPlaybackSpeed.toString()}
	options={playbackRates.map((rate) => {
		return {
			label: `x${rate}`,
			value: rate.toString()
		};
	})}
	onChange={(value) => playerDefaultPlaybackSpeed.set(Number(value))}
/>

<Select
	label={$_('layout.player.playbackFallback')}
	defaultValue={playbackFallback}
	options={[
		{ label: $_('disabled'), value: 'disabled' },
		...(canChooseLocal
			? [
					{ label: $_('layout.player.localPlayback'), value: 'local' },
					{ label: $_('layout.player.localPlaybackThenEmbed'), value: 'localEmbed' },
					{ label: $_('layout.player.alwaysUseLocalPlayback'), value: 'always' },
					{ label: $_('layout.player.alwaysUseLocalPlaybackThenEmbed'), value: 'alwaysEmbed' }
				]
			: [{ label: $_('layout.player.youtubeEmbedFallback'), value: 'embed' }])
	]}
	onChange={setPlaybackFallback}
/>

<div class="space"></div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max"><div>{$_('player.audioOnly')}</div></div>
		<label class="switch" tabindex="0"
			><input
				type="checkbox"
				bind:checked={$playerAudioOnlyByDefault}
				role="switch"
				aria-label={$_('player.audioOnly')}
			/><span></span></label
		>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.player.ccByDefault')}</div>
		</div>
		<label class="switch">
			<input
				type="checkbox"
				bind:checked={$playerCCByDefault}
				onclick={() => playerCCByDefault.set(!$playerCCByDefault)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

{#if !isAndroidTv()}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.player.miniPlayer')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$playerMiniplayerEnabled}
					onclick={() => playerMiniplayerEnabled.set(!$playerMiniplayerEnabled)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.player.autoPlay')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$playerAutoPlayStore}
				onclick={() => playerAutoPlayStore.set(!$playerAutoPlayStore)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.player.alwaysLoopVideo')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$playerAlwaysLoopStore}
				onclick={() => playerAlwaysLoopStore.set(!$playerAlwaysLoopStore)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

{#if !isAndroidTv()}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.watchOnYouTubeButton')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$interfaceWatchOnYouTubeButton}
					onclick={() => interfaceWatchOnYouTubeButton.set(!$interfaceWatchOnYouTubeButton)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

{#if Capacitor.getPlatform() === 'android' && !isAndroidTv()}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max" id="android-auto-fullscreen-label">{$_('layout.player.autoFullscreen')}</div>
			<label class="switch">
				<input
					type="checkbox"
					bind:checked={$playerAndroidAutoFullscreen}
					role="switch"
					aria-labelledby="android-auto-fullscreen-label"
				/>
				<span></span>
			</label>
		</nav>
	</div>
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max" id="android-rotate-on-tilt-label">{$_('layout.player.rotateOnTilt')}</div>
			<label class="switch">
				<input
					type="checkbox"
					bind:checked={$playerAndroidRotateOnTilt}
					role="switch"
					aria-labelledby="android-rotate-on-tilt-label"
				/>
				<span></span>
			</label>
		</nav>
	</div>
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.player.lockOrientation')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$playerAndroidLockOrientation}
					onclick={() => playerAndroidLockOrientation.set(!$playerAndroidLockOrientation)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>

	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.player.networkChangePause')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$playerAndroidPauseOnNetworkChange}
					onclick={() => playerAndroidPauseOnNetworkChange.set(!$playerAndroidPauseOnNetworkChange)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>

	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.player.androidAutoPip')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$playerAndroidAutoPip}
					onclick={() => playerAndroidAutoPip.set(!$playerAndroidAutoPip)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

{#if isUnrestrictedPlatform() && $backendInUseStore === 'ivg'}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.player.proxyVideos')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$playerProxyVideosStore}
					onclick={() => playerProxyVideosStore.set(!$playerProxyVideosStore)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.player.savePlaybackPosition')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$playerSavePlaybackPositionStore}
				onclick={() => playerSavePlaybackPositionStore.set(!$playerSavePlaybackPositionStore)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

{#if Capacitor.getPlatform() !== 'android'}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.player.fitScreenByDefault')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$playerFitScreenByDefaultStore}
					onclick={() => playerFitScreenByDefaultStore.set(!$playerFitScreenByDefaultStore)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

{#if !isAndroidTv()}
	<div class="field no-margin m l">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.player.theatreModeByDefault')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$playerTheatreModeByDefaultStore}
					onclick={() => playerTheatreModeByDefaultStore.set(!$playerTheatreModeByDefaultStore)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.player.autoPlayNextByDefault')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$playerAutoplayNextByDefaultStore}
				onclick={() => playerAutoplayNextByDefaultStore.set(!$playerAutoplayNextByDefaultStore)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.player.autoSleep')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input type="checkbox" bind:checked={$autoSleepEnabledStore} role="switch" />
			<span></span>
		</label>
	</nav>
</div>

{#if $autoSleepEnabledStore}
	<div class="field label surface-container-highest">
		<input
			id="auto-sleep-videos"
			type="number"
			min="0"
			step="1"
			inputmode="numeric"
			value={$autoSleepVideosStore}
			onchange={(event) => autoSleepVideosStore.set(readLimit(event))}
		/>
		<label for="auto-sleep-videos">{$_('layout.player.autoSleepVideos')}</label>
	</div>
	<div class="field label surface-container-highest">
		<input
			id="auto-sleep-minutes"
			type="number"
			min="0"
			step="1"
			inputmode="numeric"
			value={$autoSleepMinutesStore}
			onchange={(event) => autoSleepMinutesStore.set(readLimit(event))}
		/>
		<label for="auto-sleep-minutes">{$_('layout.player.autoSleepMinutes')}</label>
	</div>
{/if}
