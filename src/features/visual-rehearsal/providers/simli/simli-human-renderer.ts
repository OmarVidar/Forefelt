import {
  MediaStream,
  type MediaStreamTrack,
  RTCPeerConnection,
  type RTCRtpTransceiver,
  RTCSessionDescription,
} from 'react-native-webrtc';

import type {
  VisualHumanRenderer,
  VisualHumanRendererCallbacks,
} from '@/features/visual-rehearsal/renderer/visual-human-renderer';
import type { HumanBehaviorState } from '@/features/visual-rehearsal/types';
import type { SimliSessionResponse } from '@/services/forefelt-api';

const CONNECTION_TIMEOUT_MS = 25_000;
const ICE_TIMEOUT_MS = 10_000;
const ICE_STABLE_MS = 500;
const SIGNALING_TIMEOUT_MS = 10_000;
const DISCONNECTED_GRACE_MS = 5_000;

type RemoteTrackEvent = {
  streams: MediaStream[];
  track: MediaStreamTrack | null;
};

type SimliAnswer = {
  type: 'answer';
  sdp: string;
};

function isSimliAnswer(value: unknown): value is SimliAnswer {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SimliAnswer>;
  return candidate.type === 'answer' && typeof candidate.sdp === 'string';
}

function safeMessageData(data: unknown): string | null {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(data));
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    );
  }
  return null;
}

export class SimliHumanRenderer implements VisualHumanRenderer {
  private peer: RTCPeerConnection | null = null;
  private audioTransceiver: RTCRtpTransceiver | null = null;
  private socket: WebSocket | null = null;
  private remoteStream: MediaStream | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private disconnectedTimeout: ReturnType<typeof setTimeout> | null = null;
  private diagnosticsTimeout: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private ready = false;
  private remoteVideoReceived = false;
  private audioChunksForwarded = 0;
  private audioBytesForwarded = 0;
  private latestBehavior: HumanBehaviorState | null = null;

  constructor(private readonly callbacks: VisualHumanRendererCallbacks) {}

  async start(provisioning: SimliSessionResponse): Promise<void> {
    if (this.peer || this.socket) throw new Error('The visual renderer has already started.');
    if (new URL(provisioning.websocketUrl).hostname !== 'api.simli.ai') {
      throw new Error('The visual session endpoint is invalid.');
    }

    this.stopped = false;
    this.ready = false;
    this.remoteVideoReceived = false;
    this.callbacks.onState('connecting');
    debugVisual('renderer_starting');
    const peer = new RTCPeerConnection({ iceServers: provisioning.iceServers });
    this.peer = peer;
    debugVisual('peer_created', { iceServerCount: provisioning.iceServers.length });
    // Simli's P2P offer expects both media sections. Keep its audio section
    // inactive so WebRTC cannot compete with Forefelt's AVAudioEngine duplex
    // microphone/playback path; Gemini PCM still reaches Simli over signaling.
    this.audioTransceiver = peer.addTransceiver('audio', { direction: 'inactive' });
    peer.addTransceiver('video', { direction: 'recvonly' });

    peer.ontrack = (rawEvent: unknown) => {
      const event = rawEvent as unknown as RemoteTrackEvent;
      if (event.track?.kind !== 'video') return;
      const stream = event.streams[0] ?? (event.track ? new MediaStream([event.track]) : null);
      if (!stream) {
        debugVisual('remote_video_missing_stream');
        return;
      }
      debugVisual('remote_video_track_received');
      this.remoteStream = stream;
      this.remoteVideoReceived = true;
      this.callbacks.onRemoteStream(stream.toURL());
      this.maybeMarkReady();
      this.scheduleVideoDiagnostics(peer);
    };

    peer.onconnectionstatechange = () => {
      debugVisual('connection_state', { state: peer.connectionState });
      if (peer.connectionState === 'connected') {
        this.clearDisconnectedTimeout();
        this.maybeMarkReady();
      } else if (peer.connectionState === 'disconnected') {
        this.scheduleDisconnectedFailure();
      } else if (peer.connectionState === 'failed') {
        this.fail('The visual connection was interrupted.');
      }
    };
    peer.oniceconnectionstatechange = () => {
      debugVisual('ice_connection_state', { state: peer.iceConnectionState });
      if (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed') {
        this.clearDisconnectedTimeout();
        this.maybeMarkReady();
      } else if (peer.iceConnectionState === 'failed') {
        this.fail('The visual connection could not be completed.');
      }
    };
    peer.onicegatheringstatechange = () => {
      debugVisual('ice_gathering_state', { state: peer.iceGatheringState });
    };
    peer.onsignalingstatechange = () => {
      debugVisual('signaling_state', { state: peer.signalingState });
    };

    const socketUrl = new URL(provisioning.websocketUrl);
    socketUrl.searchParams.set('session_token', provisioning.sessionToken);
    const socket = new WebSocket(socketUrl.toString());
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    debugVisual('signaling_socket_opening');

    socket.onmessage = (event) => {
      const message = safeMessageData(event.data);
      if (message) void this.handleSignal(message);
    };
    socket.onerror = () => {
      debugVisual('signaling_socket_error');
      this.fail('The visual connection could not open.');
    };
    socket.onclose = () => {
      debugVisual('signaling_socket_closed');
      if (!this.stopped) this.fail('The visual connection was interrupted.');
    };

    this.timeout = setTimeout(() => {
      if (!this.ready) this.fail('The visual rehearsal took too long to connect.');
    }, CONNECTION_TIMEOUT_MS);

    const offer = await peer.createOffer();
    debugVisual('local_offer_created');
    // Install ICE listeners before setLocalDescription starts gathering. The
    // previous ordering could miss the first/only candidate events on iPhone.
    const iceReady = this.waitForIce(peer);
    await peer.setLocalDescription(offer);
    await iceReady;
    if (this.stopped) return;
    await this.waitForSocket(socket);
    if (!peer.localDescription || this.stopped) return;
    socket.send(JSON.stringify(peer.localDescription));
    debugVisual('local_offer_sent');
  }

