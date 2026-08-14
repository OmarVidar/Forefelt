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
import { isPerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import { type ActiveMission, readActiveMission } from '@/features/rehearsal/training-repository';
import {
  SituationComposer,
  type SituationComposerHandle,
} from '@/features/situation/components/situation-composer';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

const FOCUSED_SUPPORT_HEIGHT = 40;

export default function PracticeScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { ownerKey } = useEntrySession();
  const { draft, setText } = useSituationDraft();
  const draftTextRef = useRef(draft.text);
  const setTextRef = useRef(setText);
  const [activeMission, setActiveMission] = useState<ActiveMission | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const composerRef = useRef<SituationComposerHandle>(null);
  const focusedRef = useRef(false);
  const navigationPendingRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const keyboard = useAnimatedKeyboard();
  const focusProgress = useSharedValue(0);
  const containerHeight = useSharedValue(0);
  const composerY = useSharedValue(0);
  const composerHeight = useSharedValue(126);
  const compact = width < 380 || height < 720;

  useEffect(() => {
    draftTextRef.current = draft.text;
  }, [draft.text]);

  useEffect(() => {
    setTextRef.current = setText;
  }, [setText]);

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
      navigationPendingRef.current = false;
      let active = true;
      if (isPerceptionRehearsalHandoff(draftTextRef.current)) setTextRef.current('');

      if (!ownerKey) {
        setActiveMission(null);
      } else {
        void readActiveMission(ownerKey).then((mission) => {
          if (active) setActiveMission(mission);
        });
      }

      return () => {
        active = false;
        Keyboard.dismiss();
        focusedRef.current = false;
        setComposerFocused(false);
      };
    }, [ownerKey]),
  );

  const submit = () => {
    if (navigationPendingRef.current) return;
    const characterCount = draft.text.trim().length;
    if (!characterCount) return;
    analytics.track('situation_created', { input_method: 'text', character_count: characterCount });
    focusedRef.current = false;
    setComposerFocused(false);
    navigationPendingRef.current = true;
    requestAnimationFrame(() => router.push('/situation/review'));
  };

  return (
    <View
      onLayout={(event) => containerHeight.set(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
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
          <SituationComposer
            ref={composerRef}
            onChangeText={setText}
            onFocusChange={setComposerFocused}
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
    <Animated.View
      pointerEvents={active ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, styles.backdrop, animatedStyle]}>
      <BlurView
        blurMethod="dimezisBlurViewSdk31Plus"
        intensity={68}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
      />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: isDark ? 'rgba(0,0,0,0.12)' : 'rgba(244,243,239,0.1)' },
        ]}
      />
      <Pressable
        accessibilityLabel="Close situation editor"
        accessibilityRole="button"
        onPress={onDismiss}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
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
