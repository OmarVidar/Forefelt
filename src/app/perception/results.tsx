import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { HumanSignalState } from '@/features/perception/components/human-signal-state';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';
import type { PerceptionResult } from '@/features/perception/model';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { audienceDisplayName, resultOptionDisplayName } from '@/features/perception/presentation';
import { buildPerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import { perceptionSignal } from '@/features/perception/result-signal';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { confirmationHaptic, transitionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';

export default function PerceptionResultsScreen() {
  const { colors } = useForefeltTheme();
  const { testId } = useLocalSearchParams<{ testId?: string }>();
  const { begin } = usePerceptionDraft();
  const { setText: setSituationText } = useSituationDraft();
  const [result, setResult] = useState<PerceptionResult | null>(null);
  const [parentResult, setParentResult] = useState<PerceptionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [savingOutcome, setSavingOutcome] = useState(false);
  const previousSampleSize = useRef<number | null>(null);

  const load = useCallback(async (quiet = false, showRefresh = false) => {
    if (!testId) {
      setError('That ask could not be found.');
      setLoading(false);
      return;
    }
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    if (showRefresh) setRefreshing(true);
    try {
      const value = await forefeltApi.perceptionResults(testId);
      setResult(value);
      if (!quiet) {
        setParentResult(
          value.parentTestId
            ? await forefeltApi.perceptionResults(value.parentTestId).catch(() => null)
            : null,
        );
      }
      if (!quiet) analytics.track('result_viewed', { sample_size: value.sampleSize, status: value.status });
    } catch {
      if (!quiet) setError('Couldn’t load these results. Try again.');
    } finally {
      if (!quiet) setLoading(false);
      if (showRefresh) setRefreshing(false);
    }
  }, [testId]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  useEffect(() => {
    if (!result || result.status !== 'collecting') return undefined;
    const interval = setInterval(() => void load(true), 8_000);
    return () => clearInterval(interval);
  }, [load, result]);

  useEffect(() => {
    if (!result) return;
    const previous = previousSampleSize.current;
    if (previous === 0 && result.sampleSize > 0) confirmationHaptic();
    else if (previous !== null && previous < 3 && result.sampleSize >= 3) transitionHaptic();
    previousSampleSize.current = result.sampleSize;
  }, [result]);

  const signal = useMemo(() => result ? perceptionSignal(result) : null, [result]);
  const resultByOption = useMemo(() => {
    if (!result) return {};
    return Object.fromEntries(
      result.options.map((option) => [
        option.id,
        {
          count: option.count,
          percentage: option.percentage,
          label: option.label,
        },
      ]),
    );
  }, [result]);

  const revise = () => {
    if (!result) return;
    begin({
      contentA: result.contentA,
      contentB: result.contentB,
      contextOverride: result.displayContext,
      parentTestId: result.id,
      media: [],
    });
    analytics.track('test_revised', { test_type: result.testType });
    router.push('/perception/revise');
  };

  const rehearse = () => {
    if (!result || !signal) return;
    transitionHaptic();
    setSituationText(buildPerceptionRehearsalHandoff(result));
    analytics.track('rehearsal_started_from_result', { sample_size: result.sampleSize });
    router.push('/situation/review');
  };

  const saveOutcome = async (outcome: 'better_than_expected' | 'about_as_expected' | 'worse_than_expected') => {
    if (!result || savingOutcome) return;
    setSavingOutcome(true);
    try {
      await forefeltApi.recordPerceptionOutcome(result.id, outcome);
      setResult({ ...result, outcome });
      setOutcomeOpen(false);
      analytics.track('real_world_action_completed', { outcome });
    } catch {
      setError('Couldn’t save what happened. Try again.');
    } finally {
      setSavingOutcome(false);
    }
  };

  if (loading && !result) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.back()} />
        <View style={styles.center}><Text style={[styles.stateTitle, { color: colors.text }]}>Reading the signal</Text></View>
      </Screen>
    );
  }

  if (!result) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.back()} />
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t load this result.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
          <Button label="Try again" onPress={() => void load()} variant="secondary" showArrow={false} />
        </View>
      </Screen>
    );
  }

  const mediaQuestion = /^photo [ab]$/iu.test(result.contentA.trim())
    ? null
    : result.contentA;

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="never"
        refreshControl={(
          <RefreshControl
            onRefresh={() => void load(true, true)}
            refreshing={refreshing}
            tintColor={colors.text}
          />
        )}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
        </View>

        <Reveal style={styles.hero}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>
            {result.sampleSize === 0 ? 'OUT THERE' : 'HERE’S THE READ.'}
          </Text>
          <Text style={[styles.headline, { color: colors.text }]}>{signal?.headline}</Text>
          <Text accessibilityLiveRegion="polite" style={[styles.sample, { color: colors.textSecondary }]}>{signal?.detail}</Text>
          <Text style={[styles.audience, { color: colors.textTertiary }]}>With {audienceDisplayName(result.audience)}</Text>
          {result.media.length > 0 && mediaQuestion ? (
            <Text style={[styles.decisionQuestion, { color: colors.text }]}>{mediaQuestion}</Text>
          ) : null}
        </Reveal>

        {result.media.length > 0 ? (
          <View style={styles.mediaResult}>
            <PerceptionMediaGrid
              items={result.media.map((item) => ({
                id: item.id,
                url: item.url,
                width: item.width,
                height: item.height,
                option: item.option,
              }))}
              mode={result.sampleSize === 0 ? 'waiting' : 'result'}
              resultByOption={
                result.sampleSize > 0 && result.media.length === 2
                  ? resultByOption
                  : undefined
              }
            />
          </View>
        ) : null}

        {result.sampleSize === 0 ? (
          <View style={styles.waitingSignal}>
            <HumanSignalState variant="waiting" />
            <Text style={[styles.waitingTrust, { color: colors.textSecondary }]}>Results change only when a real person answers.</Text>
          </View>
        ) : result.media.length !== 2 || result.testType !== 'ab_choice' ? (
          <View style={[styles.breakdown, { borderTopColor: colors.hairline }]}>
            {result.options.map((option) => (
              <View key={option.id} style={styles.resultRow}>
                <Text style={[styles.optionLabel, { color: colors.text }]}>
                  {resultOptionDisplayName(result, option)}
                </Text>
                <Text style={[styles.optionValue, { color: colors.textSecondary }]}>
                  {option.percentage}% · {option.count} {option.count === 1 ? 'person' : 'people'}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {parentResult ? (
          <View style={[styles.comparison, { borderTopColor: colors.hairline, borderBottomColor: colors.hairline }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>VERSION SHIFT</Text>
            <VersionSignal label={`Version ${parentResult.versionNumber}`} result={parentResult} />
            <VersionSignal label={`Version ${result.versionNumber}`} result={result} />
          </View>
        ) : null}

        {result.media.length === 0 ? (
          <View style={[styles.contentCard, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>{result.testType === 'ab_choice' ? 'THIS' : 'YOU ASKED'}</Text>
            <Text style={[styles.content, { color: colors.text }]}>{result.contentA}</Text>
            {result.contentB ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
                <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>THAT</Text>
                <Text style={[styles.content, { color: colors.text }]}>{result.contentB}</Text>
              </>
            ) : null}
          </View>
        ) : null}

        {error ? <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}

        <View style={styles.actions}>
          {result.sampleSize === 0 ? (
            <Button label="Keep using Forefelt" onPress={() => router.replace('/(tabs)')} variant="quiet" showArrow={false} />
          ) : (
            <>
              {result.sampleSize >= 3 ? <Button label="Practice what happens next" onPress={rehearse} /> : null}
              <Button label="Try another version" onPress={revise} variant="secondary" showArrow={false} />
            </>
          )}
          {result.sampleSize >= 3 && result.outcome ? (
            <Text style={[styles.savedOutcome, { color: colors.textSecondary }]}>What happened is saved.</Text>
          ) : result.sampleSize >= 3 && outcomeOpen ? (
            <View style={styles.outcomes}>
              <Text style={[styles.outcomeTitle, { color: colors.text }]}>How did it actually go?</Text>
              <Button disabled={savingOutcome} label="Better than expected" onPress={() => void saveOutcome('better_than_expected')} variant="secondary" showArrow={false} />
              <Button disabled={savingOutcome} label="About as expected" onPress={() => void saveOutcome('about_as_expected')} variant="secondary" showArrow={false} />
              <Button disabled={savingOutcome} label="Worse than expected" onPress={() => void saveOutcome('worse_than_expected')} variant="secondary" showArrow={false} />
            </View>
          ) : result.sampleSize >= 3 ? (
            <Button label="I went with it" onPress={() => setOutcomeOpen(true)} variant="quiet" showArrow={false} />
          ) : null}
        </View>
      </ScrollView>
    </Screen>
  );
}

function VersionSignal({ label, result }: { label: string; result: PerceptionResult }) {
  const { colors } = useForefeltTheme();
  const signal = perceptionSignal(result);
  return (
    <View style={styles.versionSignal}>
      <Text style={[styles.versionLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.versionRead, { color: colors.text }]}>{signal.headline}</Text>
      <Text style={[styles.versionSample, { color: colors.textTertiary }]}>{result.sampleSize} real {result.sampleSize === 1 ? 'response' : 'responses'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.md },
  scrollContent: { paddingHorizontal: layout.gutter, paddingBottom: space['5xl'] },
  topBar: { paddingTop: space.sm, flexDirection: 'row', alignItems: 'center' },
  hero: { paddingTop: space['2xl'], paddingBottom: space['2xl'] },
  eyebrow: { ...type.eyebrow, marginBottom: space.md },
  headline: { ...type.display, fontSize: 45, lineHeight: 49, maxWidth: 540 },
  sample: { ...type.body, marginTop: space.md },
  audience: { ...type.caption, marginTop: space.xs },
  decisionQuestion: { ...type.bodyStrong, fontSize: 19, lineHeight: 25, marginTop: space.lg },
  breakdown: { gap: space.md, marginBottom: space['3xl'], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.xl },
  mediaResult: { marginBottom: space.xl },
  waitingSignal: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg, marginBottom: space['2xl'] },
  waitingTrust: { ...type.caption, textAlign: 'center', maxWidth: 290 },
  comparison: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: space.xl, marginBottom: space['4xl'], gap: space.lg },
  versionSignal: { gap: space.xxs },
  versionLabel: { ...type.caption },
  versionRead: { ...type.bodyStrong },
  versionSample: { ...type.caption },
  resultRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md },
  optionLabel: { ...type.bodyStrong, flex: 1 },
  optionValue: { ...type.caption },
  contentCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, padding: space.xl },
  cardLabel: { ...type.eyebrow, marginBottom: space.sm },
  content: { ...type.body },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: space.xl },
  actions: { gap: space.sm, marginTop: space['3xl'] },
  outcomes: { gap: space.sm, marginTop: space.lg },
  outcomeTitle: { ...type.bodyStrong, textAlign: 'center', marginBottom: space.sm },
  savedOutcome: { ...type.caption, textAlign: 'center', marginTop: space.md },
  error: { ...type.caption, textAlign: 'center', marginTop: space.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  stateTitle: { ...type.title, textAlign: 'center' },
  body: { ...type.body, textAlign: 'center' },
});
