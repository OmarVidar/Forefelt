import { NativeModule, requireNativeModule } from 'expo';

import type { ForefeltSpeechEvents, SpeechPermissionResult } from './ForefeltSpeech.types';

declare class ForefeltSpeechNativeModule extends NativeModule<ForefeltSpeechEvents> {
  requestPermissionsAsync(): Promise<SpeechPermissionResult>;
  requestMicrophonePermissionAsync(): Promise<boolean>;
  startAsync(localeIdentifier?: string): Promise<void>;
  stopAsync(): Promise<void>;
  cancelAsync(): Promise<void>;
  startLiveAudioAsync(): Promise<void>;
  setLiveMutedAsync(muted: boolean): Promise<void>;
  playLiveAudioAsync(data: string, sampleRate: number): Promise<void>;
  stopLivePlaybackAsync(): Promise<void>;
  stopLiveAudioAsync(): Promise<void>;
}

export default requireNativeModule<ForefeltSpeechNativeModule>('ForefeltSpeech');
