import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { authRedirectUri } from '@/features/auth/auth-service';
import { useEntrySession } from '@/features/auth/entry-session-provider';

type CallbackParams = {
  code?: string | string[];
  error?: string | string[];
  error_description?: string | string[];
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function AuthCallbackScreen() {
  const params = useLocalSearchParams<CallbackParams>();
  const incomingUrl = Linking.useLinkingURL();

  const { colors } = useForefeltTheme();
  const { completeEmailAuth, status } = useEntrySession();

  const startedRef = useRef(false);

  const [exchangeFinished, setExchangeFinished] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const code =
    firstParam(params.code);

  const callbackError =
    firstParam(params.error_description)
    ?? firstParam(params.error);

  const callbackParamError = callbackError
    ? 'This sign-in link is invalid or has expired. Request a new one and try again.'
    : null;

  const displayedError = callbackParamError ?? error;

  useEffect(() => {
    if (startedRef.current || callbackError) {
      return;
    }

    /*
     * Implicit-flow redirects carry the access and refresh
     * tokens in the URL fragment.
     *
     * Expo Router search params do not represent that complete
     * URL, so preserve the actual native deep link whenever it
     * is available.
     *
     * The code fallback keeps older PKCE links compatible.
     */
    const callbackUrl =
      incomingUrl
      ?? (
        code
          ? `${authRedirectUri}?code=${encodeURIComponent(code)}`
          : null
      );

    /*
     * Linking can briefly be null while the callback screen is
     * mounting. Do not classify the link as invalid before the
     * native URL has had a chance to arrive.
     */
    if (!callbackUrl) {
      return;
    }

    startedRef.current = true;

    void completeEmailAuth(callbackUrl)
      .then(() => {
        setExchangeFinished(true);
      })
      .catch((caught: unknown) => {
        console.error(
          '[AuthCallback] session completion failed',
          caught,
        );

        setError(
          'This sign-in link could not be completed. Request a new link and try again.',
        );
      });
  }, [
    callbackError,
    code,
    completeEmailAuth,
    incomingUrl,
  ]);

  useEffect(() => {
    if (
      !exchangeFinished
      || status !== 'authenticated'
    ) {
      return;
    }

    router.replace('/(tabs)');
  }, [
    exchangeFinished,
    status,
  ]);

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.content}>
        {displayedError ? (
          <>
            <Text
              style={[
                styles.title,
                { color: colors.text },
              ]}>
              That link didn’t work.
            </Text>

            <Text
              style={[
                styles.body,
                { color: colors.textSecondary },
              ]}>
              {displayedError}
            </Text>

            <Button
              label="Try sign in again"
              onPress={() =>
                router.replace({
                  pathname: '/auth/email',
                  params: {
                    mode: 'signin',
                  },
                })
              }
              showArrow={false}
            />
          </>
        ) : (
          <>
            <ActivityIndicator
              color={colors.text}
            />

            <Text
              style={[
                styles.title,
                { color: colors.text },
              ]}>
              Signing you in…
            </Text>

            <Text
              style={[
                styles.body,
                { color: colors.textSecondary },
              ]}>
              Finishing your Forefelt session.
            </Text>
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
  },

  content: {
    flex: 1,
    justifyContent: 'center',
    gap: space.md,
  },

  title: {
    ...type.title,
  },

  body: {
    ...type.body,
  },
});
