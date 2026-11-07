import type { Session } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import { secureStorage } from '@/features/auth/secure-storage';
import { supabase } from '@/features/auth/supabase';

const PENDING_EMAIL_PROFILE_KEY = 'forefelt.auth.pending-email-profile.v2';
const AVATAR_BUCKET = 'forefelt-avatars';
const MAX_AVATAR_SOURCE_BYTES = 12_582_912;
const MAX_AVATAR_UPLOAD_BYTES = 2_097_152;
const AVATAR_EDGE = 720;
const cachedProfiles = new Map<string, CachedUserProfile | null>();
const profileListeners = new Set<
  (userId: string, profile: CachedUserProfile | null) => void
>();

export type UserGender = 'male' | 'female' | 'prefer_not_to_say';

export type UserProfileInput = {
  firstName: string;
  username: string;
  age: number;
  gender: UserGender;
};

export type PublicUserProfile = {
  userId: string;
  displayName: string;
  username: string | null;
  avatarPath: string | null;
  avatarVersion: number;
  avatarUrl: string | null;
  updatedAt: string;
};

type PendingEmailProfile = {
  version: 2;
  email: string;
  profile: UserProfileInput;
};

export type CachedUserProfile = {
  version: 2;
  userId: string;
  displayName: string;
  username: string | null;
  avatarPath: string | null;
  avatarVersion: number;
  avatarUrl: string | null;
  updatedAt: string;
};

type PublicProfilePayload = {
  userId?: unknown;
  displayName?: unknown;
  username?: unknown;
  avatarPath?: unknown;
  avatarVersion?: unknown;
  avatarUrl?: unknown;
  updatedAt?: unknown;
};

const genders = new Set<UserGender>(['male', 'female', 'prefer_not_to_say']);
const usernamePattern = /^[a-z0-9_]{3,20}$/u;
const reservedUsernames = new Set([
  'admin',
  'api',
  'forefelt',
  'help',
  'moderator',
  'official',
  'root',
  'security',
  'staff',
  'support',
  'system',
]);

function requireSupabase() {
  if (!supabase) throw new Error('Authentication is unavailable.');
  return supabase;
}

function cachedProfileKey(userId: string) {
  return `forefelt.auth.social-profile.${userId}.v2`;
}

export function normalizeUsername(value: string) {
  return value.trim().replace(/^@/u, '').toLocaleLowerCase('en-US');
}

export function usernameValidationError(value: string) {
  const normalized = normalizeUsername(value);
  if (normalized.length < 3) return 'Use at least 3 characters.';
  if (normalized.length > 20) return 'Use no more than 20 characters.';
  if (!usernamePattern.test(normalized)) return 'Use only letters, numbers, and underscores.';
  if (reservedUsernames.has(normalized)) return 'That username is reserved.';
  return null;
}

export function profileAvatarUrl(avatarPath: string | null, avatarVersion = 0) {
  if (!avatarPath || !supabase) return null;
  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(avatarPath);
  return data.publicUrl ? `${data.publicUrl}?v=${avatarVersion}` : null;
}

function parsePublicProfile(payload: PublicProfilePayload | null): PublicUserProfile | null {
  if (!payload) return null;
  const userId = typeof payload.userId === 'string' ? payload.userId : '';
  const displayName = typeof payload.displayName === 'string' ? payload.displayName.trim() : '';
  const username = typeof payload.username === 'string' && payload.username
    ? normalizeUsername(payload.username)
    : null;
  const avatarPath = typeof payload.avatarPath === 'string' && payload.avatarPath.trim()
    ? payload.avatarPath.trim()
    : null;
  const avatarVersion = typeof payload.avatarVersion === 'number' && Number.isInteger(payload.avatarVersion)
    ? Math.max(0, payload.avatarVersion)
    : 0;
  const legacyAvatarUrl = typeof payload.avatarUrl === 'string' && payload.avatarUrl.trim()
    ? payload.avatarUrl.trim()
    : null;
  const updatedAt = typeof payload.updatedAt === 'string'
    ? payload.updatedAt
    : new Date().toISOString();
  if (!userId || !displayName) return null;
  return {
    userId,
    displayName,
    username,
    avatarPath,
    avatarVersion,
    avatarUrl: profileAvatarUrl(avatarPath, avatarVersion) ?? legacyAvatarUrl,
    updatedAt,
  };
}

function toCachedProfile(profile: PublicUserProfile): CachedUserProfile {
  return {
    version: 2,
    userId: profile.userId,
    displayName: profile.displayName,
    username: profile.username,
    avatarPath: profile.avatarPath,
    avatarVersion: profile.avatarVersion,
    avatarUrl: profile.avatarUrl,
    updatedAt: profile.updatedAt,
  };
}

