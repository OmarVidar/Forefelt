import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { Reveal } from '@/motion/reveal';

export default function ProgressScreen() {
  const { colors } = useForefeltTheme();

  return (
    <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
      <Reveal style={styles.header}>
        <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>YOUR MAP</Text>
        <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>
          Progress happens out there.
        </Text>
      </Reveal>

      <Reveal delay={60}>
        <View style={[styles.rule, { backgroundColor: colors.hairline }]} />
      </Reveal>

      <Reveal delay={110} style={styles.emptyState}>
        <Text maxFontSizeMultiplier={1.15} style={[styles.zero, { color: colors.text }]}>0</Text>
        <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>REAL-WORLD REPS</Text>
        <Text maxFontSizeMultiplier={1.35} style={[styles.emptyCopy, { color: colors.textSecondary }]}>
          Your map starts with the first thing you do in real life.
        </Text>
      </Reveal>

      <Reveal delay={160} style={styles.footer}>
        <PrimaryButton label="Practice what’s next" onPress={() => router.navigate('/(tabs)')} />
      </Reveal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingBottom: layout.tabBarHeight + space.xl,
  },
  header: {
    paddingTop: space['2xl'],
    paddingBottom: space.xl,
  },
  eyebrow: {
    ...type.eyebrow,
    marginBottom: space.md,
  },
  title: {
    ...type.title,
    maxWidth: 380,
  },
  rule: {
    height: StyleSheet.hairlineWidth,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingBottom: space.xl,
  },
  zero: {
    ...type.metric,
  },
  metricLabel: {
    ...type.eyebrow,
    marginTop: space.xs,
    marginBottom: space['2xl'],
  },
  emptyCopy: {
    ...type.body,
    maxWidth: 330,
  },
  footer: {
    paddingBottom: space.sm,
  },
});
