import { NativeModule } from 'expo';

import type {
  ForefeltSpeechEvents,
  LiveAudioStartOptions,
  SpeechPermissionResult,
} from './ForefeltSpeech.types';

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

  async startLiveAudioAsync(_options?: LiveAudioStartOptions): Promise<void> {
    throw new Error('Realtime rehearsal audio is available in the mobile app.');
  }

  async setLiveMutedAsync(): Promise<void> {}

  async setLiveSpeakerAsync(enabled: boolean): Promise<boolean> {
    return enabled;
  }

  async setLiveCellphoneEffectAsync(): Promise<void> {}

  async playLiveAudioAsync(): Promise<void> {}

  async flushLivePlaybackAsync(): Promise<void> {}

  async stopLivePlaybackAsync(): Promise<void> {}

  async stopLiveAudioAsync(): Promise<void> {}
}

export default new ForefeltSpeechWebModule();
