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
  backgroundCall?: boolean;
  callTitle?: string;
  callSubtitle?: string;
};

export type LiveCallNotificationUpdate = {
  title?: string;
  subtitle?: string;
  muted?: boolean;
  speakerOn?: boolean;
};

export type LiveCallControlEvent = {
  action: 'toggle_mute' | 'toggle_speaker' | 'end';
  muted?: boolean;
  speakerOn?: boolean;
  route?: LiveAudioRoute;
};

export type VoiceNoteRecordingResult = {
  uri: string;
  mimeType: string;
  byteSize: number;
  durationMs: number;
};

export type VoiceNoteMeterEvent = {
  level: number;
  durationMs: number;
};

export type VoiceNotePlaybackEvent = {
  id: string;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  finished?: boolean;
};

export type SpeechPermissionResult = {
  speech: 'granted' | 'denied' | 'restricted' | 'undetermined';
  microphone: boolean;
};

export type AppBuildInfo = {
  versionName: string;
  buildCode: number;
  packageName: string;
};

export type ApkVerificationResult = {
  valid: boolean;
  reason?: string;
  sha256?: string;
  byteSize: number;
  archiveVersionName?: string;
  archiveBuildCode?: number;
};

export type ApkInstallResult = {
  status: 'launched' | 'permission_required' | 'unsupported';
};

export type ForefeltSpeechEvents = {
  onTranscription: (event: { transcript: string; isFinal: boolean }) => void;
  onSpeechState: (event: { state: SpeechState }) => void;
  onSpeechError: (event: { message: string }) => void;
  onLiveAudioChunk: (event: { data: string }) => void;
  onLiveAudioState: (event: { state: LiveAudioStateValue }) => void;
  onLiveAudioRouteChange: (event: { speakerOn: boolean; route: LiveAudioRoute }) => void;
  onLiveCallControl: (event: LiveCallControlEvent) => void;
  onVoiceNoteMeter: (event: VoiceNoteMeterEvent) => void;
  onVoiceNotePlayback: (event: VoiceNotePlaybackEvent) => void;
};
