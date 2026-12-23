import { Image } from 'expo-image';

/**
 * Derive a stable cache key for remote images backed by rotating signed URLs.
 * Stripping volatile query parameters (?token=...) ensures expo-image hits its
 * memory/disk cache instantaneously even when the server mints a fresh token.
 */
export function stableImageCacheKey(input: {
  id?: string | null;
  objectPath?: string | null;
  uri?: string | null;
  prefix?: string;
}): string | undefined {
  const prefix = input.prefix ? `${input.prefix}:` : '';

  if (input.objectPath && input.objectPath.trim()) {
    return `${prefix}path:${input.objectPath.trim()}`;
  }

  const uri = input.uri?.trim();
  if (uri) {
    if (uri.startsWith('http://') || uri.startsWith('https://')) {
      try {
        const parsed = new URL(uri);
        if (parsed.pathname && parsed.pathname !== '/') {
          return `${prefix}url:${parsed.host}${parsed.pathname}`;
        }
      } catch {
        // Fall through to id/raw URI.
      }
    } else if (uri.startsWith('file://')) {
      return `${prefix}file:${uri}`;
    }
  }

  if (input.id && input.id.trim()) {
    return `${prefix}id:${input.id.trim()}`;
  }

  return uri || undefined;
}

export function buildCachedImageSource(input: {
  id?: string | null;
  objectPath?: string | null;
  uri?: string | null;
  prefix?: string;
}): { uri: string; cacheKey?: string } | undefined {
  const uri = input.uri?.trim();
  if (!uri) return undefined;
  const cacheKey = stableImageCacheKey(input);
  return cacheKey ? { uri, cacheKey } : { uri };
}

export function prefetchCachedImages(
  items: { id?: string | null; objectPath?: string | null; uri?: string | null; prefix?: string }[],
): void {
  const urls: string[] = [];
  for (const item of items) {
    const uri = item.uri?.trim();
    if (uri && (uri.startsWith('http://') || uri.startsWith('https://'))) {
      urls.push(uri);
    }
  }
  if (urls.length === 0) return;
  void Image.prefetch(urls, 'memory-disk').catch(() => undefined);
}

/**
 * Purges expo-image's decoded RAM and disk caches when private media is
 * deleted or when switching/signing out of an account so deleted photos
 * cannot linger on disk or in memory.
 */
export async function purgeCachedImages(): Promise<void> {
  await Promise.all([
    Image.clearMemoryCache().catch(() => undefined),
    Image.clearDiskCache().catch(() => undefined),
  ]);
}
