import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import ForefeltSpeech from '../../../modules/forefelt-speech';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { Reveal } from '@/motion/reveal';
import { forefeltApi } from '@/services/forefelt-api';

export default function RehearsalReadyScreen() {
  const { colors } = useForefeltTheme();
  const { interpretation } = useSituationDraft();
  const { prepareLiveToken } = useRehearsal();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const begin = async () => {
    if (!interpretation?.simulationToken || loading) return;
    setLoading(true);
    setError(null);
    try {
      const microphoneGranted = await ForefeltSpeech.requestMicrophonePermissionAsync();
      if (!microphoneGranted) {
        setError('Microphone access is needed for a spoken rehearsal.');
        return;
      }
      const token = await forefeltApi.issueLiveToken({
        simulationToken: interpretation.simulationToken,
        locale: 'en-US',
        difficulty: 'standard',
      });
      prepareLiveToken(token);
      router.push('/rehearsal/live' as Href);
    } catch {
      setError('The rehearsal could not start. Your situation is still here—try once more.');
    } finally {
      setLoading(false);
    }
  };

  if (!interpretation) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.replace('/(tabs)')} />
        <View style={styles.missingState}>
          <Text style={[styles.missingTitle, { color: colors.text }]}>That situation needs shaping first.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Your words are still safe. Start again from Home.</Text>
        </View>
        <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topLabel, { color: colors.textSecondary }]}>REHEARSAL</Text>
      </View>

      <Reveal style={styles.presence}>
        <View style={styles.presenceThreshold}>
          <View style={[styles.presenceRail, styles.leftRail, { backgroundColor: colors.text }]} />
          <View style={[styles.presenceCore, { backgroundColor: colors.inverse }]}>
            <ForefeltIcon color={colors.inverseText} name={icons.waveform} size={24} />
          </View>
          <View style={[styles.presenceRail, styles.rightRail, { backgroundColor: colors.text }]} />
        </View>
      </Reveal>

      <Reveal delay={80} style={styles.identity}>
        <Text style={[styles.name, { color: colors.text }]}>{interpretation.counterpartName.toUpperCase()}</Text>
        <Text maxFontSizeMultiplier={1.35} style={[styles.role, { color: colors.textSecondary }]}>
          {interpretation.counterpartRole}
        </Text>
      </Reveal>

      <Reveal delay={140} style={[styles.expectation, { borderTopColor: colors.hairline }]}>
        <ForefeltIcon color={colors.textSecondary} name={icons.waveform} size={20} />
        <Text maxFontSizeMultiplier={1.35} style={[styles.body, { color: colors.textSecondary }]}>
          They will stay in character. Feedback comes after the rep.
        </Text>
      </Reveal>

      <View style={styles.footer}>
        {error ? (
          <Text accessibilityLiveRegion="polite" style={[styles.developmentNote, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        {interpretation.simulationToken ? (
          <PrimaryButton label="Begin rehearsal" loading={loading} onPress={() => void begin()} />
        ) : (
          <Text style={[styles.developmentNote, { color: colors.textSecondary }]}>
            This situation is not available for simulation. Your real-world mission is still available.
          </Text>
        )}
        <Button label="Go back" onPress={() => router.back()} showArrow={false} variant="quiet" />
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
  presence: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presenceThreshold: {
    width: 168,
    height: 136,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presenceRail: {
    position: 'absolute',
    width: 2,
    height: 62,
    borderRadius: radius.pill,
    opacity: 0.38,
  },
  leftRail: {
    left: 12,
  },
  rightRail: {
    right: 12,
  },
  presenceCore: {
    width: 88,
    height: 88,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: {
    alignItems: 'center',
    marginBottom: space['3xl'],
  },
  name: {
    ...type.eyebrow,
    marginBottom: space.xs,
  },
  role: {
    ...type.body,
    textAlign: 'center',
  },
  expectation: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.xl,
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'flex-start',
    marginBottom: space.xl,
  },
  body: {
    ...type.body,
    flex: 1,
  },
  footer: {
    gap: space.sm,
  },
  developmentNote: {
    ...type.caption,
    textAlign: 'center',
  },
  missingState: {
    flex: 1,
    justifyContent: 'center',
    gap: space.md,
  },
  missingTitle: {
    ...type.title,
  },
});
