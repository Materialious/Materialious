import { _ } from '#lib/i18n/index';
import { get } from 'svelte/store';
import { isYTBackend } from './backend';
import { findDefaultPage } from './defaultPage';
import { interfaceDefaultPage } from './store';

export type Pages = { icon: string; href: string; name: string }[];

// Must be a func do to how i18n is loaded
export function getPages(): Pages {
	const pages: Pages = [
		{
			icon: 'home',
			href: !isYTBackend() ? '/' : '/subscriptions',
			name: get(_)('pages.home')
		},
		{
			icon: 'subscriptions',
			href: '/subscriptions',
			name: get(_)('pages.subscriptions')
		},
		{
			icon: 'video_library',
			href: '/playlists',
			name: get(_)('pages.playlists')
		},
		{
			icon: 'history',
			href: '/history',
			name: get(_)('pages.history')
		}
	];

	// With the YouTube engine, home already is the subscription feed.
	return isYTBackend() ? pages.filter((page) => page.icon !== 'subscriptions') : pages;
}

export function getDefaultPage(): string {
	return findDefaultPage(
		get(interfaceDefaultPage),
		getPages().map((page) => page.href)
	);
}
