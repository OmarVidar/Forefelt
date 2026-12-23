export type SpeechState = 'idle' | 'listening' | 'processing';

export type LiveAudioRoute = 'earpiece' | 'speaker' | 'bluetooth' | 'headphones';

export type LiveAudioStateValue =
  | 'listening'
  | 'muted'
  | 'speaking'
  | 'playback_idle'
  | 'stopped';

export type LiveAudioStartOptions = {
  initialRoute?: 'earpiece' | 'speaker';
  cellphoneEffect?: boolean;
  proximitySensor?: boolean;
};

export type SpeechPermissionResult = {
  speech: 'granted' | 'denied' | 'restricted' | 'undetermined';
  microphone: boolean;
};

export type ForefeltSpeechEvents = {
  onTranscription: (event: { transcript: string; isFinal: boolean }) => void;
  onSpeechState: (event: { state: SpeechState }) => void;
  onSpeechError: (event: { message: string }) => void;
  onLiveAudioChunk: (event: { data: string }) => void;
  onLiveAudioState: (event: { state: LiveAudioStateValue }) => void;
  onLiveAudioRouteChange: (event: { speakerOn: boolean; route: LiveAudioRoute }) => void;
};
