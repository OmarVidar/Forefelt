import { router, useFocusEffect } from 'expo-router';
import { BlurView } from 'expo-blur';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  type AnimatedStyle,
  Easing,
  interpolate,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  PerceptionComposer,
  type PerceptionComposerHandle,
} from '@/features/perception/components/perception-composer';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

const FOCUSED_SUPPORT_HEIGHT = 40;

export default function HomeScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { status } = useEntrySession();
  const { begin } = usePerceptionDraft();
  const [contentA, setContentA] = useState('');
  const [contentB, setContentB] = useState('');
  const [comparing, setComparing] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const composerRef = useRef<PerceptionComposerHandle>(null);
  const focusedRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const keyboard = useAnimatedKeyboard();
  const focusProgress = useSharedValue(0);
  const containerHeight = useSharedValue(0);
  const composerY = useSharedValue(0);
  const composerHeight = useSharedValue(142);
  const compact = width < 380 || height < 720;

  useEffect(() => {
    focusedRef.current = composerFocused;
    focusProgress.set(withTiming(composerFocused ? 1 : 0, {
      duration: reducedMotion ? 130 : 320,
      easing: Easing.bezier(0.22, 0.72, 0.2, 1),
    }));
  }, [composerFocused, focusProgress, reducedMotion]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subscription = Keyboard.addListener(eventName, () => {
      if (!focusedRef.current) return;
      composerRef.current?.blur();
      setComposerFocused(false);
    });
    return () => subscription.remove();
  }, []);

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 1], [1, 0.68]),
    transform: [{ scale: interpolate(focusProgress.value, [0, 1], [1, 0.985]) }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));
  const composerStyle = useAnimatedStyle(() => {
    const availableHeight = Math.max(0, containerHeight.value - keyboard.height.value);
    const compositionHeight = composerHeight.value + FOCUSED_SUPPORT_HEIGHT * focusProgress.value;
    const centeredTop = (availableHeight - compositionHeight) / 2;
    const targetTop = Math.max(
      insets.top + space.lg,
      Math.min(centeredTop, availableHeight - compositionHeight - space.lg),
    );
    return {
      transform: [
        { translateY: (targetTop - composerY.value) * focusProgress.value },
        { scale: reducedMotion ? 1 : interpolate(focusProgress.value, [0, 1], [1, 1.015]) },
      ],
    };
  }, [insets.top, reducedMotion]);
  const supportingCopyStyle = useAnimatedStyle(() => ({
    opacity: focusProgress.value,
    transform: [{ translateY: reducedMotion ? 0 : interpolate(focusProgress.value, [0, 1], [5, 0]) }],
  }), [reducedMotion]);

  useFocusEffect(
    useCallback(() => {
      return () => {
        Keyboard.dismiss();
        focusedRef.current = false;
        setComposerFocused(false);
      };
    }, []),
  );

  const submit = () => {
    const first = contentA.trim();
    const second = comparing ? contentB.trim() : '';
    if (!first || (comparing && !second)) return;
    if (status !== 'authenticated') {
      router.push('/(tabs)/you');
      return;
    }
    analytics.track('perception_submission_started', {
      test_type: comparing ? 'ab_choice' : 'single_perception',
      content_type: 'text',
    });
    begin({
      contentA: first,
      contentB: second || null,
      contextOverride: null,
      parentTestId: null,
    });
    focusedRef.current = false;
    setComposerFocused(false);
    requestAnimationFrame(() => router.push('/perception/confirm'));
  };

  return (
    <View
      onLayout={(event) => containerHeight.set(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
        <Animated.View pointerEvents={composerFocused ? 'none' : 'auto'} style={[styles.homeContent, backgroundStyle]}>
          <View style={[styles.thresholdLine, { backgroundColor: colors.hairline }]} />
          <Reveal style={styles.prompt}>
            <View style={styles.promptTopLine}>
              <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>ASK PEOPLE</Text>
              <Pressable
                accessibilityHint="Answer one real decision from another Forefelt user"
                accessibilityRole="button"
                onPress={() => router.push('/(tabs)/judge')}
                style={styles.giveTakeAction}>
                <Text style={[styles.giveTakeLabel, { color: colors.textSecondary }]}>Give your take →</Text>
              </Pressable>
            </View>
            <Text
              maxFontSizeMultiplier={1.12}
              style={[styles.title, compact && styles.compactTitle, { color: colors.text }]}>
              What you gonna do?
            </Text>
            <Text maxFontSizeMultiplier={1.25} style={[styles.guidance, { color: colors.textSecondary }]}>
              Show us what you’re choosing or about to do.
            </Text>
          </Reveal>
        </Animated.View>
        <View style={{ height: comparing ? 246 : 154 }} />
      </Screen>

      <FocusBackdrop
        active={composerFocused}
        isDark={isDark}
        animatedStyle={backdropStyle}
        onDismiss={() => {
          Keyboard.dismiss();
          composerRef.current?.blur();
          setComposerFocused(false);
        }}
      />

      <Animated.View
        onLayout={(event) => {
          composerY.set(event.nativeEvent.layout.y);
          composerHeight.set(event.nativeEvent.layout.height);
        }}
        style={[styles.composerWrap, composerStyle]}>
        <Reveal delay={110}>
          <PerceptionComposer
            ref={composerRef}
            comparing={comparing}
            contentA={contentA}
            contentB={contentB}
            onChangeA={setContentA}
            onChangeB={setContentB}
            onComparingChange={(value) => {
              setComparing(value);
              if (!value) setContentB('');
            }}
            onFocusChange={setComposerFocused}
            onSubmit={submit}
          />
        </Reveal>
        <Animated.View pointerEvents="none" style={[styles.supportingCopyWrap, supportingCopyStyle]}>
          <Text style={[styles.supportingCopy, { color: colors.textSecondary }]}>
            We’ll find the people whose take matters
          </Text>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function FocusBackdrop({
  active,
  animatedStyle,
  isDark,
  onDismiss,
}: {
  active: boolean;
  animatedStyle: AnimatedStyle<ViewStyle>;
  isDark: boolean;
  onDismiss: () => void;
}) {
  return (
    <Animated.View pointerEvents={active ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, styles.backdrop, animatedStyle]}>
      <BlurView
        blurMethod="dimezisBlurViewSdk31Plus"
        intensity={68}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
      />
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(0,0,0,0.12)' : 'rgba(244,243,239,0.1)' }]}
      />
      <Pressable accessibilityLabel="Close preview editor" accessibilityRole="button" onPress={onDismiss} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  screen: { paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight + space.sm },
  homeContent: { flex: 1 },
  thresholdLine: { width: 34, height: 1, marginTop: space.xl },
  prompt: { flex: 1, justifyContent: 'center', paddingTop: space.xl, paddingBottom: space.md },
  promptTopLine: {
    minHeight: 44,
    marginBottom: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  eyebrow: { ...type.eyebrow },
  title: { ...type.display, marginBottom: space.lg, maxWidth: 520 },
  compactTitle: { fontSize: 43, lineHeight: 46 },
  guidance: { ...type.body, maxWidth: 350 },
  giveTakeAction: { minHeight: 44, justifyContent: 'center' },
  giveTakeLabel: { ...type.caption },
  composerWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: layout.tabBarHeight + space.sm,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: layout.gutter,
    paddingBottom: space.sm,
    zIndex: 2,
  },
  supportingCopyWrap: {
    position: 'absolute',
    top: '100%',
    left: layout.gutter,
    right: layout.gutter,
    paddingTop: space.md,
  },
  supportingCopy: { ...type.caption, textAlign: 'center' },
  backdrop: { zIndex: 1 },
});
