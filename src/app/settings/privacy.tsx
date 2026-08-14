import { router } from 'expo-router';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { clearCachedUserProfile } from '@/features/auth/user-profile';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { clearLocalPreferences } from '@/lib/preferences';
import { Reveal } from '@/motion/reveal';

type DataStatementProps = {
  title: string;
  body: string;
};

function DataStatement({ title, body }: DataStatementProps) {
  const { colors } = useForefeltTheme();
  return (
    <View style={[styles.statement, { borderTopColor: colors.hairline }]}>
      <Text style={[styles.statementTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.statementBody, { color: colors.textSecondary }]}>{body}</Text>
    </View>
  );
}

export default function PrivacyScreen() {
  const { colors, setAppearance } = useForefeltTheme();
  const { clearDraft } = useSituationDraft();
  const { signOut, user } = useEntrySession();

  const confirmClear = () => {
    Alert.alert(
      'Clear local Forefelt data?',
      'This removes your appearance choice, opening preference, and current unfinished situation from this device.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Clear data',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await clearDraft();
                await clearLocalPreferences();
                await setAppearance('system');
                if (user) await clearCachedUserProfile(user.id);
                await signOut();
                router.replace('/');
              } catch {
                Alert.alert('Data wasn’t cleared', 'Some local data may remain. Try again.');
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topLabel, { color: colors.textSecondary }]}>PRIVACY & DATA</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Reveal>
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>Private is the default.</Text>
          <Text maxFontSizeMultiplier={1.35} style={[styles.intro, { color: colors.textSecondary }]}>Forefelt keeps only what helps you prepare. Intimate details never belong in analytics.</Text>
        </Reveal>

        <Reveal delay={90} style={styles.statements}>
          <DataStatement
            body="Your appearance choice and opening completion are stored locally so Forefelt reopens where you expect."
            title="On this device"
          />
          <DataStatement
            body="Voice recordings use temporary app storage. Forefelt does not intentionally retain raw audio after the active flow."
            title="Temporary audio"
          />
          <DataStatement
            body="Product events contain action names and counts—not situation text, names, recordings, or transcripts."
            title="Private analytics"
          />
        </Reveal>

        <Reveal delay={150} style={styles.clearSection}>
          <Text style={[styles.clearTitle, { color: colors.text }]}>Local controls</Text>
          <Text style={[styles.clearBody, { color: colors.textSecondary }]}>Remove the preferences and unfinished situation currently held on this device.</Text>
          <Button label="Clear local data" onPress={confirmClear} showArrow={false} variant="destructive" />
        </Reveal>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.sm,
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
    paddingTop: space['4xl'],
    paddingBottom: space['5xl'],
  },
  title: {
    ...type.display,
    marginBottom: space.lg,
  },
  intro: {
    ...type.body,
    maxWidth: 390,
  },
  statements: {
    marginTop: space['4xl'],
  },
  statement: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.xl,
  },
  statementTitle: {
    ...type.bodyStrong,
    marginBottom: space.xs,
  },
  statementBody: {
    ...type.body,
    fontSize: 15,
    lineHeight: 22,
  },
  clearSection: {
    marginTop: space['3xl'],
  },
  clearTitle: {
    ...type.title,
    fontSize: 27,
    lineHeight: 32,
    marginBottom: space.sm,
  },
  clearBody: {
    ...type.body,
    marginBottom: space.lg,
  },
});
