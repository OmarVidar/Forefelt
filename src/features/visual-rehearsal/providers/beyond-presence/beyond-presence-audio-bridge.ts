import type { VisualHumanRenderer } from '@/features/visual-rehearsal/renderer/visual-human-renderer';

export class BeyondPresenceAudioBridge {
  constructor(private readonly renderer: VisualHumanRenderer) {}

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
  }

  complete() {
    this.renderer.completeAudio();
  }

  clear() {
    this.renderer.clearAudio();
  }
}
