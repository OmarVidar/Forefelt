import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/core/back-button';
import { BottomSheetOverlay } from '@/components/core/bottom-sheet-overlay';
import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import {
  getLinkedAccountEmail,
  updateAccountEmail,
} from '@/features/auth/auth-service';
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
import { confirmationHaptic, selectionHaptic } from '@/lib/haptics';

type PendingPhoto = { uri: string; width: number; height: number };

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function ProfileSettingsScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { status, user, deleteAccount, verifyAccountEmailChange } = useEntrySession();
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

  // Email add / change state
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [updatingEmail, setUpdatingEmail] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [sentEmailTarget, setSentEmailTarget] = useState<string | null>(null);
  const [emailOtp, setEmailOtp] = useState('');
  const [verifyingEmailOtp, setVerifyingEmailOtp] = useState(false);
  const [emailOtpError, setEmailOtpError] = useState<string | null>(null);

  // Delete account state
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const initializedProfileRef = useRef<string | null>(null);
  const emailInputRef = useRef<TextInput>(null);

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

  const currentEmail = getLinkedAccountEmail(user) ?? '';
  const hasLinkedEmail = Boolean(currentEmail);
  const pendingEmailAddress = user?.new_email?.trim() || null;
  const activePendingEmail = sentEmailTarget ?? pendingEmailAddress;
  const normalizedNextEmail = newEmail.trim().toLowerCase();
  const canSubmitEmail =
    Boolean(normalizedNextEmail)
    && normalizedNextEmail !== currentEmail.trim().toLowerCase()
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedNextEmail)
    && !updatingEmail;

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
      confirmationHaptic();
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
    Keyboard.dismiss();
    resetMessages();
    setSavingProfile(true);
    try {
      const updated = await updatePublicProfile({ displayName: cleanDisplayName, username });
      setDisplayName(updated.displayName);
      setUsername(updated.username ?? '');
      await refresh();
      confirmationHaptic();
      setSuccess('Profile updated.');
    } catch (caught) {
      setError(messageFor(caught, 'Your profile could not be updated.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const openEmailEditor = () => {
    selectionHaptic();
    setEmailError(null);
    setEmailNotice(null);
    setEmailOtpError(null);
    setNewEmail('');
    setEditingEmail(true);
    requestAnimationFrame(() => emailInputRef.current?.focus());
  };

  const submitEmailChange = async () => {
    if (!canSubmitEmail) return;
    Keyboard.dismiss();
    setEmailError(null);
    setEmailNotice(null);
    setEmailOtpError(null);
    setUpdatingEmail(true);
    try {
      const { email } = await updateAccountEmail(normalizedNextEmail);
      confirmationHaptic();
      setEditingEmail(false);
      setNewEmail('');
      setSentEmailTarget(email);
      setEmailOtp('');
      setEmailNotice(
        `Confirmation sent to ${email}. Enter the 6-digit code below or open the link in your inbox.`,
      );
    } catch (caught) {
      setEmailError(messageFor(caught, 'Could not update your email right now.'));
    } finally {
      setUpdatingEmail(false);
    }
  };

  const submitEmailOtpVerification = async () => {
    if (!activePendingEmail || emailOtp.length !== 6 || verifyingEmailOtp) return;
    Keyboard.dismiss();
    setEmailOtpError(null);
    setVerifyingEmailOtp(true);
    try {
      await verifyAccountEmailChange({
        email: activePendingEmail,
        token: emailOtp,
      });
      confirmationHaptic();
      setSentEmailTarget(null);
      setEmailOtp('');
      setEmailNotice(
        hasLinkedEmail ? 'Email address updated.' : 'Email address added to your account.',
      );
    } catch (caught) {
      setEmailOtpError(
        messageFor(caught, 'That code didn’t work. Check the 6 digits or use the link in your inbox.'),
      );
    } finally {
      setVerifyingEmailOtp(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (deletingAccount) return;
    Keyboard.dismiss();
    setDeleteError(null);
    setDeletingAccount(true);
    try {
      await deleteAccount();
      confirmationHaptic();
      setDeleteSheetOpen(false);
      router.replace('/');
    } catch (caught) {
      setDeleteError(
        messageFor(caught, 'Couldn’t delete your account right now. Please try again.'),
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  if (status !== 'authenticated' || !user) return null;

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topTitle, { color: colors.text }]}>Profile Settings</Text>
        <View style={styles.topSpacer} />
      </View>

      <KeyboardAwareScrollView
        bottomOffset={76}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 20) + space['4xl'] },
        ]}
        extraKeyboardSpace={28}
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
              size={108}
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
            style={[
              styles.input,
              { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text },
            ]}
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

          <View style={styles.feedbackSlot}>
            {error ? (
              <Text accessibilityLiveRegion="polite" style={[styles.feedback, { color: colors.danger }]}>
                {error}
              </Text>
            ) : success ? (
              <Text accessibilityLiveRegion="polite" style={[styles.feedback, { color: '#4C8B68' }]}>
                {success}
              </Text>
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

        <View style={[styles.section, styles.accountSection, { borderTopColor: colors.hairline }]}>
          <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>ACCOUNT</Text>

          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Email address</Text>
          <View
            style={[
              styles.emailFieldRow,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}>
            <View style={styles.emailTextWrap}>
              <Text
                adjustsFontSizeToFit
                ellipsizeMode="middle"
                maxFontSizeMultiplier={1.05}
                minimumFontScale={0.62}
                numberOfLines={1}
                style={[
                  styles.emailValue,
                  { color: hasLinkedEmail ? colors.text : colors.textSecondary },
                ]}>
                {currentEmail || 'No email added'}
              </Text>
            </View>
            <Pressable
              accessibilityLabel={hasLinkedEmail ? 'Change email address' : 'Add email address'}
              accessibilityRole="button"
              onPress={() => {
                if (editingEmail) {
                  setEditingEmail(false);
                  setEmailError(null);
                  setNewEmail('');
                } else {
                  openEmailEditor();
                }
              }}
              style={({ pressed }) => [
                styles.changeEmailBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.elevated,
                  borderColor: colors.border,
                },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.changeEmailBtnText, { color: colors.text }]}>
                {editingEmail ? 'Close' : hasLinkedEmail ? 'Change' : 'Add email'}
              </Text>
            </Pressable>
          </View>

          {!hasLinkedEmail && !activePendingEmail && !editingEmail && !emailNotice ? (
            <Text style={[styles.emailHint, { color: colors.textTertiary }]}>
              Add an email to sign in on other devices or keep access if you sign out.
            </Text>
          ) : null}

          {pendingEmailAddress && !emailNotice ? (
            <Text style={[styles.emailHint, { color: colors.accent }]}>
              Pending verification: {pendingEmailAddress}
            </Text>
          ) : null}

          {editingEmail ? (
            <View
              style={[
                styles.emailEditorCard,
                { backgroundColor: colors.elevated, borderColor: colors.border },
              ]}>
              <Text style={[styles.emailEditorLabel, { color: colors.textSecondary }]}>
                {hasLinkedEmail ? 'New email address' : 'Email address'}
              </Text>
              <TextInput
                ref={emailInputRef}
                accessibilityLabel={hasLinkedEmail ? 'New email address' : 'Email address'}
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                editable={!updatingEmail}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                keyboardType="email-address"
                onChangeText={(value) => {
                  setNewEmail(value);
                  setEmailError(null);
                }}
                onSubmitEditing={() => void submitEmailChange()}
                placeholder="name@example.com"
                placeholderTextColor={colors.textTertiary}
                returnKeyType="done"
                selectionColor={colors.text}
                style={[
                  styles.input,
                  { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text },
                ]}
                textContentType="emailAddress"
                value={newEmail}
              />
              {emailError ? (
                <Text accessibilityLiveRegion="polite" style={[styles.emailFeedback, { color: colors.danger }]}>
                  {emailError}
                </Text>
              ) : null}
              <View style={styles.emailEditorActions}>
                <Button
                  disabled={!canSubmitEmail}
                  label="Send verification"
                  loading={updatingEmail}
                  onPress={() => void submitEmailChange()}
                  showArrow={false}
                />
                <Button
                  disabled={updatingEmail}
                  label="Cancel"
                  onPress={() => {
                    Keyboard.dismiss();
                    setEditingEmail(false);
                    setNewEmail('');
                    setEmailError(null);
                  }}
                  showArrow={false}
                  variant="quiet"
                />
              </View>
            </View>
          ) : null}

          {emailNotice ? (
            <Text accessibilityLiveRegion="polite" style={[styles.emailNotice, { color: '#4C8B68' }]}>
              {emailNotice}
            </Text>
          ) : null}

          {activePendingEmail && !editingEmail ? (
            <View
              style={[
                styles.emailEditorCard,
                { backgroundColor: colors.elevated, borderColor: colors.border },
              ]}>
              <Text style={[styles.emailEditorLabel, { color: colors.textSecondary }]}>
                6-digit verification code for {activePendingEmail}
              </Text>
              <TextInput
                accessibilityLabel="Email verification code"
                autoCapitalize="none"
                autoComplete="one-time-code"
                autoCorrect={false}
                editable={!verifyingEmailOtp}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={(value) => {
                  setEmailOtp(value.replace(/\D/g, '').slice(0, 6));
                  if (emailOtpError) setEmailOtpError(null);
                }}
                onSubmitEditing={() => void submitEmailOtpVerification()}
                placeholder="000000"
                placeholderTextColor={colors.textTertiary}
                returnKeyType="done"
                selectionColor={colors.text}
                style={[
                  styles.input,
                  styles.emailOtpInput,
                  { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text },
                ]}
                textContentType="oneTimeCode"
                value={emailOtp}
              />
              {emailOtpError ? (
                <Text accessibilityLiveRegion="polite" style={[styles.emailFeedback, { color: colors.danger }]}>
                  {emailOtpError}
                </Text>
              ) : null}
              <Button
                disabled={emailOtp.length !== 6}
                label="Verify code"
                loading={verifyingEmailOtp}
                onPress={() => void submitEmailOtpVerification()}
                showArrow={false}
              />
            </View>
          ) : null}

          <View style={styles.dangerZone}>
            <Pressable
              accessibilityLabel="Delete account"
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                Keyboard.dismiss();
                setDeleteError(null);
                setDeleteSheetOpen(true);
              }}
              style={({ pressed }) => [
                styles.deleteRow,
                {
                  backgroundColor: isDark ? 'rgba(214, 72, 69, 0.08)' : 'rgba(214, 72, 69, 0.06)',
                  borderColor: 'rgba(214, 72, 69, 0.30)',
                },
                pressed && styles.pressed,
              ]}>
              <ForefeltIcon color={colors.danger} name={icons.delete} size={18} />
              <View style={styles.deleteCopy}>
                <Text style={[styles.deleteTitle, { color: colors.danger }]}>Delete account</Text>
                <Text style={[styles.deleteSub, { color: colors.textSecondary }]}>
                  Permanently remove your profile, asks, takes, and messages
                </Text>
              </View>
            </Pressable>
          </View>
        </View>
      </KeyboardAwareScrollView>

      <BottomSheetOverlay
        backdropOpacity={0.58}
        backgroundColor={colors.elevated}
        disabled={deletingAccount}
        onClose={() => {
          if (!deletingAccount) setDeleteSheetOpen(false);
        }}
        portalName="delete-account-sheet"
        sheetStyle={styles.deleteSheet}
        visible={deleteSheetOpen}>
        <View style={styles.deleteSheetContent}>
          <Text style={[styles.deleteSheetTitle, { color: colors.text }]}>
            Delete your account?
          </Text>
          <Text style={[styles.deleteSheetBody, { color: colors.textSecondary }]}>
            This permanently deletes your Forefelt account, profile, asks, photos, voice notes, takes, comments, and messages. This action cannot be undone.
          </Text>

          {deleteError ? (
            <Text accessibilityLiveRegion="polite" style={[styles.deleteSheetError, { color: colors.danger }]}>
              {deleteError}
            </Text>
          ) : null}

          <View style={styles.deleteSheetActions}>
            <Pressable
              accessibilityRole="button"
              disabled={deletingAccount}
              onPress={() => {
                selectionHaptic();
                setDeleteSheetOpen(false);
              }}
              style={({ pressed }) => [
                styles.sheetSecondaryBtn,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.sheetSecondaryLabel, { color: colors.text }]}>Keep account</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={deletingAccount}
              onPress={() => void handleConfirmDeleteAccount()}
              style={({ pressed }) => [
                styles.sheetDangerBtn,
                { backgroundColor: colors.danger },
                (pressed || deletingAccount) && styles.pressed,
              ]}>
              {deletingAccount ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.sheetDangerLabel}>Delete permanently</Text>
              )}
            </Pressable>
          </View>
        </View>
      </BottomSheetOverlay>
    </Screen>
  );
}

