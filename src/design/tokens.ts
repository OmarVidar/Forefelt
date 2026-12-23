import { Platform } from 'react-native';

export const fonts = {
  regular: 'InterTight_400Regular',
  medium: 'InterTight_500Medium',
  semibold: 'InterTight_600SemiBold',
  bold: 'InterTight_700Bold',
} as const;

export const palette = {
  black: '#000000',
  ink: '#080808',
  charcoal: '#111111',
  elevated: '#141414',
  graphite: '#1B1B1A',
  ash: '#6E6C67',
  mist: '#A09E98',
  bone: '#E6E2D8',
  paper: '#F3F1EB',
  champagne: '#D0B99A',
  white: '#FFFFFF',
} as const;

export const space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  '2xl': 32,
  '3xl': 40,
  '4xl': 48,
  '5xl': 64,
  '6xl': 80,
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const type = {
  eyebrow: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.4,
  },
  micro: {
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0,
  },
  caption: {
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: -0.05,
  },
  body: {
    fontFamily: fonts.regular,
    fontSize: 15.5,
    lineHeight: 22,
    letterSpacing: -0.1,
  },
  bodyStrong: {
    fontFamily: fonts.semibold,
    fontSize: 15.5,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  question: {
    fontFamily: fonts.semibold,
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: -0.35,
  },
  screenTitle: {
    fontFamily: fonts.bold,
    fontSize: 25,
    lineHeight: 30,
    letterSpacing: -0.6,
  },
  wordmark: {
    fontFamily: fonts.bold,
    fontSize: 25,
    lineHeight: 30,
    letterSpacing: -0.9,
  },
  title: {
    fontFamily: fonts.semibold,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.75,
  },
  display: {
    fontFamily: fonts.semibold,
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -1.35,
  },
  metric: {
    fontFamily: fonts.semibold,
    fontSize: 52,
    lineHeight: 56,
    letterSpacing: -2.0,
  },
} as const;

export const motion = {
  duration: {
    response: 110,
    fast: 170,
    standard: 280,
    deliberate: 480,
    ceremonial: 860,
  },
  spring: {
    soft: {
      damping: 20,
      stiffness: 175,
      mass: 0.9,
    },
    confident: {
      damping: 22,
      stiffness: 265,
      mass: 0.78,
    },
    press: {
      damping: 18,
      stiffness: 420,
      mass: 0.55,
    },
  },
  distance: {
    content: 12,
    forward: 20,
    modal: 26,
  },
} as const;

export const layout = {
  gutter: 18,
  compactGutter: 16,
  maxContentWidth: 620,
  minimumTouchTarget: 44,
  androidFloatingTabBarHeight: 68,
  tabBarHeight: Platform.select({ ios: 84, android: 78, default: 74 }),
} as const;

export const opacity = {
  disabled: 0.38,
  pressed: 0.72,
  secondary: 0.68,
  hairline: 0.12,
} as const;
