import Constants from 'expo-constants';
import { Directory, DownloadTask, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import ForefeltSpeech, {
  type ApkInstallResult,
  type ApkVerificationResult,
  type AppBuildInfo,
} from '../../../modules/forefelt-speech';
import { supabase } from '@/features/auth/supabase';
import { forefeltApi } from '@/services/forefelt-api';
import type {
  AppUpdateServerConfig,
  ResolvedGitHubRelease,
  UpdateDownloadProgress,
  UpdatePlatform,
} from '@/features/updates/model';

const CONFIG_TIMEOUT_MS = 8_000;
const GITHUB_API_TIMEOUT_MS = 12_000;
const UPDATES_CACHE_DIR = 'forefelt-updates';
const GITHUB_SLUG_RE = /^[A-Za-z0-9_.-]+$/;

type GitHubAssetPayload = {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  digest?: unknown;
};

type GitHubReleasePayload = {
  tag_name?: unknown;
  name?: unknown;
  html_url?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
};

function currentUpdatePlatform(): UpdatePlatform | null {
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'ios') return 'ios';
  return null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function asNullableUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^https:\/\//i.test(trimmed)) return null;
  return trimmed;
}

function asPositiveInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 1) return parsed;
  }
  return fallback;
}

function normalizeSha256(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toLowerCase().replace(/^sha256:/, '');
  if (!/^[a-f0-9]{64}$/.test(cleaned)) return null;
  return cleaned;
}

function parseServerConfig(raw: unknown): AppUpdateServerConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const platform = row.platform === 'ios' ? 'ios' : row.platform === 'android' ? 'android' : null;
  if (!platform) return null;

  const githubOwner = asString(row.githubOwner, 'OmarVidar');
  const githubRepo = asString(row.githubRepo, 'Forefelt');
  if (!GITHUB_SLUG_RE.test(githubOwner) || !GITHUB_SLUG_RE.test(githubRepo)) {
    return null;
  }

  const latestBuildCode = asPositiveInt(row.latestBuildCode, 1);
  const minSupportedBuildCode = Math.min(
    latestBuildCode,
    asPositiveInt(row.minSupportedBuildCode, 1),
  );

  return {
    platform,
    enabled: row.enabled === true,
    forceUpdate: row.forceUpdate === true,
    latestVersion: asString(row.latestVersion, '0.1.0') || '0.1.0',
    latestBuildCode,
    minSupportedBuildCode,
    title: asString(row.title, 'A new Forefelt is ready') || 'A new Forefelt is ready',
    message:
      asString(
        row.message,
        'Download the latest release directly in Forefelt, then tap Install when ready.',
      ) || 'Download the latest release directly in Forefelt, then tap Install when ready.',
    releaseNotes: asString(row.releaseNotes, ''),
    githubOwner,
    githubRepo,
    githubReleaseTag: asString(row.githubReleaseTag, 'latest') || 'latest',
    assetNamePattern: asString(row.assetNamePattern, '.apk'),
    directDownloadUrl: asNullableUrl(row.directDownloadUrl),
    expectedSha256: normalizeSha256(row.expectedSha256),
    storeUrl: asNullableUrl(row.storeUrl),
    updatedAt: asString(row.updatedAt, ''),
  };
}

