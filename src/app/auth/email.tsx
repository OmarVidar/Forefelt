import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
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
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  normalizeUserProfile,
  type UserGender,
} from '@/features/auth/user-profile';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

const basicEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const steps = ['name', 'age', 'gender', 'email'] as const;

type Step = (typeof steps)[number];
type Direction = 'forward' | 'backward';

const genderOptions = [
  ['male', 'Male'],
  ['female', 'Female'],
  ['prefer_not_to_say', 'Prefer not to say'],
] as const;

export default function EmailEntryScreen() {
  const { colors, isDark } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const { providers, requestEmailLink, status } = useEntrySession();
  const [step, setStep] = useState<Step>('name');
  const [direction, setDirection] = useState<Direction>('forward');
  const [firstName, setFirstName] = useState('');
  const [age, setAge] = useState('');
  const [ageTouched, setAgeTouched] = useState(false);
  const [gender, setGender] = useState<UserGender | null>(null);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
          age: numericAge,
          gender,
        })
      : null;

  useEffect(() => {
    if (status === 'authenticated') router.replace('/(tabs)');
  }, [status]);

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
      router.back();
      return;
    }

    const previousStep = steps[stepIndex - 1];
    if (previousStep) goTo(previousStep);
  };

  const submit = async () => {
    if (!profile || !emailValid || !providers.email) return;

    Keyboard.dismiss();
    setSubmitting(true);
    setError(null);

    try {
      await requestEmailLink({ email, profile });
      setDirection('forward');
      setSent(true);
    } catch {
      setError('That link didn’t send. Check the address and try again.');
    } finally {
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
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardAvoider}>
        <View style={styles.topBar}>
          <BackButton onPress={goBack} />
          {!sent ? (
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
                <Text style={[styles.question, { color: colors.text }]}>Check your email.</Text>
                <Text style={[styles.sentBody, { color: colors.textSecondary }]}>
                  We sent a secure sign-in link to {email.trim()}.
                </Text>
                <Button
                  label="Done"
                  onPress={() => router.back()}
                  showArrow={false}
                  variant="secondary"
                />
              </>
            ) : step === 'name' ? (
              <>
                <Text style={[styles.question, { color: colors.text }]}>Name?</Text>
                <TextInput
                  accessibilityLabel="First name"
                  autoCapitalize="words"
                  autoComplete="given-name"
                  autoCorrect={false}
                  autoFocus
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  maxLength={40}
                  onChangeText={setFirstName}
                  onSubmitEditing={() => {
                    if (nameValid) goTo('age');
                  }}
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
                  value={firstName}
                />
                <Button
                  disabled={!nameValid}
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
                <Text style={[styles.question, { color: colors.text }]}>Email?</Text>
                <TextInput
                  accessibilityLabel="Email address"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  autoFocus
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
                <Button
                  disabled={!emailValid || !providers.email}
                  label="Sign up"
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
  genderQuestion: {
    ...type.eyebrow,
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: 1.8,
  },
  input: {
    minHeight: 62,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    textAlign: 'center',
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
  sentBody: {
    ...type.body,
    textAlign: 'center',
    marginBottom: space.lg,
  },
});
