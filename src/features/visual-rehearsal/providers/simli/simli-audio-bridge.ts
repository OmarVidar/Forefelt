import type { VisualHumanRenderer } from '@/features/visual-rehearsal/renderer/visual-human-renderer';

const SIMLI_SAMPLE_RATE = 16_000;
const SIMLI_AUDIO_CHUNK_BYTES = 6_000;

function decodePcm16(base64: string): number[] {
  const bytes = globalThis.atob(base64);
  const samples: number[] = [];
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    const unsigned = bytes.charCodeAt(index) | (bytes.charCodeAt(index + 1) << 8);
    samples.push(unsigned >= 0x8000 ? unsigned - 0x10000 : unsigned);
  }
  return samples;
}

function encodePcm16(samples: readonly number[]) {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, index) => view.setInt16(index * 2, sample, true));
  return bytes;
}

export class SimliAudioBridge {
  private sourceSamples: number[] = [];
  private sourcePosition = 0;
  private sourceRate = 0;
  private queued = new Uint8Array(0);

  constructor(private readonly renderer: VisualHumanRenderer) {}

  push(base64: string, sourceRate: number) {
    if (!Number.isFinite(sourceRate) || sourceRate <= 0) return;
    if (this.sourceRate && sourceRate !== this.sourceRate) this.resetResampler();
    this.sourceRate = sourceRate;
    for (const sample of decodePcm16(base64)) this.sourceSamples.push(sample);

    const step = sourceRate / SIMLI_SAMPLE_RATE;
    const output: number[] = [];
    while (this.sourcePosition + 1 < this.sourceSamples.length) {
      const leftIndex = Math.floor(this.sourcePosition);
      const fraction = this.sourcePosition - leftIndex;
      const left = this.sourceSamples[leftIndex] ?? 0;
      const right = this.sourceSamples[leftIndex + 1] ?? left;
      output.push(Math.round(left + (right - left) * fraction));
      this.sourcePosition += step;
    }

    const consumed = Math.floor(this.sourcePosition);
    if (consumed > 0) {
      this.sourceSamples = this.sourceSamples.slice(consumed);
      this.sourcePosition -= consumed;
    }
    this.enqueue(encodePcm16(output));
  }

  flush() {
    if (this.queued.length) this.renderer.pushAudio(this.queued);
    this.queued = new Uint8Array(0);
    this.resetResampler();
  }

  clear() {
    this.queued = new Uint8Array(0);
    this.resetResampler();
    this.renderer.clearAudio();
  }

  private enqueue(bytes: Uint8Array) {
    if (!bytes.length) return;
    const combined = new Uint8Array(this.queued.length + bytes.length);
    combined.set(this.queued);
    combined.set(bytes, this.queued.length);
    this.queued = combined;
    while (this.queued.length >= SIMLI_AUDIO_CHUNK_BYTES) {
      this.renderer.pushAudio(this.queued.slice(0, SIMLI_AUDIO_CHUNK_BYTES));
      this.queued = this.queued.slice(SIMLI_AUDIO_CHUNK_BYTES);
    }
  }

  private resetResampler() {
    this.sourceSamples = [];
    this.sourcePosition = 0;
    this.sourceRate = 0;
  }
}
