<script lang="ts">
	import { invalidatePersonalPlaylists } from '#lib/api/index';
	import { resolve } from '$app/paths';
	import { resolvePath, resolveWatchPath } from '#lib/paths';
	import { afterNavigate, goto } from '$app/navigation';

	import { navigating, page } from '$app/state';
	import { notificationsMarkAsRead } from '#lib/api/index';
	import { startCategorySync } from '#lib/categorySync';
	import { getFeedInvidious } from '#lib/api/invidious/feed';
	import type { Notification } from '#lib/api/model';
	import Logo from '#lib/components/Logo.svelte';
	import RouteSkeleton from '#lib/components/skeleton/RouteSkeleton.svelte';
	import Search from '#lib/components/Search.svelte';
	import Settings from '#lib/components/settings/Settings.svelte';
	import Thumbnail from '#lib/components/thumbnail/VideoThumbnail.svelte';
	import Player from '#lib/components/player/Player.svelte';
	import { AndroidPictureInPicture } from '#lib/android/plugins/androidPictureInPicture';
	import { getPages } from '#lib/navPages';
	import { findDefaultPage } from '#lib/defaultPage';
	import {
		invidiousAuthStore,
		invidiousInstanceStore,
		interfaceDefaultPage,
		interfaceCustomTitleBar,
		playerLoadingStore,
		playerState,
		playerTheatreModeIsActive,
		playerIsInWindowFullscreen,
		materialiousBackendStore,
		rawMasterKeyStore,
		backendInUseStore,
		feedLastItemId,
		hideSearchStore,
		searchQueryStore,
		interfaceMobileBackButtonStore,
		videoQueueStore,
		notificationsClearedAtStore
	} from '#lib/store';
	import { Capacitor } from '@capacitor/core';
	import ui from 'beercss';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { onDestroy, onMount } from 'svelte';
	import { derived } from 'svelte/store';
	import { bindAction } from '#lib/keybinds';
	import { _ } from '#lib/i18n/index';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { isAndroidTv, isMobile, keyCodeMap } from '#lib/utils';
	import { getNextFocus } from '@bbc/tv-lrud-spatial';
	import { materialiousLogout } from '#lib/auth';
	import { backendFetch } from '#lib/api/backend/request';
	import PlayerPip from '#lib/components/player/PlayerPip.svelte';
	import Toast, { addToast } from '#lib/components/Toast.svelte';
	import { HTTPError } from '#lib/api/invidious/request';
	import { isRejectedInvidiousSession } from '#lib/api/invidious/session';
	import { isOwnBackend } from '#lib/shared/index';
	import { configBackendCache } from '#lib/stores/backend';
	import WatchParty from '#lib/components/WatchParty.svelte';
	import VideoQueue from '#lib/components/VideoQueue.svelte';
	import DonateBanner from '#lib/components/DonateBanner.svelte';

	let { children } = $props();

	const ownBackendStore = derived([materialiousBackendStore, configBackendCache], () =>
		isOwnBackend()
	);
	const ytBackendStore = derived([backendInUseStore, ownBackendStore], () => isYTBackend());
	const showLogin = $derived(
		!!$ownBackendStore?.internalAuth || (!!$invidiousInstanceStore && !$ytBackendStore)
	);

	const accountLoggedIn = $derived(
		(!!$rawMasterKeyStore && (!!$ownBackendStore?.internalAuth || !!$materialiousBackendStore)) ||
			(!!$invidiousAuthStore && !$ownBackendStore?.internalAuth)
	);

	let mobileSearchShow = $state(false);

	// The mobile search overlay only makes sense on small screens. If the
	// viewport grows (e.g. rotating a device or resizing the window) while it
	// is open, drop it so the desktop search bar is not duplicated.
	let isSmallScreen = $state(true);
	let notifications: Notification[] = $state([]);
	const newNotifications = $derived(
		notifications.filter((video) => video.published > $notificationsClearedAtStore)
	);

	function clearNotifications() {
		notificationsClearedAtStore.set(Math.max(...newNotifications.map((video) => video.published)));
	}
	let playerIsPip = $state(false);
	let isAndroidPictureInPicture = $state(false);
	let showWatchParty = $state(page.url.searchParams.get('room') !== null);
	let showVideoQueue = $state(false);
	let watchPartySupported = $state(isOwnBackend() !== null);
	materialiousBackendStore.subscribe(() => {
		watchPartySupported = isOwnBackend() !== null;
	});
	configBackendCache.subscribe(() => {
		watchPartySupported = isOwnBackend() !== null;
	});
	let leftNavElement: HTMLElement | undefined = $state();
	let lastMainFocus: HTMLElement | undefined;

	let pages = $state(getPages());
	const defaultPage = $derived(
		findDefaultPage(
			$interfaceDefaultPage,
			pages.map((navPage) => navPage.href)
		)
	);
	let pictureInPictureListener: { remove: () => Promise<void> } | undefined;

	// The desktop app draws its own top toolbar unless the user picks the native title bar.
	const desktopTitleBarSupported =
		Capacitor.getPlatform() === 'electron' && window.electronAPI?.customTitleBarSupported === true;
	const customTitleBarVisible = $derived(desktopTitleBarSupported && $interfaceCustomTitleBar);
	let desktopWindowMaximized = $state(false);

	onMount(() => {
		if (!desktopTitleBarSupported) return;

		// Keep the Electron window in sync with the persisted preference.
		void window.electronAPI.setCustomTitleBar($interfaceCustomTitleBar).catch(() => {});
		void window.electronAPI
			.isWindowMaximized()
			.then((maximized) => (desktopWindowMaximized = maximized))
			.catch(() => {});
		return window.electronAPI.onWindowState((state) => (desktopWindowMaximized = state.maximized));
	});

	function windowControl(action: 'minimize' | 'maximize' | 'close') {
		window.electronAPI?.windowControl(action);
	}

	onMount(() =>
		startCategorySync(() => {
			addToast({ data: { text: $_('categories.syncTooLarge'), icon: 'error' } });
		})
	);

	onMount(async () => {
		if (Capacitor.getPlatform() === 'android') {
			pictureInPictureListener = await AndroidPictureInPicture.addListener(
				'pictureInPictureModeChanged',
				({ isInPictureInPictureMode }) => {
					isAndroidPictureInPicture = isInPictureInPictureMode;
				}
			);
		}
	});

	onMount(() => {
		const mediaQuery = window.matchMedia('(max-width: 600px)');
		const updateSmallScreen = (event?: MediaQueryListEvent) => {
			isSmallScreen = event ? event.matches : mediaQuery.matches;
		};
		updateSmallScreen();
		mediaQuery.addEventListener('change', updateSmallScreen);
		return () => mediaQuery.removeEventListener('change', updateSmallScreen);
	});

	onDestroy(async () => {
		await pictureInPictureListener?.remove();
	});

	invidiousAuthStore.subscribe(() => {
		invalidatePersonalPlaylists();
		pages = getPages();
	});
	rawMasterKeyStore.subscribe(() => {
		invalidatePersonalPlaylists();
		pages = getPages();
	});
	backendInUseStore.subscribe(() => {
		invalidatePersonalPlaylists();
		pages = getPages();
	});

	$effect(() => {
		playerIsPip = !page.url.pathname.includes('/watch');
		if (playerIsPip) {
			playerIsInWindowFullscreen.set(false);
		}
		requestAnimationFrame(() => resetScroll());
	});

	$effect(() => {
		if (!isSmallScreen) mobileSearchShow = false;
	});

	// Other pages keep whatever was last typed.
	afterNavigate(({ to }) => {
		const query = to?.params?.searchQuery;
		if (query) searchQueryStore.set(query);
	});

	async function login() {
		if (isOwnBackend()?.internalAuth) {
			goto(resolve('/(app)/login/internal'));
			return;
		}

		goto(resolve('/(app)/login/invidious'));
	}

	async function loadNotifications() {
		const checkedAuth = $invidiousAuthStore;
		const checkedInstance = $invidiousInstanceStore;
		if (!checkedAuth || !checkedInstance || isYTBackend()) return;

		const stillCurrent = () =>
			checkedAuth === $invidiousAuthStore &&
			checkedInstance === $invidiousInstanceStore &&
			!isYTBackend();

		try {
			// Notifications belong to the Invidious account, wherever the feed comes from.
			const feed = await getFeedInvidious(100, 1);
			if (stillCurrent()) notifications = feed.notifications;
		} catch (error) {
			if (!stillCurrent()) return;
			console.error('Failed to load invidious feed', error);
			if (
				error instanceof HTTPError &&
				isRejectedInvidiousSession(error.response.status, error.apiError)
			) {
				// Keep the synchronized cloud copy; it may still be used by other devices.
				invidiousAuthStore.set(null);
				addToast({ data: { text: $_('invidiousSessionExpired'), icon: 'error' } });
			} else {
				addToast({
					data: {
						text: $_('invidiousCheckFailed'),
						icon: 'error',
						action: {
							text: $_('player.retry'),
							action: () => {
								void loadNotifications();
							}
						}
					}
				});
			}
		}
	}

	function resetScroll() {
		const main = document.querySelector('main.root');
		if (main) main.scrollTop = 0;
		document.documentElement.scrollTop = 0;
		document.body.scrollTop = 0;
	}

	onMount(async () => {
		if ($invidiousAuthStore && !isYTBackend()) {
			void loadNotifications();
		}

		if (isMaterialiousAccountActive()) {
			backendFetch('/api/user/isLoggedIn', { method: 'GET' })
				.then((resp) => {
					if (!resp.ok) materialiousLogout();
				})
				.catch(materialiousLogout);
		}

		resetScroll();
	});

	let playerPlaceholderArea: HTMLDivElement | undefined = $state();
	let playerActiveArea: HTMLDivElement | undefined = $state();

	$effect(() => {
		const el = playerPlaceholderArea ?? playerActiveArea;
		if (!el) return;

		// In native fullscreen the player container leaves the normal flow,
		// collapsing this wrapper. Use the fullscreen element's height instead
		// so dependants like double-tap zones keep their correct sizing.
		const updateHeight = () => {
			const height = document.fullscreenElement
				? document.fullscreenElement.getBoundingClientRect().height
				: el.getBoundingClientRect().height;

			document.documentElement.style.setProperty('--video-player-height', `${height + 10}px`);
		};

		const observer = new ResizeObserver(updateHeight);
		observer.observe(el);
		updateHeight();

		document.addEventListener('fullscreenchange', updateHeight);

		return () => {
			observer.disconnect();
			document.removeEventListener('fullscreenchange', updateHeight);
		};
	});

	let fullscreenExited = false;

	document.addEventListener('fullscreenchange', () => {
		if (!document.fullscreenElement) {
			fullscreenExited = true;
			setTimeout(() => {
				fullscreenExited = false;
			}, 500);
		}
	});

	const unbindKeys = [
		// Search bars take this over while mounted; small screens only show one on demand.
		bindAction('search', () => {
			if (isAndroidTv() || !isSmallScreen) return;
			mobileSearchShow = true;
			return false;
		}),
		bindAction('closePlayer', () => {
			if (fullscreenExited) return false;

			if ($playerIsInWindowFullscreen) {
				playerIsInWindowFullscreen.set(false);
				return false;
			}

			if (document.fullscreenElement) {
				document.exitFullscreen();
				return false;
			}

			if (page.url.pathname.includes('/watch')) {
				window.history.back();
				return false;
			}
		}),
		bindAction('pageBack', () => {
			window.history.back();
			return false;
		}),
		bindAction('pageForward', () => {
			window.history.forward();
			return false;
		}),
		...(['tab1', 'tab2', 'tab3', 'tab4'] as const).map((action, index) =>
			bindAction(action, () => {
				const tab = getPages()[index];
				if (!tab) return;
				goto(resolvePath(tab.href));
				return false;
			})
		)
	];

	onDestroy(() => unbindKeys.forEach((unbind) => unbind()));

	function handleLeftNavKeyDown(event: KeyboardEvent) {
		if (!isAndroidTv()) return;
		const keyCode = keyCodeMap[event.key];
		if (!keyCode) return;
		const target = event.target as HTMLElement;
		if (!leftNavElement?.contains(target)) return;

		if (keyCode === 38 || keyCode === 40) {
			const next = getNextFocus(target, keyCode, leftNavElement);
			if (next) {
				event.preventDefault();
				next.focus();
			}
			return;
		}

		if (keyCode === 39) {
			event.preventDefault();
			const settingsTab = document.querySelector('.tv-settings .categories [aria-selected="true"]');
			if (settingsTab instanceof HTMLElement) {
				settingsTab.focus();
				return;
			}
			const main = document.getElementById('main-content');
			if (!main) return;
			// Back to where the user was in the page, else the nearest thing to the right.
			const next =
				(lastMainFocus && main.contains(lastMainFocus) ? lastMainFocus : undefined) ??
				(getNextFocus(target, keyCode, main) as HTMLElement | undefined) ??
				main.querySelector<HTMLElement>('[tabindex], a, input, button');
			next?.focus({ preventScroll: true });
			next?.scrollIntoView({ block: 'center', inline: 'nearest' });
		}
	}

	// TV: an arrow press with nothing focused lands on the first visible card, not nowhere.
	function recoverLostFocus(event: KeyboardEvent) {
		if (!isAndroidTv() || event.defaultPrevented || !keyCodeMap[event.key]) return;
		const active = document.activeElement;
		if (active && active !== document.body && active.id !== 'main-content') return;

		const main = document.getElementById('main-content');
		const cards = Array.from(main?.querySelectorAll<HTMLElement>('article.item-select') ?? []);
		const target =
			cards.find((card) => card.getBoundingClientRect().bottom > 0) ??
			main?.querySelector<HTMLElement>('a, button, input, [tabindex="0"]') ??
			leftNavElement?.querySelector<HTMLElement>('a.active, a');
		if (!target) return;

		event.preventDefault();
		target.focus({ preventScroll: true });
		target.scrollIntoView({ block: 'nearest' });
	}
