import { NativeModule, requireNativeModule } from 'expo';

import type { ForefeltSpeechEvents, SpeechPermissionResult } from './ForefeltSpeech.types';

declare class ForefeltSpeechNativeModule extends NativeModule<ForefeltSpeechEvents> {
  requestPermissionsAsync(): Promise<SpeechPermissionResult>;
  startAsync(localeIdentifier?: string): Promise<void>;
  stopAsync(): Promise<void>;
  cancelAsync(): Promise<void>;
}

export default requireNativeModule<ForefeltSpeechNativeModule>('ForefeltSpeech');
