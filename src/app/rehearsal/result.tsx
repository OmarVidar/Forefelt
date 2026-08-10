import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { forefeltApi } from '@/services/forefelt-api';

export default function RehearsalResultScreen() {
  const { colors } = useForefeltTheme();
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

  if (!interpretation) {
    return (
      <Screen contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>That rehearsal is no longer active.</Text>
        </View>
        <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>YOUR RESULT</Text>

      {loading ? (
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>Reading the rep.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Only what happened in the conversation.</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>Your rep is complete.</Text>
          <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textSecondary }]}>
            {error}
          </Text>
        </View>
      ) : evaluation ? (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <Text style={[styles.title, { color: colors.text }]}>{evaluation.summary}</Text>

          {evaluation.observations.map((observation) => (
            <View key={`${observation.turnIndex}-${observation.evidence}`} style={[styles.block, { borderTopColor: colors.hairline }]}>
              <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>WHAT HAPPENED</Text>
              <Text style={[styles.quote, { color: colors.text }]}>“{observation.evidence}”</Text>
              <Text style={[styles.body, { color: colors.textSecondary }]}>{observation.impact}</Text>
            </View>
          ))}

          <View style={[styles.block, { borderTopColor: colors.hairline }]}>
            <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>REAL-WORLD MISSION</Text>
            <Text style={[styles.missionTitle, { color: colors.text }]}>{interpretation.mission.title}</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{interpretation.mission.instruction}</Text>
          </View>
        </ScrollView>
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
          <PrimaryButton label="Take this into real life" onPress={() => router.push('/debrief' as Href)} />
        ) : null}
        <Button label="Return home" onPress={() => router.replace('/(tabs)')} showArrow={false} variant="quiet" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.xl,
    paddingBottom: space.sm,
  },
  eyebrow: { ...type.eyebrow },
  center: { flex: 1, justifyContent: 'center', gap: space.md },
  title: { ...type.title },
  body: { ...type.body },
  scroll: { paddingTop: space['3xl'], paddingBottom: space.xl },
  block: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.lg, marginTop: space.xl, gap: space.sm },
  blockLabel: { ...type.eyebrow },
  quote: { ...type.bodyStrong },
  missionTitle: { ...type.bodyStrong },
  footer: { gap: space.xs },
});
