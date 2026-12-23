import { BlurView } from 'expo-blur';
import { type RefObject, useEffect, useState } from 'react';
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

const BLUR_FADEOUT_SETTLE_MS = 380;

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
  const [keepMounted, setKeepMounted] = useState(active);

  useEffect(() => {
    if (active) {
      queueMicrotask(() => setKeepMounted(true));
      return undefined;
    }
    const timer = setTimeout(() => {
      setKeepMounted(false);
    }, BLUR_FADEOUT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [active]);

  const shouldRender = active || keepMounted;
  if (!shouldRender) return null;

  return (
    <Animated.View
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      pointerEvents={active ? 'auto' : 'none'}
      renderToHardwareTextureAndroid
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
