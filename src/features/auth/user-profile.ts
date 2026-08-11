import type { Session } from '@supabase/supabase-js';

import { secureStorage } from '@/features/auth/secure-storage';
import { supabase } from '@/features/auth/supabase';

const PENDING_EMAIL_PROFILE_KEY = 'forefelt.auth.pending-email-profile.v1';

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

const genders = new Set<UserGender>(['male', 'female', 'prefer_not_to_say']);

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

  const { error } = await supabase.from('profiles').upsert(
    {
      user_id: session.user.id,
      first_name: pending.profile.firstName,
      age: pending.profile.age,
      gender: pending.profile.gender,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );

  if (error) throw error;

  await clearPendingEmailProfile();
  return true;
}
