import { NativeModule } from 'expo';

import type { ForefeltSpeechEvents, SpeechPermissionResult } from './ForefeltSpeech.types';

class ForefeltSpeechWebModule extends NativeModule<ForefeltSpeechEvents> {
  async requestPermissionsAsync(): Promise<SpeechPermissionResult> {
    return { speech: 'denied', microphone: false };
  }

  async requestMicrophonePermissionAsync(): Promise<boolean> {
    return false;
  }

  async startAsync(): Promise<void> {
    throw new Error('On-device speech recognition is available in the iOS app.');
  }

  async stopAsync(): Promise<void> {}

  async cancelAsync(): Promise<void> {}

  async startLiveAudioAsync(): Promise<void> {
    throw new Error('Realtime rehearsal audio is available in the iOS app.');
  }

  async setLiveMutedAsync(): Promise<void> {}

  async playLiveAudioAsync(): Promise<void> {}

  async stopLivePlaybackAsync(): Promise<void> {}

  async stopLiveAudioAsync(): Promise<void> {}
}

export default new ForefeltSpeechWebModule();
