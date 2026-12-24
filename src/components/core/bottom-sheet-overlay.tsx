import { useCallback, useEffect, useMemo, type PropsWithChildren, type ReactNode } from 'react';
import {
  AppState,
  BackHandler,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
  useWindowDimensions,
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
  preferredHeight?: number;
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
  preferredHeight,
  sheetStyle,
  restingBottomPadding,
  children,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const keyboard = useReanimatedKeyboardAnimation();
  const dragY = useSharedValue(0);
  const baseRootHeight = useSharedValue(0);
  const currentRootHeight = useSharedValue(0);

  const safeBottom = restingBottomPadding ?? Math.max(insets.bottom, 12);
  const topInset = insets.top;
  const sheetBg = backgroundColor ?? colors.elevated;

  useEffect(() => {
    if (visible) {
      dragY.set(0);
    }
  }, [dragY, visible]);

  // Re-anchor baseline height whenever returning from background with the
  // keyboard closed so Android adjustResize never double-lifts keyboard sheets.
  useEffect(() => {
    if (!visible || !keyboardAware) return undefined;
    let wasActive = AppState.currentState === 'active';
    const sub = AppState.addEventListener('change', (nextState) => {
      const isActive = nextState === 'active';
      if (isActive === wasActive) return;
      wasActive = isActive;
      const latestHeight = currentRootHeight.get();
      if (isActive && !Keyboard.isVisible() && latestHeight > 0) {
        baseRootHeight.set(latestHeight);
      }
    });
    return () => sub.remove();
  }, [baseRootHeight, currentRootHeight, keyboardAware, visible]);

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

  const handleRootLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = Math.round(event.nativeEvent.layout.height);
      if (nextHeight <= 0) return;
      currentRootHeight.set(nextHeight);
      if (Math.abs(keyboard.height.get()) < 8 && !Keyboard.isVisible()) {
        baseRootHeight.set(nextHeight);
      } else if (baseRootHeight.get() === 0) {
        baseRootHeight.set(nextHeight);
      }
    },
    [baseRootHeight, currentRootHeight, keyboard.height],
  );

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

  // Lift the sheet strictly on the GPU via translateY, subtracting any native
  // Android adjustResize shrink so the sheet bottom stays glued directly to the
  // top edge of the keyboard with zero gap or double-lift.
  const sheetDragStyle = useAnimatedStyle(() => {
    if (!keyboardAware) {
      return { transform: [{ translateY: dragY.value }] };
    }
    const kbHeight = Math.max(0, -keyboard.height.value);
    const nativeShrink =
      baseRootHeight.value > 0 && currentRootHeight.value > 0
        ? Math.max(0, baseRootHeight.value - currentRootHeight.value)
        : 0;
    const effectiveLift = Math.max(0, kbHeight - nativeShrink);
    return {
      transform: [{ translateY: dragY.value - effectiveLift }],
    };
  }, [keyboardAware]);

  // Size the sheet cleanly within the exact space above the keyboard and
  // collapse bottom safe-area inset as the keyboard opens.
  const sheetLayoutStyle = useAnimatedStyle(() => {
    const viewportH = currentRootHeight.value > 0 ? currentRootHeight.value : windowHeight;
    const kbHeight = keyboardAware ? Math.max(0, -keyboard.height.value) : 0;
    const nativeShrink =
      keyboardAware && baseRootHeight.value > 0 && currentRootHeight.value > 0
        ? Math.max(0, baseRootHeight.value - currentRootHeight.value)
        : 0;
    const effectiveLift = keyboardAware ? Math.max(0, kbHeight - nativeShrink) : 0;
    const kbFactor = keyboardAware
      ? Math.max(
          Math.max(0, Math.min(1, keyboard.progress.value)),
          Math.min(1, kbHeight / 24),
        )
      : 0;
    const maxAboveKeyboard = Math.max(240, viewportH - effectiveLift - topInset - 12);
    const padBottom = safeBottom * (1 - kbFactor);

    if (preferredHeight != null) {
      return {
        height: Math.min(preferredHeight, maxAboveKeyboard),
        paddingBottom: padBottom,
      };
    }
    return {
      maxHeight: maxAboveKeyboard,
      paddingBottom: padBottom,
    };
  }, [keyboardAware, preferredHeight, safeBottom, topInset, windowHeight]);

  const backdropDragStyle = useAnimatedStyle(() => ({
    opacity: interpolate(dragY.value, [0, 320], [1, 0.2], 'clamp'),
  }));

  if (!visible) return null;

  return (
    <ForefeltPortal name={portalName}>
      <View onLayout={handleRootLayout} style={styles.root}>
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
              sheetLayoutStyle,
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
      </View>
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
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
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
