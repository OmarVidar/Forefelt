import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { radius, space } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

export function HumanSignalState({ variant }: { variant: 'waiting' | 'caughtUp' }) {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion || variant !== 'waiting') {
      cancelAnimation(pulse);
      pulse.set(0.5);
      return;
    }
    pulse.set(withRepeat(
      withTiming(1, { duration: 1_650, easing: Easing.inOut(Easing.cubic) }),
      -1,
      true,
    ));
    return () => cancelAnimation(pulse);
  }, [pulse, reducedMotion, variant]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pulse.value, [0, 1], [0.24, 0.7]),
    transform: [{ scale: interpolate(pulse.value, [0, 1], [0.82, 1.08]) }],
  }));

  if (variant === 'caughtUp') {
    return (
      <View accessibilityLabel="Queue cleared" accessible style={styles.caughtUp}>
        <View style={[styles.caughtPlane, styles.caughtPlaneLeft, { borderColor: colors.hairline, backgroundColor: colors.surface }]} />
        <View style={[styles.caughtPlane, styles.caughtPlaneRight, { borderColor: colors.border, backgroundColor: colors.elevated }]} />
        <View style={[styles.resolvedHinge, { backgroundColor: colors.inverse }]}>
          <ForefeltIcon color={colors.inverseText} name={icons.check} size={16} />
        </View>
      </View>
    );
  }

  return (
    <View accessibilityLabel="Waiting for real human responses" accessible style={styles.waiting}>
      <Animated.View style={[styles.signalRing, { borderColor: colors.border }, pulseStyle]} />
      <View style={[styles.signalCore, { backgroundColor: colors.inverse }]} />
      <View style={[styles.signalNode, styles.nodeTop, { backgroundColor: colors.textSecondary }]} />
      <View style={[styles.signalNode, styles.nodeLeft, { backgroundColor: colors.textTertiary }]} />
      <View style={[styles.signalNode, styles.nodeRight, { backgroundColor: colors.textTertiary }]} />
      <View style={[styles.signalTrace, styles.traceLeft, { backgroundColor: colors.hairline }]} />
      <View style={[styles.signalTrace, styles.traceRight, { backgroundColor: colors.hairline }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  waiting: {
    width: 104,
    height: 72,
    position: 'relative',
  },
  signalRing: {
    position: 'absolute',
    left: 30,
    top: 14,
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  signalCore: {
    position: 'absolute',
    left: 47,
    top: 31,
    width: 10,
    height: 10,
    borderRadius: radius.pill,
  },
  signalNode: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: radius.pill,
  },
  nodeTop: { left: 49, top: 0 },
  nodeLeft: { left: 5, top: 50 },
  nodeRight: { right: 5, top: 50 },
  signalTrace: {
    position: 'absolute',
    top: 48,
    width: 36,
    height: StyleSheet.hairlineWidth,
  },
  traceLeft: { left: 12, transform: [{ rotate: '-20deg' }] },
  traceRight: { right: 12, transform: [{ rotate: '20deg' }] },
  caughtUp: {
    width: 126,
    height: 92,
    position: 'relative',
    marginBottom: space.sm,
  },
  caughtPlane: {
    position: 'absolute',
    top: 13,
    width: 70,
    height: 68,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  caughtPlaneLeft: { left: 0, transform: [{ rotate: '-5deg' }] },
  caughtPlaneRight: { right: 0, transform: [{ rotate: '5deg' }] },
  resolvedHinge: {
    position: 'absolute',
    left: 45,
    top: 34,
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