  pushAudio(pcm16Mono16Khz: Uint8Array): void {
    if (!this.ready || this.socket?.readyState !== WebSocket.OPEN || !pcm16Mono16Khz.length) return;
    this.socket.send(pcm16Mono16Khz);
    this.audioChunksForwarded += 1;
    this.audioBytesForwarded += pcm16Mono16Khz.byteLength;
    if (this.audioChunksForwarded === 1) {
      debugVisual('simli_audio_forward_started', {
        bytes: pcm16Mono16Khz.byteLength,
      });
    }
  }

  clearAudio(): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send('SKIP');
      this.logAudioForwardSummary('interrupted');
    }
  }

  setBehaviorState(state: HumanBehaviorState): void {
    // Simli currently has no documented bounded expression-control API. Keep
    // Forefelt's state at the renderer boundary for future renderer support.
    this.latestBehavior = state;
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.cleanup(true);
    this.callbacks.onState('stopped');
  }

  dispose(): void {
    void this.stop();
    this.latestBehavior = null;
  }

  private async handleSignal(message: string) {
    const firstToken = message.trim().split(/\s+/u)[0]?.toUpperCase() ?? '';
    debugVisual('signaling_message_received', {
      kind: message.trimStart().startsWith('{') ? 'json' : firstToken.slice(0, 24),
    });
    if (firstToken === 'STOP' || firstToken === 'ENDFRAME') {
      this.fail('The visual session ended. Voice Call is still available.');
      return;
    }
    if (firstToken === 'CLOSING' || firstToken === 'RATE' || firstToken.startsWith('ERROR')) {
      this.fail('The visual rehearsal became unavailable.');
      return;
    }

    if (!message.includes('SDP') && !message.trimStart().startsWith('{')) return;
    try {
      const answer: unknown = JSON.parse(message);
      if (!isSimliAnswer(answer) || !this.peer) return;
      await this.peer.setRemoteDescription(new RTCSessionDescription(answer));
      debugVisual('remote_answer_applied');
      this.maybeMarkReady();
    } catch {
      this.fail('The visual connection could not be completed.');
    }
  }

  private maybeMarkReady() {
    if (this.ready || this.stopped) return;
    const connectionUsable =
      this.peer?.connectionState === 'connected' ||
      this.peer?.iceConnectionState === 'connected' ||
      this.peer?.iceConnectionState === 'completed';
    if (!this.remoteVideoReceived || !connectionUsable) return;
    // The audio m-line is needed for Simli's SDP handshake, but Forefelt never
    // consumes Simli audio. Release the native WebRTC audio receiver before
    // starting Gemini/AVAudioEngine so WebRTC cannot hold the iPhone input unit.
    this.audioTransceiver?.stop();
    this.audioTransceiver = null;
    debugVisual('webrtc_audio_released');
    this.ready = true;
    this.clearTimeout();
    debugVisual('ready');
    this.callbacks.onState('ready');
  }

  private fail(message: string) {
    if (this.stopped) return;
    debugVisual('failed', { reason: message });
    this.stopped = true;
    this.clearTimeout();
    this.cleanup(false);
    this.callbacks.onState('failed');
    this.callbacks.onError(message);
  }

  private cleanup(sendDone: boolean) {
    this.clearTimeout();
    this.clearDisconnectedTimeout();
    if (this.diagnosticsTimeout) clearTimeout(this.diagnosticsTimeout);
    this.diagnosticsTimeout = null;
    if (sendDone && this.socket?.readyState === WebSocket.OPEN) this.socket.send('DONE');
    this.socket?.close();
    this.socket = null;
    this.peer?.close();
    this.peer = null;
    this.audioTransceiver = null;
    this.remoteStream?.release(false);
    this.remoteStream = null;
    this.logAudioForwardSummary(sendDone ? 'stopped' : 'failed');
  }

  private waitForSocket(socket: WebSocket) {
    if (socket.readyState === WebSocket.OPEN) {
      debugVisual('signaling_socket_open');
      return Promise.resolve();
    }
    if (socket.readyState === WebSocket.CLOSING || socket.readyState === WebSocket.CLOSED) {
      return Promise.reject(new Error('Simli signaling closed before negotiation.'));
    }
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Simli signaling timed out.')), SIGNALING_TIMEOUT_MS);
      socket.onopen = () => {
        clearTimeout(timeout);
        debugVisual('signaling_socket_open');
        resolve();
      };
      const previousError = socket.onerror;
      socket.onerror = (event) => {
        previousError?.call(socket, event);
        clearTimeout(timeout);
        reject(new Error('Simli signaling failed.'));
      };
    });
  }

  private waitForIce(peer: RTCPeerConnection) {
    if (peer.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const startedAt = Date.now();
      let candidateCount = 0;
      let lastCandidateAt = startedAt;
      let settled = false;
      let checkTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = (reason: 'complete' | 'stable') => {
        if (settled) return;
        settled = true;
        if (checkTimer) clearTimeout(checkTimer);
        debugVisual('ice_gathering_ready', { candidateCount, reason });
        resolve();
      };

      peer.onicecandidate = (rawEvent: unknown) => {
        const event = rawEvent as unknown as { candidate: unknown | null };
        if (!event.candidate) {
          finish('complete');
          return;
        }
        candidateCount += 1;
        lastCandidateAt = Date.now();
        debugVisual('ice_candidate_received', { candidateCount });
      };

      const check = () => {
        if (settled) return;
        if (peer.iceGatheringState === 'complete') {
          finish('complete');
          return;
        }
        if (candidateCount > 0 && Date.now() - lastCandidateAt >= ICE_STABLE_MS) {
          finish('stable');
          return;
        }
        if (Date.now() - startedAt >= ICE_TIMEOUT_MS) {
          settled = true;
          debugVisual('ice_gathering_timeout', { candidateCount });
          reject(new Error('Simli ICE gathering timed out.'));
          return;
        }
        checkTimer = setTimeout(check, 100);
      };
      checkTimer = setTimeout(check, 100);
    });
  }

  private clearTimeout() {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
  }

  private scheduleDisconnectedFailure() {
    if (this.disconnectedTimeout || this.stopped) return;
    this.disconnectedTimeout = setTimeout(() => {
      this.disconnectedTimeout = null;
      if (this.peer?.connectionState === 'disconnected') {
        this.fail('The visual connection was interrupted.');
      }
    }, DISCONNECTED_GRACE_MS);
  }

  private clearDisconnectedTimeout() {
    if (this.disconnectedTimeout) clearTimeout(this.disconnectedTimeout);
    this.disconnectedTimeout = null;
  }

  private logAudioForwardSummary(reason: 'interrupted' | 'stopped' | 'failed') {
    if (this.audioChunksForwarded > 0) {
      debugVisual('simli_audio_forward_summary', {
        chunks: this.audioChunksForwarded,
        bytes: this.audioBytesForwarded,
        reason,
      });
    }
    this.audioChunksForwarded = 0;
    this.audioBytesForwarded = 0;
  }

  private scheduleVideoDiagnostics(peer: RTCPeerConnection) {
    if (!__DEV__ || this.diagnosticsTimeout) return;
    this.diagnosticsTimeout = setTimeout(() => {
      this.diagnosticsTimeout = null;
      void peer.getStats().then((rawStats: unknown) => {
        if (!(rawStats instanceof Map)) return;
        for (const rawReport of rawStats.values()) {
          if (!isStatsReport(rawReport)) continue;
          const mediaKind = rawReport.kind ?? rawReport.mediaType;
          if (rawReport.type !== 'inbound-rtp' || mediaKind !== 'video') continue;
          console.info('[Simli] inbound_video_stats', {
            frameWidth: numberStat(rawReport.frameWidth),
            frameHeight: numberStat(rawReport.frameHeight),
            framesPerSecond: numberStat(rawReport.framesPerSecond),
            bytesReceived: numberStat(rawReport.bytesReceived),
          });
          return;
        }
      }).catch(() => undefined);
    }, 4_000);
  }
}

type StatsReport = Record<string, unknown> & {
  type?: string;
  kind?: string;
  mediaType?: string;
};

function isStatsReport(value: unknown): value is StatsReport {
  return Boolean(value) && typeof value === 'object';
}

function numberStat(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function debugVisual(event: string, details?: Record<string, unknown>) {
  if (!__DEV__) return;
  if (details) {
    console.info(`[VisualRehearsal] ${event}`, details);
    return;
  }
  console.info(`[VisualRehearsal] ${event}`);
}
