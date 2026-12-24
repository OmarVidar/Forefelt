import { isAuthApiError } from '@supabase/supabase-js';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  FadeOutDown,
  FadeOutUp,
} from 'react-native-reanimated';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, motion, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { UsernameField } from '@/features/auth/components/username-field';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  checkUsernameAvailability,
  normalizeUserProfile,
  peekCachedUserProfile,
  type UserGender,
} from '@/features/auth/user-profile';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

const basicEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const steps = ['name', 'username', 'age', 'gender', 'email'] as const;

type Step = (typeof steps)[number];
type Direction = 'forward' | 'backward';
type AuthMode = 'signup' | 'signin';

function readableEmailAuthError(error: unknown, mode: AuthMode) {
  if (isAuthApiError(error)) {
    switch (error.code) {
      case 'over_email_send_rate_limit':
        return 'We can’t send another email yet. Check your inbox or try again later.';
      case 'over_request_rate_limit':
        return 'Too many sign-in tries. Wait a few minutes and try again.';
      case 'email_address_not_authorized':
        return 'Email sign-in isn’t available for this address yet. Use another sign-in option.';
      case 'email_address_invalid':
        return 'That email address can’t receive a sign-in link.';
      case 'otp_disabled':
      case 'email_provider_disabled':
        return 'Email sign-in is unavailable right now.';
      default:
        if (error.status === 429) {
          return 'Too many sign-in tries. Wait a few minutes and try again.';
        }
    }
  }

  if (error instanceof ForefeltApiError) {
    if (error.status === 429) {
      return 'Too many sign-in tries. Wait a minute and try again.';
    }
    if (error.code === 'network_error' || error.code === 'timeout') {
      return 'Couldn’t connect to Forefelt. Check your connection and try again.';
    }
  }

  return mode === 'signup'
    ? 'Couldn’t create that account right now. Try again.'
    : 'Couldn’t send the sign-in link right now. Try again.';
}

function readableEmailOtpError(error: unknown) {
  if (isAuthApiError(error)) {
    switch (error.code) {
      case 'otp_expired':
        return 'That code is invalid or has expired. Send a new one and try again.';
      case 'otp_disabled':
      case 'email_provider_disabled':
        return 'Email verification is unavailable right now.';
      case 'over_request_rate_limit':
      case 'over_email_send_rate_limit':
        return 'Too many tries. Wait a little and try again.';
      default:
        if (error.status === 429) {
          return 'Too many tries. Wait a little and try again.';
        }
    }
  }

  return 'That code didn’t work. Check the 6 digits and try again.';
}

const genderOptions = [
  ['male', 'Male'],
  ['female', 'Female'],
  ['prefer_not_to_say', 'Prefer not to say'],
] as const;

