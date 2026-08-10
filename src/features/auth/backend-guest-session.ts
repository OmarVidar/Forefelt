import * as Crypto from 'expo-crypto';

import { getOrCreateGuestId, retireGuestId } from '@/features/auth/guest-identity';
import { secureStorage } from '@/features/auth/secure-storage';
import { forefeltRequest } from '@/services/forefelt-http';

const INSTALLATION_SECRET_KEY = 'forefelt.guest.installation-secret.v1';
const BACKEND_SESSION_KEY = 'forefelt.guest.backend-session.v1';

type BackendGuestSession = {
  version: 1;
  guestId: string;
  sessionToken: string;
  sessionExpiresAt: string;
  migrationReceipt: string;
  migrationReceiptExpiresAt: string;
};

function isBackendGuestSession(value: unknown): value is BackendGuestSession {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.version === 1 &&
    typeof candidate.guestId === 'string' &&
    typeof candidate.sessionToken === 'string' &&
    typeof candidate.sessionExpiresAt === 'string' &&
    typeof candidate.migrationReceipt === 'string' &&
    typeof candidate.migrationReceiptExpiresAt === 'string'
  );
}

function isGuestSessionResponse(value: unknown): value is Omit<BackendGuestSession, 'version'> {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.guestId === 'string' &&
    typeof candidate.sessionToken === 'string' &&
    typeof candidate.sessionExpiresAt === 'string' &&
    typeof candidate.migrationReceipt === 'string' &&
    typeof candidate.migrationReceiptExpiresAt === 'string'
  );
}

async function getOrCreateInstallationSecret() {
  const existing = await secureStorage.getItem(INSTALLATION_SECRET_KEY);
  if (existing) return existing;
  const secret = `${Crypto.randomUUID().replace(/-/g, '')}${Crypto.randomUUID().replace(/-/g, '')}`;
  await secureStorage.setItem(INSTALLATION_SECRET_KEY, secret);
  return secret;
}

async function readBackendGuestSession() {
  const stored = await secureStorage.getItem(BACKEND_SESSION_KEY);
  if (!stored) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    return isBackendGuestSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function establishBackendGuestSession(guestId: string) {
  const installationSecret = await getOrCreateInstallationSecret();
  const response = await forefeltRequest<unknown>('/v1/auth/guest-session', {
    method: 'POST',
    body: { guestId, installationSecret },
  });
  if (!isGuestSessionResponse(response) || response.guestId !== guestId) {
    throw new Error('Forefelt received an invalid guest session.');
  }

  const session: BackendGuestSession = { version: 1, ...response };
  await secureStorage.setItem(BACKEND_SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function getValidBackendGuestSession() {
  const guestId = await getOrCreateGuestId();
  const existing = await readBackendGuestSession();
  const refreshThreshold = Date.now() + 60_000;
  if (
    existing?.guestId === guestId &&
    Date.parse(existing.sessionExpiresAt) > refreshThreshold &&
    Date.parse(existing.migrationReceiptExpiresAt) > refreshThreshold
  ) {
    return existing;
  }
  return establishBackendGuestSession(guestId);
}

export async function retireBackendGuestIdentity(guestId: string) {
  const existing = await readBackendGuestSession();
  if (existing?.guestId === guestId) await secureStorage.removeItem(BACKEND_SESSION_KEY);
  await secureStorage.removeItem(INSTALLATION_SECRET_KEY);
  await retireGuestId(guestId);
}
