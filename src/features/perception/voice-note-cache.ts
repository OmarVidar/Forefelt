import { Directory, File, Paths } from 'expo-file-system';

const CACHE_DIR_NAME = 'forefelt-voice-notes';
const MAX_CONCURRENT_PREFETCHES = 2;
const MAX_CACHED_FILES = 120;

const inFlightDownloads = new Map<string, Promise<string>>();
let activePrefetches = 0;
let pruneScheduled = false;
const prefetchQueue: { uri: string; key: string }[] = [];

function schedulePruneCache() {
  if (pruneScheduled) return;
  pruneScheduled = true;
  setTimeout(() => {
    pruneScheduled = false;
    try {
      const dir = new Directory(Paths.cache, CACHE_DIR_NAME);
      if (!dir.exists) return;
      const entries = dir.list().filter((item): item is File => item instanceof File);
      // Clean leftover .part files and cap persistent audio cache to MAX_CACHED_FILES.
      const completed: File[] = [];
      for (const entry of entries) {
        if (entry.name.endsWith('.part')) {
          try {
            entry.delete();
          } catch {
            // ignore
          }
        } else {
          completed.push(entry);
        }
      }
      if (completed.length > MAX_CACHED_FILES) {
        completed.sort((a, b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0));
        const excess = completed.length - MAX_CACHED_FILES;
        for (let i = 0; i < excess; i += 1) {
          try {
            completed[i]?.delete();
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // Best-effort cache maintenance.
    }
  }, 5_000);
}

function hashKey(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function stableCacheKey(uri: string, idHint?: string): string {
  try {
    const parsed = new URL(uri);
    const cleanPath = parsed.pathname.replace(/[^a-zA-Z0-9._-]/g, '_');
    return `${hashKey(cleanPath)}_${cleanPath.slice(-24)}`;
  } catch {
    return hashKey(idHint || uri);
  }
}

function isRemoteUri(uri: string): boolean {
  return uri.startsWith('http://') || uri.startsWith('https://');
}

function getCacheFile(uri: string, idHint?: string): File {
  const dir = new Directory(Paths.cache, CACHE_DIR_NAME);
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  const key = stableCacheKey(uri, idHint);
  const fileName = key.endsWith('.m4a') ? key : `${key}.m4a`;
  return new File(dir, fileName);
}

export function getCachedVoiceNoteUri(uri: string, idHint?: string): string | null {
  if (!isRemoteUri(uri)) return uri;
  try {
    const file = getCacheFile(uri, idHint);
    if (file.exists && file.size > 0) {
      return file.uri;
    }
  } catch {
    // Ignore cache probe issues and fall back to remote URI.
  }
  return null;
}

export async function resolveCachedVoiceNoteUri(
  uri: string,
  idHint?: string,
): Promise<string> {
  if (!isRemoteUri(uri)) return uri;

  const existing = getCachedVoiceNoteUri(uri, idHint);
  if (existing) return existing;

  const key = stableCacheKey(uri, idHint);
  const pending = inFlightDownloads.get(key);
  if (pending) return pending;

  const task = (async () => {
    try {
      const target = getCacheFile(uri, idHint);
      if (target.exists && target.size > 0) {
        return target.uri;
      }
      const temp = new File(
        new Directory(Paths.cache, CACHE_DIR_NAME),
        `${key}.${Date.now()}.part`,
      );
      if (temp.exists) {
        try {
          temp.delete();
        } catch {
          // ignore
        }
      }
      await File.downloadFileAsync(uri, temp, { idempotent: true });
      if (temp.exists && temp.size > 0) {
        await temp.move(target, { overwrite: true });
        schedulePruneCache();
        return target.uri;
      }
      return uri;
    } catch {
      return uri;
    } finally {
      inFlightDownloads.delete(key);
    }
  })();

  inFlightDownloads.set(key, task);
  return task;
}

function drainPrefetchQueue() {
  while (activePrefetches < MAX_CONCURRENT_PREFETCHES && prefetchQueue.length > 0) {
    const next = prefetchQueue.shift();
    if (!next) break;
    if (getCachedVoiceNoteUri(next.uri, next.key) || inFlightDownloads.has(next.key)) {
      continue;
    }
    activePrefetches += 1;
    void resolveCachedVoiceNoteUri(next.uri, next.key).finally(() => {
      activePrefetches = Math.max(0, activePrefetches - 1);
      drainPrefetchQueue();
    });
  }
}

export function prefetchVoiceNote(uri: string | null | undefined, idHint?: string): void {
  if (!uri || !isRemoteUri(uri)) return;
  const key = stableCacheKey(uri, idHint);
  if (getCachedVoiceNoteUri(uri, idHint) || inFlightDownloads.has(key)) return;
  if (prefetchQueue.some((item) => item.key === key)) return;
  prefetchQueue.push({ uri, key });
  drainPrefetchQueue();
}

/**
 * Immediately deletes a cached voice-note file from disk whether addressed by
 * its signed remote URL or its storage objectPath (e.g. on local or server-side delete).
 */
export function evictCachedVoiceNote(
  uriOrObjectPath: string | null | undefined,
  idHint?: string,
): void {
  const raw = uriOrObjectPath?.trim();
  if (!raw) return;

  try {
    if (isRemoteUri(raw)) {
      const key = stableCacheKey(raw, idHint);
      for (let i = prefetchQueue.length - 1; i >= 0; i -= 1) {
        if (prefetchQueue[i]?.key === key) prefetchQueue.splice(i, 1);
      }
      const file = getCacheFile(raw, idHint);
      if (file.exists) file.delete();
      return;
    }

    // Match by sanitized path tail when only storage objectPath is available.
    const cleanTail = raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-24);
    if (!cleanTail) return;
    const expectedSuffix = cleanTail.endsWith('.m4a') ? cleanTail : `${cleanTail}.m4a`;
    const dir = new Directory(Paths.cache, CACHE_DIR_NAME);
    if (!dir.exists) return;
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.endsWith(expectedSuffix)) {
        try {
          entry.delete();
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // Best-effort local eviction.
  }
}

/**
 * Deletes every cached voice note on disk (used on sign-out, account deletion,
 * or account switch so no private audio ever persists across sessions).
 */
export function clearAllVoiceNoteCache(): void {
  prefetchQueue.length = 0;
  try {
    const dir = new Directory(Paths.cache, CACHE_DIR_NAME);
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Best-effort cleanup.
  }
}
