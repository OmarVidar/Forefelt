import { retireBackendGuestIdentity, getValidBackendGuestSession } from '@/features/auth/backend-guest-session';
import { secureStorage } from '@/features/auth/secure-storage';
import { migrateGuestTrainingHistory } from '@/features/rehearsal/training-repository';
import { forefeltApi } from '@/services/forefelt-api';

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
  guestIdentityRetired: boolean;
};

function stateKey(ownerKey: LocalOwnerKey) {
  return `forefelt.experience.${ownerKey.replace(':', '.')}.v1`;
}

function migrationKey(guestId: string, userId: string) {
  return `forefelt.migration.${guestId}.${userId}.v1`;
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
  onLocalAssociated,
}: {
  guestId: string;
  userId: string;
  accessToken: string;
  onLocalAssociated?: () => void;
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
    onLocalAssociated?.();
    return { migratedLocal: false, serverSyncPending: false, guestIdentityRetired: false };
  }

  const guestOwner = `guest:${guestId}` as const;
  const userOwner = `user:${userId}` as const;
  const guestState = await readLocalExperience(guestOwner);
  const userState = await readLocalExperience(userOwner);
  const migratedTraining = await migrateGuestTrainingHistory(guestOwner, userOwner);
  const migratedLocal = Boolean(guestState) || migratedTraining;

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

  onLocalAssociated?.();

  const experience = guestState ?? (receipt?.status === 'local' ? userState : null);
  if (!experience) {
    return { migratedLocal, serverSyncPending: false, guestIdentityRetired: false };
  }

  try {
    const guestSession = await getValidBackendGuestSession();
    await forefeltApi.migrateGuest({
      accessToken,
      migrationReceipt: guestSession.migrationReceipt,
      experience,
    });
  } catch {
    return { migratedLocal, serverSyncPending: true, guestIdentityRetired: false };
  }

  await secureStorage.setItem(
    receiptKey,
    JSON.stringify({ ...localReceipt, status: 'server' } satisfies MigrationReceipt),
  );
  await retireBackendGuestIdentity(guestId);
  return { migratedLocal, serverSyncPending: false, guestIdentityRetired: true };
}
