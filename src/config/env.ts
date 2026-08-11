import { Platform } from 'react-native';

function normalizedUrl(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\/$/, '') : undefined;
}

export const env = {
  apiBaseUrl: normalizedUrl(process.env.EXPO_PUBLIC_API_BASE_URL),
  developmentLiveApiBaseUrl: normalizedUrl(
    process.env.EXPO_PUBLIC_DEVELOPMENT_LIVE_API_BASE_URL,
  ),
  supabaseUrl: normalizedUrl(process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || undefined,
  appleAuthEnabled: process.env.EXPO_PUBLIC_AUTH_APPLE_ENABLED === 'true',
  googleAuthEnabled: process.env.EXPO_PUBLIC_AUTH_GOOGLE_ENABLED === 'true',
  emailAuthEnabled: process.env.EXPO_PUBLIC_AUTH_EMAIL_ENABLED === 'true',
} as const;

const authenticationConfigured = Boolean(env.supabaseUrl && env.supabasePublishableKey);

export const capabilities = {
  remoteSituationInterpretation: Boolean(env.apiBaseUrl),
  authentication: authenticationConfigured,
  appleAuthentication: authenticationConfigured && env.appleAuthEnabled,
  googleAuthentication: authenticationConfigured && env.googleAuthEnabled,
  emailAuthentication: authenticationConfigured && env.emailAuthEnabled,
  realtimeRehearsal: Boolean(env.apiBaseUrl) && Platform.OS === 'ios',
  visualRehearsal: Boolean(env.apiBaseUrl) && Platform.OS === 'ios',
} as const;
