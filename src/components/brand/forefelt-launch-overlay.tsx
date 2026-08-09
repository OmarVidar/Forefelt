import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { AnimatedForefeltMark } from '@/components/brand/animated-forefelt-mark';
import { motion, palette } from '@/design/tokens';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

type ForefeltLaunchOverlayProps = {
  appReady: boolean;
};

export function ForefeltLaunchOverlay({ appReady }: ForefeltLaunchOverlayProps) {
  const reducedMotion = useReducedMotion();
  const [markResolved, setMarkResolved] = useState(false);
  const [visible, setVisible] = useState(true);
  const departure = useSharedValue(0);

  useEffect(() => {
    if (!markResolved || !appReady) return;
    departure.set(
      withTiming(
        1,
        {
          duration: reducedMotion ? motion.duration.fast : 360,
          easing: Easing.inOut(Easing.cubic),
        },
        (finished) => {
          if (finished) runOnJS(setVisible)(false);
        },
      ),
    );
  }, [appReady, departure, markResolved, reducedMotion]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: 1 - departure.value,
  }));
  const markStyle = useAnimatedStyle(() => ({
    opacity: 1 - departure.value,
    transform: reducedMotion
      ? undefined
      : [
          { translateY: -10 * departure.value },
          { scale: 1 + departure.value * 0.035 },
        ],
  }));

  if (!visible) return null;

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="auto"
      style={[styles.overlay, overlayStyle]}>
      <Animated.View style={markStyle}>
        <AnimatedForefeltMark onResolved={() => setMarkResolved(true)} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.ink,
  },
});
