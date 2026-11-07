import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { SettingsRow } from '@/components/settings/settings-row';
import { layout, opacity, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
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
  const { state: profileState } = useUserProfileState();
  const guest = status === 'guest';
  const hasAccountProvider = providers.apple || providers.google || providers.email;
  const profileReady = guest || profileState.status === 'ready' || profileState.status === 'unavailable';
  const profileName = profileState.status === 'ready' ? profileState.displayName : null;
  const profile = profileState.status === 'ready' ? profileState.profile : null;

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

  if (!profileReady) {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <View accessible accessibilityLabel="Preparing your profile" style={styles.readiness} />
      </Screen>
    );
  }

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
            You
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
            <Pressable
              accessibilityHint="Opens Profile Settings"
              accessibilityLabel="Edit your profile"
              accessibilityRole="button"
              onPress={() => router.push('/settings/profile')}
              style={({ pressed }) => [
                styles.profileEntry,
                { borderBottomColor: colors.hairline },
                pressed && styles.pressed,
              ]}>
              <ProfileAvatar
                avatarUrl={profile?.avatarUrl}
                displayName={profileName ?? 'Forefelt member'}
                size={58}
              />
              <View style={styles.profileCopy}>
                <Text style={[styles.profileName, { color: colors.text }]}>{profileName ?? 'Your profile'}</Text>
                <Text style={[styles.profileUsername, { color: colors.textSecondary }]}>
                  {profile?.username ? `@${profile.username}` : 'Choose a username'}
                </Text>
                <Text style={[styles.profileEmail, { color: colors.textTertiary }]}>{user?.email ?? 'Signed in'}</Text>
              </View>
              <ForefeltIcon color={colors.textTertiary} name={icons.chevronRight} size={15} />
            </Pressable>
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
  readiness: {
    flex: 1,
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
  profileEntry: {
    minHeight: 86,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  profileCopy: { flex: 1, paddingVertical: space.md },
  profileName: { ...type.bodyStrong, fontSize: 17 },
  profileUsername: { ...type.caption, marginTop: 2 },
  profileEmail: { ...type.caption, marginTop: 2 },
  pressed: { opacity: opacity.pressed },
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