function parseVersionTokens(version: string): {
  core: [number, number, number];
  prereleaseRank: number;
  prereleaseNumber: number;
} {
  const cleaned = version.trim().replace(/^v/i, '');
  const [corePart = '0.0.0', ...rest] = cleaned.split('-');
  const nums = corePart.split('.').map((part) => {
    const parsed = Number.parseInt(part.replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  const core: [number, number, number] = [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];

  const pre = rest.join('-').toLowerCase();
  if (!pre) {
    return { core, prereleaseRank: 100, prereleaseNumber: 0 };
  }

  const numMatch = pre.match(/(\d+)/);
  const prereleaseNumber = numMatch?.[1] ? Number.parseInt(numMatch[1], 10) : 0;
  let prereleaseRank = 20;
  if (pre.includes('rc')) prereleaseRank = 40;
  else if (pre.includes('beta') || /^b\d/.test(pre)) prereleaseRank = 30;
  else if (pre.includes('alpha') || /^a\d/.test(pre)) prereleaseRank = 10;

  return { core, prereleaseRank, prereleaseNumber };
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersionTokens(a);
  const right = parseVersionTokens(b);

  for (let i = 0; i < 3; i += 1) {
    const l = left.core[i] ?? 0;
    const r = right.core[i] ?? 0;
    if (l !== r) {
      return l > r ? 1 : -1;
    }
  }
  if (left.prereleaseRank !== right.prereleaseRank) {
    return left.prereleaseRank > right.prereleaseRank ? 1 : -1;
  }
  if (left.prereleaseNumber !== right.prereleaseNumber) {
    return left.prereleaseNumber > right.prereleaseNumber ? 1 : -1;
  }
  return 0;
}

export function evaluateUpdateRequirement(
  config: AppUpdateServerConfig | null,
  buildInfo: AppBuildInfo,
): { updateAvailable: boolean; isMandatory: boolean } {
  if (!config || !config.enabled) {
    return { updateAvailable: false, isMandatory: false };
  }

  const buildCodeOutdated = buildInfo.buildCode < config.latestBuildCode;
  const versionOutdated =
    buildInfo.buildCode === config.latestBuildCode
    && compareVersions(config.latestVersion, buildInfo.versionName) > 0;

  const updateAvailable = buildCodeOutdated || versionOutdated;
  if (!updateAvailable) {
    return { updateAvailable: false, isMandatory: false };
  }

  const isMandatory =
    config.forceUpdate || buildInfo.buildCode < config.minSupportedBuildCode;

  return { updateAvailable, isMandatory };
}

export async function getInstalledBuildInfo(): Promise<AppBuildInfo> {
  try {
    const info = await ForefeltSpeech.getAppBuildInfoAsync();
    if (info && typeof info.buildCode === 'number' && info.buildCode >= 1) {
      return info;
    }
  } catch {
    // Fall back to Expo Constants if the native module is unavailable (e.g. Expo Go).
  }

  const versionName = Constants.expoConfig?.version ?? '0.1.0';
  const rawBuild =
    Platform.OS === 'ios'
      ? Constants.platform?.ios?.buildNumber
      : Constants.platform?.android?.versionCode;
  const buildCode = asPositiveInt(rawBuild, 1);

  return {
    versionName,
    buildCode,
    packageName: 'com.forefelt',
  };
}

export async function fetchAppUpdateConfig(): Promise<AppUpdateServerConfig | null> {
  const platform = currentUpdatePlatform();
  if (!platform) return null;

  if (supabase) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const rpcPromise = supabase.rpc('forefelt_get_app_update_config', {
        p_platform: platform,
      });
      const result = await Promise.race([
        rpcPromise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Update check timed out.')), CONFIG_TIMEOUT_MS);
        }),
      ]);
      if (!result.error) {
        return parseServerConfig(result.data);
      }
    } catch {
      // Fall through to Worker endpoint if available.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  try {
    const response = await forefeltApi.appUpdateConfig(platform);
    return parseServerConfig(response.config);
  } catch {
    return null;
  }
}

function selectMatchingAsset(
  assets: GitHubAssetPayload[],
  pattern: string,
): GitHubAssetPayload | null {
  const valid = assets.filter(
    (asset) =>
      typeof asset.name === 'string'
      && typeof asset.browser_download_url === 'string'
      && /^https:\/\//i.test(asset.browser_download_url),
  );
  if (valid.length === 0) return null;

  const needle = pattern.trim().toLowerCase();
  if (needle) {
    const exact = valid.find((asset) => String(asset.name).toLowerCase() === needle);
    if (exact) return exact;

    const suffix = valid.find((asset) => String(asset.name).toLowerCase().endsWith(needle));
    if (suffix) return suffix;

    const contains = valid.find((asset) => String(asset.name).toLowerCase().includes(needle));
    if (contains) return contains;
  }

  return valid.find((asset) => String(asset.name).toLowerCase().endsWith('.apk')) ?? null;
}

