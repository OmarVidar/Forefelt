import type { HumanBehaviorState } from '@/features/visual-rehearsal/types';
import type { SimliSessionResponse } from '@/services/forefelt-api';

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
  start(provisioning: SimliSessionResponse): Promise<void>;
  pushAudio(pcm16Mono16Khz: Uint8Array): void;
  clearAudio(): void;
  setBehaviorState(state: HumanBehaviorState): void;
  stop(): Promise<void>;
  dispose(): void;
}
