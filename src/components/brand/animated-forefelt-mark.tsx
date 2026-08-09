import { Image } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { motion, palette } from '@/design/tokens';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

type AnimatedForefeltMarkProps = {
  size?: number;
  showWordmark?: boolean;
  onResolved?: () => void;
};

const leftMarkSource = require('@/assets/brand/forefelt-mark-left.png');
const rightMarkSource = require('@/assets/brand/forefelt-mark-right.png');

export function AnimatedForefeltMark({
  size = 92,
  showWordmark = true,
  onResolved,
}: AnimatedForefeltMarkProps) {
  const reducedMotion = useReducedMotion();
  const emergence = useSharedValue(reducedMotion ? 1 : 0);
  const leftPosition = useSharedValue(reducedMotion ? 0 : -27);
  const rightPosition = useSharedValue(reducedMotion ? 0 : 27);
  const pieceScale = useSharedValue(reducedMotion ? 1 : 0.925);
  const wordmark = useSharedValue(0);

  useEffect(() => {
    const finishDelay = reducedMotion ? 360 : 980;

    emergence.set(
      withDelay(
        reducedMotion ? 20 : 70,
        withTiming(1, {
          duration: reducedMotion ? motion.duration.fast : 230,
          easing: Easing.out(Easing.cubic),
        }),
      ),
    );
    leftPosition.set(
      reducedMotion
        ? withTiming(0, { duration: motion.duration.fast })
        : withDelay(
            80,
            withSequence(
              withTiming(-2.2, { duration: 430, easing: Easing.inOut(Easing.cubic) }),
              withDelay(62, withSpring(0, motion.spring.confident)),
            ),
          ),
    );
    rightPosition.set(
      reducedMotion
        ? withTiming(0, { duration: motion.duration.fast })
        : withDelay(
            80,
            withSequence(
              withTiming(2.2, { duration: 430, easing: Easing.inOut(Easing.cubic) }),
              withDelay(62, withSpring(0, motion.spring.confident)),
            ),
          ),
    );
    pieceScale.set(
      reducedMotion
        ? withTiming(1, { duration: motion.duration.fast })
        : withDelay(
            70,
            withSequence(
              withTiming(0.989, { duration: 430, easing: Easing.out(Easing.cubic) }),
              withDelay(62, withSpring(1, motion.spring.soft)),
            ),
          ),
    );
    wordmark.set(withDelay(
      reducedMotion ? 120 : 660,
      withTiming(1, {
        duration: reducedMotion ? motion.duration.fast : motion.duration.standard,
        easing: Easing.out(Easing.cubic),
      }),
    ));

    const timer = setTimeout(() => onResolved?.(), finishDelay);
    return () => clearTimeout(timer);
  }, [emergence, leftPosition, onResolved, pieceScale, reducedMotion, rightPosition, wordmark]);

  const leftStyle = useAnimatedStyle(() => ({
    opacity: emergence.value,
    transform: [
      { translateX: leftPosition.value },
      { scale: pieceScale.value },
    ],
  }));
  const rightStyle = useAnimatedStyle(() => ({
    opacity: emergence.value,
    transform: [
      { translateX: rightPosition.value },
      { scale: pieceScale.value },
    ],
  }));
  const wordmarkStyle = useAnimatedStyle(() => ({
    opacity: wordmark.value,
    transform: [{ translateY: reducedMotion ? 0 : 4 * (1 - wordmark.value) }],
  }));

  return (
    <View accessibilityLabel="Forefelt" style={styles.composition}>
      <View style={[styles.mark, { width: size, height: size }]}>
        <Animated.View style={[styles.piece, { width: size, height: size }, leftStyle]}>
          <Image contentFit="contain" source={leftMarkSource} style={styles.image} />
        </Animated.View>
        <Animated.View style={[styles.piece, { width: size, height: size }, rightStyle]}>
          <Image contentFit="contain" source={rightMarkSource} style={styles.image} />
        </Animated.View>
      </View>
      {showWordmark ? (
        <Animated.View style={wordmarkStyle}>
          <Text style={styles.wordmark}>Forefelt</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  composition: {
    alignItems: 'center',
    gap: 18,
  },
  mark: {
    position: 'relative',
  },
  piece: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  wordmark: {
    color: palette.paper,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: -0.35,
  },
});
