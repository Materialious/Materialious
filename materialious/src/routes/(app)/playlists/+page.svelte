<script lang="ts">
	import {
		deletePersonalPlaylist,
		getPersonalPlaylists,
		postPersonalPlaylist,
		renamePersonalPlaylist,
		type PlaylistProvider
	} from '#lib/api/index';
	import ContentColumn from '#lib/components/layout/ContentColumn.svelte';
	import Popup from '#lib/components/popup/Popup.svelte';
	import PlaylistThumbnail from '#lib/components/thumbnail/PlaylistThumbnail.svelte';
	import ui from 'beercss';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
	import { playlistProviderLabel } from '#lib/playlistProvider';
	import type { PlaylistPage } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';

	let { data } = $props();

	let playlists = $state(data);

	let saving = $state(false);
	let failure = $state('');
	let materialiousAvailable = $derived(!!$rawMasterKeyStore && isMaterialiousAccountActive());
	let invidiousAvailable = $derived(!!$invidiousAuthStore && !isYTBackend());
	let privateProvider = $derived<PlaylistProvider>(
		materialiousAvailable ? 'materialious' : 'local'
	);
	let provider = $derived<PlaylistProvider>(
		!materialiousAvailable && invidiousAvailable ? 'invidious' : privateProvider
	);
	let playlistPrivacy: 'public' | 'private' | 'unlisted' = 'public';
	let playlistTitle: string = $state('');

	function onPrivacyChange(event: Event) {
		if (!event.currentTarget) return;
		playlistPrivacy = (event.currentTarget as HTMLInputElement).value as
			'public' | 'private' | 'unlisted';
	}

	async function removePlaylistItem(playlistId: string) {
		await deletePersonalPlaylist(playlistId);
		playlists.playlists = playlists.playlists.filter((item) => {
			if (item.playlistId !== playlistId) {
				return item;
			}
		});
	}

	let renamePopup: Popup | undefined = $state();
	let renameId = '';
	let renameTitle = $state('');
	let renaming = $state(false);
	let renameFailure = $state('');

	function openRename(playlist: PlaylistPage, anchor: HTMLElement) {
		// Still saving a rename whose popup was dismissed.
		if (renaming) return;
		renameId = playlist.playlistId;
		renameTitle = playlist.title;
		renameFailure = '';
		renamePopup?.show(anchor);
	}

	async function renamePlaylist(event: SubmitEvent) {
		event.preventDefault();
		const title = renameTitle.trim();
		if (renaming || !title) return;
		renaming = true;
		renameFailure = '';
		try {
			await renamePersonalPlaylist(renameId, title);
			// Invidious may shorten or clean up the title, so show what was stored.
			playlists.playlists = await getPersonalPlaylists();
			renamePopup?.close();
		} catch (error) {
			console.error('Failed to rename playlist', error);
			renameFailure = error instanceof Error ? error.message : $_('playlist.renameFailed');
		} finally {
			renaming = false;
		}
	}

	async function createPlaylist() {
		if (saving) return;
		saving = true;
		failure = '';
		try {
			await postPersonalPlaylist(
				playlistTitle.trim(),
				provider === 'invidious' ? playlistPrivacy : 'private',
				{},
				provider
			);
			playlists.playlists = await getPersonalPlaylists();
			playlistTitle = '';
			await ui('#create-playlist');
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		} finally {
			saving = false;
		}
	}
</script>

<div class="page right active">
	<div class="space"></div>
	<div class="grid">
		{#each playlists.playlists as playlist (playlist.playlistId)}
			<ContentColumn>
				<article class="no-padding" style="height: 100%;">
					{#key playlist.playlistId}
						<PlaylistThumbnail {playlist} />
					{/key}

					<nav class="right-align padding">
						<span class="max small-text">{playlistProviderLabel(playlist.playlistId, $_)}</span>
						<button
							onclick={(event) => openRename(playlist, event.currentTarget)}
							class="surface-container-highest"
							aria-haspopup="dialog"
							aria-label={$_('playlist.rename')}
						>
							<i>edit</i>
						</button>
						<button
							onclick={async () => await removePlaylistItem(playlist.playlistId)}
							class="surface-container-highest"
						>
							<i>delete</i>
						</button>
					</nav>
				</article>
			</ContentColumn>
		{/each}
		<ContentColumn>
			<article style="height: 100%;display: flex;align-items: center;justify-content: center;">
				<button onclick={() => ui('#create-playlist')} class="extra">
					<i>add_circle</i>
					<span>{$_('playlist.createPlaylist')}</span>
				</button>
			</article>
		</ContentColumn>
	</div>
</div>

<Popup bind:this={renamePopup} title={$_('playlist.rename')} width="20rem">
	<form onsubmit={renamePlaylist}>
		<div class="field label border">
			<input
				id="rename-title"
				type="text"
				autocomplete="off"
				placeholder=" "
				maxlength="200"
				required
				bind:value={renameTitle}
			/>
			<label for="rename-title">{$_('title')}</label>
		</div>
		{#if renameFailure}<p role="alert" class="error-text">{renameFailure}</p>{/if}
		<nav class="right-align">
			<button type="submit" disabled={renaming || !renameTitle.trim()}>
				{$_('playlist.rename')}
			</button>
		</nav>
	</form>
</Popup>

<dialog id="create-playlist">
	<form
		onsubmit={async (event: Event) => {
			event.preventDefault();
			await createPlaylist();
		}}
	>
		{#if invidiousAvailable}
			<div class="field label border">
				<select id="playlist-provider" bind:value={provider}>
					<option value={privateProvider}>
						{materialiousAvailable ? 'Materialious' : $_('playlist.thisDevice')}
					</option>
					<option value="invidious">Invidious</option>
				</select>
				<label for="playlist-provider">{$_('playlist.storage')}</label>
			</div>
		{/if}
		<div class="field label border">
			<input
				id="title"
				maxlength="200"
				bind:value={playlistTitle}
				required
				name="title"
				type="text"
			/>
			<label for="title">{$_('title')}</label>
		</div>
		{#if provider === 'materialious'}
			<p>{$_('playlist.encryptedPrivate')}</p>
		{:else if provider === 'local'}
			<p>{$_('playlist.localPrivate')}</p>
		{:else}
			<div class="field middle-align">
				<nav>
					<label class="radio">
						<input checked onchange={onPrivacyChange} value="public" type="radio" name="privacy" />
						<span>{$_('playlist.public')}</span>
					</label>
					<label class="radio">
						<input onchange={onPrivacyChange} type="radio" value="unlisted" name="privacy" />
						<span>{$_('playlist.unlisted')}</span>
					</label>
					<label class="radio">
						<input onchange={onPrivacyChange} type="radio" value="private" name="privacy" />
						<span>{$_('playlist.private')}</span>
					</label>
				</nav>
			</div>
		{/if}
		{#if failure}<p role="alert" class="error-text">{failure}</p>{/if}
		<nav class="right-align">
			<button type="button" onclick={() => ui('#create-playlist')}>{$_('cancel')}</button>
			<button type="submit" disabled={saving || !playlistTitle.trim()}>{$_('create')}</button>
		</nav>
	</form>
</dialog>
