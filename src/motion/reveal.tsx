import type { PropsWithChildren } from 'react';
import { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/design/tokens';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

type RevealProps = PropsWithChildren<{
  delay?: number;
  distance?: number;
  axis?: 'x' | 'y';
  style?: StyleProp<ViewStyle>;
}>;

export function Reveal({
  children,
  delay = 0,
  distance = motion.distance.content,
  axis = 'y',
  style,
}: RevealProps) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.set(1);
      return undefined;
    }
    progress.set(withDelay(
      delay,
      withSpring(1, motion.spring.soft),
    ));
    return () => cancelAnimation(progress);
  }, [delay, progress, reducedMotion]);

  const animatedStyle = useAnimatedStyle(() => {
    const offset = (1 - progress.value) * distance;
    return {
      opacity: progress.value,
      transform: axis === 'x' ? [{ translateX: offset }] : [{ translateY: offset }],
    };
  });

  return (
    <Animated.View renderToHardwareTextureAndroid style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}

type QuietPresenceProps = PropsWithChildren<{
  visible: boolean;
  style?: StyleProp<ViewStyle>;
}>;

export function QuietPresence({ children, visible, style }: QuietPresenceProps) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    progress.set(withTiming(visible ? 1 : 0, {
      duration: reducedMotion ? motion.duration.response : motion.duration.standard,
      easing: Easing.out(Easing.cubic),
    }));
    return () => cancelAnimation(progress);
  }, [progress, reducedMotion, visible]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: reducedMotion ? 1 : 0.985 + progress.value * 0.015 }],
  }));

  return (
    <Animated.View renderToHardwareTextureAndroid style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}
