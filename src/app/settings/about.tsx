import Constants from 'expo-constants';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { ForefeltMark } from '@/components/core/forefelt-mark';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { Reveal } from '@/motion/reveal';

export default function AboutScreen() {
  const { colors } = useForefeltTheme();
  const buildNumber = Constants.platform?.ios?.buildNumber
    ?? Constants.platform?.android?.versionCode?.toString()
    ?? '1';

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topLabel, { color: colors.textSecondary }]}>ABOUT</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Reveal style={styles.content}>
          <ForefeltMark size={64} />
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>
            Forefelt
          </Text>
          <Text
            maxFontSizeMultiplier={1.35}
            style={[styles.statement, { color: colors.textSecondary }]}>
            Know what to do. Practice how to do it.
          </Text>
        </Reveal>

        <Reveal delay={100} style={[styles.principle, { borderTopColor: colors.hairline }]}>
          <Text style={[styles.principleLabel, { color: colors.textTertiary }]}>THE PRINCIPLE</Text>
          <Text
            maxFontSizeMultiplier={1.2}
            style={[styles.principleText, { color: colors.text }]}>
            People help you decide. Practice helps you act.
          </Text>
        </Reveal>

        <Text style={[styles.version, { color: colors.textTertiary }]}>
          Version {Constants.expoConfig?.version ?? '0.1.0'} · Build{' '}
          {buildNumber}
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.sm,
    paddingBottom: space.lg,
  },
  topBar: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topLabel: {
    ...type.eyebrow,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    flexGrow: 1,
    minHeight: 430,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  title: {
    ...type.display,
    marginTop: space.xl,
    marginBottom: space.md,
  },
  statement: {
    ...type.body,
    maxWidth: 340,
  },
  principle: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.xl,
    marginBottom: space['3xl'],
  },
  principleLabel: {
    ...type.eyebrow,
    marginBottom: space.md,
  },
  principleText: {
    fontSize: 29,
    lineHeight: 34,
    letterSpacing: -0.75,
    fontWeight: '600',
    maxWidth: 360,
  },
  version: {
    ...type.caption,
  },
});
