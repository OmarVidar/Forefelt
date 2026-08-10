import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { capabilities } from '@/config/env';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { saveActiveMission } from '@/features/rehearsal/training-repository';
import type { SituationInterpretation } from '@/features/situation/model';
import {
  interpretSituation,
  SituationInterpreterError,
} from '@/features/situation/services/situation-interpreter';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { Reveal } from '@/motion/reveal';

export default function SituationReviewScreen() {
  const { colors } = useForefeltTheme();
  const { ownerKey } = useEntrySession();
  const { draft, interpretation, setInterpretation } = useSituationDraft();
  const [result, setResult] = useState<SituationInterpretation | null>(interpretation);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!interpretation);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (interpretation) return;
    let active = true;

    void interpretSituation(draft.text)
      .then((nextResult) => {
        if (!active) return;
        setResult(nextResult);
        setInterpretation(nextResult);
        if (ownerKey) {
          void saveActiveMission(ownerKey, nextResult.mission, nextResult.skill).catch(() => undefined);
        }
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(
          caught instanceof SituationInterpreterError
            ? caught.message
            : 'Forefelt could not read that situation yet.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [attempt, draft.text, interpretation, ownerKey, setInterpretation]);

  if (!draft.text.trim()) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.replace('/(tabs)')} />
        <View style={styles.centerState}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Your situation is still blank.</Text>
          <Text style={[styles.stateBody, { color: colors.textSecondary }]}>Tell Forefelt what is coming up first.</Text>
        </View>
        <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topLabel, { color: colors.textSecondary }]}>YOUR SITUATION</Text>
      </View>

      {loading ? (
        <View accessibilityLiveRegion="polite" style={styles.centerState}>
          <View style={[styles.loadingRule, { backgroundColor: colors.text }]} />
          <Text style={[styles.loadingTitle, { color: colors.text }]}>Finding the edge.</Text>
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>The one behavior that could change the moment.</Text>
        </View>
      ) : error ? (
        <View accessibilityLiveRegion="polite" style={styles.centerState}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>We couldn’t shape that rehearsal.</Text>
          <Text style={[styles.stateBody, { color: colors.textSecondary }]}>{error}</Text>
        </View>
      ) : result ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <Reveal>
            <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>{result.scenarioTitle}</Text>
          </Reveal>

          <Reveal delay={70} style={[styles.contextBlock, { borderTopColor: colors.hairline }]}>
            <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>WHAT YOU SAID</Text>
            <Text maxFontSizeMultiplier={1.35} style={[styles.context, { color: colors.textSecondary }]}>
              “{draft.text.trim()}”
            </Text>
          </Reveal>

          <Reveal delay={130} style={styles.focusBlock}>
            <Text style={[styles.blockLabel, { color: colors.textTertiary }]}>ONE THING TO PRACTICE</Text>
            <Text maxFontSizeMultiplier={1.25} style={[styles.focus, { color: colors.text }]}>
              {result.focus}
            </Text>
          </Reveal>

          <Reveal delay={190} style={[styles.personRow, { borderTopColor: colors.hairline }]}>
            <View>
              <Text style={[styles.personName, { color: colors.text }]}>{result.counterpartName.toUpperCase()}</Text>
              <Text style={[styles.personRole, { color: colors.textSecondary }]}>{result.counterpartRole}</Text>
            </View>
            <Text style={[styles.readyLabel, { color: colors.textTertiary }]}>REALISTIC</Text>
          </Reveal>

        </ScrollView>
      ) : null}

      <View style={styles.footer}>
        {error ? (
          <>
            <PrimaryButton
              label="Try again"
              onPress={() => {
                setLoading(true);
                setError(null);
                setAttempt((value) => value + 1);
              }}
            />
            <Button
              label="Return home"
              onPress={() => router.replace('/(tabs)')}
              showArrow={false}
              variant="quiet"
            />
          </>
        ) : capabilities.realtimeRehearsal ? (
          <PrimaryButton
            disabled={!result}
            label="Enter the rehearsal"
            onPress={() => router.push('/rehearsal/ready')}
          />
        ) : (
          <PrimaryButton disabled={!result} label="Done for now" onPress={() => router.replace('/(tabs)')} />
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
  loadingText: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 310,
  },
  loadingTitle: {
    ...type.title,
    textAlign: 'center',
  },
  loadingRule: {
    width: 32,
    height: 1,
    marginBottom: space.sm,
  },
  stateTitle: {
    ...type.title,
    textAlign: 'center',
  },
  stateBody: {
    ...type.body,
    textAlign: 'center',
  },
  scrollContent: {
    paddingTop: space['4xl'],
    paddingBottom: space['2xl'],
  },
  title: {
    ...type.display,
    marginBottom: space['3xl'],
  },
  contextBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.xl,
    marginBottom: space['3xl'],
  },
  blockLabel: {
    ...type.eyebrow,
    marginBottom: space.md,
  },
  context: {
    ...type.body,
  },
  focusBlock: {
    marginBottom: space['4xl'],
  },
  focus: {
    fontSize: 29,
    lineHeight: 34,
    letterSpacing: -0.75,
    fontWeight: '600',
  },
  personRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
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
