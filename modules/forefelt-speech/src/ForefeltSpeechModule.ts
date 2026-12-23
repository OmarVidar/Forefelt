import { NativeModule, requireNativeModule } from 'expo';

import type {
  ApkInstallResult,
  ApkVerificationResult,
  AppBuildInfo,
  ForefeltSpeechEvents,
  LiveAudioStartOptions,
  LiveCallNotificationUpdate,
  SpeechPermissionResult,
  VoiceNoteRecordingResult,
} from './ForefeltSpeech.types';

declare class ForefeltSpeechNativeModule extends NativeModule<ForefeltSpeechEvents> {
  requestPermissionsAsync(): Promise<SpeechPermissionResult>;
  requestMicrophonePermissionAsync(): Promise<boolean>;
  startAsync(localeIdentifier?: string): Promise<void>;
  stopAsync(): Promise<void>;
  cancelAsync(): Promise<void>;
  startLiveAudioAsync(options?: LiveAudioStartOptions): Promise<void>;
  setLiveMutedAsync(muted: boolean): Promise<void>;
  setLiveSpeakerAsync(enabled: boolean): Promise<boolean>;
  setLiveCellphoneEffectAsync(enabled: boolean): Promise<void>;
  updateLiveCallNotificationAsync(update: LiveCallNotificationUpdate): Promise<void>;
  playLiveAudioAsync(data: string, sampleRate: number): Promise<void>;
  flushLivePlaybackAsync(): Promise<void>;
  stopLivePlaybackAsync(): Promise<void>;
  stopLiveAudioAsync(): Promise<void>;
  startVoiceNoteRecordingAsync(): Promise<void>;
  stopVoiceNoteRecordingAsync(): Promise<VoiceNoteRecordingResult>;
  cancelVoiceNoteRecordingAsync(): Promise<void>;
  playVoiceNoteAsync(id: string, uri: string): Promise<void>;
  pauseVoiceNoteAsync(): Promise<void>;
  seekVoiceNoteAsync(positionMs: number): Promise<void>;
  stopVoiceNotePlaybackAsync(): Promise<void>;
  getAppBuildInfoAsync(): Promise<AppBuildInfo>;
  canInstallPackagesAsync(): Promise<boolean>;
  verifyDownloadedApkAsync(
    fileUri: string,
    expectedSha256?: string | null,
  ): Promise<ApkVerificationResult>;
  installApkAsync(fileUri: string): Promise<ApkInstallResult>;
}

export default requireNativeModule<ForefeltSpeechNativeModule>('ForefeltSpeech');
