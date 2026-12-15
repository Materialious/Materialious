import { buildTheme, type Preset } from './shared';

export const nordPresets: Preset[] = [
	{
		id: 'nord',
		family: 'Nord',
		label: 'Nord',
		dark: true,
		colors: buildTheme(
			{
				primary: '#88c0d0',
				primaryContainer: '#81a1c1',
				secondary: '#81a1c1',
				secondaryContainer: '#8fbcbb',
				tertiary: '#b48ead',
				tertiaryContainer: '#d08770',
				error: '#bf616a',
				errorContainer: '#5b3e48',
				background: '#2e3440',
				backgroundAlt: '#343b48',
				backgroundDarker: '#272c36',
				surfaceLow: '#3b4252',
				surfaceMid: '#434c5e',
				surfaceHigh: '#4c566a',
				onSurface: '#eceff4',
				onSurfaceVariant: '#d8dee9',
				outline: '#7b88a1',
				outlineVariant: '#434c5e'
			},
			true
		)
	},
	{
		id: 'nord-light',
		family: 'Nord',
		label: 'Nord Light',
		dark: false,
		colors: buildTheme(
			{
				primary: '#5e81ac',
				primaryContainer: '#88c0d0',
				secondary: '#81a1c1',
				secondaryContainer: '#8fbcbb',
				tertiary: '#b48ead',
				tertiaryContainer: '#d08770',
				error: '#bf616a',
				errorContainer: '#d98b93',
				background: '#eceff4',
				backgroundAlt: '#e5e9f0',
				backgroundDarker: '#d8dee9',
				surfaceLow: '#d0d7e3',
				surfaceHigh: '#c8d0dd',
				onSurface: '#2e3440',
				onSurfaceVariant: '#4c566a',
				outline: '#7b88a1',
				outlineVariant: '#d8dee9'
			},
			false
		)
	}
];
