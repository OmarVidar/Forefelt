import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';

const basicEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EmailEntryScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { providers, requestEmailLink, status } = useEntrySession();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = basicEmailPattern.test(email.trim());

  useEffect(() => {
    if (status === 'authenticated') router.replace('/(tabs)');
  }, [status]);

  const submit = async () => {
    if (!valid || !providers.email) return;
    setSubmitting(true);
    setError(null);
    try {
      await requestEmailLink(email);
      setSent(true);
    } catch {
      setError('That link didn’t send. Check the address and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen contentStyle={styles.screen}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardAvoider}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>ACCOUNT</Text>
        </View>

        <View style={styles.content}>
          <Text style={[styles.title, { color: colors.text }]}>
            {sent ? 'Check your email.' : 'Continue with email.'}
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {sent
              ? `We sent a secure sign-in link to ${email.trim()}.`
              : 'We’ll send a secure sign-in link. No password to remember.'}
          </Text>

          {!sent ? (
            <View style={styles.form}>
              <TextInput
                accessibilityLabel="Email address"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                autoFocus
                keyboardAppearance={isDark ? 'dark' : 'light'}
                keyboardType="email-address"
                onChangeText={setEmail}
                onSubmitEditing={() => void submit()}
                placeholder="Email address"
                placeholderTextColor={colors.textTertiary}
                returnKeyType="go"
                selectionColor={colors.text}
                style={[
                  styles.input,
                  { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text },
                ]}
                value={email}
              />
              {error ? (
                <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>
                  {error}
                </Text>
              ) : null}
              <Button
                disabled={!valid || !providers.email}
                label="Send sign-in link"
                loading={submitting}
                onPress={() => void submit()}
              />
            </View>
          ) : (
            <Button label="Done" onPress={() => router.back()} showArrow={false} variant="secondary" />
          )}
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
  eyebrow: {
    ...type.eyebrow,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingBottom: space['4xl'],
  },
  title: {
    ...type.title,
    marginBottom: space.md,
  },
  body: {
    ...type.body,
    maxWidth: 400,
  },
  form: {
    marginTop: space['3xl'],
    gap: space.md,
  },
  input: {
    minHeight: 58,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    ...type.body,
  },
  error: {
    ...type.caption,
  },
});
