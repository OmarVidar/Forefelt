import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { transitionHaptic } from '@/lib/haptics';

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'destructive';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  showArrow?: boolean;
  accessibilityHint?: string;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  showArrow = variant === 'primary',
  accessibilityHint,
}: ButtonProps) {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const unavailable = disabled || loading;
  const isPrimary = variant === 'primary';
  const isDestructive = variant === 'destructive';
  const backgroundColor = isPrimary
    ? colors.inverse
    : variant === 'secondary'
      ? colors.surfaceStrong
      : 'transparent';
  const foregroundColor = isPrimary
    ? colors.inverseText
    : isDestructive
      ? colors.danger
      : colors.text;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reducedMotion ? 1 : scale.value }],
  }));

  return (
    <AnimatedPressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: unavailable, busy: loading }}
      disabled={unavailable}
      onPress={onPress}
      onPressIn={() => {
        scale.set(withSpring(0.982, motion.spring.press));
      }}
      onPressOut={() => {
        scale.set(withSpring(1, motion.spring.press));
      }}
      onTouchEnd={() => {
        if (!unavailable && variant !== 'quiet') transitionHaptic();
      }}
      style={[
        styles.button,
        variant === 'quiet' && styles.quiet,
        {
          backgroundColor,
          borderColor: variant === 'secondary' ? colors.border : 'transparent',
          opacity: unavailable ? opacity.disabled : 1,
        },
        animatedStyle,
      ]}>
      {loading ? (
        <ActivityIndicator color={foregroundColor} />
      ) : (
        <View style={styles.labelRow}>
          <Text maxFontSizeMultiplier={1.25} style={[styles.label, { color: foregroundColor }]}>
            {label}
          </Text>
          {showArrow ? (
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <ForefeltIcon color={foregroundColor} name={icons.arrowRight} size={17} />
            </View>
          ) : null}
        </View>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 58,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quiet: {
    minHeight: layout.minimumTouchTarget,
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
  },
  labelRow: {
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...type.bodyStrong,
  },
});
