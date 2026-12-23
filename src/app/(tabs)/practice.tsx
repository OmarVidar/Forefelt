import { BlurTargetView } from 'expo-blur';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FocusBlurBackdrop } from '@/components/core/focus-blur-backdrop';
import { ForefeltHeader } from '@/components/core/forefelt-header';
import { Screen } from '@/components/core/screen';
import { fonts, layout, opacity, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { isPerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import { useActiveMissionState } from '@/features/rehearsal/active-mission-provider';
import {
  SituationComposer,
  type SituationComposerHandle,
} from '@/features/situation/components/situation-composer';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { selectionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

const DEFAULT_COMPOSER_HEIGHT = 198;
const DEFAULT_HEADER_HEIGHT = 52;
const DEFAULT_SPACER_Y = 196;

const STARTING_POINTS: { label: string; prompt: string }[] = [
  {
    label: 'First date',
    prompt:
      'I have a first date tonight and want to feel relaxed, keep the conversation natural, and avoid overthinking.',
  },
  {
    label: 'Interview',
    prompt:
      'I have an important job interview coming up and want to practice sounding calm, direct, and confident on tough questions.',
  },
  {
    label: 'Difficult chat',
    prompt:
      'I need to have an honest, difficult conversation with someone close to me without getting defensive or shutting down.',
  },
];

export default function PracticeScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { draft, setText } = useSituationDraft();
  const draftTextRef = useRef(draft.text);
  const setTextRef = useRef(setText);
  const { state: activeMissionState } = useActiveMissionState();
  const [composerFocused, setComposerFocused] = useState(false);
  const [composerSlotHeight, setComposerSlotHeight] = useState(DEFAULT_COMPOSER_HEIGHT);
  const composerRef = useRef<SituationComposerHandle>(null);
  const focusBlurTargetRef = useRef<View>(null);
  const focusedRef = useRef(false);
  const focusedAtRef = useRef(0);
  const navigationPendingRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const keyboard = useReanimatedKeyboardAnimation();
  const screenFocused = useSharedValue(true);
  const focusProgress = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const headerHeight = useSharedValue(DEFAULT_HEADER_HEIGHT);
  const spacerY = useSharedValue(DEFAULT_SPACER_Y);
  const composerHeight = useSharedValue(DEFAULT_COMPOSER_HEIGHT);
  const baseRootHeight = useSharedValue(windowHeight);
  const currentRootHeight = useSharedValue(windowHeight);
  const activeMission =
    activeMissionState.status === 'available' ? activeMissionState.mission : null;

  const handleComposerFocusChange = useCallback((focused: boolean) => {
    if (focused) {
      focusedAtRef.current = Date.now();
    }
    focusedRef.current = focused;
    setComposerFocused(focused);
  }, []);

  const dismissComposerFocus = useCallback(() => {
    Keyboard.dismiss();
    composerRef.current?.blur();
    handleComposerFocusChange(false);
  }, [handleComposerFocusChange]);

  useEffect(() => {
    draftTextRef.current = draft.text;
  }, [draft.text]);

  useEffect(() => {
    setTextRef.current = setText;
  }, [setText]);

  useEffect(() => {
    focusProgress.set(
      withTiming(composerFocused ? 1 : 0, {
        duration: reducedMotion ? 130 : 280,
        easing: Easing.bezier(0.22, 0.72, 0.2, 1),
      }),
    );
    return () => cancelAnimation(focusProgress);
  }, [composerFocused, focusProgress, reducedMotion]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subscription = Keyboard.addListener(eventName, () => {
      if (!focusedRef.current) return;
      if (Date.now() - focusedAtRef.current < 300) return;
      composerRef.current?.blur();
      handleComposerFocusChange(false);
    });
    return () => subscription.remove();
  }, [handleComposerFocusChange]);

  // Re-anchor baseline height after returning from background so Android resize
  // modes never cause stale keyboard overlap calculations.
  useEffect(() => {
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
  }, [baseRootHeight, currentRootHeight]);

  const handleRootLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = Math.round(event.nativeEvent.layout.height);
      if (nextHeight <= 0) return;
      currentRootHeight.set(nextHeight);
      if (Math.abs(keyboard.height.get()) < 8 && !Keyboard.isVisible()) {
        baseRootHeight.set(nextHeight);
      }
    },
    [baseRootHeight, currentRootHeight, keyboard.height],
  );

  const handleHeaderLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const h = Math.round(event.nativeEvent.layout.height);
      if (h > 0) headerHeight.set(h);
    },
    [headerHeight],
  );

  const handleSpacerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const y = Math.round(event.nativeEvent.layout.y);
      if (y >= 0) spacerY.set(y);
    },
    [spacerY],
  );

  const handleComposerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const h = Math.round(event.nativeEvent.layout.height);
      if (h <= 0) return;
      composerHeight.set(h);
      setComposerSlotHeight((prev) => (Math.abs(prev - h) >= 1 ? h : prev));
    },
    [composerHeight],
  );

  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: focusProgress.value,
  }));

  const insetsTop = insets.top;
  const composerAnimatedStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -keyboard.height.value);
    const nativeShrink =
      baseRootHeight.value > 0 && currentRootHeight.value > 0
        ? Math.max(0, baseRootHeight.value - currentRootHeight.value)
        : 0;
    const effectiveKbHeight = Math.max(0, kbHeight - nativeShrink);
    const viewportHeight =
      currentRootHeight.value > 0 ? currentRootHeight.value : windowHeight;
    const keyboardTop = viewportHeight - effectiveKbHeight;
    const restTop = insetsTop + headerHeight.value + spacerY.value - scrollY.value;

    if (!screenFocused.value && focusProgress.value === 0) {
      return { transform: [{ translateY: restTop }] };
    }

    const kbProgress = Math.max(0, Math.min(1, keyboard.progress.value));
    const engagement = Math.max(focusProgress.value, kbProgress);
    const restBottom = restTop + composerHeight.value;
    // Lift both the glassy writing field and the Start practice button clear of the
    // keyboard with generous breathing room, plus a subtle upward focus lift.
    const kbFactor = Math.min(1, effectiveKbHeight / 16);
    const overlapLift = Math.max(0, restBottom - (keyboardTop - 20)) * kbFactor;
    const focusNudge = 28 * engagement;
    const rawTop = restTop - Math.max(overlapLift, focusNudge);
    const clampedTop = Math.max(insetsTop + 16, rawTop);
    const finalY = rawTop + (clampedTop - rawTop) * engagement;

    return {
      transform: [{ translateY: finalY }],
    };
  }, [insetsTop, windowHeight]);

  useFocusEffect(
    useCallback(() => {
      screenFocused.set(true);
      navigationPendingRef.current = false;
      if (isPerceptionRehearsalHandoff(draftTextRef.current)) setTextRef.current('');

      return () => {
        screenFocused.set(false);
        Keyboard.dismiss();
        composerRef.current?.blur();
        handleComposerFocusChange(false);
      };
    }, [handleComposerFocusChange, screenFocused]),
  );

  const submit = () => {
    if (navigationPendingRef.current) return;
    const characterCount = draft.text.trim().length;
    if (!characterCount) return;
    analytics.track('situation_created', {
      input_method: 'text',
      character_count: characterCount,
    });
    handleComposerFocusChange(false);
    navigationPendingRef.current = true;
    requestAnimationFrame(() => router.push('/situation/review'));
  };

  const pickStartingPoint = (prompt: string) => {
    selectionHaptic();
    setText(prompt);
    composerRef.current?.focus();
  };

  return (
    <View
      onLayout={handleRootLayout}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <BlurTargetView ref={focusBlurTargetRef} style={styles.background}>
        <View
          pointerEvents={composerFocused ? 'none' : 'auto'}
          style={styles.background}>
          <Screen edges={['top', 'left', 'right']}>
            <View onLayout={handleHeaderLayout}>
              <ForefeltHeader title="Practice" />
            </View>

            <Animated.ScrollView
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: (layout.tabBarHeight ?? 80) + insets.bottom + space['2xl'] },
              ]}
              contentInsetAdjustmentBehavior="never"
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              onScroll={handleScroll}
              scrollEventThrottle={16}
              showsVerticalScrollIndicator={false}>
              <View style={styles.headingBlock}>
                <Reveal>
                  <Text style={[styles.heading, { color: colors.text }]}>
                    What are you walking into?
                  </Text>
                  <Text style={[styles.supporting, { color: colors.textSecondary }]}>
                    Describe what’s coming. We’ll practice the part that matters most.
                  </Text>
                </Reveal>
              </View>

              <View
                onLayout={handleSpacerLayout}
                pointerEvents="none"
                style={{ height: composerSlotHeight }}
              />

              <View style={styles.startingBlock}>
                <Text style={[styles.startingLabel, { color: colors.textTertiary }]}>
                  Need a starting point?
                </Text>
                <View style={styles.suggestionsRow}>
                  {STARTING_POINTS.map((item) => (
                    <Pressable
                      key={item.label}
                      accessibilityLabel={`Start with ${item.label}`}
                      accessibilityRole="button"
                      onPress={() => pickStartingPoint(item.prompt)}
                      style={({ pressed }) => [
                        styles.suggestionChip,
                        { borderColor: colors.border },
                        pressed && styles.pressed,
                      ]}>
                      <Text style={[styles.suggestionText, { color: colors.textSecondary }]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {activeMission ? (
                <Pressable
                  accessibilityHint="Open your real-world reflection"
                  accessibilityRole="button"
                  onPress={() => router.push('/debrief')}
                  style={({ pressed }) => [
                    styles.checkIn,
                    { borderTopColor: colors.hairline },
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.checkInCopy}>
                    <Text style={[styles.checkInLabel, { color: colors.textTertiary }]}>
                      Back from it?
                    </Text>
                    <Text style={[styles.checkInTitle, { color: colors.text }]}>
                      How did it go?
                    </Text>
                  </View>
                  <Text style={[styles.checkInArrow, { color: colors.textSecondary }]}>→</Text>
                </Pressable>
              ) : null}
            </Animated.ScrollView>
          </Screen>
        </View>
      </BlurTargetView>

      <FocusBlurBackdrop
        accessibilityLabel="Close practice editor"
        active={composerFocused}
        animatedStyle={backdropStyle}
        blurTarget={focusBlurTargetRef}
        isDark={isDark}
        onDismiss={dismissComposerFocus}
        style={styles.backdrop}
      />

      <Animated.View
        onLayout={handleComposerLayout}
        style={[styles.composerOverlay, composerAnimatedStyle]}>
        <View style={styles.composerInner}>
          <SituationComposer
            ref={composerRef}
            focused={composerFocused}
            onChangeText={setText}
            onFocusChange={handleComposerFocusChange}
            onSubmit={submit}
            value={draft.text}
          />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  background: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: layout.gutter,
    paddingTop: space['2xl'],
    gap: space['2xl'],
  },
  headingBlock: {
    gap: space.sm,
  },
  heading: {
    ...type.display,
    fontSize: 34,
    lineHeight: 38,
    maxWidth: 340,
  },
  supporting: {
    ...type.body,
    maxWidth: 320,
  },
  composerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    alignItems: 'center',
  },
  composerInner: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    paddingHorizontal: layout.gutter,
  },
  startingBlock: {
    gap: space.sm,
    paddingTop: space.xs,
  },
  startingLabel: {
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 17,
  },
  suggestionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  suggestionChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  suggestionText: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 17,
  },
  checkIn: {
    marginTop: space.sm,
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  checkInCopy: {
    gap: 2,
  },
  checkInLabel: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 16,
  },
  checkInTitle: {
    ...type.bodyStrong,
    fontSize: 16,
  },
  checkInArrow: {
    fontSize: 19,
    lineHeight: 22,
  },
  backdrop: {
    zIndex: 1,
    elevation: 0,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
