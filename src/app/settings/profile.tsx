import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { UsernameField } from '@/features/auth/components/username-field';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  prepareAvatarImage,
  removeProfileAvatar,
  updatePublicProfile,
  uploadProfileAvatar,
} from '@/features/auth/user-profile';
import { useUserProfileState } from '@/features/auth/user-profile-provider';

type PendingPhoto = { uri: string; width: number; height: number };

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function ProfileSettingsScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { status, user } = useEntrySession();
  const { state: profileState, refresh } = useUserProfileState();
  const profile = profileState.status === 'ready' ? profileState.profile : null;
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameReady, setUsernameReady] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<PendingPhoto | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const initializedProfileRef = useRef<string | null>(null);

  useEffect(() => {
    if (!profile || initializedProfileRef.current === profile.userId) return;
    initializedProfileRef.current = profile.userId;
    setDisplayName(profile.displayName);
    setUsername(profile.username ?? '');
  }, [profile]);

  useEffect(() => {
    if (status === 'entry' || status === 'guest') router.replace('/');
  }, [status]);

  const cleanDisplayName = displayName.trim();
  const profileChanged = Boolean(profile) && (
    cleanDisplayName !== profile?.displayName
    || username !== (profile?.username ?? '')
  );
  const canSaveProfile = cleanDisplayName.length >= 1
    && cleanDisplayName.length <= 40
    && usernameReady
    && profileChanged
    && !savingProfile;
  const avatarUrl = pendingPhoto?.uri ?? profile?.avatarUrl ?? null;
  const busy = preparingPhoto || savingPhoto || removingPhoto;
  const statusMessage = useMemo(() => {
    if (preparingPhoto) return 'Preparing photo…';
    if (savingPhoto) return 'Uploading photo…';
    if (removingPhoto) return 'Removing photo…';
    return null;
  }, [preparingPhoto, removingPhoto, savingPhoto]);

  const resetMessages = () => {
    setError(null);
    setSuccess(null);
  };

  const choosePhoto = async () => {
    if (busy) return;
    resetMessages();
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 1,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) return;
      setPreparingPhoto(true);
      const prepared = await prepareAvatarImage({
        uri: asset.uri,
        width: asset.width,
        height: asset.height,
      });
      setPendingPhoto(prepared);
    } catch (caught) {
      setError(messageFor(caught, 'That photo could not be opened. Try another one.'));
    } finally {
      setPreparingPhoto(false);
    }
  };

  const savePhoto = async () => {
    if (!user || !pendingPhoto || savingPhoto) return;
    resetMessages();
    setSavingPhoto(true);
    try {
      await uploadProfileAvatar(user.id, pendingPhoto.uri);
      setPendingPhoto(null);
      await refresh();
      setSuccess('Profile photo updated.');
    } catch (caught) {
      setError(messageFor(caught, 'The profile photo could not upload. Try again.'));
    } finally {
      setSavingPhoto(false);
    }
  };

  const confirmRemovePhoto = () => {
    if (!profile?.avatarUrl || busy) return;
    Alert.alert('Remove profile photo?', 'Your initials will be shown instead.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          resetMessages();
          setRemovingPhoto(true);
          void removeProfileAvatar()
            .then(async () => {
              setPendingPhoto(null);
              await refresh();
              setSuccess('Profile photo removed.');
            })
            .catch((caught: unknown) => {
              setError(messageFor(caught, 'The profile photo could not be removed.'));
            })
            .finally(() => setRemovingPhoto(false));
        },
      },
    ]);
  };

  const saveProfile = async () => {
    if (!canSaveProfile) return;
    resetMessages();
    setSavingProfile(true);
    try {
      const updated = await updatePublicProfile({ displayName: cleanDisplayName, username });
      setDisplayName(updated.displayName);
      setUsername(updated.username ?? '');
      await refresh();
      setSuccess('Profile updated.');
    } catch (caught) {
      setError(messageFor(caught, 'Your profile could not be updated.'));
    } finally {
      setSavingProfile(false);
    }
  };

  if (status !== 'authenticated' || !user) return null;

  return (
    <Screen edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.flex}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.topTitle, { color: colors.text }]}>Profile Settings</Text>
          <View style={styles.topSpacer} />
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + space['5xl'] },
          ]}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.avatarSection}>
            <Pressable
              accessibilityLabel="Change profile photo"
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void choosePhoto()}
              style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}>
              <ProfileAvatar
                avatarUrl={avatarUrl}
                displayName={cleanDisplayName || profile?.displayName || 'Forefelt member'}
                size={112}
              />
              <View style={[styles.editPill, { backgroundColor: colors.inverse }]}>
                <Text style={[styles.editPillText, { color: colors.inverseText }]}>Edit</Text>
              </View>
            </Pressable>
            <Text style={[styles.profileName, { color: colors.text }]}>
              {cleanDisplayName || profile?.displayName || 'Your profile'}
            </Text>
            <Text style={[styles.profileUsername, { color: colors.textSecondary }]}>
              {username ? `@${username}` : 'Choose a public username'}
            </Text>
            {statusMessage ? (
              <Text accessibilityLiveRegion="polite" style={[styles.status, { color: colors.textSecondary }]}>
                {statusMessage}
              </Text>
            ) : null}
            {pendingPhoto ? (
              <View style={styles.photoActions}>
                <Button label="Save photo" loading={savingPhoto} onPress={() => void savePhoto()} showArrow={false} />
                <Button label="Cancel" onPress={() => setPendingPhoto(null)} showArrow={false} variant="quiet" />
              </View>
            ) : (
              <View style={styles.photoActions}>
                <Button label="Change picture" onPress={() => void choosePhoto()} showArrow={false} variant="quiet" />
                {profile?.avatarUrl ? (
                  <Button label="Remove picture" onPress={confirmRemovePhoto} showArrow={false} variant="quiet" />
                ) : null}
              </View>
            )}
          </View>

          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>PERSONAL INFORMATION</Text>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Display name</Text>
            <TextInput
              accessibilityLabel="Display name"
              autoCapitalize="words"
              autoComplete="name"
              keyboardAppearance={isDark ? 'dark' : 'light'}
              maxLength={40}
              onChangeText={(value) => {
                setDisplayName(value);
                resetMessages();
              }}
              placeholder="Display name"
              placeholderTextColor={colors.textTertiary}
              selectionColor={colors.text}
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={displayName}
            />

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Username</Text>
            <UsernameField
              currentUsername={profile?.username}
              onChangeText={(value) => {
                setUsername(value);
                resetMessages();
              }}
              onReadyChange={setUsernameReady}
              value={username}
            />

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Email address</Text>
            <View style={[styles.readOnlyField, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.readOnlyText, { color: colors.textSecondary }]}>{user.email ?? 'Signed in'}</Text>
              <Text style={[styles.readOnlyBadge, { color: colors.textTertiary }]}>ACCOUNT EMAIL</Text>
            </View>

            <View style={styles.feedbackSlot}>
              {error ? (
                <Text accessibilityLiveRegion="polite" style={[styles.feedback, { color: colors.danger }]}>{error}</Text>
              ) : success ? (
                <Text accessibilityLiveRegion="polite" style={[styles.feedback, { color: '#4C8B68' }]}>{success}</Text>
              ) : null}
            </View>

            <Button
              disabled={!canSaveProfile}
              label="Save changes"
              loading={savingProfile}
              onPress={() => void saveProfile()}
              showArrow={false}
            />
            {profileChanged ? (
              <Button
                label="Cancel changes"
                onPress={() => {
                  setDisplayName(profile?.displayName ?? '');
                  setUsername(profile?.username ?? '');
                  resetMessages();
                }}
                showArrow={false}
                variant="quiet"
              />
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    minHeight: layout.minimumTouchTarget + space.sm,
    paddingHorizontal: layout.gutter,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topTitle: { ...type.bodyStrong },
  topSpacer: { width: layout.minimumTouchTarget },
  content: {
    paddingHorizontal: layout.gutter,
    paddingBottom: space['5xl'],
  },
  avatarSection: { alignItems: 'center', paddingTop: space.xl, paddingBottom: space['3xl'] },
  avatarButton: { position: 'relative', marginBottom: space.lg },
  editPill: {
    position: 'absolute',
    right: -4,
    bottom: 2,
    minHeight: 30,
    borderRadius: 15,
    paddingHorizontal: space.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editPillText: { ...type.caption, fontWeight: '700' },
  profileName: { ...type.title, textAlign: 'center' },
  profileUsername: { ...type.body, marginTop: space.xs, textAlign: 'center' },
  status: { ...type.caption, marginTop: space.sm },
  photoActions: { width: '100%', maxWidth: 340, marginTop: space.lg, gap: space.xs },
  section: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  sectionLabel: { ...type.eyebrow, marginBottom: space.lg },
  fieldLabel: { ...type.caption, marginBottom: space.xs, marginTop: space.md },
  input: {
    minHeight: 58,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    ...type.body,
  },
  readOnlyField: {
    minHeight: 58,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  readOnlyText: { ...type.body, flex: 1 },
  readOnlyBadge: { ...type.eyebrow, fontSize: 9 },
  feedbackSlot: { minHeight: 42, justifyContent: 'center' },
  feedback: { ...type.caption, textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
