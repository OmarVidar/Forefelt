import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { SettingsRow } from '@/components/settings/settings-row';
import { layout, opacity, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { getLinkedAccountEmail } from '@/features/auth/auth-service';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useUserProfileState } from '@/features/auth/user-profile-provider';

const appearanceLabels = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
} as const;

export default function SettingsScreen() {
  const { colors, appearance } = useForefeltTheme();
  const [accountError, setAccountError] = useState<string | null>(null);
  const { status, user, migrationNotice, signOut } = useEntrySession();
  const { state: profileState } = useUserProfileState();
  const guest = status === 'guest';
  const linkedEmail = getLinkedAccountEmail(user);
  const profileName = profileState.status === 'ready' ? profileState.displayName : null;
  const profile = profileState.status === 'ready' ? profileState.profile : null;

  const performSignOut = () => {
    setAccountError(null);
    void signOut()
      .then(() => router.replace('/'))
      .catch(() => {
        setAccountError('Forefelt couldn’t sign out. Try again.');
      });
  };

  const confirmSignOut = () => {
    if (!linkedEmail) {
      Alert.alert(
        'Sign out without an email?',
        'You haven’t added an email to this account yet. If you sign out now, you won’t be able to sign back in to it.',
        [
          {
            text: 'Add email',
            onPress: () => router.push('/settings/profile' as never),
          },
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Sign out anyway',
            style: 'destructive',
            onPress: performSignOut,
          },
        ],
      );
      return;
    }

    Alert.alert(
      'Sign out?',
      'Your on-device preferences will stay. Account data will be hidden.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: performSignOut,
        },
      ],
    );
  };

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topTitle, { color: colors.text }]}>Settings</Text>
        <View style={styles.topSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}>
        {!guest ? (
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>ACCOUNT</Text>
            <Pressable
              accessibilityHint="Opens Profile Settings"
              accessibilityLabel="Edit your profile"
              accessibilityRole="button"
              onPress={() => router.push('/settings/profile' as never)}
              style={({ pressed }) => [
                styles.profileEntry,
                { borderBottomColor: colors.hairline },
                pressed && styles.pressed,
              ]}>
              <ProfileAvatar
                avatarUrl={profile?.avatarUrl}
                displayName={profileName ?? 'Forefelt member'}
                size={52}
              />
              <View style={styles.profileCopy}>
                <Text style={[styles.profileName, { color: colors.text }]}>
                  {profileName ?? 'Your profile'}
                </Text>
                <Text style={[styles.profileMeta, { color: colors.textSecondary }]}>
                  {profile?.username ? `@${profile.username}` : 'Choose a username'}
                </Text>
                <Text style={[styles.profileMeta, { color: colors.textTertiary }]}>
                  {linkedEmail ?? 'No email added'}
                </Text>
              </View>
              <ForefeltIcon color={colors.textTertiary} name={icons.chevronRight} size={14} />
            </Pressable>
            {migrationNotice ? (
              <Text style={[styles.notice, { color: colors.textSecondary }]}>{migrationNotice}</Text>
            ) : null}
          </View>
        ) : null}

        {!guest ? (
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>ACTIVITY</Text>
            <SettingsRow
              description="View results, pause, or delete"
              icon={icons.history}
              label="Your asks"
              onPress={() => router.push('/perception/history')}
            />
            <SettingsRow
              description="Reps and practice progress"
              icon={icons.waveform}
              label="Practice progress"
              onPress={() => router.push('/(tabs)/progress')}
            />
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>PREFERENCES</Text>
          <SettingsRow
            icon={icons.appearance}
            label="Appearance"
            onPress={() => router.push('/settings/appearance')}
            value={appearanceLabels[appearance]}
          />
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>YOUR DATA</Text>
          <SettingsRow
            description="What stays on this device"
            icon={icons.privacy}
            label="Privacy & data"
            onPress={() => router.push('/settings/privacy')}
          />
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>FOREFELT</Text>
          <SettingsRow
            icon={icons.info}
            label="About"
            onPress={() => router.push('/settings/about')}
          />
        </View>

        {!guest ? (
          <View style={styles.accountActions}>
            <Button
              label="Sign out"
              onPress={confirmSignOut}
              showArrow={false}
              variant="destructive"
            />
            {accountError ? (
              <Text style={[styles.accountError, { color: colors.danger }]}>{accountError}</Text>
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: layout.gutter,
    paddingTop: space.xs,
    paddingBottom: space.xs,
  },
  topTitle: {
    ...type.bodyStrong,
    fontSize: 17,
  },
  topSpacer: {
    width: layout.minimumTouchTarget,
  },
  scrollContent: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.md,
    paddingBottom: space['4xl'],
  },
  section: {
    marginBottom: space['2xl'],
  },
  sectionLabel: {
    ...type.eyebrow,
    marginBottom: space.xs,
  },
  profileEntry: {
    minHeight: 78,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  profileCopy: {
    flex: 1,
    paddingVertical: space.sm,
  },
  profileName: {
    ...type.bodyStrong,
    fontSize: 16,
  },
  profileMeta: {
    ...type.caption,
    marginTop: 2,
  },
  notice: {
    ...type.caption,
    marginTop: space.sm,
  },
  accountActions: {
    marginTop: space.xs,
    marginBottom: space.xl,
  },
  accountError: {
    ...type.caption,
    marginTop: space.xs,
    textAlign: 'center',
  },
  version: {
    ...type.caption,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
