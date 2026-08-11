import type { ByteStreamWriter } from 'livekit-client';
import {
  ConnectionState,
  RemoteAudioTrack,
  RemoteVideoTrack,
  Room,
  RoomEvent,
  Track,
  VideoQuality,
} from 'livekit-client';

import '@/features/visual-rehearsal/providers/beyond-presence/livekit-runtime';
import type {
  VisualHumanRenderer,
  VisualHumanRendererCallbacks,
  VisualHumanSessionProvisioning,
} from '@/features/visual-rehearsal/renderer/visual-human-renderer';
import type { HumanBehaviorState } from '@/features/visual-rehearsal/types';

const AUDIO_STREAM_TOPIC = 'lk.audio_stream';
const CLEAR_BUFFER_RPC = 'lk.clear_buffer';
const PLAYBACK_FINISHED_RPC = 'lk.playback_finished';
const CONNECTION_TIMEOUT_MS = 30_000;

export class BeyondPresenceHumanRenderer implements VisualHumanRenderer {
  private room: Room | null = null;
  private provisioning: VisualHumanSessionProvisioning | null = null;
  private writer: ByteStreamWriter | null = null;
  private writerSampleRate = 0;
  private audioQueue: Promise<void> = Promise.resolve();
  private stopped = false;
  private failed = false;
  private ready = false;
  private startReject: ((reason?: unknown) => void) | null = null;
  private videoStatsTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly callbacks: VisualHumanRendererCallbacks) {}

  async start(
    provisioning: VisualHumanSessionProvisioning,
    activate: () => Promise<void>,
  ) {
    this.provisioning = provisioning;
    this.stopped = false;
    this.failed = false;
    this.ready = false;
    this.callbacks.onState('connecting');
    debugBeyond('transport_connecting');

    const room = new Room({ adaptiveStream: false, dynacast: false });
    this.room = room;

    let readyResolve: (() => void) | null = null;
    const readyPromise = new Promise<void>((resolve, reject) => {
      readyResolve = resolve;
      this.startReject = reject;
    });

    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      debugBeyond('connection_state', { state });
      if (state === ConnectionState.Disconnected && !this.stopped && !this.failed) {
        const error = new Error('LiveKit disconnected before avatar video arrived.');
        this.startReject?.(error);
        void this.fail(error);
      }
    });
    room.on(RoomEvent.ParticipantConnected, (participant) => {
      if (participant.identity === provisioning.avatarParticipantIdentity) {
        debugBeyond('avatar_participant_joined', {
          kind: participant.kind,
          publishOnBehalfMatches:
            participant.attributes['lk.publish_on_behalf'] ===
            room.localParticipant.identity,
          publishedTrackCount: participant.trackPublications.size,
        });
      }
    });
    room.on(RoomEvent.TrackPublished, (publication, participant) => {
      if (participant.identity !== provisioning.avatarParticipantIdentity) return;
      if (publication.kind === Track.Kind.Video) {
        // Request the publisher's highest available layer before the remote
        // track attaches. LiveKit may still adapt downward on a weak network.
        publication.setVideoQuality(VideoQuality.HIGH);
      }
      debugBeyond('avatar_track_published', {
        kind: publication.kind,
        source: publication.source,
      });
    });
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      if (participant.identity !== provisioning.avatarParticipantIdentity) return;

      if (track.kind === Track.Kind.Video && track instanceof RemoteVideoTrack) {
        publication.setVideoQuality(VideoQuality.HIGH);
        const streamURL = (
          track.mediaStream as unknown as { toURL?: () => string } | undefined
        )?.toURL?.();
        if (!streamURL) return;
        debugBeyond('remote_video_received');
        this.scheduleVideoStats(track);
        this.callbacks.onRemoteStream(streamURL);
        this.ready = true;
        this.startReject = null;
        this.callbacks.onState('ready');
        readyResolve?.();
        readyResolve = null;
        debugBeyond('ready');
      } else if (track.kind === Track.Kind.Audio && track instanceof RemoteAudioTrack) {
        // Beyond publishes its generated audio and video as one synchronized
        // feed. This track is the authoritative audible source in Video Call.
        track.setVolume(1);
        debugBeyond('synchronized_audio_received');
      }
    });
    room.on(RoomEvent.TrackSubscriptionFailed, (trackSid, participant, reason) => {
      if (participant.identity !== provisioning.avatarParticipantIdentity) return;
      debugBeyond('avatar_track_subscription_failed', {
        reason: reason?.toString(),
        trackSid,
      });
      this.startReject?.(new Error('The avatar media track could not be subscribed.'));
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, _publication, participant) => {
      if (
        participant.identity === provisioning.avatarParticipantIdentity &&
        track.kind === Track.Kind.Video &&
        !this.stopped
      ) {
        void this.fail(new Error('The avatar video stopped.'));
      }
    });
    room.registerRpcMethod(PLAYBACK_FINISHED_RPC, async () => {
      debugBeyond('playback_finished');
      return 'ok';
    });

    try {
      await withTimeout(
        room.connect(provisioning.livekitUrl, provisioning.participantToken, {
          autoSubscribe: true,
        }),
        CONNECTION_TIMEOUT_MS,
        'LiveKit connection timed out.',
      );
      debugBeyond('transport_connected', {
        sourceKind: room.localParticipant.kind,
      });
      // Beyond binds its avatar to an already-present source participant.
      // Activate only after this client has joined to avoid a startup deadlock.
      debugBeyond('avatar_activating');
      await activate();
      debugBeyond('avatar_activated');
      await withTimeout(
        readyPromise,
        CONNECTION_TIMEOUT_MS,
        'The avatar video did not arrive.',
      );
    } catch (error) {
      await this.fail(error);
      throw error;
    }
  }

  pushAudio(pcm16Mono: Uint8Array, sampleRate: number) {
    if (!this.ready || !pcm16Mono.length || sampleRate <= 0) return;
    const bytes = pcm16Mono.slice();
    this.audioQueue = this.audioQueue
      .then(async () => {
        const writer = await this.writerFor(sampleRate);
        await writer.write(bytes);
      })
      .catch((error) => void this.fail(error));
  }

  completeAudio() {
    this.audioQueue = this.audioQueue
      .then(() => this.closeWriter())
      .catch((error) => void this.fail(error));
  }

  clearAudio() {
    this.audioQueue = this.audioQueue
      .then(async () => {
        await this.closeWriter();
        const room = this.room;
        const destinationIdentity = this.provisioning?.avatarParticipantIdentity;
        if (!room || !destinationIdentity || room.state !== ConnectionState.Connected) return;
        await room.localParticipant.performRpc({
          destinationIdentity,
          method: CLEAR_BUFFER_RPC,
          payload: '',
          responseTimeout: 3_000,
        });
      })
      .catch((error) => {
        debugBeyond('clear_buffer_failed', { errorType: errorName(error) });
      });
  }

  setBehaviorState(_state: HumanBehaviorState) {
    // Beyond currently owns facial motion. Forefelt retains behavior state for
    // Gemini, evaluation, environment events, and future renderer controls.
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.ready = false;
    this.clearVideoStatsTimer();
    await this.audioQueue.catch(() => undefined);
    await this.closeWriter().catch(() => undefined);
    const room = this.room;
    this.room = null;
    this.provisioning = null;
    if (room) {
      room.unregisterRpcMethod(PLAYBACK_FINISHED_RPC);
      await room.disconnect(true).catch(() => undefined);
    }
    if (!this.failed) this.callbacks.onState('stopped');
    debugBeyond('disconnected');
  }

  dispose() {
    void this.stop();
  }

  private async writerFor(sampleRate: number) {
    if (this.writer && this.writerSampleRate === sampleRate) return this.writer;
    await this.closeWriter();
    const room = this.room;
    const destinationIdentity = this.provisioning?.avatarParticipantIdentity;
    if (!room || !destinationIdentity || room.state !== ConnectionState.Connected) {
      throw new Error('The avatar audio transport is not ready.');
    }
    this.writer = await room.localParticipant.streamBytes({
      name: `AUDIO_${Date.now().toString(36)}`,
      topic: AUDIO_STREAM_TOPIC,
      destinationIdentities: [destinationIdentity],
      attributes: {
        sample_rate: Math.round(sampleRate).toString(),
        num_channels: '1',
      },
    });
    this.writerSampleRate = sampleRate;
    debugBeyond('gemini_audio_stream_opened', { sampleRate });
    return this.writer;
  }

  private async closeWriter() {
    const writer = this.writer;
    this.writer = null;
    this.writerSampleRate = 0;
    if (writer) await writer.close();
  }

  private scheduleVideoStats(track: RemoteVideoTrack) {
    this.clearVideoStatsTimer();
    this.videoStatsTimer = setTimeout(() => {
      this.videoStatsTimer = null;
      void track.getReceiverStats().then((stats) => {
        if (!stats || this.stopped) return;
        debugBeyond('inbound_video_stats', {
          bytesReceived: stats.bytesReceived,
          codec: stats.mimeType,
          frameHeight: stats.frameHeight,
          frameWidth: stats.frameWidth,
          framesDecoded: stats.framesDecoded,
          framesDropped: stats.framesDropped,
        });
      });
    }, 3_000);
  }

  private clearVideoStatsTimer() {
    if (!this.videoStatsTimer) return;
    clearTimeout(this.videoStatsTimer);
    this.videoStatsTimer = null;
  }

  private async fail(error: unknown) {
    if (this.stopped || this.failed) return;
    this.failed = true;
    this.ready = false;
    this.clearVideoStatsTimer();
    this.callbacks.onState('failed');
    this.callbacks.onError('The visual rehearsal could not connect.');
    debugBeyond('session_failed', {
      errorCode: rendererErrorCode(error),
      errorType: errorName(error),
    });
    await this.closeWriter().catch(() => undefined);
    const room = this.room;
    this.room = null;
    if (room) await room.disconnect(true).catch(() => undefined);
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function errorName(error: unknown) {
  return error instanceof Error ? error.name : 'unknown';
}

function rendererErrorCode(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('video did not arrive')) return 'avatar_video_timeout';
  if (message.includes('connection timed out')) return 'transport_timeout';
  if (message.includes('could not be subscribed')) return 'track_subscription_failed';
  if (message.includes('video stopped')) return 'avatar_video_stopped';
  if (message.includes('disconnected')) return 'transport_disconnected';
  return 'renderer_error';
}

function debugBeyond(event: string, details?: Record<string, unknown>) {
  if (!__DEV__) return;
  if (details) console.info(`[Beyond] ${event}`, details);
  else console.info(`[Beyond] ${event}`);
}
