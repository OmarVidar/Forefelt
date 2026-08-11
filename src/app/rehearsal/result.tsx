import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  FadeOutDown,
  FadeOutUp,
} from 'react-native-reanimated';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, motion, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { saveRehearsalReport } from '@/features/rehearsal/training-repository';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { consumerCopy } from '@/lib/consumer-copy';
import { forefeltApi } from '@/services/forefelt-api';
import { analytics } from '@/services/analytics';

type ReportStage = 'result' | `moment:${number}` | 'carry' | 'mission';
type Direction = 'forward' | 'backward';

function readableSkill(skill: string) {
  return skill.replaceAll('_', ' ').toUpperCase();
}

export default function RehearsalResultScreen() {
  const { colors } = useForefeltTheme();
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const { ownerKey } = useEntrySession();
  const { interpretation } = useSituationDraft();
  const { turns, evaluation, setEvaluation } = useRehearsal();
  const enoughEvidence = turns.length >= 2 && turns.some((turn) => turn.speaker === 'user');
  const [loading, setLoading] = useState(!evaluation && enoughEvidence);
  const [error, setError] = useState<string | null>(
    !evaluation && !enoughEvidence
      ? 'Forefelt needs at least one spoken exchange before it can give evidence-based feedback.'
      : null,
  );
  const [attempt, setAttempt] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [direction, setDirection] = useState<Direction>('forward');
  const compact = height < 720;

  useEffect(() => {
    if (evaluation || !interpretation) return;
    if (!enoughEvidence) return;

    let active = true;
    void forefeltApi
      .evaluateRehearsal({
        targetSkill: interpretation.skill,
        context: interpretation.context.slice(0, 500),
        turns: turns.slice(-30),
      })
      .then((result) => {
        if (active) setEvaluation(result);
      })
      .catch(() => {
        if (active) setError('Feedback could not be prepared. The rehearsal evidence is still here.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt, enoughEvidence, evaluation, interpretation, setEvaluation, turns]);

  useEffect(() => {
    if (!evaluation || !interpretation || !ownerKey) return;
    void saveRehearsalReport(ownerKey, {
      targetSkill: interpretation.skill,
      scenarioTitle: interpretation.scenarioTitle,
      evaluation,
    });
  }, [evaluation, interpretation, ownerKey]);

  if (!interpretation) {
    return (
      <Screen contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>That rehearsal is no longer active.</Text>
        </View>
        <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  const highlights = evaluation?.highlights ?? [];
  const strong = evaluation?.strengths[0] ?? null;
  const nextPractice = evaluation?.nextPractice[0] ?? interpretation.focus;
  const reportStages: ReportStage[] = evaluation
    ? ['result', ...highlights.map((_, index) => `moment:${index}` as const), 'carry', 'mission']
    : [];
  const currentStage = reportStages[stageIndex] ?? 'result';
  const currentHighlightIndex = currentStage.startsWith('moment:')
    ? Number(currentStage.split(':')[1])
    : -1;
  const highlight = highlights[currentHighlightIndex] ?? null;
  const visibleEvidence = consumerCopy(highlight?.evidence, { fallback: '', maximumWords: 18 });
  const lastStage = stageIndex === reportStages.length - 1;
  const timelinePointCount = Math.min(Math.max(turns.length, 4), 9);
  const activeTimelinePoint = highlight
    ? Math.round((highlight.turnIndex / Math.max(turns.length - 1, 1)) * (timelinePointCount - 1))
    : 0;

  const goBack = () => {
    if (stageIndex === 0) {
      router.replace('/(tabs)');
      return;
    }

    setDirection('backward');
    setStageIndex((value) => value - 1);
  };

  const advance = () => {
    if (lastStage) {
      router.push('/rehearsal/go-live' as Href);
      return;
    }

    const nextStage = reportStages[stageIndex + 1];
    if (nextStage?.startsWith('moment:')) {
      analytics.track('report_highlight_opened', { index: Number(nextStage.split(':')[1]) });
    }
    setDirection('forward');
    setStageIndex((value) => value + 1);
  };

  const entering = reducedMotion
    ? FadeIn.duration(motion.duration.fast)
    : direction === 'forward'
      ? FadeInDown.duration(motion.duration.standard).easing(Easing.out(Easing.cubic))
      : FadeInUp.duration(motion.duration.standard).easing(Easing.out(Easing.cubic));
  const exiting = reducedMotion
    ? FadeOut.duration(motion.duration.fast)
    : direction === 'forward'
      ? FadeOutUp.duration(motion.duration.fast).easing(Easing.in(Easing.quad))
      : FadeOutDown.duration(motion.duration.fast).easing(Easing.in(Easing.quad));

  return (
    <Screen contentStyle={styles.screen}>
      {evaluation ? (
        <View style={styles.topBar}>
          <BackButton onPress={goBack} />
          <View
            accessible
            accessibilityLabel={`Report screen ${stageIndex + 1} of ${reportStages.length}`}
            style={styles.progress}>
            {reportStages.map((stage, index) => (
              <View
                key={stage}
                style={[
                  styles.progressDot,
                  { backgroundColor: index <= stageIndex ? colors.text : colors.border },
                ]}
              />
            ))}
          </View>
        </View>
      ) : (
        <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>YOUR RESULT</Text>
      )}

      {loading ? (
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Reading the rep.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Only what happened in the conversation.</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Your rep is complete.</Text>
          <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textSecondary }]}>
            {error}
          </Text>
        </View>
      ) : evaluation ? (
        <View style={styles.stageFrame}>
          <Animated.View
            entering={entering}
            exiting={exiting}
            key={currentStage}
            style={styles.stage}>
            <View style={[styles.reportContent, compact && styles.compactReportContent]}>
              {currentStage === 'result' ? (
                <View style={styles.heroStage}>
                  <View
                    accessibilityLabel="Rehearsal complete"
                    style={[
                      styles.completionMark,
                      compact && styles.compactCompletionMark,
                      { borderColor: colors.border },
                    ]}>
                    <View
                      style={[
                        styles.completionCore,
                        compact && styles.compactCompletionCore,
                        { backgroundColor: colors.inverse },
                      ]}>
                      <ForefeltIcon color={colors.inverseText} name={icons.check} size={34} />
                    </View>
                  </View>
                  <Text style={[styles.stageLabel, { color: colors.textTertiary }]}>REP COMPLETE</Text>
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[
                      styles.resultSummary,
                      compact && styles.compactResultSummary,
                      { color: colors.text },
                    ]}>
                    {consumerCopy(evaluation.summary, {
                      fallback: 'You finished the rep.',
                      maximumWords: 16,
                    })}
                  </Text>
                </View>
              ) : currentStage.startsWith('moment:') && highlight ? (
                <View style={styles.ideaStage}>
                  <Text style={[styles.stageLabel, { color: colors.textTertiary }]}>
                    {highlight.title.toUpperCase()}
                  </Text>
                  <View style={styles.timeline}>
                    <View style={[styles.timelineRule, { backgroundColor: colors.hairline }]} />
                    {Array.from({ length: timelinePointCount }, (_, index) => (
                      <View
                        key={index}
                        style={[
                          styles.timelinePoint,
                          {
                            backgroundColor:
                              index === activeTimelinePoint ? colors.text : colors.canvas,
                            borderColor:
                              index === activeTimelinePoint ? colors.text : colors.border,
                          },
                          index === activeTimelinePoint && styles.timelinePointActive,
                        ]}
                      />
                    ))}
                  </View>
                  {visibleEvidence ? (
                    <Text style={[styles.evidence, compact && styles.compactEvidence, { color: colors.text }]}>
                      “{visibleEvidence}”
                    </Text>
                  ) : null}
                  <Text style={[styles.highlightContext, { color: colors.textTertiary }]}>{highlight.context}</Text>
                  <Text style={[styles.insight, { color: colors.textSecondary }]}>
                    {consumerCopy(highlight.insight, {
                      fallback: 'That turn changed the tone.',
                      maximumWords: 20,
                    })}
                  </Text>
                  {highlight.betterMove ? (
                    <View style={[styles.betterMove, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                      <Text style={[styles.comparisonLabel, { color: colors.textTertiary }]}>TRY</Text>
                      <Text style={[styles.betterMoveText, { color: colors.text }]}>{highlight.betterMove}</Text>
                    </View>
                  ) : null}
                </View>
              ) : currentStage === 'carry' ? (
                <View style={styles.ideaStage}>
                  <Text style={[styles.stageLabel, { color: colors.textTertiary }]}>TAKE THIS FORWARD</Text>
                  {strong ? (
                    <View style={[styles.comparisonRow, { borderBottomColor: colors.hairline }]}>
                      <View style={[styles.comparisonIcon, { borderColor: colors.border }]}>
                        <ForefeltIcon color={colors.text} name={icons.check} size={16} />
                      </View>
                      <View style={styles.comparisonCopy}>
                        <Text style={[styles.comparisonLabel, { color: colors.textTertiary }]}>STRONG</Text>
                        <Text style={[styles.comparisonText, { color: colors.text }]}>
                          {consumerCopy(strong, {
                            fallback: 'That move helped the conversation.',
                            maximumWords: 14,
                          })}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <View style={[styles.comparisonRow, { borderBottomColor: colors.hairline }]}>
                      <View style={[styles.comparisonIcon, { borderColor: colors.border }]}>
                        <Text style={[styles.emptyMark, { color: colors.textSecondary }]}>—</Text>
                      </View>
                      <View style={styles.comparisonCopy}>
                        <Text style={[styles.comparisonLabel, { color: colors.textTertiary }]}>HONEST READ</Text>
                        <Text style={[styles.comparisonText, { color: colors.text }]}>
                          Nothing worth reinforcing yet.
                        </Text>
                      </View>
                    </View>
                  )}
                  <View style={styles.comparisonRow}>
                    <View style={[styles.comparisonIcon, { borderColor: colors.border }]}>
                      <ForefeltIcon color={colors.text} name={icons.arrowRight} size={16} />
                    </View>
                    <View style={styles.comparisonCopy}>
                      <Text style={[styles.comparisonLabel, { color: colors.textTertiary }]}>NEXT REP</Text>
                      <Text style={[styles.comparisonText, { color: colors.text }]}>
                        {consumerCopy(nextPractice, {
                          fallback: 'Try one clear move in the next conversation.',
                          maximumWords: 18,
                        })}
                      </Text>
                    </View>
                  </View>
                  <View style={[styles.skillPill, { borderColor: colors.border }]}>
                    <Text style={[styles.skillText, { color: colors.textSecondary }]}>
                      {readableSkill(interpretation.skill)}
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.heroStage}>
                  <Text style={[styles.stageLabel, { color: colors.textTertiary }]}>NOW DO IT FOR REAL</Text>
                  <Text maxFontSizeMultiplier={1.2} style={[styles.missionTitle, { color: colors.text }]}>
                    {consumerCopy(interpretation.mission.title, {
                      fallback: 'Your move',
                      maximumWords: 6,
                    })}
                  </Text>
                  <View style={[styles.missionRule, { backgroundColor: colors.text }]} />
                  <Text maxFontSizeMultiplier={1.3} style={[styles.missionInstruction, { color: colors.textSecondary }]}>
                    {consumerCopy(interpretation.mission.instruction, {
                      fallback: 'Try one clear move in the real conversation.',
                      maximumWords: 18,
                    })}
                  </Text>
                </View>
              )}
            </View>
          </Animated.View>
        </View>
      ) : null}

      <View style={styles.footer}>
        {error && enoughEvidence ? (
          <PrimaryButton
            label="Try feedback again"
            onPress={() => {
              setLoading(true);
              setError(null);
              setAttempt((value) => value + 1);
            }}
          />
        ) : evaluation ? (
          <PrimaryButton
            label={lastStage ? 'Take this into real life' : 'Next'}
            onPress={advance}
          />
        ) : null}
        {!evaluation ? (
          <Button
            label="Return home"
            onPress={() => router.replace('/(tabs)')}
            showArrow={false}
            variant="quiet"
          />
        ) : null}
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
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    ...type.eyebrow,
  },
  progress: {
    minWidth: layout.minimumTouchTarget,
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 7,
  },
  progressDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    gap: space.md,
  },
  stateTitle: {
    ...type.title,
  },
  body: {
    ...type.body,
  },
  stageFrame: {
    flex: 1,
    position: 'relative',
  },
  stage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  reportContent: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: space.xl,
  },
  compactReportContent: {
    paddingVertical: space.xs,
  },
  heroStage: {
    alignItems: 'center',
    gap: space.lg,
  },
  ideaStage: {
    gap: space.xl,
  },
  completionMark: {
    width: 142,
    height: 142,
    borderRadius: 71,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.md,
  },
  completionCore: {
    width: 94,
    height: 94,
    borderRadius: 47,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactCompletionMark: {
    width: 112,
    height: 112,
    borderRadius: 56,
    marginBottom: 0,
  },
  compactCompletionCore: {
    width: 74,
    height: 74,
    borderRadius: 37,
  },
  stageLabel: {
    ...type.eyebrow,
    textAlign: 'center',
  },
  resultSummary: {
    fontSize: 31,
    lineHeight: 37,
    letterSpacing: -0.8,
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 390,
  },
  compactResultSummary: {
    fontSize: 26,
    lineHeight: 31,
  },
  timeline: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'relative',
    marginVertical: space.md,
  },
  timelineRule: {
    position: 'absolute',
    right: 4,
    left: 4,
    height: 1,
  },
  timelinePoint: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 1,
  },
  timelinePointActive: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
  },
  evidence: {
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.65,
    fontWeight: '600',
  },
  compactEvidence: {
    fontSize: 24,
    lineHeight: 29,
  },
  insight: {
    ...type.body,
    maxWidth: 430,
  },
  highlightContext: {
    ...type.caption,
    maxWidth: 430,
  },
  betterMove: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.xs,
  },
  betterMoveText: {
    ...type.bodyStrong,
  },
  comparisonRow: {
    minHeight: 112,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.lg,
  },
  comparisonIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comparisonCopy: {
    flex: 1,
    gap: space.xs,
  },
  comparisonLabel: {
    ...type.eyebrow,
  },
  comparisonText: {
    fontSize: 23,
    lineHeight: 29,
    letterSpacing: -0.35,
    fontWeight: '500',
  },
  emptyMark: {
    fontSize: 18,
    lineHeight: 20,
  },
  skillPill: {
    minHeight: 34,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
  },
  skillText: {
    ...type.eyebrow,
  },
  missionTitle: {
    ...type.display,
    textAlign: 'center',
  },
  missionRule: {
    width: 34,
    height: 2,
    marginVertical: space.sm,
  },
  missionInstruction: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 390,
  },
  footer: {
    paddingTop: space.sm,
  },
});
