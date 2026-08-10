export type SpeechState = 'idle' | 'listening' | 'processing';

export type SpeechPermissionResult = {
  speech: 'granted' | 'denied' | 'restricted' | 'undetermined';
  microphone: boolean;
};

export type ForefeltSpeechEvents = {
  onTranscription: (event: { transcript: string; isFinal: boolean }) => void;
  onSpeechState: (event: { state: SpeechState }) => void;
  onSpeechError: (event: { message: string }) => void;
  onLiveAudioChunk: (event: { data: string }) => void;
  onLiveAudioState: (event: { state: 'listening' | 'muted' | 'stopped' }) => void;
};
