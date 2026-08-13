import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut } from 'react-native-reanimated';

import { Button } from '@/components/core/button';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, motion, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { summarizePerceptionRehearsalHandoff } from '@/features/perception/rehearsal-handoff';
import {
  checkInPermissionState,
  dismissCheckInPrompt,
  requestCheckInPermission,
  scheduleRealWorldCheckIn,
  wasCheckInPromptDismissed,
} from '@/features/rehearsal/real-world-check-in';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { consumerCopy } from '@/lib/consumer-copy';

type Stage = 'sendoff' | 'permission';

export default function GoLiveScreen() {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const { draft, interpretation } = useSituationDraft();
  const [stage, setStage] = useState<Stage>('sendoff');
  const [loading, setLoading] = useState(false);

  if (!interpretation) {
    return (
      <Screen contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>Your mission is still yours.</Text>
        </View>
        <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  const checkInContext = {
    scenarioTitle: interpretation.scenarioTitle,
    timing: interpretation.timing,
    situationText: summarizePerceptionRehearsalHandoff(draft.text),
  };

  const finish = () => router.replace('/(tabs)');

  const acknowledgeSendoff = async () => {
    if (loading) return;
    setLoading(true);

    try {
      const permission = await checkInPermissionState();
      if (permission === 'granted') {
        await scheduleRealWorldCheckIn(checkInContext);
        finish();
        return;
      }

      const dismissed = await wasCheckInPromptDismissed();
      if (permission !== 'ask' || dismissed) {
        finish();
        return;
      }

      setStage('permission');
    } catch {
      finish();
    } finally {
      setLoading(false);
    }
  };

  const enableCheckIn = async () => {
    if (loading) return;
    setLoading(true);

    try {
      const granted = await requestCheckInPermission();
      if (granted) {
        await scheduleRealWorldCheckIn(checkInContext);
      } else {
        await dismissCheckInPrompt();
      }
    } catch {
      await dismissCheckInPrompt().catch(() => undefined);
    } finally {
      setLoading(false);
      finish();
    }
  };

  const skipCheckIn = async () => {
    await dismissCheckInPrompt().catch(() => undefined);
    finish();
  };

  const transition = reducedMotion
    ? FadeIn.duration(motion.duration.response)
    : FadeIn.duration(motion.duration.standard).easing(Easing.out(Easing.cubic));

  return (
    <Screen contentStyle={styles.screen}>
      <Animated.View
        entering={transition}
        exiting={FadeOut.duration(motion.duration.fast)}
        key={stage}
        style={styles.center}>
        {stage === 'sendoff' ? (
          <>
            <View style={[styles.threshold, { backgroundColor: colors.text }]} />
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>GO LIVE</Text>
            <Text style={[styles.title, { color: colors.text }]}>Put the phone away.</Text>
            <Text style={[styles.mission, { color: colors.text }]}>
              {consumerCopy(interpretation.mission.instruction, {
                fallback: 'Take one clear move into the real conversation.',
                maximumWords: 18,
              })}
            </Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>We’ll be here when you get back.</Text>
          </>
        ) : (
          <>
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>ONE LAST THING</Text>
            <Text style={[styles.title, { color: colors.text }]}>Want a check-in later?</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>We’ll ask how it actually went.</Text>
          </>
        )}
      </Animated.View>

      <View style={styles.footer}>
        {stage === 'sendoff' ? (
          <PrimaryButton
            label="I’m ready"
            loading={loading}
            onPress={() => void acknowledgeSendoff()}
          />
        ) : (
          <>
            <PrimaryButton
              label="Notify me"
              loading={loading}
              onPress={() => void enableCheckIn()}
            />
            <Button
              disabled={loading}
              label="Not now"
              onPress={() => void skipCheckIn()}
              showArrow={false}
              variant="quiet"
            />
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
  },
  threshold: {
    width: 38,
    height: 2,
    marginBottom: space.sm,
  },
  eyebrow: {
    ...type.eyebrow,
    textAlign: 'center',
  },
  title: {
    ...type.display,
    textAlign: 'center',
    maxWidth: 430,
  },
  mission: {
    fontSize: 25,
    lineHeight: 31,
    letterSpacing: -0.5,
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 390,
    marginTop: space.md,
  },
  body: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 340,
  },
  footer: {
    gap: space.xs,
  },
});
