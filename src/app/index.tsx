import { Redirect } from 'expo-router';
import { ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native';

import { ForefeltMark } from '@/components/core/forefelt-mark';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { Reveal } from '@/motion/reveal';

export default function EntryScreen() {
  const { colors } = useForefeltTheme();
  const { status } = useEntrySession();
  const { height } = useWindowDimensions();
  const compact = height < 720;

  if (status === 'authenticated') {
    return <Redirect href="/(tabs)/community" />;
  }
  if (status === 'guest') {
    return <Redirect href="/(tabs)/practice" />;
  }

  return (
    <Screen contentStyle={styles.screen}>
      <ScrollView
        bounces={false}
        contentContainerStyle={[styles.content, compact && styles.compactContent]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <Reveal delay={720} distance={8} style={styles.brand}>
          <ForefeltMark size={50} />
        </Reveal>

        <Reveal delay={790} distance={14} style={styles.proposition}>
          <Text
            maxFontSizeMultiplier={1.14}
            style={[styles.title, compact && styles.compactTitle, { color: colors.text }]}>
            Know what to do. Practice how to do it.
          </Text>
        </Reveal>

        <Reveal delay={880} distance={12} style={styles.actions}>
          <AuthOptions />
          <Text style={[styles.privacy, { color: colors.textTertiary }]}>Private by default.</Text>
        </Reveal>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
  },
  content: {
    flexGrow: 1,
    paddingTop: space['2xl'],
    paddingBottom: space.lg,
  },
  compactContent: {
    paddingTop: space.md,
  },
  brand: {
    minHeight: 58,
    justifyContent: 'center',
  },
  proposition: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: space['3xl'],
  },
  title: {
    ...type.display,
    fontSize: 49,
    lineHeight: 52,
    maxWidth: 520,
  },
  compactTitle: {
    fontSize: 41,
    lineHeight: 44,
    letterSpacing: -1.7,
  },
  actions: {
    gap: space.md,
  },
  privacy: {
    ...type.caption,
    textAlign: 'center',
  },
});