function summarizeReleaseBody(body: unknown): string {
  if (typeof body !== 'string') return '';
  const lines = body
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0
        && !line.startsWith('#')
        && !line.toLowerCase().startsWith('sha256:'),
    )
    .map((line) => line.replace(/^[*•-]\s+/, '• '));
  return lines.slice(0, 5).join('\n');
}

async function fetchJsonWithTimeout(
  url: string,
  signal?: AbortSignal,
): Promise<{ status: number; ok: boolean; data: unknown }> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), GITHUB_API_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: controller.signal,
    });
    const data: unknown = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, data };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function buildFallbackRelease(config: AppUpdateServerConfig): ResolvedGitHubRelease | null {
  const releaseUrl =
    config.githubReleaseTag === 'latest'
      ? `https://github.com/${config.githubOwner}/${config.githubRepo}/releases`
      : `https://github.com/${config.githubOwner}/${config.githubRepo}/releases/tag/${encodeURIComponent(config.githubReleaseTag)}`;

  if (config.directDownloadUrl) {
    const guessedName =
      config.directDownloadUrl.split('/').pop()?.split('?')[0]
      || `Forefelt-${config.latestVersion}.apk`;
    return {
      tagName: config.githubReleaseTag,
      releaseName: `Forefelt ${config.latestVersion}`,
      releaseUrl,
      releaseNotes: config.releaseNotes,
      assetName: guessedName.endsWith('.apk') ? guessedName : `Forefelt-${config.latestVersion}.apk`,
      downloadUrl: config.directDownloadUrl,
      byteSize: null,
      sha256: config.expectedSha256,
    };
  }

  const pattern = config.assetNamePattern.trim();
  const hasConcreteFilename =
    pattern.toLowerCase().endsWith('.apk')
    && pattern.length > 4
    && !pattern.includes('/')
    && config.githubReleaseTag !== 'latest';

  if (hasConcreteFilename) {
    return {
      tagName: config.githubReleaseTag,
      releaseName: `Forefelt ${config.latestVersion}`,
      releaseUrl,
      releaseNotes: config.releaseNotes,
      assetName: pattern,
      downloadUrl: `https://github.com/${config.githubOwner}/${config.githubRepo}/releases/download/${encodeURIComponent(config.githubReleaseTag)}/${encodeURIComponent(pattern)}`,
      byteSize: null,
      sha256: config.expectedSha256,
    };
  }

  return null;
}

