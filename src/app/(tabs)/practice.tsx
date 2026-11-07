import { router, useFocusEffect } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Screen } from '@/components/core/screen';
import { FocusBlurBackdrop } from '@/components/core/focus-blur-backdrop';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { isPerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import { useActiveMissionState } from '@/features/rehearsal/active-mission-provider';
import {
  SituationComposer,
  type SituationComposerHandle,
} from '@/features/situation/components/situation-composer';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

export default function PracticeScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { draft, setText } = useSituationDraft();
  const draftTextRef = useRef(draft.text);
  const setTextRef = useRef(setText);
  const { state: activeMissionState } = useActiveMissionState();
  const [composerFocused, setComposerFocused] = useState(false);
  const composerRef = useRef<SituationComposerHandle>(null);
  const focusBlurTargetRef = useRef<View>(null);
  const focusedRef = useRef(false);
  const navigationPendingRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const keyboard = useAnimatedKeyboard();
  const focusProgress = useSharedValue(0);
  const containerHeight = useSharedValue(0);
  const composerY = useSharedValue(0);
  const currentComposerY = useSharedValue(0);
  const composerHeight = useSharedValue(126);
  const compact = width < 380 || height < 720;
  const activeMission =
    activeMissionState.status === 'available' ? activeMissionState.mission : null;

  const handleComposerFocusChange = useCallback((focused: boolean) => {
    focusedRef.current = focused;
    setComposerFocused(focused);
  }, []);

  useEffect(() => {
    draftTextRef.current = draft.text;
  }, [draft.text]);

  useEffect(() => {
    setTextRef.current = setText;
  }, [setText]);

  useEffect(() => {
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
      handleComposerFocusChange(false);
    });
    return () => subscription.remove();
  }, [handleComposerFocusChange]);

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 1], [1, 0.68]),
    transform: [{ scale: interpolate(focusProgress.value, [0, 1], [1, 0.985]) }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));

  const composerStyle = useAnimatedStyle(() => {
    const availableHeight = Math.max(0, containerHeight.value - keyboard.height.value);
    const compositionHeight = composerHeight.value;
    const centeredTop = (availableHeight - compositionHeight) / 2;
    const targetTop = Math.max(
      insets.top + space.lg,
      Math.min(centeredTop, availableHeight - compositionHeight - space.lg),
    );

    return {
      transform: [
        {
          translateY:
            composerY.value - currentComposerY.value
            + (targetTop - composerY.value) * focusProgress.value,
        },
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
      navigationPendingRef.current = false;
      if (isPerceptionRehearsalHandoff(draftTextRef.current)) setTextRef.current('');

      return () => {
        Keyboard.dismiss();
        handleComposerFocusChange(false);
      };
    }, [handleComposerFocusChange]),
  );

  const submit = () => {
    if (navigationPendingRef.current) return;
    const characterCount = draft.text.trim().length;
    if (!characterCount) return;
    analytics.track('situation_created', { input_method: 'text', character_count: characterCount });
    handleComposerFocusChange(false);
    navigationPendingRef.current = true;
    requestAnimationFrame(() => router.push('/situation/review'));
  };

  return (
    <View
      onLayout={(event) => containerHeight.set(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <BlurTargetView ref={focusBlurTargetRef} style={styles.background}>
        <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
          <Animated.View
            pointerEvents={composerFocused ? 'none' : 'auto'}
            style={[styles.homeContent, backgroundStyle]}>
            <View style={[styles.thresholdLine, { backgroundColor: colors.hairline }]} />
            <Reveal style={styles.prompt}>
              <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>PRACTICE</Text>
              <Text
                maxFontSizeMultiplier={1.16}
                style={[styles.title, compact && styles.compactTitle, { color: colors.text }]}>
                What are you{`\n`}walking into?
              </Text>
              <Text maxFontSizeMultiplier={1.3} style={[styles.guidance, { color: colors.textSecondary }]}>
                Describe what’s coming. We’ll find the part worth practicing.
              </Text>
              {activeMission ? (
                <Pressable
                  accessibilityHint="Open your real-world debrief"
                  accessibilityRole="button"
                  onPress={() => router.push('/debrief')}
                  style={[styles.checkIn, { borderTopColor: colors.hairline }]}>
                  <View>
                    <Text style={[styles.checkInLabel, { color: colors.textTertiary }]}>BACK FROM IT?</Text>
                    <Text style={[styles.checkInTitle, { color: colors.text }]}>How did it go?</Text>
                  </View>
                  <Text style={[styles.checkInArrow, { color: colors.text }]}>→</Text>
                </Pressable>
              ) : null}
            </Reveal>
          </Animated.View>
          <View style={styles.composerSpace} />
        </Screen>
      </BlurTargetView>

      <FocusBlurBackdrop
        accessibilityLabel="Close situation editor"
        active={composerFocused}
        animatedStyle={backdropStyle}
        blurTarget={focusBlurTargetRef}
        isDark={isDark}
        onDismiss={() => {
          Keyboard.dismiss();
          composerRef.current?.blur();
          handleComposerFocusChange(false);
        }}
        style={styles.backdrop}
      />

      <Animated.View
        onLayout={(event) => {
          const nextY = event.nativeEvent.layout.y;
          currentComposerY.set(nextY);
          if (!focusedRef.current) composerY.set(nextY);
          composerHeight.set(event.nativeEvent.layout.height);
        }}
        style={[styles.composerWrap, composerStyle]}>
        <Reveal delay={110}>
          <SituationComposer
            ref={composerRef}
            onChangeText={setText}
            onFocusChange={handleComposerFocusChange}
            onSubmit={submit}
            value={draft.text}
          />
        </Reveal>
        <Animated.View pointerEvents="none" style={[styles.supportingCopyWrap, supportingCopyStyle]}>
          <Text style={[styles.supportingCopy, { color: colors.textSecondary }]}>
            We’ll find the part worth practicing
          </Text>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  background: { flex: 1 },
  screen: { paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight + space.sm },
  homeContent: { flex: 1 },
  composerSpace: { height: 126 + space.sm },
  thresholdLine: { width: 34, height: 1, marginTop: space.xl },
  prompt: { flex: 1, justifyContent: 'center', paddingTop: space.xl, paddingBottom: space.md },
  eyebrow: { ...type.eyebrow, marginBottom: space.lg },
  title: { ...type.display, marginBottom: space.lg },
  compactTitle: { fontSize: 45, lineHeight: 48 },
  guidance: { ...type.body, maxWidth: 350 },
  checkIn: {
    minHeight: 68,
    marginTop: space.xl,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  checkInLabel: { ...type.eyebrow, marginBottom: space.xxs },
  checkInTitle: { ...type.bodyStrong },
  checkInArrow: { fontSize: 22, lineHeight: 24 },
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
