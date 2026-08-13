import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';
import type { PerceptionResult } from '@/features/perception/model';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { buildPerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import { perceptionSignal } from '@/features/perception/result-signal';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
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
  const [error, setError] = useState<string | null>(null);
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [savingOutcome, setSavingOutcome] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!testId) {
      setError('That ask could not be found.');
      setLoading(false);
      return;
    }
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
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

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.scrollContent} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.refresh}>
            <Text style={[styles.refreshLabel, { color: colors.textSecondary }]}>Refresh</Text>
          </Pressable>
        </View>

        <Reveal style={styles.hero}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>HOW IT LANDED</Text>
          <Text style={[styles.headline, { color: colors.text }]}>{signal?.headline}</Text>
          <Text accessibilityLiveRegion="polite" style={[styles.sample, { color: colors.textSecondary }]}>{signal?.detail}</Text>
          <Text style={[styles.audience, { color: colors.textTertiary }]}>With {result.audience.description}</Text>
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
              resultByOption={result.media.length === 2 ? resultByOption : undefined}
            />
          </View>
        ) : null}

        <View style={styles.breakdown}>
          {result.options.map((option) => (
            <View key={option.id} style={styles.resultRow}>
              <View style={styles.resultLabels}>
                <Text style={[styles.optionLabel, { color: colors.text }]}>{option.label}</Text>
                <Text style={[styles.optionValue, { color: colors.textSecondary }]}>{option.count} · {option.percentage}%</Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.surfaceStrong }]}>
                <View style={[styles.fill, { backgroundColor: colors.text, width: `${option.percentage}%` }]} />
              </View>
            </View>
          ))}
        </View>

        {parentResult ? (
          <View style={[styles.comparison, { borderTopColor: colors.hairline, borderBottomColor: colors.hairline }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>VERSION SHIFT</Text>
            <VersionSignal label={`Version ${parentResult.versionNumber}`} result={parentResult} />
            <VersionSignal label={`Version ${result.versionNumber}`} result={result} />
          </View>
        ) : null}

        {result.media.length === 0 ? (
          <View style={[styles.contentCard, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>{result.testType === 'ab_choice' ? 'VERSION A' : 'YOU ASKED'}</Text>
            <Text style={[styles.content, { color: colors.text }]}>{result.contentA}</Text>
            {result.contentB ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
                <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>VERSION B</Text>
                <Text style={[styles.content, { color: colors.text }]}>{result.contentB}</Text>
              </>
            ) : null}
          </View>
        ) : null}

        {error ? <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}

        <View style={styles.actions}>
          <Button label="Practice what happens next" onPress={rehearse} disabled={result.sampleSize === 0} />
          <Button label="Try another version" onPress={revise} variant="secondary" showArrow={false} />
          {result.outcome ? (
            <Text style={[styles.savedOutcome, { color: colors.textSecondary }]}>What happened is saved.</Text>
          ) : outcomeOpen ? (
            <View style={styles.outcomes}>
              <Text style={[styles.outcomeTitle, { color: colors.text }]}>How did it actually go?</Text>
              <Button disabled={savingOutcome} label="Better than expected" onPress={() => void saveOutcome('better_than_expected')} variant="secondary" showArrow={false} />
              <Button disabled={savingOutcome} label="About as expected" onPress={() => void saveOutcome('about_as_expected')} variant="secondary" showArrow={false} />
              <Button disabled={savingOutcome} label="Worse than expected" onPress={() => void saveOutcome('worse_than_expected')} variant="secondary" showArrow={false} />
            </View>
          ) : (
            <Button label="I did it" onPress={() => setOutcomeOpen(true)} variant="quiet" showArrow={false} />
          )}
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
  topBar: { paddingTop: space.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refresh: { minHeight: 48, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' },
  refreshLabel: { ...type.caption },
  hero: { paddingTop: space['4xl'], paddingBottom: space['4xl'] },
  eyebrow: { ...type.eyebrow, marginBottom: space.lg },
  headline: { ...type.display, fontSize: 45, lineHeight: 49, maxWidth: 540 },
  sample: { ...type.body, marginTop: space.lg },
  audience: { ...type.caption, marginTop: space.xs },
  breakdown: { gap: space.xl, marginBottom: space['4xl'] },
  mediaResult: { marginBottom: space['4xl'] },
  comparison: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: space.xl, marginBottom: space['4xl'], gap: space.lg },
  versionSignal: { gap: space.xxs },
  versionLabel: { ...type.caption },
  versionRead: { ...type.bodyStrong },
  versionSample: { ...type.caption },
  resultRow: { gap: space.sm },
  resultLabels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  optionLabel: { ...type.bodyStrong, flex: 1 },
  optionValue: { ...type.caption },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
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