export async function resolveTargetGitHubRelease(
  config: AppUpdateServerConfig,
  signal?: AbortSignal,
): Promise<ResolvedGitHubRelease> {
  if (config.platform === 'ios') {
    const fallbackUrl =
      config.storeUrl
      ?? (config.githubReleaseTag === 'latest'
        ? `https://github.com/${config.githubOwner}/${config.githubRepo}/releases`
        : `https://github.com/${config.githubOwner}/${config.githubRepo}/releases/tag/${encodeURIComponent(config.githubReleaseTag)}`);
    return {
      tagName: config.githubReleaseTag,
      releaseName: `Forefelt ${config.latestVersion}`,
      releaseUrl: fallbackUrl,
      releaseNotes: config.releaseNotes,
      assetName: '',
      downloadUrl: fallbackUrl,
      byteSize: null,
      sha256: null,
    };
  }

  const apiBase = `https://api.github.com/repos/${encodeURIComponent(config.githubOwner)}/${encodeURIComponent(config.githubRepo)}`;
  const tag = config.githubReleaseTag.trim();
  const isLatest = !tag || tag.toLowerCase() === 'latest';

  let releasePayload: GitHubReleasePayload | null = null;
  let lastErrorMessage = 'Could not reach GitHub Releases.';

  try {
    if (isLatest) {
      const latestRes = await fetchJsonWithTimeout(`${apiBase}/releases/latest`, signal);
      if (latestRes.ok && latestRes.data && typeof latestRes.data === 'object') {
        releasePayload = latestRes.data as GitHubReleasePayload;
      } else if (latestRes.status === 404) {
        // GitHub's /releases/latest excludes pre-releases; fall back to the newest release list.
        const listRes = await fetchJsonWithTimeout(`${apiBase}/releases?per_page=10`, signal);
        if (listRes.ok && Array.isArray(listRes.data)) {
          const candidates = (listRes.data as GitHubReleasePayload[]).filter(
            (item) => item && item.draft !== true,
          );
          releasePayload =
            candidates.find(
              (item) =>
                Array.isArray(item.assets)
                && selectMatchingAsset(item.assets as GitHubAssetPayload[], config.assetNamePattern) !== null,
            )
            ?? candidates[0]
            ?? null;
        }
      } else if (latestRes.status === 403 || latestRes.status === 429) {
        lastErrorMessage = 'GitHub rate limit reached. Try again in a moment.';
      }
    } else {
      const tagRes = await fetchJsonWithTimeout(
        `${apiBase}/releases/tags/${encodeURIComponent(tag)}`,
        signal,
      );
      if (tagRes.ok && tagRes.data && typeof tagRes.data === 'object') {
        releasePayload = tagRes.data as GitHubReleasePayload;
      } else if (tagRes.status === 404) {
        lastErrorMessage = `Release ${tag} was not found on GitHub.`;
      } else if (tagRes.status === 403 || tagRes.status === 429) {
        lastErrorMessage = 'GitHub rate limit reached. Try again in a moment.';
      }
    }
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    const fallback = buildFallbackRelease(config);
    if (fallback) return fallback;
    throw new Error(lastErrorMessage);
  }

  if (!releasePayload) {
    const fallback = buildFallbackRelease(config);
    if (fallback) return fallback;
    throw new Error(lastErrorMessage);
  }

  const assets = Array.isArray(releasePayload.assets)
    ? (releasePayload.assets as GitHubAssetPayload[])
    : [];
  const matched = selectMatchingAsset(assets, config.assetNamePattern);

  if (!matched && !config.directDownloadUrl) {
    throw new Error('No Android APK package is attached to this release yet.');
  }

  const resolvedTag = asString(releasePayload.tag_name, config.githubReleaseTag) || config.githubReleaseTag;
  const releaseUrl =
    asNullableUrl(releasePayload.html_url)
    ?? `https://github.com/${config.githubOwner}/${config.githubRepo}/releases/tag/${encodeURIComponent(resolvedTag)}`;
  const assetName = matched
    ? asString(matched.name, `Forefelt-${resolvedTag}.apk`)
    : `Forefelt-${resolvedTag}.apk`;
  const downloadUrl =
    config.directDownloadUrl
    ?? (matched ? String(matched.browser_download_url) : '');

  if (!downloadUrl) {
    throw new Error('Could not resolve an APK download link for this release.');
  }

  const byteSize =
    matched && typeof matched.size === 'number' && matched.size > 0 ? matched.size : null;
  const sha256 =
    config.expectedSha256 ?? (matched ? normalizeSha256(matched.digest) : null);

  return {
    tagName: resolvedTag,
    releaseName: asString(releasePayload.name, `Forefelt ${config.latestVersion}`),
    releaseUrl,
    releaseNotes: config.releaseNotes || summarizeReleaseBody(releasePayload.body),
    assetName,
    downloadUrl,
    byteSize,
    sha256,
  };
}

function updatesCacheDirectory(): Directory {
  return new Directory(Paths.cache, UPDATES_CACHE_DIR);
}

function sanitizeFileSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, '_').replace(/_{2,}/g, '_');
}

export function getCachedApkFile(tagName: string, assetName: string): File {
  const safeTag = sanitizeFileSegment(tagName || 'release');
  const safeAsset = sanitizeFileSegment(assetName || 'forefelt-update.apk');
  const fileName = safeAsset.toLowerCase().endsWith('.apk')
    ? `${safeTag}__${safeAsset}`
    : `${safeTag}__${safeAsset}.apk`;
  return new File(updatesCacheDirectory(), fileName);
}

