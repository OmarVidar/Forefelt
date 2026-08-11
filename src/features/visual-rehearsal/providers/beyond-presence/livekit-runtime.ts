import { registerGlobals } from '@livekit/react-native';

let registered = false;

export function registerForefeltLiveKitRuntime() {
  if (registered) return;
  // ForefeltSpeech owns iOS duplex capture/playback. The Beyond audio track is
  // used as a synchronization clock, not as a second AVAudioSession owner.
  registerGlobals({ autoConfigureAudioSession: false });
  registered = true;
}

registerForefeltLiveKitRuntime();
