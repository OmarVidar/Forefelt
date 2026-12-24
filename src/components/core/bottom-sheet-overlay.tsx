import { useCallback, useEffect, useMemo, type PropsWithChildren, type ReactNode } from 'react';
import {
  BackHandler,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltPortal } from '@/components/core/forefelt-portal';
import { motion, radius } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

type Props = PropsWithChildren<{
  portalName: string;
  visible: boolean;
  onClose: () => void;
  disabled?: boolean;
  keyboardAware?: boolean;
  backdropOpacity?: number;
  backgroundColor?: string;
  header?: ReactNode;
  sheetStyle?: StyleProp<ViewStyle>;
  restingBottomPadding?: number;
}>;

const DISMISS_DISTANCE = 84;
const DISMISS_VELOCITY = 680;

export function BottomSheetOverlay({
  portalName,
  visible,
  onClose,
  disabled = false,
  keyboardAware = false,
  backdropOpacity = 0.54,
  backgroundColor,
  header,
  sheetStyle,
  restingBottomPadding,
  children,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const keyboard = useReanimatedKeyboardAnimation();
  const dragY = useSharedValue(0);

  const safeBottom = restingBottomPadding ?? Math.max(insets.bottom, 12);
  const sheetBg = backgroundColor ?? colors.elevated;

  useEffect(() => {
    if (visible) {
      dragY.set(0);
    }
  }, [dragY, visible]);

  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!disabled) {
        onClose();
      }
      return true;
    });
    return () => sub.remove();
  }, [disabled, onClose, visible]);

  const finishDragDismiss = useCallback(() => {
    Keyboard.dismiss();
    onClose();
  }, [onClose]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled)
        .activeOffsetY(6)
        .onUpdate((event) => {
          'worklet';
          if (event.translationY >= 0) {
            dragY.set(event.translationY);
          } else {
            // Subtle tactile resistance when nudged upward.
            dragY.set(event.translationY * 0.14);
          }
        })
        .onEnd((event) => {
          'worklet';
          if (event.translationY > DISMISS_DISTANCE || event.velocityY > DISMISS_VELOCITY) {
            dragY.set(
              withTiming(
                520,
                { duration: 170, easing: Easing.out(Easing.cubic) },
                (finished) => {
                  if (finished) {
                    runOnJS(finishDragDismiss)();
                  }
                },
              ),
            );
          } else {
            dragY.set(withSpring(0, { damping: 24, stiffness: 320, mass: 0.8 }));
          }
        }),
    [disabled, dragY, finishDragDismiss],
  );

  const rootKeyboardStyle = useAnimatedStyle(() => {
    if (!keyboardAware) return { paddingBottom: 0 };
    return {
      paddingBottom: Math.max(0, -keyboard.height.value),
    };
  }, [keyboardAware]);

  const sheetInsetStyle = useAnimatedStyle(() => {
    const progress = keyboardAware ? Math.max(0, Math.min(1, keyboard.progress.value)) : 0;
    return {
      paddingBottom: safeBottom * (1 - progress),
    };
  }, [keyboardAware, safeBottom]);

  const sheetDragStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dragY.value }],
  }));

  const backdropDragStyle = useAnimatedStyle(() => ({
    opacity: interpolate(dragY.value, [0, 320], [1, 0.2], 'clamp'),
  }));

  if (!visible) return null;

  return (
    <ForefeltPortal name={portalName}>
      <Animated.View style={[styles.root, rootKeyboardStyle]}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
          exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
          style={styles.backdropWrap}>
          <Animated.View
            style={[
              styles.backdrop,
              { backgroundColor: `rgba(0, 0, 0, ${backdropOpacity})` },
              backdropDragStyle,
            ]}>
            <Pressable
              accessibilityLabel="Dismiss sheet"
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => {
                if (!disabled) onClose();
              }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </Animated.View>

        <Animated.View style={[styles.sheetDragWrap, sheetDragStyle]}>
          <Animated.View
            entering={
              reducedMotion
                ? undefined
                : SlideInDown.duration(motion.duration.standard).easing(Easing.out(Easing.cubic))
            }
            exiting={reducedMotion ? undefined : SlideOutDown.duration(motion.duration.fast)}
            style={[
              styles.sheet,
              {
                backgroundColor: sheetBg,
                borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
              },
              sheetStyle,
              sheetInsetStyle,
            ]}>
            <GestureDetector gesture={panGesture}>
              <View collapsable={false}>
                <View style={styles.grabberWrap}>
                  <View
                    style={[
                      styles.grabber,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255,255,255,0.24)'
                          : 'rgba(0,0,0,0.18)',
                      },
                    ]}
                  />
                </View>
                {header}
              </View>
            </GestureDetector>
            {children}
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </ForefeltPortal>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
  },
  backdropWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheetDragWrap: {
    width: '100%',
    maxHeight: '92%',
    flexShrink: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxHeight: '100%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  grabberWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    paddingBottom: 10,
    minHeight: 28,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
});