export default function EmailEntryScreen() {
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const requestedMode = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const initialMode: AuthMode = requestedMode === 'signin' ? 'signin' : 'signup';
  const { colors, isDark } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const {
    providers,
    requestEmailLink,
    signUpWithoutEmail,
    status,
    user,
    verifyEmailCode,
  } = useEntrySession();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [step, setStep] = useState<Step>(initialMode === 'signin' ? 'email' : 'name');
  const [direction, setDirection] = useState<Direction>('forward');
  const [firstName, setFirstName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameReady, setUsernameReady] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [age, setAge] = useState('');
  const [ageTouched, setAgeTouched] = useState(false);
  const [gender, setGender] = useState<UserGender | null>(null);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [sent, setSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<TextInput>(null);
  const emailInputRef = useRef<TextInput>(null);
  const otpInputRef = useRef<TextInput>(null);
  const submitInFlightRef = useRef(false);
  const skipInFlightRef = useRef(false);
  const verifyInFlightRef = useRef(false);

  const stepIndex = steps.indexOf(step);
  const cleanName = firstName.trim();
  const nameValid = cleanName.length >= 1 && cleanName.length <= 40;
  const numericAge = Number(age);
  const ageValid = Number.isInteger(numericAge) && numericAge >= 18 && numericAge <= 120;
  const emailValid = basicEmailPattern.test(email.trim());
  const profile =
    gender && ageValid
      ? normalizeUserProfile({
          firstName,
          username,
          age: numericAge,
          gender,
        })
      : null;

  useEffect(() => {
    if (status !== 'authenticated') return;
    const completedProfile = user ? peekCachedUserProfile(user.id) : null;
    if (mode === 'signup' && sent && !completedProfile?.username) {
      router.replace('/auth/profile');
    } else {
      router.replace('/(tabs)');
    }
  }, [mode, sent, status, user]);

  useEffect(() => () => Keyboard.dismiss(), []);

  const goTo = (nextStep: Step) => {
    const nextIndex = steps.indexOf(nextStep);
    setDirection(nextIndex > stepIndex ? 'forward' : 'backward');
    setError(null);
    setStep(nextStep);

    if (nextStep === 'gender') {
      Keyboard.dismiss();
    }
  };

  const returnFromOtp = () => {
    otpInputRef.current?.blur();
    Keyboard.dismiss();
    setOtp('');
    setError(null);
    setDirection('backward');
    setSent(false);
  };

  const goBack = () => {
    if (submitting || skipping || verifying) return;
    if (mode === 'signin' || stepIndex === 0) {
      router.back();
      return;
    }

    const previousStep = steps[stepIndex - 1];
    if (previousStep) goTo(previousStep);
  };

  const advanceFromName = () => {
    if (!nameValid) return;
    goTo('username');
  };

  const switchMode = () => {
    if (submitting || skipping || verifying) return;
    Keyboard.dismiss();
    nameInputRef.current?.blur();
    emailInputRef.current?.blur();
    setError(null);
    setUsernameError(null);
    setOtp('');
    setSent(false);
    if (mode === 'signup') {
      setMode('signin');
      setDirection('forward');
      setStep('email');
      return;
    }
    setMode('signup');
    setDirection('backward');
    setStep('name');
  };

  const submit = async () => {
    if (
      submitInFlightRef.current
      || skipInFlightRef.current
      || submitting
      || skipping
      || !emailValid
      || !providers.email
      || (mode === 'signup' && !profile)
    ) return;

    submitInFlightRef.current = true;
    emailInputRef.current?.blur();
    Keyboard.dismiss();
    setSubmitting(true);
    setError(null);

    try {
      if (mode === 'signup' && profile) {
        const available = await checkUsernameAvailability(profile.username);
        if (!available) {
          goTo('username');
          setUsernameError('Username taken. Choose another one.');
          return;
        }
      }
      const account = await forefeltApi.emailAccountStatus(email);
      if (mode === 'signup' && account.exists) {
        setError('An account already exists with this email. Sign in instead.');
        return;
      }
      if (mode === 'signin' && !account.exists) {
        setError('No account was found with this email. Sign up instead.');
        return;
      }

      await requestEmailLink({
        email,
        profile: mode === 'signup' ? profile : null,
      });
      emailInputRef.current?.blur();
      Keyboard.dismiss();
      setOtp('');
      setDirection('forward');
      setSent(true);
    } catch (caught) {
      setError(readableEmailAuthError(caught, mode));
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const skipEmail = async () => {
    if (
      skipInFlightRef.current
      || submitInFlightRef.current
      || submitting
      || skipping
      || mode !== 'signup'
      || !profile
    ) {
      return;
    }

    skipInFlightRef.current = true;
    emailInputRef.current?.blur();
    Keyboard.dismiss();
    setSkipping(true);
    setError(null);

    try {
      await signUpWithoutEmail(profile);
    } catch (caught) {
      if (
        caught instanceof ForefeltApiError
        && (caught.code === 'username_taken' || caught.status === 409)
      ) {
        goTo('username');
        setUsernameError('Username taken. Choose another one.');
        return;
      }
      setError(readableEmailAuthError(caught, 'signup'));
    } finally {
      skipInFlightRef.current = false;
      setSkipping(false);
    }
  };

  const verifyCode = async () => {
    if (
      verifyInFlightRef.current
      || verifying
      || otp.length !== 6
    ) {
      return;
    }

    verifyInFlightRef.current = true;
    otpInputRef.current?.blur();
    Keyboard.dismiss();
    setVerifying(true);
    setError(null);

    try {
      await verifyEmailCode({
        email,
        token: otp,
      });
    } catch (caught) {
      setError(readableEmailOtpError(caught));
    } finally {
      verifyInFlightRef.current = false;
      setVerifying(false);
    }
  };

  const resendCode = async () => {
    if (
      submitInFlightRef.current
      || submitting
      || verifying
      || !providers.email
      || (mode === 'signup' && !profile)
    ) {
      return;
    }

    submitInFlightRef.current = true;
    otpInputRef.current?.blur();
    Keyboard.dismiss();
    setSubmitting(true);
    setError(null);

    try {
      await requestEmailLink({
        email,
        profile: mode === 'signup' ? profile : null,
      });

      setOtp('');
    } catch (caught) {
      setError(readableEmailAuthError(caught, mode));
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const entering = reducedMotion
    ? FadeIn.duration(motion.duration.fast)
    : direction === 'forward'
      ? FadeInDown.duration(motion.duration.standard).easing(Easing.out(Easing.cubic))
      : FadeInUp.duration(motion.duration.standard).easing(Easing.out(Easing.cubic));

  const exiting = reducedMotion
    ? FadeOut.duration(motion.duration.fast)
    : direction === 'forward'
      ? FadeOutUp.duration(motion.duration.fast).easing(Easing.in(Easing.quad))
      : FadeOutDown.duration(motion.duration.fast).easing(Easing.in(Easing.quad));

  return (
    <Screen contentStyle={styles.screen}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.keyboardAvoider}>
        <View style={styles.topBar}>
          <BackButton onPress={sent ? returnFromOtp : goBack} />
          {!sent && mode === 'signup' ? (
            <View
              accessible
              accessibilityLabel={`Step ${stepIndex + 1} of ${steps.length}`}
              style={styles.progress}>
              {steps.map((value, index) => (
                <View
                  key={value}
                  style={[
                    styles.progressDot,
                    {
                      backgroundColor:
                        index <= stepIndex ? colors.text : colors.border,
                    },
                  ]}
                />
              ))}
            </View>
          ) : (
            <View style={styles.topBarSpacer} />
          )}
        </View>

        <View style={styles.stageFrame}>
          <Animated.View
            entering={entering}
            exiting={exiting}
            key={sent ? 'sent' : step}
            style={styles.stage}>
            {sent ? (
              <>
                <Text style={[styles.question, { color: colors.text }]}>
                  Check your email.
                </Text>

                <Text style={[styles.sentBody, { color: colors.textSecondary }]}>
                  Enter the 6-digit code we sent to {email.trim()}.
                </Text>

                <TextInput
                  ref={otpInputRef}
                  accessibilityLabel="Verification code"
                  autoCapitalize="none"
                  autoComplete="one-time-code"
                  autoCorrect={false}
                  autoFocus
                  textContentType="oneTimeCode"
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  keyboardType="number-pad"
                  maxLength={6}
                  onChangeText={(value) => {
                    setOtp(value.replace(/\D/g, '').slice(0, 6));
                    if (error) setError(null);
                  }}
                  onSubmitEditing={() => {
                    if (otp.length === 6) void verifyCode();
                  }}
                  placeholder="000000"
                  placeholderTextColor={colors.textTertiary}
                  returnKeyType="done"
                  selectionColor={colors.text}
                  style={[
                    styles.input,
                    styles.otpInput,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  submitBehavior="submit"
                  value={otp}
                />

                <View style={styles.messageSlot}>
                  {error ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[styles.error, { color: colors.danger }]}>
                      {error}
                    </Text>
                  ) : null}
                </View>

                <Button
                  disabled={otp.length !== 6}
                  label="Continue"
                  loading={verifying}
                  onPress={() => void verifyCode()}
                  showArrow={false}
                />

                <Pressable
                  accessibilityRole="button"
                  disabled={submitting || verifying}
                  onPress={() => void resendCode()}
                  style={({ pressed }) => [
                    styles.modeAction,
                    pressed && styles.modeActionPressed,
                  ]}>
                  <Text style={[styles.modeLabel, { color: colors.textSecondary }]}>
                    {submitting ? 'Sending…' : 'Send a new code'}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={submitting || verifying}
                  onPress={() => {
                    Keyboard.dismiss();
                    otpInputRef.current?.blur();
                    setOtp('');
                    setError(null);
                    setSent(false);
                  }}
                  style={({ pressed }) => [
                    styles.modeAction,
                    pressed && styles.modeActionPressed,
                  ]}>
                  <Text style={[styles.modeLabel, { color: colors.textSecondary }]}>
                    Use another email
                  </Text>
                </Pressable>
              </>
            ) : step === 'name' ? (
              <>
                <Text style={[styles.question, { color: colors.text }]}>Name?</Text>
                <TextInput
                  ref={nameInputRef}
                  accessibilityLabel="First name"
                  autoCapitalize="words"
                  autoComplete="given-name"
                  autoCorrect={false}
                  autoFocus
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  maxLength={40}
                  onChangeText={setFirstName}
                  onSubmitEditing={advanceFromName}
                  placeholder="First name"
                  placeholderTextColor={colors.textTertiary}
                  returnKeyType="next"
                  selectionColor={colors.text}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  submitBehavior="submit"
                  value={firstName}
                />
                <Button
                  disabled={!nameValid}
                  label="Next"
                  onPress={advanceFromName}
                  showArrow={false}
                />
              </>
            ) : step === 'username' ? (
              <>
                <Text style={[styles.question, { color: colors.text }]}>Choose your @username.</Text>
                <UsernameField
                  autoFocus
                  centered
                  errorMessage={usernameError}
                  onChangeText={(value) => {
                    setUsername(value);
                    if (usernameError) setUsernameError(null);
                  }}
                  onReadyChange={setUsernameReady}
                  onSubmitEditing={() => {
                    if (usernameReady) goTo('age');
                  }}
                  returnKeyType="next"
                  submitBehavior="submit"
                  value={username}
                />
                <Button
                  disabled={!usernameReady}
                  label="Next"
                  onPress={() => goTo('age')}
                  showArrow={false}
                />
              </>
            ) : step === 'age' ? (
              <>
                <Text style={[styles.question, { color: colors.text }]}>Age?</Text>
                <TextInput
                  accessibilityLabel="Age"
                  autoFocus
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  keyboardType="number-pad"
                  maxLength={3}
                  onBlur={() => setAgeTouched(true)}
                  onChangeText={(value) => {
                    setAge(value.replace(/\D/g, ''));
                    if (ageTouched) setAgeTouched(false);
                  }}
                  placeholder="Age"
                  placeholderTextColor={colors.textTertiary}
                  selectionColor={colors.text}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  value={age}
                />
                <View style={styles.messageSlot}>
                  {ageTouched && !ageValid ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[styles.error, { color: colors.danger }]}>
                      Enter an age from 18 to 120.
                    </Text>
                  ) : null}
                </View>
                <Button
                  disabled={!ageValid}
                  label="Next"
                  onPress={() => goTo('gender')}
                  showArrow={false}
                />
              </>
            ) : step === 'gender' ? (
              <>
                <Text style={[styles.question, styles.genderQuestion, { color: colors.text }]}>
                  GENDER
                </Text>
                <View accessibilityRole="radiogroup" style={styles.genderGroup}>
                  {genderOptions.map(([value, label]) => {
                    const selected = gender === value;

                    return (
                      <Pressable
                        accessibilityLabel={label}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        key={value}
                        onPress={() => setGender(value)}
                        style={({ pressed }) => [
                          styles.genderOption,
                          {
                            borderBottomColor: colors.hairline,
                            opacity: pressed ? 0.68 : 1,
                          },
                        ]}>
                        <Text style={[styles.genderLabel, { color: colors.text }]}>{label}</Text>
                        <View
                          style={[
                            styles.radio,
                            { borderColor: selected ? colors.text : colors.border },
                          ]}>
                          {selected ? (
                            <View style={[styles.radioFill, { backgroundColor: colors.text }]} />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
                <Button
                  disabled={!gender}
                  label="Next"
                  onPress={() => goTo('email')}
                  showArrow={false}
                />
              </>
            ) : (
              <>
                <View style={styles.emailHeader}>
                  <Text
                    style={[
                      styles.question,
                      mode === 'signup' && styles.emailQuestionCompact,
                      { color: colors.text },
                    ]}>
                    Email?
                  </Text>
                  {mode === 'signup' ? (
                    <Text style={[styles.emailOptionalHint, { color: colors.textSecondary }]}>
                      Optional. Add one to sign in on other devices.
                    </Text>
                  ) : null}
                </View>
                <TextInput
                  ref={emailInputRef}
                  accessibilityLabel="Email address"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  autoFocus
                  editable={!submitting && !skipping}
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  keyboardType="email-address"
                  onChangeText={setEmail}
                  onSubmitEditing={() => {
                    if (emailValid) void submit();
                  }}
                  placeholder="Email address"
                  placeholderTextColor={colors.textTertiary}
                  returnKeyType="go"
                  selectionColor={colors.text}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  submitBehavior="submit"
                  value={email}
                />
                <View style={styles.messageSlot}>
                  {error ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[styles.error, { color: colors.danger }]}>
                      {error}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.emailActions}>
                  <Button
                    disabled={!emailValid || !providers.email || skipping}
                    label={mode === 'signup' ? 'Sign up' : 'Sign in'}
                    loading={submitting}
                    onPress={() => void submit()}
                    showArrow={false}
                  />
                  {mode === 'signup' ? (
                    <Button
                      accessibilityHint="Creates your Forefelt account now without adding an email address."
                      disabled={submitting || !profile}
                      label="Skip for now"
                      loading={skipping}
                      onPress={() => void skipEmail()}
                      showArrow={false}
                      variant="outline"
                    />
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={submitting || skipping}
                  onPress={switchMode}
                  style={({ pressed }) => [styles.modeAction, pressed && styles.modeActionPressed]}>
                  <Text style={[styles.modeLabel, { color: colors.textSecondary }]}>
                    {mode === 'signup'
                      ? 'Already have an account? Sign in'
                      : 'New to Forefelt? Sign up'}
                  </Text>
                </Pressable>
              </>
            )}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.sm,
  },
  keyboardAvoider: {
    flex: 1,
  },
  topBar: {
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBarSpacer: {
    width: layout.minimumTouchTarget,
  },
  progress: {
    minWidth: layout.minimumTouchTarget,
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 7,
  },
  progressDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  stageFrame: {
    flex: 1,
    position: 'relative',
  },
  stage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    maxWidth: 430,
    alignSelf: 'center',
    justifyContent: 'center',
    gap: space.lg,
    paddingBottom: space['2xl'],
  },
  question: {
    ...type.title,
    textAlign: 'center',
    marginBottom: space.xl,
  },
  emailHeader: {
    gap: space.xs,
    marginBottom: space.md,
  },
  emailQuestionCompact: {
    marginBottom: 0,
  },
  emailOptionalHint: {
    ...type.caption,
    textAlign: 'center',
  },
  emailActions: {
    gap: space.xs,
  },
  genderQuestion: {
    ...type.eyebrow,
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: 1.8,
  },
  input: {
    height: 62,
    minHeight: 62,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingVertical: 0,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
    ...type.body,
  },
  otpInput: {
    fontVariant: ['tabular-nums'],
    letterSpacing: 8,
  },
  messageSlot: {
    minHeight: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -space.sm,
  },
  error: {
    ...type.caption,
    textAlign: 'center',
  },
  modeAction: {
    minHeight: layout.minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  modeActionPressed: {
    opacity: 0.68,
  },
  modeLabel: {
    ...type.caption,
    textAlign: 'center',
  },
  genderGroup: {
    marginBottom: space.sm,
  },
  genderOption: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xs,
  },
  genderLabel: {
    ...type.body,
  },
  radio: {
    width: 21,
    height: 21,
    borderRadius: 10.5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioFill: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  sentBody: {
    ...type.body,
    textAlign: 'center',
    marginBottom: space.lg,
  },
});
