import { buildTheme, type Preset } from './shared';

export const solarizedPresets: Preset[] = [
	{
		id: 'solarized-dark',
		family: 'Solarized',
		label: 'Solarized Dark',
		dark: true,
		colors: buildTheme(
			{
				primary: '#268bd2',
				primaryContainer: '#073642',
				secondary: '#859900',
				secondaryContainer: '#073642',
				tertiary: '#6c71c4',
				tertiaryContainer: '#073642',
				error: '#dc322f',
				errorContainer: '#8c1f1d',
				background: '#002b36',
				backgroundAlt: '#04313c',
				backgroundDarker: '#001821',
				surfaceLow: '#073642',
				surfaceHigh: '#08394a',
				onSurface: '#93a1a1',
				onSurfaceVariant: '#839496',
				outline: '#657b83',
				outlineVariant: '#073642'
			},
			true
		)
	},
	{
		id: 'solarized-light',
		family: 'Solarized',
		label: 'Solarized Light',
		dark: false,
		colors: buildTheme(
			{
				primary: '#268bd2',
				primaryContainer: '#eee8d5',
				secondary: '#859900',
				secondaryContainer: '#eee8d5',
				tertiary: '#6c71c4',
				tertiaryContainer: '#eee8d5',
				error: '#dc322f',
				errorContainer: '#f2d4d3',
				background: '#fdf6e3',
				backgroundAlt: '#f9f2df',
				backgroundDarker: '#f6f0dd',
				surfaceLow: '#f4eedb',
				surfaceHigh: '#f2ecda',
				onSurface: '#586e75',
				onSurfaceVariant: '#657b83',
				outline: '#657b83',
				outlineVariant: '#eee8d5'
			},
			false
		)
	}
];
