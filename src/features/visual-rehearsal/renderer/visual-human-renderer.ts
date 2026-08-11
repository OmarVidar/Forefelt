import type { HumanBehaviorState } from '@/features/visual-rehearsal/types';

export type VisualHumanSessionProvisioning = {
  provider: 'beyond_presence';
  livekitUrl: string;
  participantToken: string;
  avatarParticipantIdentity: string;
};

export type VisualHumanRendererState =
  | 'idle'
  | 'connecting'
  | 'ready'
  | 'failed'
  | 'stopped';

export type VisualHumanRendererCallbacks = {
  onRemoteStream: (streamURL: string) => void;
  onState: (state: VisualHumanRendererState) => void;
  onError: (message: string) => void;
};

export interface VisualHumanRenderer {
  start(
    provisioning: VisualHumanSessionProvisioning,
    activate: () => Promise<void>,
  ): Promise<void>;
  pushAudio(pcm16Mono: Uint8Array, sampleRate: number): void;
  completeAudio(): void;
  clearAudio(): void;
  setBehaviorState(state: HumanBehaviorState): void;
  stop(): Promise<void>;
  dispose(): void;
}
