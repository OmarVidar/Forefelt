import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { ForefeltMark } from '@/components/core/forefelt-mark';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';
import {
  cleanupRegisteredPerceptionMedia,
  uploadAndRegisterPerceptionMedia,
} from '@/features/perception/media';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { audienceDisplayName } from '@/features/perception/presentation';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { goLiveHaptic } from '@/lib/haptics';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

export default function PerceptionConfirmScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { status } = useEntrySession();
  const reducedMotion = useReducedMotion();
  const {
    submission,
    interpretation,
    registeredMedia,
    begin,
    setInterpretation,
    setRegisteredMedia,
  } = usePerceptionDraft();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(!interpretation);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingContext, setEditingContext] = useState(false);
  const [contextText, setContextText] = useState('');
  const requestSequence = useRef(0);
  const sendProgress = useSharedValue(0);

  useEffect(() => {
    sendProgress.set(withTiming(launching ? 1 : 0, {
      duration: reducedMotion ? 120 : 520,
      easing: Easing.out(Easing.cubic),
    }));
  }, [launching, reducedMotion, sendProgress]);

  const sendingStyle = useAnimatedStyle(() => ({
    opacity: interpolate(sendProgress.value, [0, 1], [1, 0.68]),
    transform: [
      { translateY: interpolate(sendProgress.value, [0, 1], [0, -10]) },
      { scale: reducedMotion ? 1 : interpolate(sendProgress.value, [0, 1], [1, 0.982]) },
    ],
  }));

  useEffect(() => {
    if (!submission || interpretation || status !== 'authenticated') return;
    const currentSubmission = submission;
    const sequence = ++requestSequence.current;
    async function prepare() {
      const media =
        registeredMedia ??
        await uploadAndRegisterPerceptionMedia({
          media: currentSubmission.media,
          draftId: currentSubmission.idempotencyKey,
        });
      if (sequence !== requestSequence.current) return;

      const value = await forefeltApi.interpretPerception({
        idempotencyKey: currentSubmission.idempotencyKey,
        contentA: currentSubmission.contentA,
        contentB: currentSubmission.contentB,
        contextOverride: currentSubmission.contextOverride,
        media,
      });
      if (sequence !== requestSequence.current) return;
      setRegisteredMedia(media);
      setInterpretation(value);
      analytics.track('interpretation_completed', {
        test_type: value.interpretation.testType,
        clarification: value.interpretation.requiresClarification,
      });
    }

    void prepare()
      .then((value) => {
        void value;
      })
      .catch(() => {
        if (sequence !== requestSequence.current) return;
        setError(currentSubmission.media.length > 0
          ? 'Couldn’t prepare this. Your photo is still here.'
          : 'Couldn’t prepare this. Your words are still here.');
      })
      .finally(() => {
        if (sequence === requestSequence.current) setLoading(false);
      });
    return () => {
      requestSequence.current += 1;
    };
  }, [
    attempt,
    interpretation,
    registeredMedia,
    setInterpretation,
    setRegisteredMedia,
    status,
    submission,
  ]);

  if (!submission) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.replace('/(tabs)')} />
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Nothing to ask yet.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Start with what you’re deciding.</Text>
        </View>
        <PrimaryButton label="Ask people" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  if (status !== 'authenticated') {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.back()} />
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Real people need a real account.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Your ask stays private and your identity stays hidden.</Text>
        </View>
        <PrimaryButton label="Add an account" onPress={() => router.replace('/(tabs)/you')} />
      </Screen>
    );
  }

  const chooseClarification = (answer: string) => {
    analytics.track('clarification_requested', { answered: true });
    void cleanupRegisteredPerceptionMedia(registeredMedia);
    setLoading(true);
    setError(null);
    begin({
      contentA: submission.contentA,
      contentB: submission.contentB,
      contextOverride: answer,
      parentTestId: submission.parentTestId,
      media: submission.media,
    });
  };

  const changeContext = () => {
    const next = contextText.trim();
    if (!next) return;
    Keyboard.dismiss();
    setEditingContext(false);
    void cleanupRegisteredPerceptionMedia(registeredMedia);
    setLoading(true);
    setError(null);
    begin({
      contentA: submission.contentA,
      contentB: submission.contentB,
      contextOverride: next,
      parentTestId: submission.parentTestId,
      media: submission.media,
    });
  };

  const launch = async () => {
    if (!interpretation || launching) return;
    setLaunching(true);
    setError(null);
    goLiveHaptic();
    try {
      const result = await forefeltApi.launchPerceptionTest({
        idempotencyKey: submission.idempotencyKey,
        interpretationToken: interpretation.interpretationToken,
        parentTestId: submission.parentTestId,
      });
      analytics.track('test_launched', { test_type: interpretation.interpretation.testType });
      router.replace({ pathname: '/perception/results', params: { testId: result.testId } });
    } catch (caught) {
      if (caught instanceof ForefeltApiError && caught.code === 'invalid_interpretation') {
        setLoading(true);
        setInterpretation(null);
        setAttempt((value) => value + 1);
        return;
      }
      const message = caught instanceof Error ? caught.message : '';
      setError(message || 'Couldn’t launch this. Nothing was spent.');
    } finally {
      setLaunching(false);
    }
  };

  const humanQuestion = interpretation
    ? submission.media.length > 0
      ? submission.contentA.trim() || interpretation.interpretation.question
      : interpretation.interpretation.question.length > 90
        ? interpretation.interpretation.testType === 'ab_choice'
          ? 'Which one works better?'
          : 'How does this land?'
        : interpretation.interpretation.question
    : '';

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => {
          void cleanupRegisteredPerceptionMedia(registeredMedia);
          setRegisteredMedia(null);
          router.back();
        }} />
        <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>ASK PEOPLE</Text>
      </View>

      {loading ? (
        <View accessibilityLiveRegion="polite" style={styles.center}>
          <ForefeltMark size={54} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Finding what matters</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Shaping the clearest question.</Text>
        </View>
      ) : error && !interpretation ? (
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t prepare this one.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
          <Button
            label="Try again"
            onPress={() => {
              setError(null);
              setLoading(true);
              setAttempt((value) => value + 1);
            }}
          />
        </View>
      ) : interpretation?.interpretation.requiresClarification && interpretation.interpretation.clarification ? (
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>{interpretation.interpretation.clarification.question}</Text>
          <View style={styles.optionStack}>
            {interpretation.interpretation.clarification.options.map((option) => (
              <Button key={option} label={option} onPress={() => chooseClarification(option)} variant="secondary" showArrow={false} />
            ))}
          </View>
        </View>
      ) : interpretation ? (
        <Animated.View style={[styles.ready, sendingStyle]}>
          <ScrollView
            contentContainerStyle={styles.confirmation}
            contentInsetAdjustmentBehavior="never"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text style={[styles.title, { color: colors.text }]}>Here’s the read.</Text>
            {submission.media.length > 0 ? (
              <PerceptionMediaGrid
                items={submission.media.map((item) => ({
                  id: item.localId,
                  uri: item.uri,
                  width: item.width,
                  height: item.height,
                  option: item.option,
                }))}
                mode="review"
              />
            ) : (
              <View style={[styles.contentCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.content, { color: colors.text }]}>{interpretation.sanitizedContentA}</Text>
                {interpretation.sanitizedContentB ? (
                  <>
                    <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
                    <Text style={[styles.content, { color: colors.text }]}>{interpretation.sanitizedContentB}</Text>
                  </>
                ) : null}
              </View>
            )}
            <View style={[styles.readBlock, { borderBottomColor: colors.hairline }]}>
              <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>ASKING</Text>
              <Text style={[styles.question, { color: colors.text }]}>{humanQuestion}</Text>
            </View>
            <View style={styles.audienceRow}>
              <View style={styles.audienceCopy}>
                <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>HEARING FROM</Text>
                <Text style={[styles.audience, { color: colors.text }]}>
                  {audienceDisplayName(interpretation.interpretation.recommendedAudience)}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Change who this is for"
                accessibilityRole="button"
                onPress={() => setEditingContext((value) => !value)}
                style={styles.changeAction}>
                <Text style={[styles.change, { color: colors.textSecondary }]}>Change</Text>
              </Pressable>
            </View>
            {editingContext ? (
              <View style={[styles.contextEditor, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <TextInput
                  autoFocus
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  maxLength={80}
                  onChangeText={setContextText}
                  onSubmitEditing={changeContext}
                  placeholder="What’s the real context?"
                  placeholderTextColor={colors.textTertiary}
                  returnKeyType="done"
                  style={[styles.contextInput, { color: colors.text }]}
                  submitBehavior="submit"
                  value={contextText}
                />
              </View>
            ) : null}
            {interpretation.redactionsApplied ? (
              <Text style={[styles.redaction, { color: colors.textSecondary }]}>Private details were removed before sharing.</Text>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            {error ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
            <PrimaryButton label="Ask people" loading={launching} onPress={() => void launch()} />
            <Text style={[styles.footnote, { color: colors.textTertiary }]}>
              {submission.media.length > 0
                ? 'Matched people see this. Your identity stays hidden.'
                : 'Only the words above are shared. Your identity stays hidden.'}
            </Text>
          </View>
        </Animated.View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.md },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { ...type.eyebrow },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.lg },
  stateTitle: { ...type.title, textAlign: 'center' },
  body: { ...type.body, textAlign: 'center', maxWidth: 380 },
  optionStack: { width: '100%', gap: space.sm, marginTop: space.md },
  ready: { flex: 1 },
  confirmation: { paddingTop: space['2xl'], paddingBottom: space.xl },
  title: { ...type.display, fontSize: 46, lineHeight: 49, marginBottom: space.xl },
  contentCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, padding: space.xl },
  cardLabel: { ...type.eyebrow, marginBottom: space.sm },
  content: { ...type.body },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: space.lg },
  readBlock: { paddingVertical: space.xl, borderBottomWidth: StyleSheet.hairlineWidth },
  question: { ...type.title, fontSize: 28, lineHeight: 34 },
  audienceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.lg },
  audienceCopy: { flex: 1 },
  audience: { ...type.bodyStrong },
  changeAction: { minWidth: 56, minHeight: 48, alignItems: 'flex-end', justifyContent: 'center' },
  change: { ...type.caption },
  contextEditor: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, marginTop: space.md, paddingHorizontal: space.md },
  contextInput: { ...type.body, minHeight: 54 },
  redaction: { ...type.caption, marginTop: space.md },
  footer: { gap: space.sm, paddingTop: space.sm },
  error: { ...type.caption, textAlign: 'center' },
  footnote: { ...type.caption, textAlign: 'center' },
});
