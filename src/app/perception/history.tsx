import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { Screen } from '@/components/core/screen';
import { layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import {
  AskActionSheet,
  type AskActionSheetTarget,
} from '@/features/perception/components/ask-action-sheet';
import { HumanSignalState } from '@/features/perception/components/human-signal-state';
import type { MyAskItem, MyAskStatusAction } from '@/features/perception/model';
import {
  askLeadingDisplay,
  askStatusLabel,
  deleteMyAsk,
  fetchMyAsks,
  formatAskRelativeTime,
  setMyAskStatus,
} from '@/features/perception/my-asks-service';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { verbatimAskText } from '@/features/perception/presentation';
import {
  formatVoiceDuration,
  isVoiceNoteFallbackText,
} from '@/features/perception/voice-note-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

type AskFilter = 'all' | 'live' | 'complete' | 'paused';

function askHeadline(ask: MyAskItem): string {
  return (
    verbatimAskText({
      contentA: ask.contentA,
      question: ask.question,
      mediaCount: ask.media.length,
      hasVoiceNote: ask.hasVoiceNote,
      voiceOnlyLabel: 'Voice note',
    }) ?? 'Untitled ask'
  );
}

export default function PerceptionHistoryScreen() {
  const { colors, isDark } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const { begin } = usePerceptionDraft();
  const [tests, setTests] = useState<MyAskItem[]>([]);
  const [attentionBalance, setAttentionBalance] = useState(0);
  const [filter, setFilter] = useState<AskFilter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [selectedAsk, setSelectedAsk] = useState<MyAskItem | null>(null);
  const [busyAction, setBusyAction] = useState<MyAskStatusAction | 'delete' | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasLoadedRef = useRef(false);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(message);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3_200);
  }, []);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'quiet' = 'initial') => {
    if (mode === 'initial' && !hasLoadedRef.current) setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    if (mode !== 'quiet') setError(null);
    try {
      const value = await fetchMyAsks(60);
      hasLoadedRef.current = true;
      setTests(value.tests);
      setAttentionBalance(value.attentionBalance);
    } catch {
      if (!hasLoadedRef.current) {
        setError('Couldn’t load your asks. Try again.');
      } else if (mode === 'refresh') {
        showToast('Couldn’t refresh right now.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

  useFocusEffect(
    useCallback(() => {
      void load(hasLoadedRef.current ? 'quiet' : 'initial');
    }, [load]),
  );

  const counts = useMemo(() => {
    let live = 0;
    let complete = 0;
    let paused = 0;
    for (const item of tests) {
      if (item.status === 'collecting') live += 1;
      else if (item.status === 'complete') complete += 1;
      else if (item.status === 'cancelled') paused += 1;
    }
    return { all: tests.length, live, complete, paused };
  }, [tests]);

  const effectiveFilter: AskFilter =
    filter === 'paused' && counts.paused === 0 ? 'all' : filter;

  const filteredTests = useMemo(() => {
    if (effectiveFilter === 'live') {
      return tests.filter((item) => item.status === 'collecting');
    }
    if (effectiveFilter === 'complete') {
      return tests.filter((item) => item.status === 'complete');
    }
    if (effectiveFilter === 'paused') {
      return tests.filter((item) => item.status === 'cancelled');
    }
    return tests;
  }, [effectiveFilter, tests]);

  const openResults = useCallback((ask: MyAskItem) => {
    transitionHaptic();
    analytics.track('result_viewed', { source: 'history' });
    router.push({ pathname: '/perception/results', params: { testId: ask.id } });
  }, []);

  const openActions = useCallback((ask: MyAskItem) => {
    selectionHaptic();
    setSelectedAsk(ask);
  }, []);

  const handleChangeStatus = useCallback(
    async (action: MyAskStatusAction) => {
      if (!selectedAsk || busyAction) return;
      setBusyAction(action);
      try {
        const updated = await setMyAskStatus(selectedAsk.id, action);
        setTests((current) =>
          current.map((item) =>
            item.id === selectedAsk.id
              ? { ...item, status: updated.status, completedAt: updated.completedAt }
              : item,
          ),
        );
        confirmationHaptic();
        setSelectedAsk(null);
        showToast(
          action === 'pause'
            ? 'Ask paused · Hidden from the queue'
            : action === 'resume'
              ? 'Ask is live again'
              : 'Ask marked complete',
        );
      } catch (caught) {
        showToast(caught instanceof Error ? caught.message : 'Couldn’t update that ask.');
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, selectedAsk, showToast],
  );

  const handleDelete = useCallback(async () => {
    if (!selectedAsk || busyAction) return;
    setBusyAction('delete');
    try {
      const removed = await deleteMyAsk(selectedAsk.id);
      setTests((current) => current.filter((item) => item.id !== selectedAsk.id));
      setAttentionBalance(removed.attentionBalance);
      confirmationHaptic();
      setSelectedAsk(null);
      showToast(
        removed.refunded > 0
          ? `Ask deleted · ${removed.refunded} credits refunded`
          : 'Ask deleted',
      );
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : 'Couldn’t delete that ask.');
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, selectedAsk, showToast]);

  const handleRevise = useCallback(() => {
    if (!selectedAsk) return;
    const target = selectedAsk;
    setSelectedAsk(null);
    begin({
      contentA: isVoiceNoteFallbackText(target.contentA) ? target.question : target.contentA,
      contentB: target.contentB,
      contextOverride: target.displayContext,
      parentTestId: target.id,
      media: [],
      voiceNote: null,
    });
    analytics.track('test_revised', { test_type: target.testType });
    router.push('/perception/revise');
  }, [begin, selectedAsk]);

  const sheetTarget = useMemo<AskActionSheetTarget | null>(() => {
    if (!selectedAsk) return null;
    return {
      id: selectedAsk.id,
      question: askHeadline(selectedAsk),
      displayContext: selectedAsk.displayContext,
      status: selectedAsk.status,
      moderationState: selectedAsk.moderationState,
      sampleSize: selectedAsk.sampleSize,
      targetResponseCount: selectedAsk.targetResponseCount,
      notesCount: selectedAsk.notesCount,
      hasVoiceNote: selectedAsk.hasVoiceNote,
      thumbnailUrl: selectedAsk.media[0]?.url,
    };
  }, [selectedAsk]);

  const filterChips: { key: AskFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'live', label: 'Live', count: counts.live },
    { key: 'complete', label: 'Done', count: counts.complete },
    ...(counts.paused > 0 ? [{ key: 'paused' as const, label: 'Paused', count: counts.paused }] : []),
  ];

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        alwaysBounceVertical
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="never"
        refreshControl={
          <RefreshControl
            onRefresh={() => void load('refresh')}
            refreshing={refreshing}
            tintColor={colors.text}
          />
        }
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          <ForefeltMaterial materialStyle="regular" style={styles.balancePill}>
            <Text style={[styles.balanceValue, { color: colors.text }]}>{attentionBalance}</Text>
            <Text style={[styles.balanceLabel, { color: colors.textTertiary }]}>CREDITS</Text>
          </ForefeltMaterial>
        </View>

        <Reveal style={styles.header}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>YOUR SIGNAL</Text>
          <Text style={[styles.title, { color: colors.text }]}>Your asks</Text>
          {tests.length > 0 ? (
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Tap any ask to read results, or tap ··· to pause, resume, or delete.
            </Text>
          ) : null}
        </Reveal>

        {tests.length > 0 ? (
          <View style={styles.filterRow}>
            {filterChips.map((chip) => {
              const active = effectiveFilter === chip.key;
              return (
                <Pressable
                  key={chip.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    if (active) return;
                    selectionHaptic();
                    setFilter(chip.key);
                  }}
                  style={({ pressed }) => [
                    styles.filterChip,
                    {
                      backgroundColor: active ? colors.inverse : colors.surface,
                      borderColor: active ? colors.inverse : colors.border,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.filterChipLabel,
                      { color: active ? colors.inverseText : colors.textSecondary },
                    ]}>
                    {chip.label}
                  </Text>
                  <Text
                    style={[
                      styles.filterChipCount,
                      {
                        color: active
                          ? colors.inverseText
                          : colors.textTertiary,
                        opacity: active ? 0.8 : 1,
                      },
                    ]}>
                    {chip.count}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {toast ? (
          <Animated.View
            entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
            exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
            style={[
              styles.toast,
              {
                backgroundColor: colors.inverse,
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'transparent',
              },
            ]}>
            <Text style={[styles.toastText, { color: colors.inverseText }]}>{toast}</Text>
          </Animated.View>
        ) : null}

        {loading && tests.length === 0 ? (
          <View style={styles.center}>
            <HumanSignalState variant="waiting" />
            <Text style={[styles.body, { color: colors.textSecondary }]}>Loading your asks</Text>
          </View>
        ) : error && tests.length === 0 ? (
          <View style={styles.center}>
            <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t load your asks.</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
            <Button label="Try again" onPress={() => void load('initial')} variant="secondary" showArrow={false} />
          </View>
        ) : tests.length === 0 ? (
          <View style={styles.center}>
            <HumanSignalState variant="caughtUp" />
            <Text style={[styles.stateTitle, { color: colors.text }]}>Nothing asked yet.</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              Launch a question, photo, or voice note and control it right here.
            </Text>
            <Button label="Ask people" onPress={() => router.replace('/(tabs)')} />
          </View>
        ) : filteredTests.length === 0 ? (
          <View style={styles.emptyFilter}>
            <Text style={[styles.emptyFilterTitle, { color: colors.text }]}>
              {effectiveFilter === 'live'
                ? 'No live asks right now.'
                : effectiveFilter === 'complete'
                  ? 'No completed asks yet.'
                  : 'No paused asks.'}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                setFilter('all');
              }}
              style={({ pressed }) => [
                styles.resetFilterButton,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.resetFilterLabel, { color: colors.text }]}>Show all asks</Text>
            </Pressable>
          </View>
        ) : (
          <Animated.View
            layout={reducedMotion ? undefined : LinearTransition.duration(motion.duration.standard)}
            style={styles.list}>
            {filteredTests.map((ask) => (
              <AskRowCard
                key={ask.id}
                ask={ask}
                onOpen={() => openResults(ask)}
                onOpenActions={() => openActions(ask)}
              />
            ))}
          </Animated.View>
        )}
      </ScrollView>

      <AskActionSheet
        ask={sheetTarget}
        busyAction={busyAction}
        onChangeStatus={(action) => void handleChangeStatus(action)}
        onClose={() => {
          if (!busyAction) setSelectedAsk(null);
        }}
        onDelete={() => void handleDelete()}
        onOpenResults={() => {
          if (!selectedAsk) return;
          const target = selectedAsk;
          setSelectedAsk(null);
          openResults(target);
        }}
        onRevise={handleRevise}
        showOpenResults
      />
    </Screen>
  );
}

const AskRowCard = memo(function AskRowCard({
  ask,
  onOpen,
  onOpenActions,
}: {
  ask: MyAskItem;
  onOpen: () => void;
  onOpenActions: () => void;
}) {
  const { colors, isDark } = useForefeltTheme();
  const isLive = ask.status === 'collecting';
  const isComplete = ask.status === 'complete';
  const isPaused = ask.status === 'cancelled';
  const progressRatio = ask.targetResponseCount > 0
    ? Math.max(0, Math.min(1, ask.sampleSize / ask.targetResponseCount))
    : 0;
  const leading = askLeadingDisplay(ask);
  const headline = askHeadline(ask);
  const relativeTime = formatAskRelativeTime(ask.createdAt);
  const showProgressBar = isLive || isPaused;

  const takesSummary = useMemo(() => {
    if (ask.notesCount <= 0) return null;
    if (ask.voiceNotesCount > 0 && ask.voiceNotesCount === ask.notesCount) {
      return `${ask.voiceNotesCount} ${ask.voiceNotesCount === 1 ? 'voice' : 'voices'}`;
    }
    if (ask.voiceNotesCount > 0) {
      return `${ask.notesCount} takes · ${ask.voiceNotesCount} voice`;
    }
    return `${ask.notesCount} ${ask.notesCount === 1 ? 'note' : 'notes'}`;
  }, [ask.notesCount, ask.voiceNotesCount]);

  return (
    <Pressable
      accessibilityHint="Opens full results. Long press for pause, resume, or delete controls."
      accessibilityRole="button"
      onLongPress={onOpenActions}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: isDark ? 'rgba(255,255,255,0.11)' : colors.border,
        },
        pressed && styles.pressed,
      ]}>
      <View style={styles.cardTopRow}>
        <View style={styles.statusCluster}>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: isLive
                  ? colors.inverse
                  : colors.canvas,
                borderColor: isLive ? colors.inverse : colors.border,
              },
            ]}>
            {isLive ? (
              <View style={[styles.liveDot, { backgroundColor: colors.inverseText }]} />
            ) : isComplete ? (
              <ForefeltIcon color={colors.text} name={icons.check} size={11} />
            ) : (
              <View style={[styles.pausedDot, { backgroundColor: colors.textTertiary }]} />
            )}
            <Text
              style={[
                styles.statusText,
                { color: isLive ? colors.inverseText : colors.textSecondary },
              ]}>
              {askStatusLabel(ask.status)}
            </Text>
          </View>

          <Text style={[styles.metaTime, { color: colors.textTertiary }]}>
            {relativeTime}
            {ask.versionNumber > 1 ? ` · v${ask.versionNumber}` : ''}
          </Text>
        </View>

        <Pressable
          accessibilityLabel="Manage this ask"
          accessibilityRole="button"
          hitSlop={8}
          onPress={(event) => {
            event.stopPropagation();
            onOpenActions();
          }}
          style={({ pressed }) => [
            styles.moreButton,
            { backgroundColor: colors.canvas, borderColor: colors.border },
            pressed && styles.pressed,
          ]}>
          <ForefeltIcon color={colors.textSecondary} name={icons.more} size={16} />
        </Pressable>
      </View>

      <View style={styles.cardBodyRow}>
        {ask.media.length > 0 ? (
          <View style={styles.thumbStrip}>
            {ask.media.slice(0, 2).map((item, idx) => (
              <Image
                key={item.id}
                contentFit="cover"
                source={item.url ? { uri: item.url } : undefined}
                style={[
                  ask.media.length === 2 ? styles.pairThumb : styles.singleThumb,
                  idx === 1 && styles.pairThumbSecond,
                  { backgroundColor: colors.canvas, borderColor: colors.border },
                ]}
              />
            ))}
          </View>
        ) : null}

        <View style={styles.cardCopy}>
          <Text numberOfLines={2} style={[styles.cardQuestion, { color: colors.text }]}>
            {headline}
          </Text>
          {ask.displayContext && ask.displayContext.toLowerCase() !== headline.toLowerCase() ? (
            <Text numberOfLines={1} style={[styles.cardContext, { color: colors.textSecondary }]}>
              {ask.displayContext}
            </Text>
          ) : null}
          {ask.hasVoiceNote ? (
            <View
              style={[
                styles.voiceChip,
                { backgroundColor: colors.canvas, borderColor: colors.border },
              ]}>
              <ForefeltIcon color={colors.text} name={icons.waveform} size={13} />
              <Text style={[styles.voiceChipLabel, { color: colors.textSecondary }]}>
                Voice note
                {ask.voiceNoteDurationMs ? ` · ${formatVoiceDuration(ask.voiceNoteDurationMs)}` : ''}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {showProgressBar ? (
        <View style={[styles.progressTrack, { backgroundColor: colors.hairline }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${Math.max(progressRatio > 0 ? 8 : 0, Math.round(progressRatio * 100))}%`,
                backgroundColor: isPaused ? colors.textTertiary : colors.text,
              },
            ]}
          />
        </View>
      ) : null}

      <View style={styles.cardFooter}>
        <View style={styles.signalLine}>
          <Text numberOfLines={1} style={[styles.signalPrimary, { color: leading ? colors.text : colors.textSecondary }]}>
            {leading
              ? leading
              : isPaused
                ? 'Paused before first vote'
                : 'Waiting for people'}
          </Text>
          <Text style={[styles.signalMeta, { color: colors.textTertiary }]}>
            {ask.sampleSize}/{ask.targetResponseCount}
            {takesSummary ? ` · ${takesSummary}` : ''}
          </Text>
        </View>
        <ForefeltIcon color={colors.textTertiary} name={icons.chevronRight} size={14} />
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  scrollContent: {
    minHeight: '100%',
    paddingHorizontal: layout.gutter,
    paddingBottom: space['5xl'],
  },
  topBar: {
    paddingTop: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balancePill: {
    minWidth: 74,
    minHeight: 46,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceValue: {
    ...type.bodyStrong,
    fontSize: 16,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  balanceLabel: {
    ...type.eyebrow,
    fontSize: 8.5,
    lineHeight: 11,
    letterSpacing: 1.2,
  },
  header: {
    paddingTop: space.xl,
    paddingBottom: space.lg,
  },
  eyebrow: {
    ...type.eyebrow,
    marginBottom: space.xs,
  },
  title: {
    ...type.display,
    fontSize: 42,
    lineHeight: 46,
  },
  subtitle: {
    ...type.caption,
    marginTop: space.sm,
    maxWidth: 360,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    marginBottom: space.lg,
  },
  filterChip: {
    height: 36,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterChipLabel: {
    ...type.caption,
    fontWeight: '600',
  },
  filterChipCount: {
    ...type.caption,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  toast: {
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    marginBottom: space.md,
    alignSelf: 'center',
  },
  toastText: {
    ...type.caption,
    fontWeight: '600',
    textAlign: 'center',
  },
  list: {
    gap: space.md,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  statusCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    flex: 1,
  },
  statusPill: {
    height: 26,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pausedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    ...type.eyebrow,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 1.1,
  },
  metaTime: {
    ...type.caption,
    fontSize: 12,
  },
  moreButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  thumbStrip: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  singleThumb: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pairThumb: {
    width: 40,
    height: 54,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pairThumbSecond: {
    marginLeft: -10,
  },
  cardCopy: {
    flex: 1,
    gap: 4,
  },
  cardQuestion: {
    ...type.bodyStrong,
    fontSize: 17,
    lineHeight: 22,
  },
  cardContext: {
    ...type.caption,
  },
  voiceChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 3,
    marginTop: 2,
  },
  voiceChipLabel: {
    ...type.caption,
    fontSize: 11.5,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  signalLine: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  signalPrimary: {
    ...type.caption,
    fontWeight: '600',
    flex: 1,
  },
  signalMeta: {
    ...type.caption,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  center: {
    minHeight: 420,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
  },
  body: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 340,
  },
  stateTitle: {
    ...type.title,
    textAlign: 'center',
  },
  emptyFilter: {
    paddingVertical: space['3xl'],
    alignItems: 'center',
    gap: space.md,
  },
  emptyFilterTitle: {
    ...type.bodyStrong,
  },
  resetFilterButton: {
    height: 40,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetFilterLabel: {
    ...type.caption,
    fontWeight: '600',
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