function fromCachedProfile(profile: CachedUserProfile): PublicUserProfile {
  return {
    userId: profile.userId,
    displayName: profile.displayName,
    username: profile.username,
    avatarPath: profile.avatarPath,
    avatarVersion: profile.avatarVersion,
    avatarUrl: profileAvatarUrl(profile.avatarPath, profile.avatarVersion) ?? profile.avatarUrl,
    updatedAt: profile.updatedAt,
  };
}

function parseCachedUserProfile(value: string | null, userId: string): CachedUserProfile | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<CachedUserProfile>;
    const displayName = typeof parsed.displayName === 'string' ? parsed.displayName.trim() : '';
    const username = typeof parsed.username === 'string' && parsed.username
      ? normalizeUsername(parsed.username)
      : null;
    const avatarPath = typeof parsed.avatarPath === 'string' && parsed.avatarPath.trim()
      ? parsed.avatarPath.trim()
      : null;
    if (
      parsed.version !== 2
      || parsed.userId !== userId
      || !displayName
      || typeof parsed.updatedAt !== 'string'
    ) return null;
    return {
      version: 2,
      userId,
      displayName,
      username,
      avatarPath,
      avatarVersion: typeof parsed.avatarVersion === 'number' ? Math.max(0, parsed.avatarVersion) : 0,
      avatarUrl: typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.trim()
        ? parsed.avatarUrl.trim()
        : null,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function peekCachedUserProfile(userId: string) {
  const cached = cachedProfiles.get(userId);
  return cached ? fromCachedProfile(cached) : cached;
}

export async function readCachedUserProfile(userId: string) {
  if (cachedProfiles.has(userId)) {
    const cached = cachedProfiles.get(userId);
    return cached ? fromCachedProfile(cached) : null;
  }
  const profile = parseCachedUserProfile(
    await secureStorage.getItem(cachedProfileKey(userId)),
    userId,
  );
  cachedProfiles.set(userId, profile);
  return profile ? fromCachedProfile(profile) : null;
}

export async function cacheUserProfile(profile: PublicUserProfile) {
  const cached = toCachedProfile(profile);
  cachedProfiles.set(profile.userId, cached);
  profileListeners.forEach((listener) => listener(profile.userId, cached));
  await secureStorage.setItem(cachedProfileKey(profile.userId), JSON.stringify(cached));
}

export async function clearCachedUserProfile(userId: string) {
  cachedProfiles.set(userId, null);
  profileListeners.forEach((listener) => listener(userId, null));
  await secureStorage.removeItem(cachedProfileKey(userId));
}

export function subscribeToCachedUserProfile(
  listener: (userId: string, profile: PublicUserProfile | null) => void,
) {
  const cachedListener = (userId: string, profile: CachedUserProfile | null) => {
    listener(userId, profile ? fromCachedProfile(profile) : null);
  };
  profileListeners.add(cachedListener);
  return () => {
    profileListeners.delete(cachedListener);
  };
}

export function normalizeUserProfile(input: UserProfileInput): UserProfileInput | null {
  const firstName = input.firstName.trim();
  const username = normalizeUsername(input.username);
  if (
    firstName.length < 1
    || firstName.length > 40
    || usernameValidationError(username)
    || !Number.isInteger(input.age)
    || input.age < 18
    || input.age > 120
    || !genders.has(input.gender)
  ) return null;
  return { firstName, username, age: input.age, gender: input.gender };
}

function readableProfileError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? '';
  if (error?.code === '23505' || /username (unavailable|taken)|duplicate/iu.test(message)) {
    return new Error('That username was just taken. Choose another one.');
  }
  if (/invalid username|reserved username/iu.test(message)) {
    return new Error('That username is not available.');
  }
  return error ?? new Error('The profile could not be saved.');
}

export async function checkUsernameAvailability(value: string) {
  const username = normalizeUsername(value);
  if (usernameValidationError(username)) return false;
  const { data, error } = await requireSupabase().rpc('forefelt_username_available', {
    p_username: username,
  });
  if (error) throw readableProfileError(error);
  return data === true;
}

export async function fetchMyPublicProfile() {
  const { data, error } = await requireSupabase().rpc('forefelt_social_profile_me');
  if (error) throw readableProfileError(error);
  const profile = parsePublicProfile(data as PublicProfilePayload | null);
  if (!profile) throw new Error('Your profile is unavailable.');
  await cacheUserProfile(profile);
  return profile;
}

