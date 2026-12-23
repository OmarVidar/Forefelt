import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_PREFIX = 'forefelt:cache:v1:';
const CACHE_OWNER_KEY = `${CACHE_PREFIX}owner`;
const SIGNED_URL_STORAGE_KEY = `${CACHE_PREFIX}signed_urls`;
const MAX_SIGNED_URL_ENTRIES = 220;

type CacheEnvelope<T> = {
  savedAt: number;
  data: T;
};

type SignedUrlEntry = {
  url: string;
  expiresAt: number;
};

const memoryCache = new Map<string, CacheEnvelope<unknown>>();
const signedUrlMemory = new Map<string, SignedUrlEntry>();
let signedUrlHydrated = false;
let signedUrlHydratePromise: Promise<void> | null = null;
let signedUrlFlushTimer: ReturnType<typeof setTimeout> | null = null;
let activeOwnerId: string | null = null;

function fullKey(key: string): string {
  return `${CACHE_PREFIX}${key}`;
}

export function getMemoryCachedJson<T>(key: string, maxAgeMs: number): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > maxAgeMs) {
    memoryCache.delete(key);
    return null;
  }
  return entry.data as T;
}

export async function getCachedJson<T>(key: string, maxAgeMs: number): Promise<T | null> {
  const inMem = getMemoryCachedJson<T>(key, maxAgeMs);
  if (inMem !== null) return inMem;

  try {
    const raw = await AsyncStorage.getItem(fullKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (
      !parsed
      || typeof parsed.savedAt !== 'number'
      || Date.now() - parsed.savedAt > maxAgeMs
    ) {
      return null;
    }
    memoryCache.set(key, parsed as CacheEnvelope<unknown>);
    return parsed.data;
  } catch {
    return null;
  }
}

export function setCachedJson<T>(key: string, data: T): void {
  const envelope: CacheEnvelope<T> = { savedAt: Date.now(), data };
  memoryCache.set(key, envelope as CacheEnvelope<unknown>);
  void AsyncStorage.setItem(fullKey(key), JSON.stringify(envelope)).catch(() => undefined);
}

export function removeCachedJson(key: string): void {
  memoryCache.delete(key);
  void AsyncStorage.removeItem(fullKey(key)).catch(() => undefined);
}

export async function removeCachedByPrefix(prefix: string): Promise<void> {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  const storagePrefix = fullKey(prefix);
  try {
    const keys = await AsyncStorage.getAllKeys();
    const matching = keys.filter((k) => k.startsWith(storagePrefix));
    if (matching.length > 0) {
      await AsyncStorage.multiRemove(matching);
    }
  } catch {
    // Best-effort removal.
  }
}

export async function mutateCachedJsonByPrefix<T>(
  prefix: string,
  updater: (current: T) => T,
): Promise<void> {
  const updatedStorageKeys = new Set<string>();
  const pendingWrites: [string, string][] = [];

  for (const [key, entry] of memoryCache.entries()) {
    if (!key.startsWith(prefix)) continue;
    const nextData = updater(entry.data as T);
    const nextEnvelope: CacheEnvelope<T> = {
      savedAt: entry.savedAt,
      data: nextData,
    };
    memoryCache.set(key, nextEnvelope as CacheEnvelope<unknown>);
    const storageKey = fullKey(key);
    updatedStorageKeys.add(storageKey);
    pendingWrites.push([storageKey, JSON.stringify(nextEnvelope)]);
  }

  const storagePrefix = fullKey(prefix);
  try {
    const keys = await AsyncStorage.getAllKeys();
    const unvisitedDiskKeys = keys.filter(
      (k) => k.startsWith(storagePrefix) && !updatedStorageKeys.has(k),
    );
    if (unvisitedDiskKeys.length > 0) {
      const pairs = await AsyncStorage.multiGet(unvisitedDiskKeys);
      for (const [storageKey, raw] of pairs) {
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as CacheEnvelope<T>;
          if (!parsed || typeof parsed.savedAt !== 'number') continue;
          const nextEnvelope: CacheEnvelope<T> = {
            savedAt: parsed.savedAt,
            data: updater(parsed.data),
          };
          pendingWrites.push([storageKey, JSON.stringify(nextEnvelope)]);
        } catch {
          // Ignore corrupt cache entries.
        }
      }
    }
    if (pendingWrites.length > 0) {
      await AsyncStorage.multiSet(pendingWrites);
    }
  } catch {
    // Best-effort disk mutation.
  }
}

