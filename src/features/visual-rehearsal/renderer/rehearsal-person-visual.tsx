import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/design/tokens';
import type {
  EnvironmentConfig,
  GenderPresentation,
  RehearsalMode,
} from '@/features/visual-rehearsal/types';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

type RehearsalPersonVisualProps = {
  mode: RehearsalMode;
  presentation: GenderPresentation;
  palette: EnvironmentConfig['palette'];
  seed: number;
  compact?: boolean;
};

const voiceBars = [0.42, 0.76, 1, 0.62, 0.36] as const;

/**
 * A deliberately non-literal Forefelt presence sculpture.
 *
 * It uses only native vector-like geometry, so it stays Retina-sharp without
 * implying that the preview is an exact portrait of the realtime avatar.
 */
export function RehearsalPersonVisual({
  mode,
  presentation,
  palette,
  seed,
  compact = false,
}: RehearsalPersonVisualProps) {
  const reducedMotion = useReducedMotion();
  const breath = useSharedValue(0);
  const phase = seed % 2 === 0 ? 1 : -1;

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(breath);
      breath.set(0);
      return;
    }

    breath.set(withRepeat(
      withSequence(
        withTiming(1, {
          duration: motion.duration.ceremonial * 3.2,
          easing: Easing.inOut(Easing.sin),
        }),
        withTiming(0, {
          duration: motion.duration.ceremonial * 3.2,
          easing: Easing.inOut(Easing.sin),
        }),
      ),
      -1,
      false,
    ));
    return () => cancelAnimation(breath);
  }, [breath, reducedMotion]);

  const figureStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: (compact ? 18 : 0) + (reducedMotion ? 0 : -1.8 * breath.value) },
      { translateX: reducedMotion ? 0 : phase * 0.6 * breath.value },
      { scale: (compact ? 0.76 : 1) + (reducedMotion ? 0 : breath.value * 0.006) },
    ],
  }));

  const haloStyle = useAnimatedStyle(() => ({
    opacity: reducedMotion ? 0.34 : 0.25 + breath.value * 0.16,
    transform: [{ scale: reducedMotion ? 1 : 0.985 + breath.value * 0.025 }],
  }));

  const isFeminine = presentation === 'feminine';
  const isMasculine = presentation === 'masculine';
  const faceColor = mixWithWhite(palette.light, 0.22);
  const faceShadow = mixWithBlack(palette.light, 0.3);
  const garment = mixWithBlack(palette.midground, 0.18);
  const garmentLight = mixWithWhite(palette.midground, 0.13);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[styles.root, compact && styles.rootCompact]}>
      <Animated.View
        style={[
          styles.halo,
          compact && styles.haloCompact,
          { borderColor: alpha(palette.light, 0.32) },
          haloStyle,
        ]}>
        <View style={[styles.haloInner, { borderColor: alpha(palette.light, 0.2) }]} />
      </Animated.View>

      {mode === 'video' ? (
        <>
          <View style={[styles.focusLine, styles.focusLineTop, { backgroundColor: alpha(palette.light, 0.46) }]} />
          <View style={[styles.focusLine, styles.focusLineBottom, { backgroundColor: alpha(palette.light, 0.24) }]} />
        </>
      ) : null}

      <Animated.View style={[styles.figure, figureStyle]}>
        <View
          style={[
            styles.shoulders,
            isMasculine && styles.shouldersMasculine,
            isFeminine && styles.shouldersFeminine,
            { backgroundColor: garment },
          ]}>
          <View style={[styles.garmentLight, { backgroundColor: garmentLight }]} />
          <View style={[styles.collarLeft, { borderColor: alpha(palette.light, 0.38) }]} />
          <View style={[styles.collarRight, { borderColor: alpha(palette.light, 0.38) }]} />
        </View>

        <View style={[styles.neck, { backgroundColor: faceShadow }]} />

        <View
          style={[
            styles.hairBack,
            isFeminine
              ? styles.hairBackFeminine
              : isMasculine
                ? styles.hairBackMasculine
                : styles.hairBackNeutral,
            { backgroundColor: mixWithBlack(palette.shadow, 0.04) },
          ]}
        />

        {isFeminine ? (
          <View style={[styles.hairSide, { backgroundColor: mixWithBlack(palette.shadow, 0.02) }]} />
        ) : null}

        <View
          style={[
            styles.face,
            isMasculine && styles.faceMasculine,
            isFeminine && styles.faceFeminine,
            { backgroundColor: faceColor },
          ]}>
          <View style={[styles.faceShade, { backgroundColor: faceShadow }]} />
          <View style={[styles.faceLight, { backgroundColor: alpha('#FFFFFF', 0.18) }]} />
        </View>

        <View
          style={[
            styles.hairCrown,
            isFeminine
              ? styles.hairCrownFeminine
              : isMasculine
                ? styles.hairCrownMasculine
                : styles.hairCrownNeutral,
            { backgroundColor: mixWithBlack(palette.shadow, 0.02) },
          ]}
        />
      </Animated.View>

      {mode === 'voice' ? (
        <View style={styles.waveform}>
          {voiceBars.map((height, index) => (
            <View
              key={`${height}-${index}`}
              style={[
                styles.voiceBar,
                {
                  backgroundColor: alpha(palette.light, index === 2 ? 0.88 : 0.48),
                  height: 24 * height,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function alpha(hex: string, opacity: number) {
  const normalized = hex.replace('#', '');
  if (normalized.length !== 6) return `rgba(255,255,255,${opacity})`;
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${red},${green},${blue},${opacity})`;
}

function mixWithWhite(hex: string, amount: number) {
  return mix(hex, '#FFFFFF', amount);
}

function mixWithBlack(hex: string, amount: number) {
  return mix(hex, '#000000', amount);
}

function mix(first: string, second: string, amount: number) {
  const parse = (value: string) => {
    const normalized = value.replace('#', '');
    return [
      Number.parseInt(normalized.slice(0, 2), 16),
      Number.parseInt(normalized.slice(2, 4), 16),
      Number.parseInt(normalized.slice(4, 6), 16),
    ] as const;
  };
  const from = parse(first);
  const to = parse(second);
  const channel = (index: 0 | 1 | 2) => Math.round(from[index] + (to[index] - from[index]) * amount);
  return `rgb(${channel(0)},${channel(1)},${channel(2)})`;
}

const styles = StyleSheet.create({
  root: {
    width: 190,
    height: 188,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  rootCompact: {
    width: 138,
    height: 126,
  },
  halo: {
    position: 'absolute',
    top: 4,
    width: 152,
    height: 152,
    borderRadius: 76,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloCompact: {
    top: 1,
    width: 112,
    height: 112,
    borderRadius: 56,
  },
  haloInner: {
    width: '72%',
    height: '72%',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  focusLine: {
    position: 'absolute',
    width: 18,
    height: 1,
    right: 13,
  },
  focusLineTop: { top: 42 },
  focusLineBottom: { top: 49, width: 9, opacity: 0.7 },
  figure: {
    width: 148,
    height: 166,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  shoulders: {
    position: 'absolute',
    bottom: -28,
    width: 148,
    height: 84,
    borderTopLeftRadius: 62,
    borderTopRightRadius: 62,
    overflow: 'hidden',
  },
  shouldersMasculine: { width: 158, borderTopLeftRadius: 48, borderTopRightRadius: 48 },
  shouldersFeminine: { width: 142, borderTopLeftRadius: 70, borderTopRightRadius: 70 },
  garmentLight: {
    position: 'absolute',
    left: 10,
    top: 6,
    width: '44%',
    height: '110%',
    borderTopRightRadius: 48,
    transform: [{ rotate: '8deg' }],
    opacity: 0.72,
  },
  collarLeft: {
    position: 'absolute',
    left: 49,
    top: 4,
    width: 28,
    height: 36,
    borderRightWidth: StyleSheet.hairlineWidth,
    transform: [{ rotate: '-26deg' }],
  },
  collarRight: {
    position: 'absolute',
    right: 49,
    top: 4,
    width: 28,
    height: 36,
    borderLeftWidth: StyleSheet.hairlineWidth,
    transform: [{ rotate: '26deg' }],
  },
  neck: {
    position: 'absolute',
    bottom: 43,
    width: 31,
    height: 37,
    borderBottomLeftRadius: 13,
    borderBottomRightRadius: 13,
  },
  hairBack: {
    position: 'absolute',
    top: 20,
  },
  hairBackFeminine: {
    width: 82,
    height: 104,
    borderTopLeftRadius: 44,
    borderTopRightRadius: 44,
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
  },
  hairBackMasculine: {
    top: 22,
    width: 66,
    height: 48,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  hairBackNeutral: {
    top: 20,
    width: 72,
    height: 66,
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  hairSide: {
    position: 'absolute',
    top: 52,
    right: 30,
    width: 20,
    height: 72,
    borderRadius: 15,
    transform: [{ rotate: '-8deg' }],
  },
  face: {
    position: 'absolute',
    top: 29,
    width: 57,
    height: 76,
    borderTopLeftRadius: 31,
    borderTopRightRadius: 31,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 29,
    overflow: 'hidden',
  },
  faceMasculine: {
    width: 60,
    height: 77,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  faceFeminine: {
    top: 31,
    width: 55,
    height: 75,
    borderBottomLeftRadius: 29,
    borderBottomRightRadius: 29,
  },
  faceShade: {
    position: 'absolute',
    right: -11,
    top: -3,
    width: 35,
    height: 86,
    borderRadius: 22,
    transform: [{ rotate: '-5deg' }],
    opacity: 0.56,
  },
  faceLight: {
    position: 'absolute',
    left: 7,
    top: 8,
    width: 13,
    height: 42,
    borderRadius: 10,
    transform: [{ rotate: '8deg' }],
  },
  hairCrown: {
    position: 'absolute',
  },
  hairCrownFeminine: {
    top: 22,
    left: 43,
    width: 59,
    height: 32,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 31,
    borderBottomRightRadius: 18,
    transform: [{ rotate: '-4deg' }],
  },
  hairCrownMasculine: {
    top: 20,
    left: 43,
    width: 65,
    height: 29,
    borderTopLeftRadius: 23,
    borderTopRightRadius: 30,
    borderBottomRightRadius: 10,
    transform: [{ rotate: '-5deg' }],
  },
  hairCrownNeutral: {
    top: 19,
    left: 43,
    width: 63,
    height: 34,
    borderTopLeftRadius: 31,
    borderTopRightRadius: 22,
    borderBottomRightRadius: 16,
    transform: [{ rotate: '4deg' }],
  },
  waveform: {
    position: 'absolute',
    right: 2,
    bottom: 14,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  voiceBar: {
    width: 2,
    borderRadius: 2,
  },
});
