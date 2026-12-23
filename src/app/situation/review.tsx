import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { capabilities } from '@/config/env';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { summarizePerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import { saveActiveMission } from '@/features/rehearsal/training-repository';
import { SituationPreparation } from '@/features/situation/components/situation-preparation';
import type { SituationInterpretation } from '@/features/situation/model';
import {
  interpretSituation,
  SituationInterpreterError,
} from '@/features/situation/services/situation-interpreter';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { consumerCopy } from '@/lib/consumer-copy';
import { Reveal } from '@/motion/reveal';
import { ForefeltApiError } from '@/services/forefelt-http';

function readableSkill(skill: SituationInterpretation['skill']) {
  return skill.replaceAll('_', ' ');
}

const MINIMUM_PREPARATION_MS = 360;
const HARD_PREPARATION_DEADLINE_MS = 32_000;

async function preserveTransitionWindow(startedAt: number) {
  const remaining = MINIMUM_PREPARATION_MS - (Date.now() - startedAt);
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
}

export default function SituationReviewScreen() {
  const { colors } = useForefeltTheme();
  const { height } = useWindowDimensions();
  const { ownerKey } = useEntrySession();
  const { draft, interpretation, setInterpretation } = useSituationDraft();
  const submittedText = draft.text.trim();
  const [localResult, setLocalResult] = useState<SituationInterpretation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ownerKeyRef = useRef(ownerKey);
  const abortControllerRef = useRef<AbortController | null>(null);
  const compact = height < 720;

  const result = interpretation ?? localResult;
  const loading = Boolean(submittedText) && !result && !error;

  useEffect(() => {
    ownerKeyRef.current = ownerKey;
  }, [ownerKey]);

  useEffect(() => {
    if (!submittedText || interpretation) {
      return;
    }

    let active = true;
    const startedAt = Date.now();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    let deadlineReached = false;
    const deadlineTimer = setTimeout(() => {
      deadlineReached = true;
      controller.abort();
    }, HARD_PREPARATION_DEADLINE_MS);

    void (async () => {
      try {
        const nextResult = await interpretSituation(submittedText, {
          signal: controller.signal,
        });
        await preserveTransitionWindow(startedAt);
        if (!active) return;
        setLocalResult(nextResult);
        setInterpretation(nextResult);
        setError(null);
        const currentOwnerKey = ownerKeyRef.current;
        if (currentOwnerKey) {
          void saveActiveMission(
            currentOwnerKey,
            nextResult.mission,
            nextResult.skill,
            {
              scenarioTitle: nextResult.scenarioTitle,
              timing: nextResult.timing,
              situationText: summarizePerceptionRehearsalHandoff(submittedText),
            },
          ).catch(() => undefined);
        }
      } catch (caught: unknown) {
        if (!active) return;
        if (caught instanceof ForefeltApiError && caught.code === 'cancelled' && !deadlineReached) {
          return;
        }
        await preserveTransitionWindow(startedAt);
        if (!active) return;
        setError(
          deadlineReached
            ? 'That took longer than expected. Tap Try again to retry.'
            : caught instanceof SituationInterpreterError
              ? caught.message
              : 'Forefelt could not read that situation yet.',
        );
      } finally {
        clearTimeout(deadlineTimer);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    })();

    return () => {
      active = false;
      clearTimeout(deadlineTimer);
      controller.abort();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    };
  }, [attempt, interpretation, setInterpretation, submittedText]);

  const handleGoBack = () => {
    abortControllerRef.current?.abort();
    router.back();
  };

  if (!submittedText) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.replace('/(tabs)/practice')} />
        <View style={styles.centerState}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Your situation is still blank.</Text>
          <Text style={[styles.stateBody, { color: colors.textSecondary }]}>Tell Forefelt what is coming up first.</Text>
        </View>
        <PrimaryButton label="Back to Practice" onPress={() => router.replace('/(tabs)/practice')} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      {!loading ? (
        <View style={styles.topBar}>
          <BackButton onPress={handleGoBack} />
          <Text style={[styles.topLabel, { color: colors.textSecondary }]}>YOUR SITUATION</Text>
        </View>
      ) : null}

      {loading ? (
        <SituationPreparation />
      ) : error ? (
        <View accessibilityLiveRegion="polite" style={styles.centerState}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>We couldn’t shape that rehearsal.</Text>
          <Text style={[styles.stateBody, { color: colors.textSecondary }]}>{error}</Text>
        </View>
      ) : result ? (
        <View style={[styles.briefing, compact && styles.compactBriefing]}>
          <Reveal>
            <Text
              maxFontSizeMultiplier={1.15}
              style={[styles.title, compact && styles.compactTitle, { color: colors.text }]}>
              {consumerCopy(result.scenarioTitle, {
                fallback: 'Your situation',
                maximumWords: 4,
              })}
            </Text>
          </Reveal>

          <Reveal delay={65} style={styles.signals}>
            <View style={[styles.signal, { borderColor: colors.border }]}>
              <View style={[styles.signalDot, { backgroundColor: colors.text }]} />
              <Text style={[styles.signalText, { color: colors.text }]}>
                {readableSkill(result.skill)}
              </Text>
            </View>
            {result.timing ? (
              <View style={[styles.signal, { borderColor: colors.border }]}>
                <View style={[styles.signalDot, { backgroundColor: colors.textSecondary }]} />
                <Text style={[styles.signalText, { color: colors.text }]}>
                  {consumerCopy(result.timing, {
                    fallback: 'Coming up',
                    maximumWords: 6,
                  })}
                </Text>
              </View>
            ) : null}
          </Reveal>

          <Reveal
            delay={125}
            style={[styles.focusBlock, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.focusRule, { backgroundColor: colors.text }]} />
            <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>YOUR TARGET</Text>
            <Text maxFontSizeMultiplier={1.25} style={[styles.focus, { color: colors.text }]}>
              {consumerCopy(result.focus, {
                fallback: 'Practice one clear move before the real moment.',
                maximumWords: 18,
              })}
            </Text>
          </Reveal>

          <Reveal delay={185} style={styles.personRow}>
            <View style={[styles.avatar, { backgroundColor: colors.surfaceStrong }]}>
              <Text style={[styles.avatarInitial, { color: colors.text }]}>
                {result.counterpartName.charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={styles.personIdentity}>
              <Text style={[styles.personName, { color: colors.text }]}>{result.counterpartName.toUpperCase()}</Text>
              <Text style={[styles.personRole, { color: colors.textSecondary }]}>{result.counterpartRole}</Text>
            </View>
            <Text style={[styles.readyLabel, { color: colors.textTertiary }]}>REALISTIC</Text>
          </Reveal>
        </View>
      ) : null}

      <View style={styles.footer}>
        {error ? (
          <>
            <PrimaryButton
              label="Try again"
              onPress={() => {
                setLocalResult(null);
                setError(null);
                setAttempt((value) => value + 1);
              }}
            />
            <Button
              label="Go back"
              onPress={handleGoBack}
              showArrow={false}
              variant="quiet"
            />
          </>
        ) : capabilities.realtimeRehearsal ? (
          <PrimaryButton
            disabled={!result}
            label="Start rehearsal"
            onPress={() => router.push('/rehearsal/ready')}
          />
        ) : (
          <PrimaryButton disabled={!result} label="Done for now" onPress={() => router.replace('/(tabs)/practice')} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.sm,
    paddingBottom: space.sm,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topLabel: {
    ...type.eyebrow,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
  },
  stateTitle: {
    ...type.title,
    textAlign: 'center',
  },
  stateBody: {
    ...type.body,
    textAlign: 'center',
  },
  briefing: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: space.xl,
  },
  compactBriefing: {
    paddingVertical: space.sm,
  },
  title: {
    ...type.display,
    marginBottom: space.xl,
  },
  compactTitle: {
    fontSize: 43,
    lineHeight: 47,
    marginBottom: space.md,
  },
  signals: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginBottom: space.xl,
  },
  signal: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: space.md,
  },
  signalDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  signalText: {
    ...type.caption,
    textTransform: 'capitalize',
  },
  blockLabel: {
    ...type.eyebrow,
    marginBottom: space.md,
  },
  focusBlock: {
    position: 'relative',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 24,
    paddingHorizontal: space.xl,
    paddingVertical: space.lg,
    marginBottom: space.xl,
  },
  focusRule: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 3,
  },
  focus: {
    fontSize: 25,
    lineHeight: 31,
    letterSpacing: -0.65,
    fontWeight: '600',
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 19,
    lineHeight: 22,
    fontWeight: '600',
  },
  personIdentity: {
    flex: 1,
  },
  personName: {
    ...type.eyebrow,
    marginBottom: space.xs,
  },
  personRole: {
    ...type.caption,
  },
  readyLabel: {
    ...type.eyebrow,
  },
  footer: {
    paddingTop: space.sm,
  },
});
