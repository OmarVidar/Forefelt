import type { Session, User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import { makeRedirectUri } from 'expo-auth-session';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';

import { supabase } from '@/features/auth/supabase';
import {
  cacheUserProfile,
  clearPendingEmailProfile,
  normalizeUserProfile,
  profileAvatarUrl,
  savePendingEmailProfile,
  type PublicUserProfile,
  type UserProfileInput,
} from '@/features/auth/user-profile';
import { forefeltApi } from '@/services/forefelt-api';

WebBrowser.maybeCompleteAuthSession();

export type AuthActionResult =
  | { status: 'success'; session: Session }
  | { status: 'cancelled' };

export const authRedirectUri = makeRedirectUri({ scheme: 'forefelt', path: 'auth/callback' });

const PLACEHOLDER_NO_EMAIL_SUFFIX = '@noemail.forefelt.app';

export function getLinkedAccountEmail(user: User | null | undefined): string | null {
  const raw = user?.email?.trim();
  if (!raw || raw.toLowerCase().endsWith(PLACEHOLDER_NO_EMAIL_SUFFIX)) {
    return null;
  }
  return raw;
}

function requireSupabase() {
  if (!supabase) throw new Error('Account connection is not configured yet.');
  return supabase;
}

function queryParameters(url: string) {
  const [base = url, fragment = ''] = url.split('#');
  const parsed = new URL(base);
  const search = new URLSearchParams(parsed.search);
  const hash = new URLSearchParams(fragment);
  return { search, hash };
}

export async function completeAuthFromUrl(url: string) {
  const client = requireSupabase();
  const { search, hash } = queryParameters(url);
  const errorDescription = search.get('error_description') ?? hash.get('error_description');
  if (errorDescription) throw new Error(errorDescription);

  const code = search.get('code');
  if (code) {
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return data.session;
  }

  const accessToken = hash.get('access_token') ?? search.get('access_token');
  const refreshToken = hash.get('refresh_token') ?? search.get('refresh_token');
  if (accessToken && refreshToken) {
    const { data, error } = await client.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
    return data.session;
  }

  return null;
}

export async function verifyEmailOtpCode({
  email,
  token,
}: {
  email: string;
  token: string;
}): Promise<Session> {
  const client = requireSupabase();

  const { data, error } = await client.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: token.trim(),
    type: 'email',
  });

  if (error) throw error;
  if (!data.session) {
    throw new Error('Email verification did not create a session.');
  }

  return data.session;
}

export async function signInWithApple(): Promise<AuthActionResult> {
  const client = requireSupabase();
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce,
  );

  try {
    const credential = await AppleAuthentication.signInAsync({
      nonce: hashedNonce,
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (!credential.identityToken) throw new Error('Apple did not return a usable identity.');

    const { data, error } = await client.auth.signInWithIdToken({
      provider: 'apple',
      token: credential.identityToken,
      nonce: rawNonce,
    });
    if (error) throw error;
    if (!data.session) throw new Error('Apple sign-in did not create a session.');

    if (credential.fullName) {
      const fullName = AppleAuthentication.formatFullName(credential.fullName).trim();
      if (fullName) {
        const { error: updateError } = await client.auth.updateUser({
          data: {
            full_name: fullName,
            given_name: credential.fullName.givenName,
            family_name: credential.fullName.familyName,
          },
        });
        if (updateError) throw updateError;
      }
    }

    return { status: 'success', session: data.session };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ERR_REQUEST_CANCELED'
    ) {
      return { status: 'cancelled' };
    }
    throw error;
  }
}

export async function signInWithGoogle(): Promise<AuthActionResult> {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: authRedirectUri,
      skipBrowserRedirect: true,
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error('Google sign-in did not start properly.');

  const result = await WebBrowser.openAuthSessionAsync(data.url, authRedirectUri);
  if (result.type !== 'success') return { status: 'cancelled' };
  const session = await completeAuthFromUrl(result.url);
  if (!session) throw new Error('Google sign-in did not create a session.');
  return { status: 'success', session };
}

export async function sendEmailLink({
  email,
  profile,
}: {
  email: string;
  profile: UserProfileInput | null;
}) {
  const client = requireSupabase();

  if (profile) {
    await savePendingEmailProfile(email, profile);
  } else {
    await clearPendingEmailProfile();
  }

  const { error } = await client.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: authRedirectUri,
        shouldCreateUser: Boolean(profile),
      },
    });
  if (error) {
    if (profile) await clearPendingEmailProfile();
    throw error;
  }
}

export async function updateAccountEmail(nextEmail: string): Promise<{ email: string }> {
  const client = requireSupabase();
  const normalized = nextEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Enter a valid email address.');
  }
  const { error } = await client.auth.updateUser(
    { email: normalized },
    { emailRedirectTo: authRedirectUri },
  );
  if (error) {
    const msg = error.message || 'Could not start email verification.';
    if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('registered')) {
      throw new Error('That email address is already linked to another account.');
    }
    throw new Error(msg);
  }
  return { email: normalized };
}

export async function verifyEmailChangeOtp({
  email,
  token,
}: {
  email: string;
  token: string;
}): Promise<Session> {
  const client = requireSupabase();
  const { data, error } = await client.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: token.trim(),
    type: 'email_change',
  });
  if (error) throw error;
  if (!data.session) {
    throw new Error('Email verification did not update your session.');
  }
  return data.session;
}

export async function createAccountWithoutEmailSession(
  input: UserProfileInput,
): Promise<{ session: Session; profile: PublicUserProfile }> {
  const client = requireSupabase();
  const normalized = normalizeUserProfile(input);
  if (!normalized) {
    throw new Error('Profile details are invalid.');
  }

  const created = await forefeltApi.signUpWithoutEmail(normalized);
  await clearPendingEmailProfile();

  const { data, error } = await client.auth.setSession({
    access_token: created.accessToken,
    refresh_token: created.refreshToken,
  });
  if (error) throw error;
  if (!data.session) {
    throw new Error('Account creation did not start a session.');
  }

  const publicProfile: PublicUserProfile = {
    userId: created.profile.userId,
    displayName: created.profile.displayName,
    username: created.profile.username,
    avatarPath: created.profile.avatarPath,
    avatarVersion: created.profile.avatarVersion,
    avatarUrl:
      profileAvatarUrl(created.profile.avatarPath, created.profile.avatarVersion)
      ?? created.profile.avatarUrl,
    updatedAt: created.profile.updatedAt,
  };
  await cacheUserProfile(publicProfile);

  return { session: data.session, profile: publicProfile };
}
