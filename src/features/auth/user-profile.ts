import type { Session } from '@supabase/supabase-js';

import { secureStorage } from '@/features/auth/secure-storage';
import { supabase } from '@/features/auth/supabase';

const PENDING_EMAIL_PROFILE_KEY = 'forefelt.auth.pending-email-profile.v1';
const cachedProfiles = new Map<string, CachedUserProfile | null>();
const profileListeners = new Set<
  (userId: string, profile: CachedUserProfile | null) => void
>();

export type UserGender = 'male' | 'female' | 'prefer_not_to_say';

export type UserProfileInput = {
  firstName: string;
  age: number;
  gender: UserGender;
};

type PendingEmailProfile = {
  version: 1;
  email: string;
  profile: UserProfileInput;
};

export type CachedUserProfile = {
  version: 1;
  userId: string;
  firstName: string;
  updatedAt: string;
};

const genders = new Set<UserGender>(['male', 'female', 'prefer_not_to_say']);

function cachedProfileKey(userId: string) {
  return `forefelt.auth.profile.${userId}.v1`;
}

function parseCachedUserProfile(value: string | null, userId: string): CachedUserProfile | null {
  if (!value) return null;

  try {
    const parsed = JSON.parse(value) as Partial<CachedUserProfile>;
    const firstName = typeof parsed.firstName === 'string' ? parsed.firstName.trim() : '';
    if (
      parsed.version !== 1 ||
      parsed.userId !== userId ||
      !firstName ||
      typeof parsed.updatedAt !== 'string'
    ) {
      return null;
    }
    return { version: 1, userId, firstName, updatedAt: parsed.updatedAt };
  } catch {
    return null;
  }
}

export function peekCachedUserProfile(userId: string) {
  return cachedProfiles.get(userId);
}

export async function readCachedUserProfile(userId: string) {
  if (cachedProfiles.has(userId)) return cachedProfiles.get(userId) ?? null;
  const profile = parseCachedUserProfile(
    await secureStorage.getItem(cachedProfileKey(userId)),
    userId,
  );
  cachedProfiles.set(userId, profile);
  return profile;
}

export async function cacheUserProfile(userId: string, firstName: string) {
  const cleanName = firstName.trim();
  if (!cleanName) return;
  const profile: CachedUserProfile = {
    version: 1,
    userId,
    firstName: cleanName,
    updatedAt: new Date().toISOString(),
  };
  cachedProfiles.set(userId, profile);
  profileListeners.forEach((listener) => listener(userId, profile));
  await secureStorage.setItem(cachedProfileKey(userId), JSON.stringify(profile));
}

export async function clearCachedUserProfile(userId: string) {
  cachedProfiles.set(userId, null);
  profileListeners.forEach((listener) => listener(userId, null));
  await secureStorage.removeItem(cachedProfileKey(userId));
}

export function subscribeToCachedUserProfile(
  listener: (userId: string, profile: CachedUserProfile | null) => void,
) {
  profileListeners.add(listener);
  return () => {
    profileListeners.delete(listener);
  };
}

export function normalizeUserProfile(input: UserProfileInput): UserProfileInput | null {
  const firstName = input.firstName.trim();

  if (
    firstName.length < 1 ||
    firstName.length > 40 ||
    !Number.isInteger(input.age) ||
    input.age < 18 ||
    input.age > 120 ||
    !genders.has(input.gender)
  ) {
    return null;
  }

  return {
    firstName,
    age: input.age,
    gender: input.gender,
  };
}

export async function saveUserProfile(userId: string, input: UserProfileInput) {
  const profile = normalizeUserProfile(input);
  if (!profile) throw new Error('Profile details are invalid.');
  if (!supabase) throw new Error('Authentication is unavailable.');

  const { error } = await supabase.from('profiles').upsert(
    {
      user_id: userId,
      first_name: profile.firstName,
      age: profile.age,
      gender: profile.gender,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );

  if (error) throw error;

  await cacheUserProfile(userId, profile.firstName);
  return profile;
}

export async function savePendingEmailProfile(email: string, input: UserProfileInput) {
  const profile = normalizeUserProfile(input);
  if (!profile) throw new Error('Profile details are invalid.');

  const pending: PendingEmailProfile = {
    version: 1,
    email: email.trim().toLowerCase(),
    profile,
  };

  await secureStorage.setItem(PENDING_EMAIL_PROFILE_KEY, JSON.stringify(pending));
}

export async function clearPendingEmailProfile() {
  await secureStorage.removeItem(PENDING_EMAIL_PROFILE_KEY);
}

function parsePendingEmailProfile(value: string | null): PendingEmailProfile | null {
  if (!value) return null;

  try {
    const parsed = JSON.parse(value) as Partial<PendingEmailProfile>;
    const profile = parsed.profile ? normalizeUserProfile(parsed.profile) : null;

    if (
      parsed.version !== 1 ||
      typeof parsed.email !== 'string' ||
      !parsed.email.trim() ||
      !profile
    ) {
      return null;
    }

    return {
      version: 1,
      email: parsed.email.trim().toLowerCase(),
      profile,
    };
  } catch {
    return null;
  }
}

export async function persistPendingEmailProfile(session: Session) {
  const pending = parsePendingEmailProfile(
    await secureStorage.getItem(PENDING_EMAIL_PROFILE_KEY),
  );

  if (!pending) return false;

  const authenticatedEmail = session.user.email?.trim().toLowerCase();
  if (!authenticatedEmail || authenticatedEmail !== pending.email || !supabase) return false;

  await saveUserProfile(session.user.id, pending.profile);
  await clearPendingEmailProfile();
  return true;
}
