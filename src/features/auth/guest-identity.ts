import * as Crypto from 'expo-crypto';

import { secureStorage } from '@/features/auth/secure-storage';

const GUEST_ID_KEY = 'forefelt.guest.id.v1';

export async function getOrCreateGuestId() {
  const existing = await secureStorage.getItem(GUEST_ID_KEY);
  if (existing) return existing;
  const guestId = Crypto.randomUUID();
  await secureStorage.setItem(GUEST_ID_KEY, guestId);
  return guestId;
}

export async function retireGuestId(guestId: string) {
  const existing = await secureStorage.getItem(GUEST_ID_KEY);
  if (existing === guestId) await secureStorage.removeItem(GUEST_ID_KEY);
}
