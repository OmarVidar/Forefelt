import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutUp,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { motion, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

export const PREPARATION_MESSAGES = [
  'Reading the room before you enter',
  'Finding the moment that matters',
  'Choosing the clearest practice target',
  'Matching someone to the situation',
  'Setting the right amount of pressure',
  'Giving the conversation its shape',
  'Getting the context to feel right',
  'Making this worth the rep',
] as const;

const MESSAGE_INTERVAL_MS = 1_750;

export function SituationPreparation() {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const [messageIndex, setMessageIndex] = useState(0);
  const phase = useSharedValue(reducedMotion ? 0.5 : 0);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(phase);
      phase.set(0.5);
      return;
    }
    phase.set(withRepeat(
      withTiming(1, { duration: 1_900, easing: Easing.inOut(Easing.cubic) }),
      -1,
      true,
    ));
    return () => cancelAnimation(phase);
  }, [phase, reducedMotion]);

  useEffect(() => {
    const timer = setInterval(() => {
      setMessageIndex((current) => (current + 1) % PREPARATION_MESSAGES.length);
    }, MESSAGE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  const leftBracket = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 1], [0.42, 0.9]),
    transform: [{ translateX: reducedMotion ? 0 : interpolate(phase.value, [0, 1], [-5, 2]) }],
  }), [reducedMotion]);
  const rightBracket = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 1], [0.42, 0.9]),
    transform: [{ translateX: reducedMotion ? 0 : interpolate(phase.value, [0, 1], [5, -2]) }],
  }), [reducedMotion]);
  const focusLine = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 1], [0.34, 0.8]),
    transform: [{ scaleX: reducedMotion ? 0.72 : interpolate(phase.value, [0, 1], [0.4, 1]) }],
  }), [reducedMotion]);
  const focusPoint = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 1], [0.55, 1]),
    transform: [{ scale: reducedMotion ? 1 : interpolate(phase.value, [0, 1], [0.72, 1.12]) }],
  }), [reducedMotion]);

  const entering = reducedMotion
    ? FadeIn.duration(motion.duration.response)
    : FadeInDown.duration(motion.duration.standard).easing(Easing.out(Easing.cubic));
  const exiting = reducedMotion
    ? FadeOut.duration(motion.duration.response)
    : FadeOutUp.duration(motion.duration.fast).easing(Easing.in(Easing.quad));

  return (
    <Animated.View
      accessibilityLabel={`Preparing your rehearsal. ${PREPARATION_MESSAGES[messageIndex]}`}
      accessibilityLiveRegion="polite"
      entering={FadeIn.duration(motion.duration.fast)}
      exiting={FadeOut.duration(motion.duration.fast)}
      style={styles.root}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.focusMark}>
        <Animated.View
          style={[
            styles.bracket,
            styles.leftBracket,
            { borderColor: colors.text },
            leftBracket,
          ]}
        />
        <Animated.View
          style={[
            styles.bracket,
            styles.rightBracket,
            { borderColor: colors.text },
            rightBracket,
          ]}
        />
        <Animated.View style={[styles.focusLine, { backgroundColor: colors.text }, focusLine]} />
        <Animated.View style={[styles.focusPoint, { backgroundColor: colors.text }, focusPoint]} />
      </View>

      <View style={styles.messageFrame}>
        <Animated.View
          entering={entering}
          exiting={exiting}
          key={messageIndex}
          style={styles.messagePosition}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.message, { color: colors.text }]}>
            {PREPARATION_MESSAGES[messageIndex]}
          </Text>
        </Animated.View>
      </View>
      <Text style={[styles.detail, { color: colors.textTertiary }]}>PREPARING YOUR REHEARSAL</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xl,
    paddingBottom: space['3xl'],
  },
  focusMark: {
    width: 116,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space['2xl'],
  },
  bracket: {
    position: 'absolute',
    top: 8,
    bottom: 8,
    width: 34,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  leftBracket: {
    left: 12,
    borderLeftWidth: 1,
    borderTopLeftRadius: 24,
    borderBottomLeftRadius: 24,
  },
  rightBracket: {
    right: 12,
    borderRightWidth: 1,
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
  },
  focusLine: {
    width: 38,
    height: StyleSheet.hairlineWidth,
  },
  focusPoint: {
    position: 'absolute',
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  messageFrame: {
    width: '100%',
    height: 68,
    position: 'relative',
  },
  messagePosition: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    fontSize: 25,
    lineHeight: 31,
    letterSpacing: -0.55,
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 350,
  },
  detail: {
    ...type.eyebrow,
    marginTop: space.md,
  },
});
