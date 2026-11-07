import { Platform } from 'react-native';

export const palette = {
  black: '#000000',
  ink: '#050505',
  charcoal: '#101010',
  graphite: '#1A1A19',
  ash: '#6F6D68',
  mist: '#AAA7A0',
  bone: '#E8E5DE',
  paper: '#F5F3EE',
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
  md: 16,
  lg: 22,
  xl: 30,
  pill: 999,
} as const;

export const type = {
  eyebrow: {
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.6,
    fontWeight: '600' as const,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0.1,
    fontWeight: '500' as const,
  },
  body: {
    fontSize: 17,
    lineHeight: 25,
    letterSpacing: -0.15,
    fontWeight: '400' as const,
  },
  bodyStrong: {
    fontSize: 17,
    lineHeight: 23,
    letterSpacing: -0.2,
    fontWeight: '600' as const,
  },
  title: {
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -1.1,
    fontWeight: '600' as const,
  },
  display: {
    fontSize: 52,
    lineHeight: 55,
    letterSpacing: -2.2,
    fontWeight: '600' as const,
  },
  metric: {
    fontSize: 64,
    lineHeight: 66,
    letterSpacing: -3,
    fontWeight: '500' as const,
  },
} as const;

export const motion = {
  duration: {
    response: 110,
    fast: 170,
    standard: 300,
    deliberate: 520,
    ceremonial: 900,
  },
  spring: {
    soft: {
      damping: 20,
      stiffness: 170,
      mass: 0.9,
    },
    confident: {
      damping: 22,
      stiffness: 260,
      mass: 0.78,
    },
    press: {
      damping: 18,
      stiffness: 420,
      mass: 0.55,
    },
  },
  distance: {
    content: 14,
    forward: 22,
    modal: 28,
  },
} as const;

export const layout = {
  gutter: 24,
  compactGutter: 20,
  maxContentWidth: 620,
  minimumTouchTarget: 48,
  androidFloatingTabBarHeight: 72,
  // Android's floating tab bar is always absolute so keyboard visibility never
  // changes the scene's measured height. This clearance includes the bar and
  // the largest common system-navigation inset.
  tabBarHeight: Platform.select({ ios: 84, android: 120, default: 76 }),
} as const;

export const opacity = {
  disabled: 0.38,
  pressed: 0.72,
  secondary: 0.68,
  hairline: 0.12,
} as const;
