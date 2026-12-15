import { buildTheme, type Preset } from './shared';

export const everforestPresets: Preset[] = [
	{
		id: 'everforest-dark',
		family: 'Everforest',
		label: 'Everforest Dark',
		dark: true,
		colors: buildTheme(
			{
				primary: '#a7c080',
				primaryContainer: '#374145',
				secondary: '#7fbbb3',
				secondaryContainer: '#374145',
				tertiary: '#d699b6',
				tertiaryContainer: '#374145',
				error: '#e67e80',
				errorContainer: '#4c3743',
				background: '#272e33',
				backgroundAlt: '#272e33',
				backgroundDarker: '#1e2326',
				surfaceLow: '#2e383c',
				surfaceHigh: '#374145',
				onSurface: '#d3c6aa',
				onSurfaceVariant: '#9da9a0',
				outline: '#859289',
				outlineVariant: '#414b50'
			},
			true
		)
	},
	{
		id: 'everforest-light',
		family: 'Everforest',
		label: 'Everforest Light',
		dark: false,
		colors: buildTheme(
			{
				primary: '#8da101',
				primaryContainer: '#f0f1d2',
				secondary: '#35a77c',
				secondaryContainer: '#e9f0e9',
				tertiary: '#df69ba',
				tertiaryContainer: '#fbe3da',
				error: '#f85552',
				errorContainer: '#ffe5e3',
				background: '#fffbef',
				backgroundAlt: '#f8f5e4',
				backgroundDarker: '#f2efdf',
				surfaceLow: '#f0eddc',
				surfaceHigh: '#edeada',
				onSurface: '#5c6a72',
				onSurfaceVariant: '#708089',
				outline: '#829181',
				outlineVariant: '#e8e5d5'
			},
			false
		)
	}
];
