import { BlurView } from 'expo-blur';
import type { RefObject } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { type AnimatedStyle } from 'react-native-reanimated';

import { useReduceTransparency } from '@/hooks/use-reduce-transparency';

type FocusBlurBackdropProps = {
  accessibilityLabel: string;
  active: boolean;
  animatedStyle: AnimatedStyle<ViewStyle>;
  blurTarget: RefObject<View | null>;
  isDark: boolean;
  onDismiss: () => void;
  style?: StyleProp<ViewStyle>;
};

export function FocusBlurBackdrop({
  accessibilityLabel,
  active,
  animatedStyle,
  blurTarget,
  isDark,
  onDismiss,
  style,
}: FocusBlurBackdropProps) {
  const reduceTransparency = useReduceTransparency();

  return (
    <Animated.View
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      pointerEvents={active ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, styles.root, style, animatedStyle]}>
      {!reduceTransparency ? (
        <BlurView
          blurMethod="dimezisBlurViewSdk31Plus"
          blurReductionFactor={Platform.OS === 'android' ? 2.5 : undefined}
          blurTarget={blurTarget}
          intensity={72}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
        />
      ) : null}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: reduceTransparency
              ? isDark
                ? '#050505'
                : '#F5F3EE'
              : isDark
                ? 'rgba(0,0,0,0.16)'
                : 'rgba(244,243,239,0.14)',
          },
        ]}
      />
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onPress={onDismiss}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
});
