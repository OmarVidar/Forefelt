import ForefeltSpeech from '@/../modules/forefelt-speech';
import type { VisualHumanRenderer } from '@/features/visual-rehearsal/renderer/visual-human-renderer';

type ActorAudioChunk = { base64: string; sampleRate: number };

export class BeyondPresenceAudioBridge {
  private pendingPlayback: ActorAudioChunk[] = [];
  private playbackQueue: Promise<void> = Promise.resolve();
  private playbackGeneration = 0;
  private synchronizedPlaybackStarted = false;

  constructor(
    private readonly renderer: VisualHumanRenderer,
    private readonly onPlaybackError: () => void,
  ) {}

  push(base64: string, sampleRate: number) {
    if (!base64 || !Number.isFinite(sampleRate) || sampleRate <= 0) return;
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    // Gemini already emits signed little-endian PCM16 mono. Beyond's LiveKit
    // byte-stream protocol accepts the source rate as stream metadata, so no
    // lossy resampling or intermediate file encoding is needed.
    this.renderer.pushAudio(bytes, sampleRate);

    const chunk = { base64, sampleRate };
    if (this.synchronizedPlaybackStarted) this.enqueuePlayback(chunk);
    else this.pendingPlayback.push(chunk);
  }

  complete() {
    this.renderer.completeAudio();
  }

  clear() {
    this.playbackGeneration += 1;
    this.pendingPlayback = [];
    this.synchronizedPlaybackStarted = false;
    void ForefeltSpeech.stopLivePlaybackAsync().catch(() => undefined);
    this.renderer.clearAudio();
  }

  startSynchronizedPlayback() {
    if (this.synchronizedPlaybackStarted) return;
    this.synchronizedPlaybackStarted = true;
    const pending = this.pendingPlayback;
    this.pendingPlayback = [];
    for (const chunk of pending) this.enqueuePlayback(chunk);
  }

  finishTurn() {
    this.pendingPlayback = [];
    this.synchronizedPlaybackStarted = false;
  }

  private enqueuePlayback(chunk: ActorAudioChunk) {
    const generation = this.playbackGeneration;
    this.playbackQueue = this.playbackQueue
      .then(() => {
        if (generation !== this.playbackGeneration) return;
        return ForefeltSpeech.playLiveAudioAsync(chunk.base64, chunk.sampleRate);
      })
      .catch((error) => {
        if (__DEV__) {
          console.error('[Beyond] synchronized_native_playback_failed', {
            errorType: error instanceof Error ? error.name : 'unknown',
          });
        }
        this.onPlaybackError();
      });
  }
}
