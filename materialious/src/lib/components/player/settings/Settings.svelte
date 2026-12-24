<script lang="ts" module>
	import type shaka from 'shaka-player/dist/shaka-player.ui';

	let playerCurrentVideoTrack: shaka.extern.VideoTrack | undefined = $state(undefined);
	let playerCurrentAudioTrack: shaka.extern.AudioTrack | undefined = $state(undefined);

	export function setActiveVideoTrack(player: shaka.Player) {
		const videoTracks = player.getVideoTracks();
		playerCurrentVideoTrack = videoTracks.find((track) => track.active);
	}

	export function setActiveAudioTrack(player: shaka.Player) {
		const audioTracks = player.getAudioTracks();
		playerCurrentAudioTrack = audioTracks.find((track) => track.active);
	}
</script>

<script lang="ts">
	import Popup from '#lib/components/popup/Popup.svelte';
	import PopupItem from '#lib/components/popup/PopupItem.svelte';
	import { _, locale } from '#lib/i18n/index';
	import { audioTrackName } from '#lib/languages';
	import { SvelteSet } from 'svelte/reactivity';
	import { playerAlwaysLoopStore } from '#lib/store';
	import { playbackRates } from '#lib/player/index';

	let {
		player,
		playerElement,
		audioOnly,
		onAudioOnlyChange
	}: {
		player: shaka.Player;
		playerElement: HTMLMediaElement;
		audioOnly: boolean;
		onAudioOnlyChange: (value: boolean) => void;
	} = $props();

	let playerSettings: 'quality' | 'speed' | 'language' | 'root' = $state('root');
	let playerLoop = $state($playerAlwaysLoopStore);
	let settingsButton: HTMLButtonElement | undefined = $state();
	let popup: Popup | undefined = $state();

	const currentAudioName = $derived(
		playerCurrentAudioTrack ? audioTrackName(playerCurrentAudioTrack, $locale) : ''
	);

	const titles = $derived({
		root: $_('layout.settings'),
		quality: $_('player.controls.quality'),
		speed: $_('player.controls.playbackSpeed'),
		language: $_('player.controls.language')
	});

	function openSettings() {
		playerSettings = 'root';
		popup?.show(settingsButton);
	}

	function backToRoot() {
		playerSettings = 'root';
	}

	function filterUniqueAudioTracks(tracks: shaka.extern.AudioTrack[]): shaka.extern.AudioTrack[] {
		const uniqueTracks: shaka.extern.AudioTrack[] = [];
		const seen = new SvelteSet<string>();

		for (const track of tracks) {
			const identifier = `${track.language}-${track.label || 'No Label'}`;
			if (!seen.has(identifier)) {
				seen.add(identifier);
				uniqueTracks.push(track);
			}
		}

		return uniqueTracks;
	}
</script>

<button
	bind:this={settingsButton}
	class="surface-container-highest"
	aria-label={$_('layout.settings')}
	aria-haspopup="dialog"
	onclick={openSettings}
>
	<i>settings</i>
</button>

<Popup
	bind:this={popup}
	title={titles[playerSettings]}
	width="22rem"
	onBack={playerSettings === 'root' ? undefined : backToRoot}
>
	{#if playerSettings === 'root'}
		<PopupItem
			icon="headphones"
			value={audioOnly ? $_('player.controls.on') : $_('player.controls.off')}
			selected={audioOnly}
			onclick={() => onAudioOnlyChange(!audioOnly)}
		>
			{$_('player.audioOnly')}
		</PopupItem>
		<PopupItem
			icon="high_quality"
			value={playerCurrentVideoTrack
				? `${playerCurrentVideoTrack.height}p`
				: $_('player.controls.auto')}
			opensView
			onclick={() => (playerSettings = 'quality')}
		>
			{$_('player.controls.quality')}
		</PopupItem>
		<PopupItem
			icon="speed"
			value={`${playerElement?.playbackRate}x`}
			opensView
			onclick={() => (playerSettings = 'speed')}
		>
			{$_('player.controls.playbackSpeed')}
		</PopupItem>
		{#if currentAudioName}
			<PopupItem
				icon="language"
				value={currentAudioName}
				opensView
				onclick={() => (playerSettings = 'language')}
			>
				{$_('player.controls.language')}
			</PopupItem>
		{/if}
		<PopupItem
			icon="all_inclusive"
			value={playerLoop ? $_('player.controls.on') : $_('player.controls.off')}
			selected={playerLoop}
			onclick={() => {
				if (playerElement) playerElement.loop = !playerLoop;
				playerLoop = !playerLoop;
			}}
		>
			{$_('player.controls.loop')}
		</PopupItem>
	{:else if playerSettings === 'quality'}
		<PopupItem
			icon="hdr_auto"
			selected={playerCurrentVideoTrack === undefined}
			onclick={() => {
				backToRoot();
				player.configure({ abr: true });
				playerCurrentVideoTrack = undefined;
			}}
		>
			{$_('player.controls.auto')}
		</PopupItem>
		{#each player.getVideoTracks().sort((a, b) => {
			const heightA = a.height || 0;
			const heightB = b.height || 0;
			const widthA = a.width || 0;
			const widthB = b.width || 0;
			return heightB - heightA || widthB - widthA;
		}) as track (track)}
			<PopupItem
				icon="high_quality"
				selected={playerCurrentVideoTrack?.height === track.height &&
					playerCurrentVideoTrack?.width === track.width}
				onclick={() => {
					backToRoot();
					player.selectVideoTrack(track, true);
					setActiveVideoTrack(player);
				}}
			>
				{track.height}p
			</PopupItem>
		{/each}
	{:else if playerSettings === 'speed'}
		{#each playbackRates as playbackRate (playbackRate)}
			<PopupItem
				icon="speed"
				selected={playerElement?.playbackRate === playbackRate}
				onclick={() => {
					backToRoot();
					if (playerElement) playerElement.playbackRate = playbackRate;
				}}
			>
				{playbackRate}x
			</PopupItem>
		{/each}
	{:else if playerSettings === 'language'}
		{#each filterUniqueAudioTracks(player.getAudioTracks()) as track (track)}
			<PopupItem
				icon="language"
				selected={playerCurrentAudioTrack?.language === track.language &&
					playerCurrentAudioTrack?.label === track.label}
				onclick={() => {
					backToRoot();
					player.selectAudioTrack(track);
					setActiveAudioTrack(player);
				}}
			>
				{audioTrackName(track, $locale) || $_('player.controls.language')}
			</PopupItem>
		{/each}
	{/if}
</Popup>
