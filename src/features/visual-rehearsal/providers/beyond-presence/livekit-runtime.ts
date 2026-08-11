import { registerGlobals, setupIOSAudioManagement } from '@livekit/react-native';

let registered = false;

export function registerForefeltLiveKitRuntime() {
  if (registered) return;
  // Register media globals without the default playback-only policy. The
  // explicit policy below keeps LiveKit's synchronized remote audio compatible
  // with ForefeltSpeech's existing duplex Gemini microphone session.
  registerGlobals({ autoConfigureAudioSession: false });
  setupIOSAudioManagement(true, {
    recording: {
      audioCategory: 'playAndRecord',
      audioCategoryOptions: ['allowBluetooth', 'defaultToSpeaker'],
      audioMode: 'voiceChat',
    },
    playout: {
      audioCategory: 'playAndRecord',
      audioCategoryOptions: ['allowBluetooth', 'defaultToSpeaker'],
      audioMode: 'voiceChat',
    },
    deactivateOnStop: true,
  });
  registered = true;
}

registerForefeltLiveKitRuntime();
