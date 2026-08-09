import * as Crypto from 'expo-crypto';

import { env } from '@/config/env';
import { secureStorage } from '@/features/auth/secure-storage';

const GUEST_ID_KEY = 'forefelt.guest.id.v1';

export type LocalExperienceState = {
  version: 1;
  situationText: string;
  updatedAt: string;
};

export type LocalOwnerKey = `guest:${string}` | `user:${string}`;

type MigrationReceipt = {
  version: 1;
  guestId: string;
  userId: string;
  status: 'local' | 'server';
  migratedAt: string;
};

type GuestAssociationResult = {
  migratedLocal: boolean;
  serverSyncPending: boolean;
};

function stateKey(ownerKey: LocalOwnerKey) {
  return `forefelt.experience.${ownerKey.replace(':', '.')}.v1`;
}

function migrationKey(guestId: string, userId: string) {
  return `forefelt.migration.${guestId}.${userId}.v1`;
}

export async function getOrCreateGuestId() {
  const existing = await secureStorage.getItem(GUEST_ID_KEY);
  if (existing) return existing;
  const guestId = Crypto.randomUUID();
  await secureStorage.setItem(GUEST_ID_KEY, guestId);
  return guestId;
}

export async function readLocalExperience(ownerKey: LocalOwnerKey) {
  const stored = await secureStorage.getItem(stateKey(ownerKey));
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as LocalExperienceState;
    return parsed.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

export async function writeLocalExperience(
  ownerKey: LocalOwnerKey,
  experience: Pick<LocalExperienceState, 'situationText'>,
) {
  const state: LocalExperienceState = {
    version: 1,
    situationText: experience.situationText,
    updatedAt: new Date().toISOString(),
  };
  await secureStorage.setItem(stateKey(ownerKey), JSON.stringify(state));
}

export async function clearLocalExperience(ownerKey: LocalOwnerKey) {
  await secureStorage.removeItem(stateKey(ownerKey));
}

export async function associateGuestExperience({
  guestId,
  userId,
  accessToken,
}: {
  guestId: string;
  userId: string;
  accessToken: string;
}): Promise<GuestAssociationResult> {
  const receiptKey = migrationKey(guestId, userId);
  const storedReceipt = await secureStorage.getItem(receiptKey);
  let receipt: MigrationReceipt | null = null;
  if (storedReceipt) {
    try {
      const parsed = JSON.parse(storedReceipt) as MigrationReceipt;
      if (parsed.version === 1) receipt = parsed;
    } catch {
      receipt = null;
    }
  }
  if (receipt?.status === 'server') {
    return { migratedLocal: false, serverSyncPending: false };
  }

  const guestOwner = `guest:${guestId}` as const;
  const userOwner = `user:${userId}` as const;
  const guestState = await readLocalExperience(guestOwner);
  const userState = await readLocalExperience(userOwner);
  const migratedLocal = Boolean(guestState);

  if (guestState && (!userState || guestState.updatedAt > userState.updatedAt)) {
    await secureStorage.setItem(stateKey(userOwner), JSON.stringify(guestState));
  }

  const localReceipt: MigrationReceipt = {
    version: 1,
    guestId,
    userId,
    status: 'local',
    migratedAt: new Date().toISOString(),
  };
  await secureStorage.setItem(receiptKey, JSON.stringify(localReceipt));

  if (guestState) {
    await secureStorage.removeItem(stateKey(guestOwner));
  }

  if (!env.apiBaseUrl) {
    return { migratedLocal, serverSyncPending: false };
  }

  const experience = guestState ?? (receipt?.status === 'local' ? userState : null);
  if (!experience) {
    return { migratedLocal, serverSyncPending: false };
  }

  try {
    const response = await fetch(`${env.apiBaseUrl}/v1/account/migrate-guest`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `${guestId}:${userId}`,
      },
      body: JSON.stringify({ guestId, experience }),
    });
    if (!response.ok) {
      return { migratedLocal, serverSyncPending: true };
    }
  } catch {
    return { migratedLocal, serverSyncPending: true };
  }

  await secureStorage.setItem(
    receiptKey,
    JSON.stringify({ ...localReceipt, status: 'server' } satisfies MigrationReceipt),
  );
  return { migratedLocal, serverSyncPending: false };
}