async function ensureSignedUrlsHydrated(): Promise<void> {
  if (signedUrlHydrated) return;
  if (signedUrlHydratePromise) return signedUrlHydratePromise;

  signedUrlHydratePromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(SIGNED_URL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, SignedUrlEntry>;
        const now = Date.now();
        for (const [k, entry] of Object.entries(parsed)) {
          if (entry && typeof entry.url === 'string' && entry.expiresAt > now) {
            if (!signedUrlMemory.has(k)) {
              signedUrlMemory.set(k, entry);
            }
          }
        }
      }
    } catch {
      // Ignore corrupt cache entries.
    } finally {
      signedUrlHydrated = true;
      signedUrlHydratePromise = null;
    }
  })();

  return signedUrlHydratePromise;
}

function flushSignedUrlsNow(): void {
  if (signedUrlFlushTimer) {
    clearTimeout(signedUrlFlushTimer);
    signedUrlFlushTimer = null;
  }
  const now = Date.now();
  const entries: [string, SignedUrlEntry][] = [];
  for (const [k, v] of signedUrlMemory.entries()) {
    if (v.expiresAt > now) entries.push([k, v]);
  }
  entries.sort((a, b) => b[1].expiresAt - a[1].expiresAt);
  const trimmed = entries.slice(0, MAX_SIGNED_URL_ENTRIES);
  signedUrlMemory.clear();
  const serialized: Record<string, SignedUrlEntry> = {};
  for (const [k, v] of trimmed) {
    signedUrlMemory.set(k, v);
    serialized[k] = v;
  }
  void AsyncStorage.setItem(SIGNED_URL_STORAGE_KEY, JSON.stringify(serialized)).catch(() => undefined);
}

function scheduleSignedUrlFlush(): void {
  if (signedUrlFlushTimer) return;
  signedUrlFlushTimer = setTimeout(() => {
    signedUrlFlushTimer = null;
    flushSignedUrlsNow();
  }, 450);
}

export async function getCachedSignedUrl(key: string): Promise<string | null> {
  const now = Date.now();
  const hit = signedUrlMemory.get(key);
  if (hit && hit.expiresAt > now) return hit.url;

  await ensureSignedUrlsHydrated();
  const diskHit = signedUrlMemory.get(key);
  if (diskHit && diskHit.expiresAt > Date.now()) return diskHit.url;
  return null;
}

export function setCachedSignedUrl(key: string, url: string, ttlMs = 30 * 60 * 1_000): void {
  signedUrlMemory.set(key, {
    url,
    expiresAt: Date.now() + ttlMs,
  });
  scheduleSignedUrlFlush();
}

export function removeCachedSignedUrl(key: string): void {
  void ensureSignedUrlsHydrated().then(() => {
    if (signedUrlMemory.delete(key)) {
      flushSignedUrlsNow();
    }
  });
  if (signedUrlMemory.delete(key)) {
    flushSignedUrlsNow();
  }
}

export function removeCachedSignedUrlsByPrefix(prefix: string): void {
  const prune = () => {
    let removed = false;
    for (const key of Array.from(signedUrlMemory.keys())) {
      if (key.startsWith(prefix)) {
        signedUrlMemory.delete(key);
        removed = true;
      }
    }
    if (removed) flushSignedUrlsNow();
  };
  prune();
  void ensureSignedUrlsHydrated().then(prune);
}

/**
 * Guarantees strict per-account cache isolation: if cached data on disk belongs
 * to a different user (e.g. after an interrupted sign-out), wipes everything
 * immediately and returns true so callers can also clear native media caches.
 */
export async function ensureCacheOwner(userId: string): Promise<boolean> {
  if (activeOwnerId === userId) return false;
  try {
    const storedOwner = await AsyncStorage.getItem(CACHE_OWNER_KEY);
    if (storedOwner && storedOwner !== userId) {
      await clearAllPersistentCache();
      await AsyncStorage.setItem(CACHE_OWNER_KEY, userId);
      activeOwnerId = userId;
      return true;
    }
    if (!storedOwner) {
      await AsyncStorage.setItem(CACHE_OWNER_KEY, userId);
    }
    activeOwnerId = userId;
  } catch {
    activeOwnerId = userId;
  }
  return false;
}

export async function clearAllPersistentCache(): Promise<void> {
  memoryCache.clear();
  signedUrlMemory.clear();
  signedUrlHydrated = true;
  activeOwnerId = null;
  if (signedUrlFlushTimer) {
    clearTimeout(signedUrlFlushTimer);
    signedUrlFlushTimer = null;
  }
  try {
    const keys = await AsyncStorage.getAllKeys();
    const ours = keys.filter((k) => k.startsWith(CACHE_PREFIX));
    if (ours.length > 0) {
      await AsyncStorage.multiRemove(ours);
    }
  } catch {
    // Best-effort cleanup on sign-out/account deletion.
  }
}
