import { router } from 'expo-router';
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
import { supabase } from '@/features/auth/supabase';
import {
  normalizeUserProfile,
  saveUserProfile,
  type UserGender,
} from '@/features/auth/user-profile';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

const steps = ['name', 'username', 'age', 'gender'] as const;

type Step = (typeof steps)[number];
type Direction = 'forward' | 'backward';

const genderOptions = [
  ['male', 'Male'],
  ['female', 'Female'],
  ['prefer_not_to_say', 'Prefer not to say'],
] as const;

export default function ProfileCompletionScreen() {
  const { colors, isDark } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const { status, user } = useEntrySession();
  const { state: publicProfileState } = useUserProfileState();

  const [step, setStep] = useState<Step>('name');
  const [direction, setDirection] = useState<Direction>('forward');
  const [firstName, setFirstName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameReady, setUsernameReady] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [age, setAge] = useState('');
  const [ageTouched, setAgeTouched] = useState(false);
  const [gender, setGender] = useState<UserGender | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameInputRef = useRef<TextInput>(null);
  const submitInFlightRef = useRef(false);
  const prefilledUserRef = useRef<string | null>(null);
  const socialPrefilledUserRef = useRef<string | null>(null);

  const stepIndex = steps.indexOf(step);
  const cleanName = firstName.trim();
  const nameValid = cleanName.length >= 1 && cleanName.length <= 40;
  const numericAge = Number(age);
  const ageValid =
    Number.isInteger(numericAge)
    && numericAge >= 18
    && numericAge <= 120;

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
    if (status === 'entry' || status === 'guest') {
      router.replace('/');
    }
  }, [status]);

  useEffect(() => {
    if (!user || prefilledUserRef.current === user.id) return;
    prefilledUserRef.current = user.id;
    const metadataName = user.user_metadata.full_name ?? user.user_metadata.first_name;
    if (typeof metadataName === 'string') setFirstName(metadataName.trim().slice(0, 40));

    let active = true;
    void supabase?.from('profiles')
      .select('first_name, age, gender')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return;
        setFirstName(data.first_name);
        setAge(String(data.age));
        if (data.gender === 'male' || data.gender === 'female' || data.gender === 'prefer_not_to_say') {
          setGender(data.gender);
        }
      });
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    if (
      !user
      || publicProfileState.status !== 'ready'
      || socialPrefilledUserRef.current === user.id
    ) return;
    socialPrefilledUserRef.current = user.id;
    setFirstName(publicProfileState.profile.displayName);
    setUsername(publicProfileState.profile.username ?? '');
  }, [publicProfileState, user]);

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

  const goBack = () => {
    if (stepIndex === 0) {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
      return;
    }

    const previousStep = steps[stepIndex - 1];
    if (previousStep) goTo(previousStep);
  };

  const advanceFromName = () => {
    if (!nameValid) return;
    goTo('username');
  };

  const submit = async () => {
    if (
      submitInFlightRef.current
      || submitting
      || status !== 'authenticated'
      || !user
      || !profile
    ) {
      return;
    }

    submitInFlightRef.current = true;
    Keyboard.dismiss();
    setSubmitting(true);
    setError(null);

    try {
      await saveUserProfile(user.id, profile);
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    } catch (caught) {
      const message = caught instanceof Error
        ? caught.message
        : 'Couldn’t save your profile. Try again.';
      if (/username/iu.test(message)) {
        goTo('username');
        setUsernameError(message);
      } else {
        setError(message);
      }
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

  if (status !== 'authenticated' || !user) {
    return null;
  }

  return (
    <Screen contentStyle={styles.screen}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.keyboardAvoider}>
        <View style={styles.topBar}>
          <BackButton onPress={goBack} />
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
        </View>

        <View style={styles.stageFrame}>
          <Animated.View
            entering={entering}
            exiting={exiting}
            key={step}
            style={styles.stage}>
            {step === 'name' ? (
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
            ) : (
              <>
                <Text
                  style={[
                    styles.question,
                    styles.genderQuestion,
                    { color: colors.text },
                  ]}>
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
                        <Text style={[styles.genderLabel, { color: colors.text }]}>
                          {label}
                        </Text>

                        <View
                          style={[
                            styles.radio,
                            {
                              borderColor:
                                selected ? colors.text : colors.border,
                            },
                          ]}>
                          {selected ? (
                            <View
                              style={[
                                styles.radioFill,
                                { backgroundColor: colors.text },
                              ]}
                            />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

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
                  disabled={!profile}
                  label="Finish"
                  loading={submitting}
                  onPress={() => void submit()}
                  showArrow={false}
                />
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
});
