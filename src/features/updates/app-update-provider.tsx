import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Linking, Platform, type AppStateStatus } from 'react-native';

import type { AppBuildInfo } from '../../../modules/forefelt-speech';
import { useActiveVoiceCall } from '@/features/rehearsal/active-voice-call-provider';
import { AppUpdateModal } from '@/features/updates/components/app-update-modal';
import type {
  AppUpdatePhase,
  AppUpdateServerConfig,
  ResolvedGitHubRelease,
  UpdateDownloadProgress,
} from '@/features/updates/model';
import {
  canInstallPackages,
  cleanupCachedUpdateApks,
  downloadApkWithProgress,
  evaluateUpdateRequirement,
  fetchAppUpdateConfig,
  getCachedApkFile,
  getInstalledBuildInfo,
  launchApkInstaller,
  resolveTargetGitHubRelease,
  verifyDownloadedApk,
} from '@/features/updates/update-service';

type ManualCheckOutcome = 'up_to_date' | 'update_available' | 'error';

type AppUpdateContextValue = {
  checking: boolean;
  installedBuild: AppBuildInfo | null;
  config: AppUpdateServerConfig | null;
  phase: AppUpdatePhase;
  isMandatory: boolean;
  checkForUpdatesManually: () => Promise<ManualCheckOutcome>;
};

const AppUpdateContext = createContext<AppUpdateContextValue | null>(null);

const INITIAL_PROGRESS: UpdateDownloadProgress = {
  bytesWritten: 0,
  totalBytes: null,
  fraction: 0,
  percent: 0,
  bytesPerSecond: null,
};

const RESUME_RECHECK_COOLDOWN_MS = 1_500;

function humanizeUpdateError(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message.trim();
    if (msg) return msg;
  }
  return 'Could not download the update right now. Check your connection and try again.';
}

function humanizeVerificationReason(reason?: string): string {
  switch (reason) {
    case 'missing_file':
      return 'The downloaded APK could not be found in cache. Tap Try again.';
    case 'checksum_mismatch':
      return 'The downloaded file did not match the release checksum. Please download it again.';
    case 'package_mismatch':
      return 'The downloaded APK does not match Forefelt. Installation was blocked for safety.';
    case 'signature_mismatch':
      return 'The downloaded APK signing certificate does not match this installation. Installation was blocked for safety.';
    case 'downgrade_blocked':
      return 'This release is older than the version already installed on your device.';
    case 'corrupt_apk':
      return 'The downloaded APK appears incomplete. Tap Try again to re-download.';
    default:
      return 'The downloaded package could not be verified. Tap Try again.';
  }
}