const styles = StyleSheet.create({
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
  },
  avatarSection: {
    alignItems: 'center',
    paddingTop: space.lg,
    paddingBottom: space['2xl'],
  },
  avatarButton: { position: 'relative', marginBottom: space.md },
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
  photoActions: { width: '100%', maxWidth: 340, marginTop: space.md, gap: space.xs },
  section: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  accountSection: {
    marginTop: space['2xl'],
    paddingTop: space.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionLabel: { ...type.eyebrow, marginBottom: space.md },
  fieldLabel: { ...type.caption, marginBottom: space.xs, marginTop: space.md },
  input: {
    minHeight: 54,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    ...type.body,
  },
  emailFieldRow: {
    minHeight: 56,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  emailTextWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  emailValue: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    includeFontPadding: false,
  },
  changeEmailBtn: {
    flexShrink: 0,
    height: 36,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeEmailBtnText: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 16,
  },
  emailHint: {
    ...type.caption,
    marginTop: space.xs,
  },
  emailEditorCard: {
    marginTop: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
  },
  emailEditorLabel: {
    ...type.caption,
  },
  emailFeedback: {
    ...type.caption,
  },
  emailEditorActions: {
    gap: space.xs,
    marginTop: 2,
  },
  emailNotice: {
    ...type.caption,
    marginTop: space.sm,
    lineHeight: 18,
  },
  emailOtpInput: {
    fontVariant: ['tabular-nums'],
    letterSpacing: 6,
    textAlign: 'center',
  },
  feedbackSlot: { minHeight: 34, justifyContent: 'center' },
  feedback: { ...type.caption, textAlign: 'center' },
  dangerZone: {
    marginTop: space.xl,
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
  },
  deleteCopy: {
    flex: 1,
    gap: 2,
  },
  deleteTitle: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 19,
  },
  deleteSub: {
    ...type.caption,
    fontSize: 12.5,
    lineHeight: 17,
  },
  deleteSheet: {
    paddingHorizontal: layout.gutter,
  },
  deleteSheetContent: {
    gap: space.md,
    paddingTop: space.xs,
    paddingBottom: space.sm,
  },
  deleteSheetTitle: {
    ...type.title,
    fontSize: 23,
    lineHeight: 28,
  },
  deleteSheetBody: {
    ...type.body,
    fontSize: 15,
    lineHeight: 22,
  },
  deleteSheetError: {
    ...type.caption,
    textAlign: 'center',
  },
  deleteSheetActions: {
    flexDirection: 'row',
    gap: space.sm,
    marginTop: space.xs,
  },
  sheetSecondaryBtn: {
    flex: 1,
    height: 50,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSecondaryLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
  },
  sheetDangerBtn: {
    flex: 1,
    height: 50,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetDangerLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  pressed: { opacity: opacity.pressed },
});
