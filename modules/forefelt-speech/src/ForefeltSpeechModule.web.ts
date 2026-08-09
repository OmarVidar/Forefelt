import { NativeModule } from 'expo';

import type { ForefeltSpeechEvents, SpeechPermissionResult } from './ForefeltSpeech.types';

class ForefeltSpeechWebModule extends NativeModule<ForefeltSpeechEvents> {
  async requestPermissionsAsync(): Promise<SpeechPermissionResult> {
    return { speech: 'denied', microphone: false };
  }

  async startAsync(): Promise<void> {
    throw new Error('On-device speech recognition is available in the iOS app.');
  }

  async stopAsync(): Promise<void> {}

  async cancelAsync(): Promise<void> {}
}

export default new ForefeltSpeechWebModule();
