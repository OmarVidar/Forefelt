import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { SettingsRow } from '@/components/settings/settings-row';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { supabase } from '@/features/auth/supabase';
import { Reveal } from '@/motion/reveal';

const appearanceLabels = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
} as const;

export default function YouScreen() {
  const { colors, appearance } = useForefeltTheme();
  const [accountError, setAccountError] = useState<string | null>(null);
  const {
    status,
    user,
    providers,
    migrationNotice,
    signOut,
  } = useEntrySession();
  const guest = status === 'guest';
  const hasAccountProvider = providers.apple || providers.google || providers.email;
  const metadataName =
    user?.user_metadata.full_name ??
    user?.user_metadata.first_name ??
    user?.user_metadata.given_name ??
    null;
  const [storedProfile, setStoredProfile] = useState<{
    userId: string;
    firstName: string;
  } | null>(null);
  const profileName =
    metadataName ??
    (storedProfile && storedProfile.userId === user?.id ? storedProfile.firstName : null);

  useEffect(() => {
    if (!user || !supabase || metadataName) return;

    let active = true;
    void supabase
      .from('profiles')
      .select('first_name')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        const firstName = typeof data?.first_name === 'string' ? data.first_name.trim() : '';
        if (active && firstName) setStoredProfile({ userId: user.id, firstName });
      });

    return () => {
      active = false;
    };
  }, [metadataName, user]);

  const confirmSignOut = () => {
    Alert.alert('Sign out?', 'Your on-device preferences will stay. Account data will be hidden.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          setAccountError(null);
          void signOut().catch(() => {
            setAccountError('Forefelt couldn\u2019t sign out. Try again.');
          });
        },
      },
    ]);
  };

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        alwaysBounceVertical={false}
        bounces={false}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        overScrollMode="never"
        showsVerticalScrollIndicator={false}>
        <Reveal style={styles.header}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>
            {guest ? 'You' : profileName ?? 'You'}
          </Text>
          {guest ? (
            <Text maxFontSizeMultiplier={1.35} style={[styles.subtitle, { color: colors.textSecondary }]}>
              Using Forefelt as guest.
            </Text>
          ) : null}
        </Reveal>

        {guest && hasAccountProvider ? (
          <Reveal
            delay={55}
            style={[styles.accountInvitation, { borderBottomColor: colors.hairline }]}>
            <Text style={[styles.accountTitle, { color: colors.text }]}>Save your Forefelt.</Text>
            <Text style={[styles.accountBody, { color: colors.textSecondary }]}>
              Keep this device’s eligible progress when you add an account.
            </Text>
            <AuthOptions includeGuest={false} />
          </Reveal>
        ) : !guest ? (
          <Reveal delay={55} style={styles.accountSummary}>
            <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>ACCOUNT</Text>
            <Text style={[styles.accountIdentity, { color: colors.text }]}>
              {user?.email ?? 'Signed in'}
            </Text>
            {migrationNotice ? (
              <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.textSecondary }]}>
                {migrationNotice}
              </Text>
            ) : null}
          </Reveal>
        ) : null}

        <Reveal delay={100} style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>PREFERENCES</Text>
          <SettingsRow
            icon={icons.appearance}
            label="Appearance"
            onPress={() => router.push('/settings/appearance')}
            value={appearanceLabels[appearance]}
          />
        </Reveal>

        <Reveal delay={145} style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>YOUR DATA</Text>
          {!guest ? (
            <SettingsRow
              description="Tests, versions, and real results"
              icon={icons.history}
              label="Human preview history"
              onPress={() => router.push('/perception/history')}
            />
          ) : null}
          <SettingsRow
            description="What stays on this device"
            icon={icons.privacy}
            label="Privacy & data"
            onPress={() => router.push('/settings/privacy')}
          />
        </Reveal>

        <Reveal delay={190} style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>FOREFELT</Text>
          <SettingsRow
            icon={icons.info}
            label="About"
            onPress={() => router.push('/settings/about')}
          />
        </Reveal>

        {!guest ? (
          <View style={styles.accountActions}>
            <Button label="Sign out" onPress={confirmSignOut} showArrow={false} variant="quiet" />
            {accountError ? (
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.accountError, { color: colors.textSecondary }]}>
                {accountError}
              </Text>
            ) : null}
          </View>
        ) : null}

        <Text style={[styles.version, { color: colors.textTertiary }]}>
          Version {Constants.expoConfig?.version ?? '0.1.0'}
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: layout.gutter,
    paddingBottom: layout.tabBarHeight + space['4xl'],
  },
  header: {
    paddingTop: space['3xl'],
    paddingBottom: space['3xl'],
  },
  title: {
    ...type.display,
    marginBottom: space.md,
  },
  subtitle: {
    ...type.body,
    maxWidth: 350,
  },
  accountInvitation: {
    gap: space.lg,
    marginBottom: space['4xl'],
    paddingBottom: space['3xl'],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  accountTitle: {
    ...type.title,
  },
  accountBody: {
    ...type.body,
    maxWidth: 430,
  },
  accountSummary: {
    marginBottom: space['4xl'],
  },
  accountIdentity: {
    ...type.bodyStrong,
    marginTop: space.sm,
  },
  notice: {
    ...type.caption,
    marginTop: space.sm,
  },
  section: {
    marginBottom: space['3xl'],
  },
  sectionLabel: {
    ...type.eyebrow,
    marginBottom: space.xs,
  },
  accountActions: {
    marginTop: -space.md,
    marginBottom: space['3xl'],
  },
  accountError: {
    ...type.caption,
    marginTop: space.xs,
  },
  version: {
    ...type.caption,
    marginTop: space.sm,
  },
});
