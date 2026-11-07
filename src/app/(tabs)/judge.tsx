import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button } from '@/components/core/button';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { Screen } from '@/components/core/screen';
import { layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { HumanSignalState } from '@/features/perception/components/human-signal-state';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';
import type { JudgeTest } from '@/features/perception/model';
import { judgeContext, judgeQuestion } from '@/features/perception/presentation';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { Reveal } from '@/motion/reveal';
import { confirmationHaptic } from '@/lib/haptics';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

type LoadState = 'loading' | 'ready' | 'empty' | 'profile' | 'error';
type LoadMode = 'initial' | 'background' | 'refresh' | 'advance';

function currentTimeMs() {
  return Date.now();
}

export default function JudgeScreen() {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const { status, providers } = useEntrySession();
  const [test, setTest] = useState<JudgeTest | null>(null);
  const [attentionBalance, setAttentionBalance] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pendingOptionId, setPendingOptionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const exposedAt = useRef(0);
  const hasResolvedQueue = useRef(false);

  const loadNext = useCallback(async (mode: LoadMode = 'initial') => {
    if (status !== 'authenticated') return;
    const sequence = ++requestSequence.current;
    if (mode === 'refresh') setRefreshing(true);
    else if (mode === 'advance' || !hasResolvedQueue.current) setLoadState('loading');
    setError(null);
    try {
      const value = await forefeltApi.nextPerceptionTest();
      if (sequence !== requestSequence.current) return;
      hasResolvedQueue.current = true;
      setTest(value.test);
      setAttentionBalance(value.attentionBalance);
      setPendingOptionId(null);
      exposedAt.current = currentTimeMs();
      setLoadState(value.test ? 'ready' : 'empty');
    } catch (caught) {
      if (sequence !== requestSequence.current) return;

      if (
        caught instanceof ForefeltApiError
        && caught.code === 'adult_profile_required'
      ) {
        setLoadState('profile');
        setError(null);
        return;
      }

      if (!hasResolvedQueue.current || mode === 'advance') {
        setLoadState('error');
        setError('Couldn’t find the next take. Try again.');
      } else {
        setError('Couldn’t refresh right now. Your last take is still here.');
      }
    } finally {
      if (sequence === requestSequence.current) setRefreshing(false);
    }
  }, [status]);

  useFocusEffect(
    useCallback(() => {
      analytics.track('judge_opened');
      if (status === 'authenticated') {
        void loadNext(hasResolvedQueue.current ? 'background' : 'initial');
      }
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
      confirmationHaptic();
      analytics.track('response_submitted', { test_type: test.testType });
      await loadNext('advance');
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
      await loadNext('advance');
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
      .then(() => loadNext('advance'))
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
  const visibleQuestion = test ? judgeQuestion(test) : '';
  const visibleContext = test ? judgeContext(test, visibleQuestion) : null;

  if (status !== 'authenticated') {
    return (
      <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>Your take matters.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Add an account to answer private, anonymous asks and help people decide.</Text>
          {providers.apple || providers.google || providers.email ? <AuthOptions includeGuest={false} /> : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        alwaysBounceVertical
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="never"
        refreshControl={
          <RefreshControl
            onRefresh={() => void loadNext('refresh')}
            refreshing={refreshing}
            tintColor={colors.text}
          />
        }
        showsVerticalScrollIndicator={false}>
        {loadState !== 'empty' ? (
          <Reveal style={styles.header}>
            <View style={styles.headerTop}>
              <View>
                <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>SOMEONE NEEDS YOU</Text>
                <Text style={[styles.title, { color: colors.text }]}>Your take.</Text>
              </View>
              <ForefeltMaterial materialStyle="regular" style={styles.balance}>
                <Animated.Text
                  entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
                  key={attentionBalance}
                  style={[styles.balanceValue, { color: colors.text }]}>
                  {attentionBalance}
                </Animated.Text>
                <Text style={[styles.balanceLabel, { color: colors.textTertiary }]}>earned</Text>
              </ForefeltMaterial>
            </View>
          </Reveal>
        ) : null}

        {loadState === 'loading' ? (
          <View accessibilityLiveRegion="polite" style={styles.center}>
            <HumanSignalState variant="waiting" />
            <Text style={[styles.stateTitle, { color: colors.text }]}>Finding the next decision.</Text>
          </View>
        ) : loadState === 'profile' ? (
          <View style={styles.center}>
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              One thing before your take.
            </Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              Human Exchange is for adults. Add your name, age, and gender once to continue.
            </Text>
            <Button
              label="Finish profile"
              onPress={() => router.push('/auth/profile')}
              variant="secondary"
              showArrow={false}
            />
          </View>
        ) : loadState === 'empty' ? (
          <View style={styles.center}>
            <HumanSignalState variant="caughtUp" />
            <Text style={[styles.stateTitle, { color: colors.text }]}>You’re caught up.</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>Nothing needs your take right now.</Text>
            <ForefeltMaterial materialStyle="regular" style={styles.caughtUpBalance}>
              <Animated.Text
                entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
                key={attentionBalance}
                style={[styles.caughtUpBalanceValue, { color: colors.text }]}>
                {attentionBalance}
              </Animated.Text>
              <Text style={[styles.caughtUpBalanceLabel, { color: colors.textTertiary }]}>
                CREDITS EARNED
              </Text>
            </ForefeltMaterial>
          </View>
        ) : loadState === 'error' ? (
          <View style={styles.center}>
            <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t load an ask.</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
            <Button label="Try again" onPress={() => void loadNext('initial')} variant="secondary" showArrow={false} />
          </View>
        ) : test ? (
          <Reveal key={test.id} style={styles.testWrap}>
            {test.media.length > 0 ? (
              <View style={styles.visualDecision}>
                <PerceptionMediaGrid
                  compact={false}
                  items={test.media.map((item) => ({
                    id: item.id,
                    url: item.url,
                    width: item.width,
                    height: item.height,
                    option: item.option,
                  }))}
                  mode="judge"
                  selectedOption={pendingOptionId}
                  onPressOption={
                    test.media.length === 2 && test.testType === 'ab_choice' && !submitting
                      ? (optionId) => void respond(optionId)
                      : undefined
                    }
                />
              </View>
            ) : (
              <View style={[styles.feedCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={styles.contentStack}>
                  <ContentCard label={test.contentB ? 'THIS' : null} text={test.contentA} />
                  {test.contentB ? <ContentCard label="THAT" text={test.contentB} /> : null}
                </View>
              </View>
            )}

            <Reveal delay={90} distance={6} style={styles.promptBlock}>
              <Text style={[styles.question, { color: colors.text }]}>{visibleQuestion}</Text>
              {visibleContext ? (
                <View style={styles.contextRow}>
                  <View style={[styles.contextSignal, { backgroundColor: colors.textTertiary }]} />
                  <Text style={[styles.context, { color: colors.textSecondary }]}>{visibleContext}</Text>
                </View>
              ) : null}
            </Reveal>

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
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: submitting }}
                disabled={submitting}
                onPress={() => void skip()}
                style={({ pressed }) => [
                  styles.actionButton,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.actionPressed,
                ]}>
                <Text style={[styles.actionLabel, { color: colors.text }]}>Skip</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: submitting }}
                disabled={submitting}
                onPress={openReport}
                style={({ pressed }) => [
                  styles.actionButton,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.actionPressed,
                ]}>
                <Text style={[styles.actionLabel, { color: colors.danger }]}>Report</Text>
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
  header: { paddingTop: space.md, paddingBottom: space.lg },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { ...type.eyebrow, marginBottom: space.xs },
  title: { ...type.title, fontSize: 31, lineHeight: 35 },
  body: { ...type.body, textAlign: 'center', maxWidth: 390 },
  balance: {
    minWidth: 64,
    minHeight: 52,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceValue: { ...type.bodyStrong, fontSize: 18, lineHeight: 20 },
  balanceLabel: { ...type.eyebrow, fontSize: 8.5, lineHeight: 11, letterSpacing: 1.2 },
  caughtUpBalance: {
    minWidth: 132,
    minHeight: 72,
    borderRadius: radius.xl,
    paddingHorizontal: space.xl,
    paddingVertical: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.sm,
  },
  caughtUpBalanceValue: { ...type.title, fontSize: 27, lineHeight: 30, textAlign: 'center' },
  caughtUpBalanceLabel: {
    ...type.eyebrow,
    fontSize: 8.5,
    lineHeight: 11,
    letterSpacing: 1.25,
    textAlign: 'center',
  },
  center: { flex: 1, minHeight: 480, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  stateTitle: { ...type.title, textAlign: 'center', maxWidth: 400 },
  testWrap: { paddingTop: space.xs },
  feedCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, overflow: 'hidden', padding: space.md },
  visualDecision: { marginHorizontal: -space.sm },
  promptBlock: { paddingHorizontal: space.xs, paddingTop: space.xl, paddingBottom: space.xs },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    marginTop: space.md,
    maxWidth: 420,
  },
  contextSignal: { width: 2, minHeight: 22, borderRadius: radius.pill, marginTop: 1 },
  context: { ...type.body, flex: 1, fontSize: 15, lineHeight: 22 },
  question: { ...type.title, fontSize: 28, lineHeight: 34, maxWidth: 520 },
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
  actions: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: space.sm,
    marginTop: space.xl,
  },
  actionButton: {
    minHeight: 44,
    minWidth: 88,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  actionLabel: { ...type.caption, fontWeight: '600' },
  actionPressed: { opacity: opacity.pressed },
});
