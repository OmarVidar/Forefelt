import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
  const { colors } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { draft, setText } = useSituationDraft();
  const draftTextRef = useRef(draft.text);
  const setTextRef = useRef(setText);
  const { state: activeMissionState } = useActiveMissionState();
  const [composerFocused, setComposerFocused] = useState(false);
  const composerRef = useRef<SituationComposerHandle>(null);
  const focusedRef = useRef(false);
  const focusedAtRef = useRef(0);
  const navigationPendingRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const focusProgress = useSharedValue(0);
  const activeMission =
    activeMissionState.status === 'available' ? activeMissionState.mission : null;

  const handleComposerFocusChange = useCallback((focused: boolean) => {
    if (focused) {
      focusedAtRef.current = Date.now();
    }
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

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 1], [1, 0.56]),
  }));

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
    <Screen edges={['top', 'left', 'right']}>
      <Animated.View style={backgroundStyle}>
        <ForefeltHeader title="Practice" />
      </Animated.View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: (layout.tabBarHeight ?? 80) + insets.bottom + space['2xl'] },
        ]}
        contentInsetAdjustmentBehavior="never"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <Animated.View style={[styles.headingBlock, backgroundStyle]}>
          <Reveal>
            <Text style={[styles.heading, { color: colors.text }]}>
              What are you walking into?
            </Text>
            <Text style={[styles.supporting, { color: colors.textSecondary }]}>
              Describe what’s coming. We’ll practice the part that matters most.
            </Text>
          </Reveal>
        </Animated.View>

        <View style={styles.composerBlock}>
          <SituationComposer
            ref={composerRef}
            onChangeText={setText}
            onFocusChange={handleComposerFocusChange}
            onSubmit={submit}
            value={draft.text}
          />
        </View>

        <Animated.View style={[styles.startingBlock, backgroundStyle]}>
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
        </Animated.View>

        {activeMission ? (
          <Animated.View style={backgroundStyle}>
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
          </Animated.View>
        ) : null}
      </ScrollView>
    </Screen>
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
  composerBlock: {
    zIndex: 2,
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
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
