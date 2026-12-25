import { _ } from '#lib/i18n/index';
import { get } from 'svelte/store';
import { findDefaultPage } from './defaultPage';
import { interfaceDefaultPage } from './store';

export type Pages = { icon: string; href: string; name: string }[];

// Must be a func do to how i18n is loaded
export function getPages(): Pages {
	return [
		{
			icon: 'home',
			href: '/',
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
}

export function getDefaultPage(): string {
	return findDefaultPage(
		get(interfaceDefaultPage),
		getPages().map((page) => page.href)
	);
}
