import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { SettingsRow } from '@/components/settings/settings-row';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { type ActiveMission, readActiveMission } from '@/features/rehearsal/training-repository';
import { Reveal } from '@/motion/reveal';

export default function ActivityScreen() {
  const { colors } = useForefeltTheme();
  const { ownerKey, status } = useEntrySession();
  const [activeMission, setActiveMission] = useState<ActiveMission | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!ownerKey) {
        setActiveMission(null);
        return undefined;
      }
      void readActiveMission(ownerKey).then((mission) => {
        if (active) setActiveMission(mission);
      });
      return () => {
        active = false;
      };
    }, [ownerKey]),
  );

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        alwaysBounceVertical={false}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}>
        <Reveal style={styles.header}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>ACTIVITY</Text>
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>What’s active. What you’ve done.</Text>
        </Reveal>

        {activeMission ? (
          <Reveal delay={45} style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>WAITING ON YOU</Text>
            <SettingsRow
              description={activeMission.scenarioTitle ?? activeMission.title}
              icon={icons.history}
              label="How did it go?"
              onPress={() => router.push('/debrief')}
            />
          </Reveal>
        ) : null}

        <Reveal delay={90} style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>ASK</Text>
          <SettingsRow
            description={status === 'authenticated' ? 'Active requests, results, and versions' : 'Add an account to keep your decisions'}
            icon={icons.history}
            label="Your asks"
            onPress={() => router.push(status === 'authenticated' ? '/perception/history' : '/(tabs)/you')}
          />
        </Reveal>

        <Reveal delay={135} style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>PRACTICE</Text>
          <SettingsRow
            description="Reps, skill map, and what to practice next"
            icon={icons.waveform}
            label="Practice progress"
            onPress={() => router.push('/(tabs)/progress')}
          />
        </Reveal>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    minHeight: '100%',
    paddingHorizontal: layout.gutter,
    paddingBottom: layout.tabBarHeight + space['4xl'],
  },
  header: {
    paddingTop: space['3xl'],
    paddingBottom: space['4xl'],
  },
  eyebrow: {
    ...type.eyebrow,
    marginBottom: space.md,
  },
  title: {
    ...type.display,
    maxWidth: 430,
  },
  section: {
    marginBottom: space['3xl'],
  },
  sectionLabel: {
    ...type.eyebrow,
    marginBottom: space.xs,
  },
});