export async function updatePublicProfile(input: { displayName: string; username: string }) {
  const displayName = input.displayName.trim();
  const username = normalizeUsername(input.username);
  if (displayName.length < 1 || displayName.length > 40) {
    throw new Error('Display name must be between 1 and 40 characters.');
  }
  const usernameError = usernameValidationError(username);
  if (usernameError) throw new Error(usernameError);
  const { data, error } = await requireSupabase().rpc('forefelt_update_social_profile', {
    p_display_name: displayName,
    p_username: username,
  });
  if (error) throw readableProfileError(error);
  const profile = parsePublicProfile(data as PublicProfilePayload | null);
  if (!profile) throw new Error('Your profile could not be updated.');
  await cacheUserProfile(profile);
  return profile;
}

export async function saveUserProfile(userId: string, input: UserProfileInput) {
  const profile = normalizeUserProfile(input);
  if (!profile) throw new Error('Profile details are invalid.');
  const { data, error } = await requireSupabase().rpc('forefelt_save_account_profile', {
    p_display_name: profile.firstName,
    p_username: profile.username,
    p_age: profile.age,
    p_gender: profile.gender,
  });
  if (error) throw readableProfileError(error);
  const publicProfile = parsePublicProfile(data as PublicProfilePayload | null);
  if (!publicProfile || publicProfile.userId !== userId) {
    throw new Error('Your profile could not be saved.');
  }
  await cacheUserProfile(publicProfile);
  return profile;
}

export async function prepareAvatarImage(source: { uri: string; width: number; height: number }) {
  const sourceFile = new File(source.uri);
  if (sourceFile.size < 1 || sourceFile.size > MAX_AVATAR_SOURCE_BYTES) {
    throw new Error('Choose an image smaller than 12 MB.');
  }
  const square = Math.min(source.width, source.height);
  const crop = {
    originX: Math.max(0, Math.round((source.width - square) / 2)),
    originY: Math.max(0, Math.round((source.height - square) / 2)),
    width: square,
    height: square,
  };
  const result = await manipulateAsync(
    source.uri,
    [{ crop }, { resize: { width: AVATAR_EDGE, height: AVATAR_EDGE } }],
    { compress: 0.84, format: SaveFormat.JPEG },
  );
  const file = new File(result.uri);
  if (file.size < 1 || file.size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error('That photo could not be prepared. Choose another one.');
  }
  return { uri: result.uri, width: result.width, height: result.height };
}

async function setAvatarPath(avatarPath: string | null) {
  const { data, error } = await requireSupabase().rpc('forefelt_set_profile_avatar', {
    p_avatar_path: avatarPath,
  });
  if (error) throw readableProfileError(error);
  const payload = data as { profile?: PublicProfilePayload; previousAvatarPath?: unknown } | null;
  const profile = parsePublicProfile(payload?.profile ?? null);
  if (!profile) throw new Error('Your profile photo could not be updated.');
  await cacheUserProfile(profile);
  return {
    profile,
    previousAvatarPath: typeof payload?.previousAvatarPath === 'string'
      ? payload.previousAvatarPath
      : null,
  };
}

export async function uploadProfileAvatar(userId: string, preparedUri: string) {
  const client = requireSupabase();
  const objectPath = `${userId}/avatar/${Crypto.randomUUID()}.jpg`;
  const file = new File(preparedUri);
  if (file.size < 1 || file.size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error('That photo could not be uploaded.');
  }
  const { error: uploadError } = await client.storage
    .from(AVATAR_BUCKET)
    .upload(objectPath, await file.arrayBuffer(), { contentType: 'image/jpeg', upsert: false });
  if (uploadError) throw new Error('The profile photo could not upload. Try again.');
  try {
    const result = await setAvatarPath(objectPath);
    if (result.previousAvatarPath && result.previousAvatarPath !== objectPath) {
      await client.storage.from(AVATAR_BUCKET).remove([result.previousAvatarPath]);
    }
    return result.profile;
  } catch (error) {
    await client.storage.from(AVATAR_BUCKET).remove([objectPath]);
    throw error;
  }
}

export async function removeProfileAvatar() {
  const client = requireSupabase();
  const result = await setAvatarPath(null);
  if (result.previousAvatarPath) {
    await client.storage.from(AVATAR_BUCKET).remove([result.previousAvatarPath]);
  }
  return result.profile;
}

export async function savePendingEmailProfile(email: string, input: UserProfileInput) {
  const profile = normalizeUserProfile(input);
  if (!profile) throw new Error('Profile details are invalid.');
  const pending: PendingEmailProfile = {
    version: 2,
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
      parsed.version !== 2
      || typeof parsed.email !== 'string'
      || !parsed.email.trim()
      || !profile
    ) return null;
    return { version: 2, email: parsed.email.trim().toLowerCase(), profile };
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
