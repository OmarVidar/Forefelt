import { BlurView } from 'expo-blur';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
const DISMISS_GUARD_MS = 240;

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
  const activatedAtRef = useRef(0);

  useLayoutEffect(() => {
    if (active) {
      activatedAtRef.current = Date.now();
    }
  }, [active]);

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

  const shouldRenderOverlay = active || keepMounted;

  const handleDismiss = () => {
    if (!active) return;
    if (Date.now() - activatedAtRef.current < DISMISS_GUARD_MS) return;
    onDismiss();
  };

  // Always keep the outer Animated.View mounted so React Native Fabric never
  // inserts or shifts sibling view indices right before a focused TextInput.
  // Avoid renderToHardwareTextureAndroid and elevation here: wrapping Android's
  // RenderNode-based BlurView in a hardware layer or elevation creates split
  // rectangular seams and shadow artifacts during opacity animations.
  return (
    <Animated.View
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      pointerEvents={active ? 'auto' : 'none'}
      style={[
        StyleSheet.absoluteFill,
        styles.root,
        style,
        animatedStyle,
      ]}>
      {shouldRenderOverlay ? (
        <>
          {!reduceTransparency ? (
            <BlurView
              blurMethod="dimezisBlurViewSdk31Plus"
              blurReductionFactor={Platform.OS === 'android' ? 2.5 : undefined}
              blurTarget={blurTarget}
              intensity={Platform.OS === 'android' ? 56 : 72}
              pointerEvents="none"
              style={styles.blurSurface}
              tint={isDark ? 'systemUltraThinMaterialDark' : 'systemUltraThinMaterialLight'}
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
                    ? 'rgba(0,0,0,0.22)'
                    : 'rgba(244,243,239,0.18)',
              },
            ]}
          />
          <Pressable
            accessibilityLabel={accessibilityLabel}
            accessibilityRole="button"
            onPress={handleDismiss}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    elevation: 0,
  },
  blurSurface: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'transparent',
  },
});
