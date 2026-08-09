import { palette } from '@/design/tokens';

export type ForefeltColors = {
  canvas: string;
  elevated: string;
  surface: string;
  surfaceStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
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
    elevated: '#0B0B0B',
    surface: palette.charcoal,
    surfaceStrong: palette.graphite,
    text: palette.paper,
    textSecondary: '#AAA7A0',
    textTertiary: '#74726D',
    hairline: 'rgba(255, 255, 255, 0.09)',
    border: 'rgba(255, 255, 255, 0.14)',
    inverse: palette.paper,
    inverseText: palette.ink,
    scrim: 'rgba(0, 0, 0, 0.72)',
    danger: '#E9B9B1',
  },
};

export const lightTheme: ForefeltTheme = {
  isDark: false,
  colors: {
    canvas: '#F3F1EC',
    elevated: '#F9F8F4',
    surface: '#ECE9E2',
    surfaceStrong: '#E2DED5',
    text: palette.ink,
    textSecondary: '#5F5D58',
    textTertiary: '#8A8780',
    hairline: 'rgba(5, 5, 5, 0.09)',
    border: 'rgba(5, 5, 5, 0.14)',
    inverse: palette.ink,
    inverseText: palette.paper,
    scrim: 'rgba(5, 5, 5, 0.5)',
    danger: '#7E241F',
  },
};
