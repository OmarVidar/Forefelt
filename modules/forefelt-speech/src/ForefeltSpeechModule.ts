import { NativeModule, requireNativeModule } from 'expo';

import type {
  ForefeltSpeechEvents,
  LiveAudioStartOptions,
  SpeechPermissionResult,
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
  playLiveAudioAsync(data: string, sampleRate: number): Promise<void>;
  flushLivePlaybackAsync(): Promise<void>;
  stopLivePlaybackAsync(): Promise<void>;
  stopLiveAudioAsync(): Promise<void>;
}

export default requireNativeModule<ForefeltSpeechNativeModule>('ForefeltSpeech');
