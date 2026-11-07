import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import {
  checkUsernameAvailability,
  normalizeUsername,
  usernameValidationError,
} from '@/features/auth/user-profile';

type Availability = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error';

export function UsernameField({
  value,
  onChangeText,
  currentUsername = null,
  onReadyChange,
  errorMessage,
  centered = false,
  ...inputProps
}: {
  value: string;
  onChangeText: (value: string) => void;
  currentUsername?: string | null;
  onReadyChange?: (ready: boolean) => void;
  errorMessage?: string | null;
  centered?: boolean;
} & Omit<TextInputProps, 'value' | 'onChangeText'>) {
  const { colors, isDark } = useForefeltTheme();
  const [availability, setAvailability] = useState<Availability>('idle');
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const requestRevision = useRef(0);
  const readyChangeRef = useRef(onReadyChange);
  const normalized = normalizeUsername(value);
  const normalizedCurrent = currentUsername ? normalizeUsername(currentUsername) : null;

  useEffect(() => {
    readyChangeRef.current = onReadyChange;
  }, [onReadyChange]);

  useEffect(() => {
    const revision = requestRevision.current + 1;
    requestRevision.current = revision;
    const validationError = value ? usernameValidationError(value) : null;
    setValidationMessage(validationError);

    if (!value) {
      setAvailability('idle');
      readyChangeRef.current?.(false);
      return;
    }
    if (validationError) {
      setAvailability('invalid');
      readyChangeRef.current?.(false);
      return;
    }
    if (normalizedCurrent && normalized === normalizedCurrent) {
      setAvailability('available');
      readyChangeRef.current?.(true);
      return;
    }

    setAvailability('checking');
    readyChangeRef.current?.(false);
    const timer = setTimeout(() => {
      void checkUsernameAvailability(normalized)
        .then((available) => {
          if (requestRevision.current !== revision) return;
          setAvailability(available ? 'available' : 'taken');
          readyChangeRef.current?.(available);
        })
        .catch(() => {
          if (requestRevision.current !== revision) return;
          setAvailability('error');
          readyChangeRef.current?.(false);
        });
    }, 280);
    return () => clearTimeout(timer);
  }, [normalized, normalizedCurrent, value]);

  const feedback = errorMessage
    ?? validationMessage
    ?? (availability === 'checking'
      ? 'Checking…'
      : availability === 'available'
        ? normalizedCurrent === normalized ? 'Current username' : 'Available'
        : availability === 'taken'
          ? 'Username taken.'
          : availability === 'error'
            ? 'Couldn’t check availability. Try again.'
            : '3–20 letters, numbers, or underscores.');
  const feedbackColor = availability === 'available' && !errorMessage
    ? '#4C8B68'
    : errorMessage || availability === 'taken' || availability === 'invalid' || availability === 'error'
      ? colors.danger
      : colors.textTertiary;

  return (
    <View style={styles.root}>
      <View style={[
        styles.field,
        centered && styles.fieldCentered,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}>
        <Text style={[styles.prefix, { color: colors.textSecondary }]}>@</Text>
        <TextInput
          {...inputProps}
          accessibilityLabel="Username"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardAppearance={isDark ? 'dark' : 'light'}
          maxLength={20}
          onChangeText={(next) => onChangeText(next.replace(/^@/u, '').toLocaleLowerCase('en-US'))}
          placeholder="username"
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.text}
          spellCheck={false}
          style={[styles.input, centered && styles.inputCentered, { color: colors.text }]}
          textContentType="username"
          value={value}
        />
      </View>
      <Text accessibilityLiveRegion="polite" style={[
        styles.feedback,
        centered && styles.feedbackCentered,
        { color: feedbackColor },
      ]}>
        {feedback}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.xs },
  field: {
    minHeight: 58,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
  },
  fieldCentered: { justifyContent: 'center' },
  prefix: { ...type.bodyStrong, fontSize: 18 },
  input: {
    ...type.body,
    flex: 1,
    minHeight: 56,
    paddingHorizontal: 3,
    paddingVertical: 0,
  },
  inputCentered: { flex: 0, minWidth: 150, textAlign: 'center' },
  feedback: { ...type.caption, minHeight: 18, paddingHorizontal: space.xs },
  feedbackCentered: { textAlign: 'center' },
});
