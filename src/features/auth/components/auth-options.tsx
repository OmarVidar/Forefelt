import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { analytics } from '@/services/analytics';

type PendingAction = 'apple' | 'google' | 'guest' | null;

type AuthOptionsProps = {
  includeGuest?: boolean;
  onComplete?: () => void;
};

function readableAuthError(error: unknown, provider: string) {
  if (error instanceof Error && error.message === 'Account connection is not configured yet.') {
    return 'Account connection is not configured yet. You can still use Forefelt as a guest.';
  }
  return `Couldn’t sign in with ${provider}. Try again.`;
}

export function AuthOptions({ includeGuest = true, onComplete }: AuthOptionsProps) {
  const { colors, isDark } = useForefeltTheme();
  const {
    providers,
    authenticateWithApple,
    authenticateWithGoogle,
    enterAsGuest,
  } = useEntrySession();
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState<string | null>(null);
  const hasAccountProvider = providers.apple || providers.google || providers.email;

  const authenticate = async (provider: 'apple' | 'google') => {
    setPending(provider);
    setError(null);
    try {
      const result =
        provider === 'apple' ? await authenticateWithApple() : await authenticateWithGoogle();
      if (result.status === 'success') {
        analytics.track('onboarding_complete', { mode: 'account', provider });
        onComplete?.();
      }
    } catch (caught) {
      setError(readableAuthError(caught, provider === 'apple' ? 'Apple' : 'Google'));
    } finally {
      setPending(null);
    }
  };

  const continueAsGuest = async () => {
    setPending('guest');
    setError(null);
    try {
      await enterAsGuest();
      analytics.track('onboarding_complete', { mode: 'guest' });
      onComplete?.();
    } catch {
      setError('Forefelt couldn’t start guest mode. Try again.');
    } finally {
      setPending(null);
    }
  };

  return (
    <View style={styles.options}>
      <View style={styles.accountOptions}>
        {providers.apple && Platform.OS === 'ios' ? (
          <View
            pointerEvents={pending ? 'none' : 'auto'}
            style={[styles.appleFrame, pending && styles.inactive]}>
            <AppleAuthentication.AppleAuthenticationButton
              buttonStyle={
                isDark
                  ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                  : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
              }
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              cornerRadius={radius.pill}
              onPress={() => void authenticate('apple')}
              style={styles.appleButton}
            />
            {pending === 'apple' ? (
              <View pointerEvents="none" style={[styles.pendingCover, { backgroundColor: colors.canvas }]}>
                <Text style={[styles.pendingLabel, { color: colors.textSecondary }]}>Connecting…</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {providers.google ? (
          <Button
            disabled={pending !== null}
            label="Continue with Google"
            loading={pending === 'google'}
            onPress={() => void authenticate('google')}
            showArrow={false}
            variant="secondary"
          />
        ) : null}

        {providers.email ? (
          <View style={styles.emailOptions}>
            <Button
              disabled={pending !== null}
              label="Sign up"
              onPress={() => router.push('/auth/email')}
              showArrow={false}
              variant="secondary"
            />
            <Pressable
              accessibilityRole="button"
              disabled={pending !== null}
              onPress={() => router.push({ pathname: '/auth/email', params: { mode: 'signin' } })}
              style={({ pressed }) => [styles.signInAction, pressed && styles.pressed]}>
              <Text style={[styles.signInLabel, { color: colors.textSecondary }]}>Already have an account? Sign in</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>
          {error}
        </Text>
      ) : null}

      {includeGuest ? (
        <View style={[styles.guestArea, hasAccountProvider && { borderTopColor: colors.hairline }]}>
          {hasAccountProvider ? (
            <Pressable
              accessibilityRole="button"
              disabled={pending !== null}
              onPress={() => void continueAsGuest()}
              style={({ pressed }) => [styles.guestAction, pressed && styles.pressed]}>
              <Text style={[styles.guestLabel, { color: colors.text }]}>Use without an account</Text>
            </Pressable>
          ) : (
            <Button
              label="Use Forefelt without an account"
              loading={pending === 'guest'}
              onPress={() => void continueAsGuest()}
              showArrow
            />
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  options: {
    gap: space.lg,
  },
  accountOptions: {
    gap: space.sm,
  },
  emailOptions: {
    gap: space.xs,
  },
  signInAction: {
    minHeight: layout.minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  signInLabel: {
    ...type.caption,
    textAlign: 'center',
  },
  appleFrame: {
    position: 'relative',
    height: 58,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  appleButton: {
    width: '100%',
    height: 58,
  },
  pendingCover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.94,
  },
  pendingLabel: {
    ...type.bodyStrong,
  },
  inactive: {
    opacity: opacity.disabled,
  },
  guestArea: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
  guestAction: {
    minHeight: layout.minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestLabel: {
    ...type.bodyStrong,
    fontSize: 15,
  },
  pressed: {
    opacity: opacity.pressed,
  },
  error: {
    ...type.caption,
    textAlign: 'center',
  },
});
