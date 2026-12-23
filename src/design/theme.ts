import { palette } from '@/design/tokens';

export type ForefeltColors = {
  canvas: string;
  elevated: string;
  surface: string;
  surfaceStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  accentSoft: string;
  hairline: string;
  border: string;
  inverse: string;
  inverseText: string;
  scrim: string;
  danger: string;
};

export type ForefeltTheme = {
  isDark: boolean;
  colors: ForefeltColors;
};

export type AppearancePreference = 'system' | 'light' | 'dark';

export const darkTheme: ForefeltTheme = {
  isDark: true,
  colors: {
    canvas: palette.ink,
    elevated: palette.elevated,
    surface: palette.charcoal,
    surfaceStrong: palette.graphite,
    text: palette.paper,
    textSecondary: palette.mist,
    textTertiary: palette.ash,
    accent: palette.champagne,
    accentSoft: 'rgba(208, 185, 154, 0.16)',
    hairline: 'rgba(255, 255, 255, 0.08)',
    border: 'rgba(255, 255, 255, 0.11)',
    inverse: palette.paper,
    inverseText: palette.ink,
    scrim: 'rgba(0, 0, 0, 0.74)',
    danger: '#E38B82',
  },
};

export const lightTheme: ForefeltTheme = {
  isDark: false,
  colors: {
    canvas: '#F5F3EE',
    elevated: '#FAF9F6',
    surface: '#ECE9E2',
    surfaceStrong: '#E2DED5',
    text: palette.ink,
    textSecondary: '#62605A',
    textTertiary: '#8D8A83',
    accent: '#9A805D',
    accentSoft: 'rgba(154, 128, 93, 0.14)',
    hairline: 'rgba(8, 8, 8, 0.08)',
    border: 'rgba(8, 8, 8, 0.12)',
    inverse: palette.ink,
    inverseText: palette.paper,
    scrim: 'rgba(8, 8, 8, 0.52)',
    danger: '#9A2E27',
  },
};