export function cleanupCachedUpdateApks(keepFileName?: string): void {
  try {
    const dir = updatesCacheDirectory();
    if (!dir.exists) return;
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name !== keepFileName) {
        try {
          entry.delete();
        } catch {
          // Ignore locked or already-removed cache entries.
        }
      }
    }
  } catch {
    // Non-fatal cache housekeeping.
  }
}

export async function downloadApkWithProgress({
  url,
  destinationFile,
  expectedBytes,
  onProgress,
  signal,
}: {
  url: string;
  destinationFile: File;
  expectedBytes: number | null;
  onProgress: (progress: UpdateDownloadProgress) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const dir = updatesCacheDirectory();
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }

  const partFile = new File(dir, `${destinationFile.name}.${Date.now()}.part`);
  if (partFile.exists) {
    try {
      partFile.delete();
    } catch {
      // Ignore stale partial deletion error.
    }
  }

  const startedAt = Date.now();
  let lastSampleTime = startedAt;
  let lastSampleBytes = 0;
  let smoothedSpeed: number | null = null;

  const task = new DownloadTask(url, partFile, {
    headers: {
      Accept: 'application/octet-stream',
    },
    signal,
    onProgress: ({ bytesWritten, totalBytes }) => {
      const resolvedTotal =
        totalBytes > 0 ? totalBytes : expectedBytes && expectedBytes > 0 ? expectedBytes : null;
      const now = Date.now();
      const elapsedMs = now - lastSampleTime;

      if (elapsedMs >= 350 && bytesWritten > lastSampleBytes) {
        const instantSpeed = ((bytesWritten - lastSampleBytes) * 1000) / elapsedMs;
        smoothedSpeed =
          smoothedSpeed === null
            ? instantSpeed
            : smoothedSpeed * 0.65 + instantSpeed * 0.35;
        lastSampleTime = now;
        lastSampleBytes = bytesWritten;
      }

      const fraction =
        resolvedTotal && resolvedTotal > 0
          ? Math.max(0, Math.min(1, bytesWritten / resolvedTotal))
          : 0;
      const percent = Math.round(fraction * 100);

      onProgress({
        bytesWritten,
        totalBytes: resolvedTotal,
        fraction,
        percent,
        bytesPerSecond: smoothedSpeed,
      });
    },
  });

  let movedToDestination = false;

  try {
    const completed = await task.downloadAsync();
    if (!completed || !partFile.exists) {
      throw new Error('Download was interrupted before completing.');
    }

    if (destinationFile.exists) {
      try {
        destinationFile.delete();
      } catch {
        // Overwrite cleanly below.
      }
    }

    // Expo SDK 57 File.move() is async; await it before verifying or pruning cache.
    await partFile.move(destinationFile, { overwrite: true });
    movedToDestination = true;

    if (!destinationFile.exists || (destinationFile.size ?? 0) <= 0) {
      throw new Error('Downloaded update could not be saved on this device.');
    }
  } catch (error) {
    if (!movedToDestination && partFile.exists) {
      try {
        partFile.delete();
      } catch {
        // Ignore cleanup failure.
      }
    }
    throw error;
  } finally {
    try {
      task.release();
    } catch {
      // Native handle may already be released.
    }
  }

  cleanupCachedUpdateApks(destinationFile.name);
  return destinationFile.uri;
}

export async function canInstallPackages(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    return await ForefeltSpeech.canInstallPackagesAsync();
  } catch {
    return false;
  }
}

export async function verifyDownloadedApk(
  fileUri: string,
  expectedSha256?: string | null,
): Promise<ApkVerificationResult> {
  return ForefeltSpeech.verifyDownloadedApkAsync(fileUri, expectedSha256 ?? null);
}

export async function launchApkInstaller(fileUri: string): Promise<ApkInstallResult> {
  return ForefeltSpeech.installApkAsync(fileUri);
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function formatSpeed(bytesPerSecond: number | null): string | null {
  if (!bytesPerSecond || bytesPerSecond <= 0) return null;
  const mbps = bytesPerSecond / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  const kbps = bytesPerSecond / 1024;
  return `${Math.max(1, Math.round(kbps))} KB/s`;
}
