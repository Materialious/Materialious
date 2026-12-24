<script lang="ts">
	import Popup from '#lib/components/popup/Popup.svelte';
	import PopupItem from '#lib/components/popup/PopupItem.svelte';
	import {
		addPlaylistVideo,
		ensurePersonalPlaylists,
		findPersonalPlaylistVideoEntries,
		getPersonalPlaylists,
		removePlaylistVideo
	} from '#lib/api/index';
	import type { PlaylistPage } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import {
		invidiousAuthStore,
		personalPlaylistsCacheStore,
		rawMasterKeyStore,
		backendInUseStore
	} from '#lib/store';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';

	interface Props {
		mode: 'toggle' | 'clone';
		videoId?: string;
		videoIds?: string[];
		buttonText?: string;
		buttonIcon?: string;
		buttonClasses?: string;
		/** Renders as rows of the caller's popup, instead of a button with its own. */
		inline?: { showOptions: boolean; onOpen: () => void };
		onComplete?: () => void;
	}

	let {
		mode,
		videoId,
		videoIds,
		buttonText,
		buttonIcon = 'add',
		buttonClasses = 'surface-container-highest',
		inline,
		onComplete
	}: Props = $props();

	let searchQuery = $state('');
	let working = $state(false);
	let failure = $state('');
	let usingYouTube = $derived($backendInUseStore === 'yt' && isYTBackend());
	let workingPlaylistId = $state<string | null>(null);
	let popup: Popup | undefined = $state();
	let openButton: HTMLButtonElement | undefined = $state();
	let canManage = $derived(
		($rawMasterKeyStore && isMaterialiousAccountActive()) || ($invidiousAuthStore && !usingYouTube)
	);

	$effect(() => {
		if (canManage) ensurePersonalPlaylists();
	});

	let displayPlaylists = $derived.by(() => {
		const playlists = $personalPlaylistsCacheStore ?? [];
		if (inline || !searchQuery.trim()) return playlists;
		const q = searchQuery.toLowerCase();
		return playlists.filter((p) => p.title.toLowerCase().includes(q));
	});

	// Membership for videos the playlist list doesn't embed (Invidious only
	// returns the first 100 per playlist), keyed by `${playlistId}:${videoId}`.
	let remoteMembership = $state<Record<string, boolean | 'checking'>>({});

	function membershipKey(playlist: PlaylistPage) {
		return `${playlist.playlistId}:${videoId}`;
	}

	function videoInPlaylist(playlist: PlaylistPage): boolean {
		if (!videoId) return false;
		if (playlist.videos.some((v) => v.videoId === videoId)) return true;
		return remoteMembership[membershipKey(playlist)] === true;
	}

	function checkingPlaylist(playlist: PlaylistPage): boolean {
		return remoteMembership[membershipKey(playlist)] === 'checking';
	}

	function resolveMembership() {
		const id = videoId;
		if (mode !== 'toggle' || !id) return;
		for (const playlist of $personalPlaylistsCacheStore ?? []) {
			const key = membershipKey(playlist);
			if (
				key in remoteMembership ||
				playlist.videoCount <= playlist.videos.length ||
				playlist.videos.some((v) => v.videoId === id)
			)
				continue;
			remoteMembership[key] = 'checking';
			findPersonalPlaylistVideoEntries(playlist, id, { priority: 'low' })
				.then((entries) => (remoteMembership[key] = entries.length > 0))
				.catch(() => delete remoteMembership[key]);
		}
	}

	function open() {
		if (!canManage) return;
		searchQuery = '';
		resolveMembership();
		if (inline) inline.onOpen();
		else popup?.show(openButton);
	}

	async function handleToggle(playlist: PlaylistPage) {
		if (working || !videoId) return;
		failure = '';
		working = true;
		workingPlaylistId = playlist.playlistId;
		try {
			const existing = await findPersonalPlaylistVideoEntries(playlist, videoId);
			if (existing.length > 0) {
				for (const v of existing) {
					await removePlaylistVideo(playlist.playlistId, v.indexId);
				}
			} else {
				await addPlaylistVideo(playlist.playlistId, videoId);
			}
			remoteMembership[membershipKey(playlist)] = existing.length === 0;
			personalPlaylistsCacheStore.set(await getPersonalPlaylists());
			onComplete?.();
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		}
		working = false;
		workingPlaylistId = null;
	}

	async function handleClone(playlist: PlaylistPage) {
		if (working || !videoIds?.length) return;
		failure = '';
		working = true;
		workingPlaylistId = playlist.playlistId;
		try {
			for (const id of videoIds) await addPlaylistVideo(playlist.playlistId, id);
			personalPlaylistsCacheStore.set(await getPersonalPlaylists());
			onComplete?.();
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		}
		working = false;
		workingPlaylistId = null;
	}
</script>

{#snippet options()}
	{#if failure}<p role="alert" class="error-text">{failure}</p>{/if}

	{#each displayPlaylists as playlist (playlist.playlistId)}
		{@const isMember = mode === 'toggle' && videoInPlaylist(playlist)}
		<PopupItem
			icon={mode === 'clone' ? 'content_copy' : isMember ? 'playlist_add_check' : 'playlist_add'}
			value={playlist.playlistId.startsWith('materialious-') ? 'Materialious' : 'Invidious'}
			selected={isMember}
			loading={workingPlaylistId === playlist.playlistId ||
				(mode === 'toggle' && checkingPlaylist(playlist))}
			disabled={working && workingPlaylistId !== playlist.playlistId}
			onclick={() => (mode === 'toggle' ? handleToggle(playlist) : handleClone(playlist))}
		>
			{playlist.title}
		</PopupItem>
	{:else}
		<p class="center-align small-text">{$_('player.noPlaylists')}</p>
	{/each}
{/snippet}

{#if inline}
	{#if inline.showOptions}
		{@render options()}
	{:else}
		<PopupItem icon={buttonIcon} disabled={!canManage} opensView onclick={open}>
			{buttonText}
		</PopupItem>
	{/if}
{:else}
	{#if failure}<p role="alert" class="error-text">{failure}</p>{/if}

	<button
		bind:this={openButton}
		class={buttonClasses}
		disabled={!canManage}
		aria-haspopup="dialog"
		onclick={open}
	>
		<i>{buttonIcon}</i>
		{#if buttonText}
			<span>{buttonText}</span>
		{/if}
	</button>

	<Popup
		bind:this={popup}
		title={mode === 'toggle' ? $_('player.addToPlaylist') : $_('playlist.cloneToPlaylist')}
		width="24rem"
	>
		<div class="field prefix fill small round">
			<i class="front">search</i>
			<input placeholder={$_('searchPlaceholder')} bind:value={searchQuery} />
		</div>

		{@render options()}
	</Popup>
{/if}
