import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import {
  AskActionSheet,
  type AskActionSheetTarget,
} from '@/features/perception/components/ask-action-sheet';
import { HumanSignalState } from '@/features/perception/components/human-signal-state';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import { SocialPhotoPair } from '@/features/social/components/social-photo-pair';
import type {
  MyAskStatusAction,
  PerceptionResponseNote,
  PerceptionResult,
  PerceptionVoiceNote,
} from '@/features/perception/model';
import {
  askStatusLabel,
  deleteMyAsk,
  setMyAskStatus,
} from '@/features/perception/my-asks-service';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { audienceDisplayName, resultOptionDisplayName } from '@/features/perception/presentation';
import { buildPerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import { perceptionSignal } from '@/features/perception/result-signal';
import {
  fetchAskVoiceNote,
  fetchPerceptionResultNotes,
  isVoiceNoteFallbackText,
} from '@/features/perception/voice-note-service';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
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
  const [askVoiceNote, setAskVoiceNote] = useState<PerceptionVoiceNote | null>(null);
  const [notes, setNotes] = useState<PerceptionResponseNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [savingOutcome, setSavingOutcome] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<MyAskStatusAction | 'delete' | null>(null);
  const [screenFocused, setScreenFocused] = useState(true);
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
      const [value, fetchedAskVoice, fetchedNotes] = await Promise.all([
        forefeltApi.perceptionResults(testId),
        fetchAskVoiceNote(testId),
        fetchPerceptionResultNotes(testId),
      ]);
      setResult(value);
      setAskVoiceNote(fetchedAskVoice);
      setNotes(fetchedNotes);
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
    setScreenFocused(true);
    void load();
    return () => {
      setScreenFocused(false);
      void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    };
  }, [load]));

  const isCollecting = result?.status === 'collecting';
  useEffect(() => {
    if (!isCollecting || !screenFocused) return undefined;
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void load(true);
    }, 8_000);
    return () => clearInterval(interval);
  }, [isCollecting, load, screenFocused]);

  useEffect(() => {
    if (!result) return;
    const previous = previousSampleSize.current;
    if (previous === 0 && result.sampleSize > 0) confirmationHaptic();
    else if (previous !== null && previous < 3 && result.sampleSize >= 3) transitionHaptic();
    previousSampleSize.current = result.sampleSize;
  }, [result]);

  const signal = useMemo(() => result ? perceptionSignal(result) : null, [result]);

  const revise = () => {
    if (!result) return;
    begin({
      contentA: isVoiceNoteFallbackText(result.contentA) ? result.question : result.contentA,
      contentB: result.contentB,
      contextOverride: result.displayContext,
      parentTestId: result.id,
      media: [],
      voiceNote: null,
    });
    analytics.track('test_revised', { test_type: result.testType });
    router.push('/perception/revise');
  };

  const handleChangeStatus = async (action: MyAskStatusAction) => {
    if (!result || busyAction) return;
    setBusyAction(action);
    setError(null);
    try {
      const updated = await setMyAskStatus(result.id, action);
      setResult((current) => (
        current
          ? { ...current, status: updated.status, completedAt: updated.completedAt }
          : current
      ));
      confirmationHaptic();
      setActionsOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Couldn’t update this ask.');
      setActionsOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAsk = async () => {
    if (!result || busyAction) return;
    setBusyAction('delete');
    setError(null);
    try {
      await deleteMyAsk(result.id);
      confirmationHaptic();
      setActionsOpen(false);
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/perception/history');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Couldn’t delete this ask.');
      setActionsOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const sheetTarget = useMemo<AskActionSheetTarget | null>(() => {
    if (!result || !actionsOpen) return null;
    return {
      id: result.id,
      question: result.question,
      displayContext: result.displayContext,
      status: result.status,
      sampleSize: result.sampleSize,
      targetResponseCount: result.targetResponseCount,
      notesCount: notes.length,
      hasVoiceNote: Boolean(askVoiceNote?.url),
      thumbnailUrl: result.media[0]?.url,
    };
  }, [actionsOpen, askVoiceNote, notes.length, result]);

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
  const hasAnySignal = result.sampleSize > 0 || notes.length > 0;
  const hideFallbackAskedCard = Boolean(
    askVoiceNote?.url
    && result.media.length === 0
    && !result.contentB
    && isVoiceNoteFallbackText(result.contentA),
  );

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
          <View style={styles.topBarRight}>
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor: result.status === 'collecting' ? colors.inverse : colors.surface,
                  borderColor: result.status === 'collecting' ? colors.inverse : colors.border,
                },
              ]}>
              <Text
                style={[
                  styles.statusBadgeText,
                  {
                    color: result.status === 'collecting'
                      ? colors.inverseText
                      : colors.textSecondary,
                  },
                ]}>
                {askStatusLabel(result.status)}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Manage this ask"
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                setActionsOpen(true);
              }}
              style={({ pressed }) => [
                styles.moreButton,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && styles.pressed,
              ]}>
              <ForefeltIcon color={colors.text} name={icons.more} size={18} />
            </Pressable>
          </View>
        </View>

        {result.status === 'cancelled' ? (
          <View
            style={[
              styles.pausedBanner,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}>
            <View style={styles.pausedBannerCopy}>
              <Text style={[styles.pausedBannerTitle, { color: colors.text }]}>
                Collecting is paused
              </Text>
              <Text style={[styles.pausedBannerBody, { color: colors.textSecondary }]}>
                This ask is hidden from the queue until you resume it.
              </Text>
            </View>
            {result.sampleSize < result.targetResponseCount ? (
              <Pressable
                accessibilityRole="button"
                disabled={busyAction !== null}
                onPress={() => {
                  selectionHaptic();
                  void handleChangeStatus('resume');
                }}
                style={({ pressed }) => [
                  styles.resumePill,
                  { backgroundColor: colors.inverse },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.resumePillLabel, { color: colors.inverseText }]}>Resume</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Reveal style={styles.hero}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>
            {hasAnySignal ? 'HERE’S THE READ.' : 'OUT THERE'}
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
            <SocialPhotoPair
              disabled
              items={result.media.map((item) => ({
                id: item.id,
                objectPath: '',
                option: item.option,
                width: item.width,
                height: item.height,
                url: item.url,
              }))}
              results={result.options}
              resultsRevealed={result.sampleSize > 0 && result.media.length === 2}
              variant="judge"
            />
          </View>
        ) : null}

        {!hasAnySignal ? (
          <View style={styles.waitingSignal}>
            <HumanSignalState variant="waiting" />
            <Text style={[styles.waitingTrust, { color: colors.textSecondary }]}>Results change only when a real person answers.</Text>
          </View>
        ) : result.sampleSize > 0 && (result.media.length !== 2 || result.testType !== 'ab_choice') ? (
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

        {notes.length > 0 ? (
          <View style={[styles.notesSection, { borderTopColor: colors.hairline }]}>
            <View style={styles.notesHeader}>
              <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>WHAT PEOPLE SAID</Text>
              <Text style={[styles.notesCount, { color: colors.textTertiary }]}>
                {notes.length} {notes.length === 1 ? 'take' : 'takes'}
              </Text>
            </View>
            <View style={styles.notesList}>
              {notes.map((note) => {
                const matchedOption = note.optionId
                  ? result.options.find((item) => item.id === note.optionId)
                  : undefined;
                const optionBadge = matchedOption
                  ? resultOptionDisplayName(result, matchedOption)
                  : null;
                return (
                  <View
                    key={note.id}
                    style={[
                      styles.noteCard,
                      { borderColor: colors.border, backgroundColor: colors.surface },
                    ]}>
                    {optionBadge ? (
                      <View
                        style={[
                          styles.noteOptionBadge,
                          { backgroundColor: colors.canvas, borderColor: colors.border },
                        ]}>
                        <Text style={[styles.noteOptionLabel, { color: colors.textSecondary }]}>
                          {optionBadge}
                        </Text>
                      </View>
                    ) : null}
                    {note.noteText ? (
                      <Text selectable style={[styles.noteText, { color: colors.text }]}>
                        {note.noteText}
                      </Text>
                    ) : null}
                    {note.url ? (
                      <VoiceNotePlayer
                        durationMs={note.durationMs ?? 0}
                        id={`result-note-${note.id}`}
                        uri={note.url}
                        variant="compact"
                        waveform={note.waveform}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {parentResult ? (
          <View style={[styles.comparison, { borderTopColor: colors.hairline, borderBottomColor: colors.hairline }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>VERSION SHIFT</Text>
            <VersionSignal label={`Version ${parentResult.versionNumber}`} result={parentResult} />
            <VersionSignal label={`Version ${result.versionNumber}`} result={result} />
          </View>
        ) : null}

        {askVoiceNote?.url ? (
          <View style={styles.askVoiceCardWrap}>
            <VoiceNotePlayer
              durationMs={askVoiceNote.durationMs}
              eyebrow="YOUR VOICE NOTE"
              id={`result-ask-${askVoiceNote.id}`}
              uri={askVoiceNote.url}
              variant="card"
              waveform={askVoiceNote.waveform}
            />
          </View>
        ) : null}

        {result.media.length === 0 && !hideFallbackAskedCard ? (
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

      <AskActionSheet
        ask={sheetTarget}
        busyAction={busyAction}
        onChangeStatus={(action) => void handleChangeStatus(action)}
        onClose={() => {
          if (!busyAction) setActionsOpen(false);
        }}
        onDelete={() => void handleDeleteAsk()}
        onRevise={() => {
          setActionsOpen(false);
          revise();
        }}
      />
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
  topBar: {
    paddingTop: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  statusBadge: {
    height: 32,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeText: {
    ...type.eyebrow,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 1.1,
  },
  moreButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pausedBanner: {
    marginTop: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    padding: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  pausedBannerCopy: {
    flex: 1,
    gap: 2,
  },
  pausedBannerTitle: {
    ...type.bodyStrong,
    fontSize: 15,
    lineHeight: 19,
  },
  pausedBannerBody: {
    ...type.caption,
    fontSize: 12.5,
    lineHeight: 17,
  },
  resumePill: {
    height: 36,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumePillLabel: {
    ...type.caption,
    fontWeight: '600',
  },
  pressed: { opacity: opacity.pressed },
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
  askVoiceCardWrap: { marginBottom: space.md },
  notesSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.xl,
    marginBottom: space['3xl'],
    gap: space.md,
  },
  notesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  notesCount: {
    ...type.caption,
  },
  notesList: {
    gap: space.sm,
  },
  noteCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    padding: space.md,
    gap: space.sm,
  },
  noteOptionBadge: {
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
  },
  noteOptionLabel: {
    ...type.eyebrow,
    fontSize: 10,
    lineHeight: 13,
  },
  noteText: {
    ...type.body,
  },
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