</script>

<svelte:window onkeydown={recoverLostFocus} />

<div class="app-layout" class:custom-title-bar={customTitleBarVisible}>
	<nav
		id="left-nav"
		class="left m l surface-container"
		class:tv-nav={isAndroidTv()}
		class:hide-element={$playerTheatreModeIsActive ||
			$playerIsInWindowFullscreen ||
			isAndroidPictureInPicture}
		bind:this={leftNavElement}
		onkeydown={handleLeftNavKeyDown}
	>
		{#if !isAndroidTv()}
			<header class="small-padding no-margin">
				<a href={resolvePath(defaultPage)} tabindex="-1" data-sveltekit-preload-data="false">
					<Logo />
				</a>
			</header>
		{/if}
		{#if isAndroidTv()}
			<a
				href={resolve('/(app)/search')}
				class:active={page.url.pathname === resolve('/(app)/search')}
			>
				<i>search</i>
				<div>{$_('searchPlaceholder')}</div>
			</a>
		{/if}
		{#each pages as navPage (navPage)}
			<a
				href={resolvePath(navPage.href)}
				class:active={page.url.pathname === resolvePath(navPage.href)}
				><i>{navPage.icon}</i>
				<div>{navPage.name}</div>
			</a>
		{/each}
		{#if isAndroidTv()}
			<div class="divider"></div>
			<a
				href={resolve('/(app)/settings')}
				class:active={page.url.pathname === resolve('/(app)/settings')}
			>
				<i>settings</i>
				<div>{$_('layout.settings')}</div>
			</a>
			{#if showLogin}
				{#if !accountLoggedIn}
					<a
						onclick={login}
						href="#login"
						class:active={page.url.pathname === resolve('/(app)/login/internal') ||
							page.url.pathname === resolve('/(app)/login/invidious')}
					>
						<i>login</i>
						<div>{$_('layout.login')}</div>
					</a>
				{/if}
			{/if}
		{/if}
		{#if Capacitor.getPlatform() === 'android' && !isAndroidTv() && showLogin && !accountLoggedIn}
			<a
				href={$ownBackendStore?.internalAuth ? resolve('/(app)/login/internal') : '#login'}
				class:active={page.url.pathname === resolve('/(app)/login/internal') ||
					page.url.pathname === resolve('/(app)/login/invidious')}
				onclick={(event) => {
					event.preventDefault();
					void login();
				}}
			>
				<i>login</i>
				<div>{$_('layout.login')}</div>
			</a>
		{/if}
	</nav>
	{#if !isAndroidTv() && !$playerIsInWindowFullscreen && !isAndroidPictureInPicture && page.url.pathname !== resolve('/(app)/setup')}
		<div class="donate-banner-area">
			<DonateBanner />
		</div>
	{/if}
	{#if !isAndroidTv()}
		{#if customTitleBarVisible}
			<div
				class="window-title-bar"
				role="presentation"
				class:hide-element={$playerIsInWindowFullscreen}
			>
				<div class="window-controls">
					<button
						class="circle small transparent"
						aria-label={$_('layout.minimizeWindow')}
						title={$_('layout.minimizeWindow')}
						onclick={() => windowControl('minimize')}
					>
						<i>remove</i>
					</button>
					<button
						class="circle small transparent"
						aria-label={desktopWindowMaximized
							? $_('layout.restoreWindow')
							: $_('layout.maximizeWindow')}
						title={desktopWindowMaximized
							? $_('layout.restoreWindow')
							: $_('layout.maximizeWindow')}
						onclick={() => windowControl('maximize')}
					>
						<i>{desktopWindowMaximized ? 'filter_none' : 'crop_square'}</i>
					</button>
					<button
						class="circle small transparent window-close"
						aria-label={$_('layout.closeWindow')}
						title={$_('layout.closeWindow')}
						onclick={() => windowControl('close')}
					>
						<i>close</i>
					</button>
				</div>
			</div>
		{/if}
		<nav
			class="top"
			id="top-content"
			class:tv-nav={isAndroidTv()}
			class:electron-drag={customTitleBarVisible}
			class:hide-element={$playerIsInWindowFullscreen || isAndroidPictureInPicture}
		>
			{#if $playerTheatreModeIsActive}
				<header role="presentation" style="cursor: pointer;" tabindex="-1" class="small-padding">
					<a href={resolvePath(defaultPage)}>
						<Logo />
					</a>
				</header>
			{/if}

			{#if Capacitor.getPlatform() === 'electron' || ($interfaceMobileBackButtonStore && isMobile() && !mobileSearchShow)}
				<nav class="no-space connected">
					<button
						onclick={() => window.history.back()}
						class="surface-container-highest left-round"
					>
						<i>arrow_back</i>
					</button>
					<button
						onclick={() => window.history.forward()}
						class="surface-container-highest right-round"
					>
						<i>arrow_forward</i>
					</button>
				</nav>
			{/if}

			{#if !mobileSearchShow}
				<button
					onclick={() => (mobileSearchShow = !mobileSearchShow)}
					class="transparent s circle large"
				>
					<i>search</i>
				</button>
			{/if}

			<div class="max m l"></div>

			{#if !$hideSearchStore && !isSmallScreen}
				<div class="m l">
					<Search />
				</div>
			{/if}
			{#if !mobileSearchShow}
				<div class="max"></div>
			{/if}

			{#if mobileSearchShow && isSmallScreen}
				<div class="mobile-search-container s">
					<div style="width: 100%;">
						<Search autoFocus onCancel={() => (mobileSearchShow = false)} />
					</div>
				</div>
			{:else}
				<button
					class="circle large transparent"
					onclick={() => {
						if (!showVideoQueue) showVideoQueue = true;
						else ui('#dialog-video-queue');
					}}
					aria-label={$_('queue.header')}
				>
					<i>queue_music</i>
					<div class="badge secondary">{$videoQueueStore.length}</div>
					<div class="tooltip bottom">{$_('queue.header')}</div>
				</button>
				<!-- Watch parties run on the own backend -->
				{#if watchPartySupported}
					<button
						onclick={() => {
							if (!showWatchParty) showWatchParty = true;
							else ui('#dialog-watch-party');
						}}
						class="circle large transparent"
						class:active={showWatchParty}
					>
						<i>groups</i>
						<div class="tooltip bottom">{$_('watchParty.start')}</div>
					</button>
				{/if}
				{#if $invidiousAuthStore && !isYTBackend()}
					<button
						class="circle large transparent"
						onclick={() => {
							ui('#dialog-notifications');
							notificationsMarkAsRead();
						}}
						><i>notifications</i>
						<div class="badge secondary">
							{#if newNotifications.length > 99}
								99+
							{:else}
								{newNotifications.length}
							{/if}
						</div>
						<div class="tooltip bottom">{$_('layout.notifications')}</div>
					</button>
				{/if}
				{#if !isOwnBackend()?.requireAuth || $rawMasterKeyStore}
					<button class="circle large transparent" onclick={() => ui('#dialog-settings')}>
						<i>settings</i>
						<div class="tooltip bottom">{$_('layout.settings')}</div>
					</button>
				{/if}
				{#if showLogin && Capacitor.getPlatform() !== 'android'}
					{#if !accountLoggedIn}
						<button onclick={login} class="circle large transparent">
							<i>login</i>
							<div class="tooltip bottom">{$_('layout.login')}</div>
						</button>
					{/if}
				{/if}
			{/if}
		</nav>
	{/if}

	<nav
		class="bottom s"
		class:hide-element={$playerIsInWindowFullscreen || isAndroidPictureInPicture}
	>
		{#each pages as navPage (navPage)}
			<a
				class="round"
				href={resolvePath(navPage.href)}
				class:active={page.url.pathname === resolvePath(navPage.href)}
				data-sveltekit-preload-data="false"
				><i>{navPage.icon}</i>
				<span style="font-size: .8em;">{navPage.name}</span>
			</a>
		{/each}
		{#if Capacitor.getPlatform() === 'android' && !isAndroidTv() && showLogin && !accountLoggedIn}
			<a
				class="round"
				href={$ownBackendStore?.internalAuth ? resolve('/(app)/login/internal') : '#login'}
				class:active={page.url.pathname === resolve('/(app)/login/internal')}
				onclick={(event) => {
					event.preventDefault();
					void login();
				}}
			>
				<i>login</i>
				<span style="font-size: .8em;">{$_('layout.login')}</span>
			</a>
		{/if}
	</nav>

	{#if !isAndroidTv()}
		<Settings />
	{/if}

	<dialog class="right surface-container" id="dialog-notifications">
		<header class="row">
			<h4 class="max">{$_('layout.notifications')}</h4>
			{#if newNotifications.length > 0}
				<button class="surface-container-highest" onclick={clearNotifications}>
					<i>done_all</i>
					<span>{$_('layout.clearNotifications')}</span>
				</button>
			{/if}
			<button class="circle transparent" data-ui="#dialog-notifications" aria-label={$_('cancel')}
				><i>close</i></button
			>
		</header>
		{#if newNotifications.length === 0}
			<EmptyState
				icon="notifications"
				title={$_('layout.noNewNotifications')}
				description={$_('layout.noNewNotificationsDescription')}
			/>
		{:else}
			<div class="notifications-list">
				{#each newNotifications as notification (notification)}
					<article class="no-padding border notification-thumbnail">
						<Thumbnail video={notification} sideways={true}></Thumbnail>
					</article>
				{/each}
			</div>
		{/if}
	</dialog>

	<main
		id="main-content"
		tabindex={isAndroidTv() ? -1 : 0}
		onfocusin={(event) => (lastMainFocus = event.target as HTMLElement)}
		class="responsive max root"
		class:full-window-main={$playerIsInWindowFullscreen}
	>
		{#if $playerLoadingStore && !$playerState}
			<div class="grid">
				<div
					class:pip={playerIsPip}
					class:s12={!playerIsPip}
					class:m12={!playerIsPip}
					class:l12={($playerTheatreModeIsActive || $playerIsInWindowFullscreen) && !playerIsPip}
					class:l9={!$playerTheatreModeIsActive && !$playerIsInWindowFullscreen && !playerIsPip}
				>
					<div class="pip-info">
						<div class="player" bind:this={playerPlaceholderArea}>
							<div class="player-placeholder">
								<progress class="circle large indeterminate"></progress>
							</div>
						</div>
					</div>
				</div>
			</div>
		{/if}
		{#if $playerState?.data}
			{@const activePlayer = $playerState}
			<div class="grid">
				<div
					class:pip={playerIsPip}
					class:s12={!playerIsPip}
					class:m12={!playerIsPip}
					class:l12={($playerTheatreModeIsActive || $playerIsInWindowFullscreen) && !playerIsPip}
					class:l9={!$playerTheatreModeIsActive && !$playerIsInWindowFullscreen && !playerIsPip}
				>
					<div class="pip-info">
						<div class="player" bind:this={playerActiveArea}>
							{#key activePlayer.data.video.videoId}
								<Player data={activePlayer.data} {playerIsPip} />
							{/key}
							{#if playerIsPip}
								<a
									class="pip-video-link"
									href={resolveWatchPath(
										activePlayer.data.video.videoId,
										activePlayer.data.playlistId ?? undefined
									)}
									aria-label={activePlayer.data.video.title}
									onclick={() => feedLastItemId.set(activePlayer.data.video.videoId)}
								></a>
							{/if}
						</div>
						{#if playerIsPip}
							<div class="pip-details">
								<PlayerPip {activePlayer} />
							</div>
						{/if}
					</div>
				</div>
			</div>
		{/if}

		{#await navigating.complete}
			<RouteSkeleton routeId={navigating.to?.route.id} showPlayer={!$playerState || playerIsPip} />
			<!-- eslint-disable-next-line  @typescript-eslint/no-unused-vars -->
		{:then _}
			{@render children?.()}
		{/await}

		<Toast />
	</main>

	{#if showWatchParty && watchPartySupported}
		<WatchParty onLeave={() => (showWatchParty = false)} />
	{/if}

	{#if showVideoQueue}
		<VideoQueue />
	{/if}
</div>

<style>
	.hide-element {
		display: none !important;
	}

	.electron-drag {
		-webkit-app-region: drag;
	}

	.electron-drag :global(a),
	.electron-drag :global(button),
	.electron-drag :global(input),
	.electron-drag :global(.field),
	.electron-drag :global(.chip) {
		-webkit-app-region: no-drag;
	}

	/*
	 * Drag regions are hit-tested by the OS, ignoring z-index, so they swallow
	 * clicks on overlays rendered above the nav. Disable dragging while a
	 * dialog/overlay/menu is open so clicking the backdrop can close it.
	 */
	:global(body:has(dialog[open], .overlay.active, menu.active, .search-panel)) .electron-drag {
		-webkit-app-region: no-drag;
	}

	/* Extra row below the top nav for the seasonal donate banner (empty rows collapse). */
	.app-layout:has(> main) {
		grid-template-rows: auto auto auto minmax(0, 1fr) auto auto;
		grid-template-areas:
			'left top right'
			'left banner right'
			'left header right'
			'left main right'
			'left footer right'
			'left bottom right';
	}

	.donate-banner-area {
		grid-area: banner;
	}

	/* Slim window bar across the full width; the side nav starts below it. */
	.custom-title-bar:has(> main) {
		grid-template-rows: auto auto auto auto minmax(0, 1fr) auto auto;
		grid-template-areas:
			'titlebar titlebar titlebar'
			'left top right'
			'left banner right'
			'left header right'
			'left main right'
			'left footer right'
			'left bottom right';
	}

	.custom-title-bar:has(> main) nav.left {
		block-size: auto;
	}

	.window-title-bar {
		grid-area: titlebar;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		block-size: 2rem;
		padding-inline: 0.25rem;
		background-color: var(--surface);
		-webkit-app-region: drag;
	}

	.window-controls {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		-webkit-app-region: no-drag;
	}

	.window-controls button {
		margin: 0;
	}

	.window-controls i {
		font-size: 1.125rem;
	}

	.window-controls button.window-close:hover {
		background-color: var(--error);
		color: var(--on-error);
	}

	.tv-nav {
		min-inline-size: 0.5rem;
		padding: 0.5rem 1.5rem;
	}

	.pip {
		position: fixed;
		bottom: 10px;
		right: 30px;
		width: 400px;
		z-index: 99999;
		padding: 1em;
		border: 0.0625rem solid var(--outline-variant);
		background-color: var(--surface-container-low);
		color: var(--on-surface);
		border-radius: 0.75rem;
	}

	.player {
		display: flex;
		justify-content: center;
		position: relative;
	}

	.pip-video-link {
		position: absolute;
		inset: 0;
		z-index: 1;
	}

	#dialog-notifications {
		width: min(32rem, calc(100vw - 2rem));
		max-width: 100%;
		padding: 1rem;
	}

	#dialog-notifications header {
		align-items: center;
		margin-bottom: 1rem;
	}

	#dialog-notifications h4 {
		margin: 0 0 0.75rem;
	}

	.notifications-list {
		display: grid;
		gap: 0.75rem;
	}

	.notification-thumbnail {
		width: 100%;
		min-width: 0;
		margin: 0;
		background: var(--surface-container-highest);
	}

	@media only screen and (max-width: 993px) {
		.full-window-main {
			padding: 0;
			max-width: 100%;
		}

		.pip {
			width: 100%;
			bottom: 100px;
			right: 0px;
			padding: 0.5rem;
		}

		.pip > .pip-info > .player {
			flex: 0 0 40%;
			max-width: 150px;
			align-self: center;
		}

		.pip > .pip-info {
			display: flex;
			align-items: flex-start;
			gap: 0.5rem;
		}

		.pip-details {
			flex: 1;
			min-width: 0;
		}
	}

	.mobile-search-container {
		flex: 1;
		min-width: 0;
	}

	.player-placeholder {
		aspect-ratio: 16 / 9;
		max-height: 80vh;
		max-width: calc(80vh * 16 / 9);
		width: 100%;
		background-color: black;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--border-radius);
	}
</style>