export function AppUpdateProvider({
  appReady,
  children,
}: {
  appReady: boolean;
  children: ReactNode;
}) {
  const { active: isCallActive } = useActiveVoiceCall();

  const [installedBuild, setInstalledBuild] = useState<AppBuildInfo | null>(null);
  const [config, setConfig] = useState<AppUpdateServerConfig | null>(null);
  const [resolvedRelease, setResolvedRelease] = useState<ResolvedGitHubRelease | null>(null);
  const [phase, setPhase] = useState<AppUpdatePhase>('hidden');
  const [isMandatory, setIsMandatory] = useState(false);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<UpdateDownloadProgress>(INITIAL_PROGRESS);
  const [downloadedBytes, setDownloadedBytes] = useState<number | null>(null);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const phaseRef = useRef<AppUpdatePhase>('hidden');
  const configRef = useRef<AppUpdateServerConfig | null>(null);
  const isMandatoryRef = useRef(false);
  const isCallActiveRef = useRef(isCallActive);
  const downloadedUriRef = useRef<string | null>(null);
  const dismissedForSessionRef = useRef(false);
  const deferredForCallRef = useRef(false);
  const inFlightCheckPromiseRef = useRef<Promise<ManualCheckOutcome> | null>(null);
  const lastCheckAtRef = useRef(0);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const wentToBackgroundRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const initialLaunchDoneRef = useRef(false);

  const setPhaseSync = useCallback((next: AppUpdatePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const setConfigSync = useCallback((next: AppUpdateServerConfig | null) => {
    configRef.current = next;
    setConfig(next);
  }, []);

  const setMandatorySync = useCallback((next: boolean) => {
    isMandatoryRef.current = next;
    setIsMandatory(next);
  }, []);

  const setDownloadedUriSync = useCallback((next: string | null) => {
    downloadedUriRef.current = next;
  }, []);

  useEffect(() => {
    isCallActiveRef.current = isCallActive;
  }, [isCallActive]);

  const checkForUpdates = useCallback(
    async (trigger: 'launch' | 'resume' | 'manual'): Promise<ManualCheckOutcome> => {
      if (Platform.OS === 'web') return 'up_to_date';

      if (inFlightCheckPromiseRef.current) {
        const outcome = await inFlightCheckPromiseRef.current;
        if (trigger === 'manual' && outcome === 'update_available') {
          dismissedForSessionRef.current = false;
          deferredForCallRef.current = false;
          if (phaseRef.current === 'hidden') {
            setErrorMessage(null);
            setStatusHint(null);
            setPhaseSync(downloadedUriRef.current ? 'ready' : 'available');
          }
        }
        return outcome;
      }

      const now = Date.now();
      if (trigger === 'resume' && now - lastCheckAtRef.current < RESUME_RECHECK_COOLDOWN_MS) {
        return 'up_to_date';
      }

      lastCheckAtRef.current = now;
      setChecking(true);

      const run = (async (): Promise<ManualCheckOutcome> => {
        try {
          const [buildInfo, serverConfig] = await Promise.all([
            getInstalledBuildInfo(),
            fetchAppUpdateConfig(),
          ]);
          setInstalledBuild(buildInfo);

          if (!serverConfig) {
            return trigger === 'manual' ? 'error' : 'up_to_date';
          }

          setConfigSync(serverConfig);
          const evaluation = evaluateUpdateRequirement(serverConfig, buildInfo);
          setMandatorySync(evaluation.isMandatory);

          if (!evaluation.updateAvailable) {
            cleanupCachedUpdateApks();
            if (phaseRef.current !== 'hidden') {
              setPhaseSync('hidden');
            }
            return 'up_to_date';
          }

          if (trigger === 'manual') {
            dismissedForSessionRef.current = false;
            deferredForCallRef.current = false;
          }

          const currentPhase = phaseRef.current;
          const alreadyInteracting =
            currentPhase === 'resolving'
            || currentPhase === 'downloading'
            || currentPhase === 'verifying'
            || currentPhase === 'ready'
            || currentPhase === 'permission_required';

          if (alreadyInteracting) {
            return 'update_available';
          }

          if (!evaluation.isMandatory && isCallActiveRef.current && trigger !== 'manual') {
            deferredForCallRef.current = true;
            return 'update_available';
          }

          if (evaluation.isMandatory || !dismissedForSessionRef.current) {
            setErrorMessage(null);
            setStatusHint(null);
            if (downloadedUriRef.current) {
              setPhaseSync('ready');
            } else {
              setPhaseSync('available');
            }
          }

          return 'update_available';
        } catch {
          return 'error';
        } finally {
          inFlightCheckPromiseRef.current = null;
          setChecking(false);
        }
      })();

      inFlightCheckPromiseRef.current = run;
      return run;
    },
    [setConfigSync, setMandatorySync, setPhaseSync],
  );

  // Cold-launch check once the app shell is ready and the splash overlay settles.
  useEffect(() => {
    if (!appReady || initialLaunchDoneRef.current || Platform.OS === 'web') return;
    initialLaunchDoneRef.current = true;

    const timer = setTimeout(() => {
      void checkForUpdates('launch');
    }, 450);

    return () => clearTimeout(timer);
  }, [appReady, checkForUpdates]);

  // If a soft update prompt was deferred during an active AI voice call, show it once the call ends.
  useEffect(() => {
    if (isCallActive || !deferredForCallRef.current) return;
    deferredForCallRef.current = false;

    if (
      configRef.current
      && phaseRef.current === 'hidden'
      && (isMandatoryRef.current || !dismissedForSessionRef.current)
    ) {
      setPhaseSync(downloadedUriRef.current ? 'ready' : 'available');
    }
  }, [isCallActive, setPhaseSync]);

  // Re-ask after returning from background, and auto-refresh unknown-sources permission after Settings.
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const subscription = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState === 'background') {
        wentToBackgroundRef.current = true;
        return;
      }

      if (nextState === 'active' && (wentToBackgroundRef.current || prevState === 'background')) {
        wentToBackgroundRef.current = false;

        if (phaseRef.current === 'permission_required') {
          void canInstallPackages().then((allowed) => {
            if (allowed && phaseRef.current === 'permission_required') {
              setStatusHint('Permission enabled. Tap Install update to finish.');
              setPhaseSync('ready');
            }
          });
          return;
        }

        const activeTransfer =
          phaseRef.current === 'resolving'
          || phaseRef.current === 'downloading'
          || phaseRef.current === 'verifying'
          || phaseRef.current === 'ready';

        if (activeTransfer) {
          return;
        }

        // User tapped Later earlier (or prompt is idle) and returned from background -> re-check & re-ask smoothly.
        dismissedForSessionRef.current = false;
        void checkForUpdates('resume');
      }
    });

    return () => {
      subscription.remove();
    };
  }, [checkForUpdates, setPhaseSync]);

  // Clean up any in-flight download controller on unmount.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const handleStartUpdate = useCallback(async () => {
    const activeConfig = configRef.current;
    if (!activeConfig) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setErrorMessage(null);
    setStatusHint(null);
    setProgress(INITIAL_PROGRESS);
    setPhaseSync('resolving');

    try {
      const release = await resolveTargetGitHubRelease(activeConfig, controller.signal);
      if (controller.signal.aborted) return;
      setResolvedRelease(release);

      if (Platform.OS === 'ios') {
        await Linking.openURL(release.downloadUrl);
        if (!isMandatoryRef.current) {
          dismissedForSessionRef.current = true;
          setPhaseSync('hidden');
        } else {
          setPhaseSync('available');
        }
        return;
      }

      const targetFile = getCachedApkFile(release.tagName, release.assetName);

      // Fast path: if this exact target release APK is already cached and passes verification, skip re-downloading.
      if (targetFile.exists && (targetFile.size ?? 0) > 0) {
        setPhaseSync('verifying');
        const cachedCheck = await verifyDownloadedApk(targetFile.uri, release.sha256);
        if (controller.signal.aborted) return;

        if (cachedCheck.valid) {
          setDownloadedUriSync(targetFile.uri);
          setDownloadedBytes(cachedCheck.byteSize);
          setStatusHint('Already downloaded on this device. Tap Install when ready.');
          setPhaseSync('ready');
          return;
        }

        try {
          targetFile.delete();
        } catch {
          // Ignore stale file delete failure.
        }
      }

      setPhaseSync('downloading');
      setProgress({
        bytesWritten: 0,
        totalBytes: release.byteSize,
        fraction: 0,
        percent: 0,
        bytesPerSecond: null,
      });

      const savedUri = await downloadApkWithProgress({
        url: release.downloadUrl,
        destinationFile: targetFile,
        expectedBytes: release.byteSize,
        signal: controller.signal,
        onProgress: (nextProgress) => {
          if (!controller.signal.aborted) {
            setProgress(nextProgress);
          }
        },
      });

      if (controller.signal.aborted) return;

      setPhaseSync('verifying');
      const verification = await verifyDownloadedApk(savedUri, release.sha256);
      if (controller.signal.aborted) return;

      if (!verification.valid) {
        try {
          if (targetFile.exists) targetFile.delete();
        } catch {
          // Ignore invalid file cleanup error.
        }
        setDownloadedUriSync(null);
        setDownloadedBytes(null);
        setErrorMessage(humanizeVerificationReason(verification.reason));
        setPhaseSync('error');
        return;
      }

      setDownloadedUriSync(savedUri);
      setDownloadedBytes(verification.byteSize);
      setStatusHint(null);
      setPhaseSync('ready');
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      setErrorMessage(humanizeUpdateError(error));
      setPhaseSync('error');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }, [setDownloadedUriSync, setPhaseSync]);

  const handleInstall = useCallback(async () => {
    const uri = downloadedUriRef.current;
    if (!uri) {
      void handleStartUpdate();
      return;
    }

    setErrorMessage(null);
    try {
      const result = await launchApkInstaller(uri);
      if (result.status === 'permission_required') {
        setStatusHint(
          'Allow installs from Forefelt in Android Settings, then come back and tap Install.',
        );
        setPhaseSync('permission_required');
        return;
      }
      if (result.status === 'launched') {
        setStatusHint('Installer opened. Follow the Android prompt to finish updating.');
      }
    } catch (error) {
      setErrorMessage(humanizeUpdateError(error));
      setPhaseSync('error');
    }
  }, [handleStartUpdate, setPhaseSync]);

  const handleCancelDownload = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setProgress(INITIAL_PROGRESS);
    setErrorMessage(null);
    setStatusHint(null);
    setPhaseSync('available');
  }, [setPhaseSync]);

  const handleLater = useCallback(() => {
    if (isMandatoryRef.current) return;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    dismissedForSessionRef.current = true;
    setErrorMessage(null);
    setPhaseSync('hidden');
  }, [setPhaseSync]);

  const handleOpenGitHubFallback = useCallback(() => {
    const activeConfig = configRef.current;
    const url =
      resolvedRelease?.releaseUrl
      ?? (activeConfig
        ? activeConfig.githubReleaseTag === 'latest'
          ? `https://github.com/${activeConfig.githubOwner}/${activeConfig.githubRepo}/releases`
          : `https://github.com/${activeConfig.githubOwner}/${activeConfig.githubRepo}/releases/tag/${encodeURIComponent(activeConfig.githubReleaseTag)}`
        : 'https://github.com/OmarVidar/Forefelt/releases');
    void Linking.openURL(url);
  }, [resolvedRelease]);

  const checkForUpdatesManually = useCallback(
    () => checkForUpdates('manual'),
    [checkForUpdates],
  );

  const contextValue = useMemo<AppUpdateContextValue>(
    () => ({
      checking,
      installedBuild,
      config,
      phase,
      isMandatory,
      checkForUpdatesManually,
    }),
    [checking, config, installedBuild, isMandatory, phase, checkForUpdatesManually],
  );

  return (
    <AppUpdateContext.Provider value={contextValue}>
      {children}
      <AppUpdateModal
        config={config}
        downloadedBytes={downloadedBytes}
        errorMessage={errorMessage}
        isMandatory={isMandatory}
        onCancelDownload={handleCancelDownload}
        onInstall={() => {
          void handleInstall();
        }}
        onLater={handleLater}
        onOpenGitHub={handleOpenGitHubFallback}
        onStartUpdate={() => {
          void handleStartUpdate();
        }}
        phase={phase}
        progress={progress}
        resolvedRelease={resolvedRelease}
        statusHint={statusHint}
      />
    </AppUpdateContext.Provider>
  );
}

export function useAppUpdate() {
  const ctx = useContext(AppUpdateContext);
  if (!ctx) {
    throw new Error('useAppUpdate must be used within AppUpdateProvider.');
  }
  return ctx;
}
