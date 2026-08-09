import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { motion, radius } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { transitionHaptic } from '@/lib/haptics';

type VoiceControlProps = {
  onPress: () => void;
  accessibilityLabel?: string;
  active?: boolean;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function VoiceControl({
  onPress,
  accessibilityLabel = 'Describe this situation with your voice',
  active = false,
}: VoiceControlProps) {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const pressed = useSharedValue(0);

  const buttonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reducedMotion ? 1 : 1 - pressed.value * 0.045 }],
  }));
  const leftRailStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reducedMotion ? 0 : pressed.value * 5 }],
    opacity: 0.42 + pressed.value * 0.4,
  }));
  const rightRailStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reducedMotion ? 0 : -pressed.value * 5 }],
    opacity: 0.42 + pressed.value * 0.4,
  }));

  return (
    <View style={styles.frame}>
      <Animated.View
        style={[styles.rail, styles.leftRail, { backgroundColor: colors.text }, leftRailStyle]}
      />
      <AnimatedPressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onPress={() => {
          transitionHaptic();
          onPress();
        }}
        onPressIn={() => {
          pressed.set(withSpring(1, motion.spring.press));
        }}
        onPressOut={() => {
          pressed.set(withSpring(0, motion.spring.press));
        }}
        style={[
          styles.button,
          {
            backgroundColor: colors.inverse,
          },
          buttonStyle,
        ]}>
        <View style={[styles.innerLine, { borderColor: colors.inverseText }]}>
          <ForefeltIcon
            color={colors.inverseText}
            name={active ? icons.stop : icons.microphone}
            size={26}
          />
        </View>
      </AnimatedPressable>
      <Animated.View
        style={[styles.rail, styles.rightRail, { backgroundColor: colors.text }, rightRailStyle]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: 132,
    height: 102,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rail: {
    position: 'absolute',
    width: 2,
    height: 44,
    borderRadius: radius.pill,
  },
  leftRail: {
    left: 6,
  },
  rightRail: {
    right: 6,
  },
  button: {
    width: 88,
    height: 88,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 12px 24px rgba(0, 0, 0, 0.14)',
    elevation: 4,
  },
  innerLine: {
    width: 66,
    height: 66,
    borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.94,
  },
});
