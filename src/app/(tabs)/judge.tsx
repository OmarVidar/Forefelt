import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';
import type { JudgeTest } from '@/features/perception/model';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';

type LoadState = 'loading' | 'ready' | 'empty' | 'error';

function currentTimeMs() {
  return Date.now();
}

export default function JudgeScreen() {
  const { colors } = useForefeltTheme();
  const { status, providers } = useEntrySession();
  const [test, setTest] = useState<JudgeTest | null>(null);
  const [attentionBalance, setAttentionBalance] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [submitting, setSubmitting] = useState(false);
  const [pendingOptionId, setPendingOptionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const exposedAt = useRef(0);

  const loadNext = useCallback(async () => {
    if (status !== 'authenticated') return;
    const sequence = ++requestSequence.current;
    setLoadState('loading');
    setError(null);
    try {
      const value = await forefeltApi.nextPerceptionTest();
      if (sequence !== requestSequence.current) return;
      setTest(value.test);
      setAttentionBalance(value.attentionBalance);
      setPendingOptionId(null);
      exposedAt.current = currentTimeMs();
      setLoadState(value.test ? 'ready' : 'empty');
    } catch {
      if (sequence !== requestSequence.current) return;
      setLoadState('error');
      setError('Couldn’t find the next take. Try again.');
    }
  }, [status]);

  useFocusEffect(
    useCallback(() => {
      analytics.track('judge_opened');
      if (status === 'authenticated') void loadNext();
      return () => {
        requestSequence.current += 1;
      };
    }, [loadNext, status]),
  );

  const respond = async (optionId: string) => {
    if (!test || submitting) return;
    setSubmitting(true);
    setPendingOptionId(optionId);
    setError(null);
    try {
      const result = await forefeltApi.submitPerceptionResponse({
        testId: test.id,
        optionId,
        exposureDurationMs: Math.min(600_000, currentTimeMs() - exposedAt.current),
      });
      setAttentionBalance(result.attentionBalance);
      analytics.track('response_submitted', { test_type: test.testType });
      await loadNext();
    } catch {
      setPendingOptionId(null);
      setError('That response didn’t save. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const skip = async () => {
    if (!test || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await forefeltApi.skipPerceptionTest(test.id);
      await loadNext();
    } catch {
      setError('Couldn’t skip this one. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const report = (reason: Parameters<typeof forefeltApi.reportPerceptionTest>[1]) => {
    if (!test || submitting) return;
    setSubmitting(true);
    void forefeltApi
      .reportPerceptionTest(test.id, reason)
      .then(() => loadNext())
      .catch(() => setError('That report didn’t save. Try again.'))
      .finally(() => setSubmitting(false));
  };

  const openReport = () => {
    Alert.alert('Report this ask?', 'It will leave your queue while Forefelt reviews it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Private information', onPress: () => report('private_information') },
      { text: 'Unsafe or harmful', onPress: () => report('other'), style: 'destructive' },
    ]);
  };

  if (status !== 'authenticated') {
    return (
      <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>Your take matters.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Add an account to answer private, anonymous asks and earn human attention.</Text>
          {providers.apple || providers.google || providers.email ? <AuthOptions includeGuest={false} /> : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        alwaysBounceVertical={false}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}>
        <Reveal style={styles.header}>
          <View style={styles.headerTop}>
            <View>
              <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>JUDGE</Text>
              <Text style={[styles.title, { color: colors.text }]}>Give your take.</Text>
            </View>
            <View style={[styles.balance, { borderColor: colors.border }]}>
              <Text style={[styles.balanceValue, { color: colors.text }]}>{attentionBalance}</Text>
              <Text style={[styles.balanceLabel, { color: colors.textTertiary }]}>attention</Text>
            </View>
          </View>
        </Reveal>

        {loadState === 'loading' ? (
          <View accessibilityLiveRegion="polite" style={styles.center}>
            <Text style={[styles.stateTitle, { color: colors.text }]}>Finding someone who needs your take</Text>
          </View>
        ) : loadState === 'empty' ? (
          <View style={styles.center}>
            <Text style={[styles.stateTitle, { color: colors.text }]}>You’re caught up.</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>When another anonymous Ask matches you, it’ll appear here.</Text>
            <Button label="Check again" onPress={() => void loadNext()} variant="secondary" showArrow={false} />
          </View>
        ) : loadState === 'error' ? (
          <View style={styles.center}>
            <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t load an ask.</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
            <Button label="Try again" onPress={() => void loadNext()} variant="secondary" showArrow={false} />
          </View>
        ) : test ? (
          <Reveal key={test.id} style={styles.testWrap}>
            <View style={[styles.feedCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {test.media.length > 0 ? (
              <PerceptionMediaGrid
                compact={false}
                items={test.media.map((item) => ({
                  id: item.id,
                  url: item.url,
                  width: item.width,
                  height: item.height,
                  option: item.option,
                }))}
                selectedOption={pendingOptionId}
                onPressOption={
                  test.media.length === 2 && test.testType === 'ab_choice' && !submitting
                    ? (optionId) => void respond(optionId)
                    : undefined
                  }
              />
            ) : (
              <View style={styles.contentStack}>
                <ContentCard label={test.contentB ? 'THIS' : null} text={test.contentA} />
                {test.contentB ? <ContentCard label="THAT" text={test.contentB} /> : null}
              </View>
            )}

            <View style={styles.promptBlock}>
              <Text style={[styles.context, { color: colors.textSecondary }]}>{test.displayContext}</Text>
              <Text style={[styles.question, { color: colors.text }]}>{test.question}</Text>
            </View>

            {test.media.length === 2 && test.testType === 'ab_choice' ? null : (
              <View style={styles.options}>
                {test.responseOptions.map((option) => (
                  <FeedOption
                    key={option.id}
                    disabled={submitting}
                    label={option.label}
                    onPress={() => void respond(option.id)}
                    selected={pendingOptionId === option.id}
                  />
                ))}
              </View>
            )}

            {error ? <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
            </View>
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" disabled={submitting} onPress={() => void skip()} style={styles.quietAction}>
                <Text style={[styles.quietLabel, { color: colors.textSecondary }]}>Skip</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={submitting} onPress={openReport} style={styles.quietAction}>
                <Text style={[styles.quietLabel, { color: colors.textSecondary }]}>Report</Text>
              </Pressable>
            </View>
          </Reveal>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

function FeedOption({
  disabled,
  label,
  onPress,
  selected,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
  selected: boolean;
}) {
  const { colors } = useForefeltTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.feedOption,
        {
          backgroundColor: selected ? colors.inverse : colors.canvas,
          borderColor: selected ? colors.inverse : colors.border,
          opacity: pressed ? opacity.pressed : 1,
        },
      ]}>
      <Text style={[styles.feedOptionLabel, { color: selected ? colors.inverseText : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function ContentCard({ label, text }: { label: string | null; text: string }) {
  const { colors } = useForefeltTheme();
  return (
    <View style={[styles.contentCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {label ? <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>{label}</Text> : null}
      <Text selectable style={[styles.content, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight },
  scrollContent: { minHeight: '100%', paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight + space.xl },
  header: { paddingTop: space.sm, paddingBottom: space.lg },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { ...type.eyebrow, marginBottom: space.sm },
  title: { ...type.title },
  body: { ...type.body, textAlign: 'center', maxWidth: 390 },
  balance: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs, alignItems: 'center' },
  balanceValue: { ...type.bodyStrong, fontSize: 15 },
  balanceLabel: { ...type.eyebrow, fontSize: 8, lineHeight: 10 },
  center: { flex: 1, minHeight: 480, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  stateTitle: { ...type.title, textAlign: 'center', maxWidth: 400 },
  testWrap: { paddingTop: space.lg },
  feedCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, overflow: 'hidden', padding: space.md },
  promptBlock: { paddingHorizontal: space.xs, paddingTop: space.xl },
  context: { ...type.caption, marginBottom: space.sm },
  question: { ...type.title, fontSize: 30, lineHeight: 35 },
  contentStack: { gap: space.md },
  contentCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, padding: space.xl, minHeight: 136, justifyContent: 'center' },
  cardLabel: { ...type.eyebrow, marginBottom: space.md },
  content: { ...type.body, fontSize: 19, lineHeight: 28 },
  options: { gap: space.sm, paddingTop: space.xl },
  feedOption: {
    minHeight: 58,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  feedOptionLabel: { ...type.bodyStrong, fontSize: 17, lineHeight: 21 },
  error: { ...type.caption, textAlign: 'center', marginTop: space.md },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: space['2xl'], marginTop: space.lg },
  quietAction: { minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  quietLabel: { ...type.caption },
});
