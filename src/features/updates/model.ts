export type UpdatePlatform = 'android' | 'ios';

export type AppUpdateServerConfig = {
  platform: UpdatePlatform;
  enabled: boolean;
  forceUpdate: boolean;
  latestVersion: string;
  latestBuildCode: number;
  minSupportedBuildCode: number;
  title: string;
  message: string;
  releaseNotes: string;
  githubOwner: string;
  githubRepo: string;
  githubReleaseTag: string;
  assetNamePattern: string;
  directDownloadUrl: string | null;
  expectedSha256: string | null;
  storeUrl: string | null;
  updatedAt: string;
};

export type ResolvedGitHubRelease = {
  tagName: string;
  releaseName: string;
  releaseUrl: string;
  releaseNotes: string;
  assetName: string;
  downloadUrl: string;
  byteSize: number | null;
  sha256: string | null;
};

export type UpdateDownloadProgress = {
  bytesWritten: number;
  totalBytes: number | null;
  fraction: number;
  percent: number;
  bytesPerSecond: number | null;
};

export type AppUpdatePhase =
  | 'hidden'
  | 'available'
  | 'resolving'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'permission_required'
  | 'error';
