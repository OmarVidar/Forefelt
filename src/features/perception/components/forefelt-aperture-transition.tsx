import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { motion, palette } from '@/design/tokens';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

const leftMarkSource = require('@/assets/brand/forefelt-mark-left.png');
const rightMarkSource = require('@/assets/brand/forefelt-mark-right.png');

type Props = {
  active: boolean;
  onCovered: () => void;
};

export function ForefeltApertureTransition({ active, onCovered }: Props) {
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const onCoveredRef = useRef(onCovered);
  const [keepMounted, setKeepMounted] = useState(active);

  useEffect(() => {
    onCoveredRef.current = onCovered;
  }, [onCovered]);

  const notifyCovered = useCallback(() => onCoveredRef.current(), []);

  useEffect(() => {
    if (active) {
      queueMicrotask(() => setKeepMounted(true));
    }
    progress.set(withTiming(active ? 1 : 0, {
      duration: reducedMotion ? motion.duration.fast : 420,
      easing: active ? Easing.inOut(Easing.cubic) : Easing.out(Easing.cubic),
    }, (finished) => {
      if (finished && active) runOnJS(notifyCovered)();
    }));
    if (!active) {
      const timer = setTimeout(() => setKeepMounted(false), reducedMotion ? 220 : 480);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [active, notifyCovered, progress, reducedMotion]);

  useEffect(() => () => {
    cancelAnimation(progress);
  }, [progress]);

  const veilStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));
  const leftPanelStyle = useAnimatedStyle(() => ({
    transform: [{
      translateX: reducedMotion ? 0 : interpolate(progress.value, [0, 1], [-width * 0.72, 0]),
    }],
    opacity: reducedMotion ? progress.value : 1,
  }), [reducedMotion, width]);
  const rightPanelStyle = useAnimatedStyle(() => ({
    transform: [{
      translateX: reducedMotion ? 0 : interpolate(progress.value, [0, 1], [width * 0.72, 0]),
    }],
    opacity: reducedMotion ? progress.value : 1,
  }), [reducedMotion, width]);
  const markStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.36, 0.82, 1], [0, 0, 0.72, 1]),
    transform: [{ scale: reducedMotion ? 1 : interpolate(progress.value, [0.36, 1], [0.72, 1]) }],
  }), [reducedMotion]);
  const leftPieceStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reducedMotion ? 0 : interpolate(progress.value, [0.42, 1], [-14, 0]) }],
  }), [reducedMotion]);
  const rightPieceStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reducedMotion ? 0 : interpolate(progress.value, [0.42, 1], [14, 0]) }],
  }), [reducedMotion]);

  if (!active && !keepMounted) return null;

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents={active ? 'auto' : 'none'}
      renderToHardwareTextureAndroid
      style={[StyleSheet.absoluteFill, styles.root, veilStyle]}>
      <Animated.View style={[styles.panel, styles.leftPanel, leftPanelStyle]} />
      <Animated.View style={[styles.panel, styles.rightPanel, rightPanelStyle]} />
      <Animated.View style={[styles.mark, markStyle]}>
        <Animated.View style={[styles.markPiece, leftPieceStyle]}>
          <Image contentFit="contain" source={leftMarkSource} style={styles.markImage} tintColor={palette.paper} />
        </Animated.View>
        <Animated.View style={[styles.markPiece, rightPieceStyle]}>
          <Image contentFit="contain" source={rightMarkSource} style={styles.markImage} tintColor={palette.paper} />
        </Animated.View>
      </Animated.View>
      <View pointerEvents="none" style={styles.focusPoint} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    zIndex: 40,
    overflow: 'hidden',
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '62%',
    backgroundColor: palette.ink,
  },
  leftPanel: { left: '-10%' },
  rightPanel: { right: '-10%' },
  mark: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 68,
    height: 68,
    marginLeft: -34,
    marginTop: -34,
  },
  markPiece: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  markImage: {
    width: '100%',
    height: '100%',
  },
  focusPoint: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 4,
    height: 4,
    marginLeft: -2,
    marginTop: -2,
    borderRadius: 2,
    backgroundColor: palette.paper,
    opacity: 0.7,
  },
});
