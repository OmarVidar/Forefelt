import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { ForefeltMark } from '@/components/core/forefelt-mark';
import { Screen } from '@/components/core/screen';
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useAppUpdate } from '@/features/updates/app-update-provider';
import { selectionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';

export default function AboutScreen() {
  const { colors } = useForefeltTheme();
  const { checking, installedBuild, checkForUpdatesManually } = useAppUpdate();
  const [checkNote, setCheckNote] = useState<string | null>(null);

  const versionName =
    installedBuild?.versionName ?? Constants.expoConfig?.version ?? '0.1.0';
  const buildNumber =
    installedBuild?.buildCode?.toString()
    ?? Constants.platform?.ios?.buildNumber
    ?? Constants.platform?.android?.versionCode?.toString()
    ?? '1';

  const handleCheckUpdates = async () => {
    selectionHaptic();
    setCheckNote(null);
    const outcome = await checkForUpdatesManually();
    if (outcome === 'up_to_date') {
      setCheckNote("You're on the latest version.");
    } else if (outcome === 'error') {
      setCheckNote("Couldn't reach the update server right now.");
    }
  };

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

        <View style={styles.footerBlock}>
          <Pressable
            accessibilityLabel="Check for updates"
            accessibilityRole="button"
            disabled={checking}
            onPress={() => {
              void handleCheckUpdates();
            }}
            style={({ pressed }) => [
              styles.updateButton,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
              checking && styles.disabled,
              pressed && styles.pressed,
            ]}>
            {checking ? (
              <ActivityIndicator color={colors.text} size="small" />
            ) : (
              <Text style={[styles.updateButtonLabel, { color: colors.text }]}>
                Check for updates
              </Text>
            )}
          </Pressable>

          {checkNote ? (
            <Text style={[styles.checkNote, { color: colors.textSecondary }]}>
              {checkNote}
            </Text>
          ) : null}

          <Text style={[styles.version, { color: colors.textTertiary }]}>
            Version {versionName} · Build {buildNumber}
          </Text>
        </View>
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
  footerBlock: {
    gap: space.sm,
    alignItems: 'flex-start',
  },
  updateButton: {
    minHeight: 42,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  updateButtonLabel: {
    ...type.caption,
    fontSize: 13.5,
  },
  checkNote: {
    ...type.caption,
  },
  pressed: {
    opacity: opacity.pressed,
  },
  disabled: {
    opacity: opacity.disabled,
  },
});
