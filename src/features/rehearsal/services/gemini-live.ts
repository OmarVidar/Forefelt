import ForefeltSpeech, {
  type LiveAudioRoute,
  type LiveAudioStartOptions,
} from '../../../../modules/forefelt-speech';

import type { RehearsalTurn } from '@/features/rehearsal/model';
import type { LiveTokenResponse } from '@/services/forefelt-api';

type LiveState =
  | 'connecting'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'speaking'
  | 'ended';

const MICROPHONE_WATCHDOG_MS = 3_500;
const MICROPHONE_DIAGNOSTIC_INTERVAL_MS = 5_000;
const MIC_WARMUP_IGNORE_MS = 450;
const SPEECH_START_CONSECUTIVE_CHUNKS = 2;
const LOCAL_SPEECH_END_MS = 750;
const CONTINUOUS_NOISE_ADAPT_MS = 4_500;
const THINKING_UNCONFIRMED_TIMEOUT_MS = 5_000;
const THINKING_CONFIRMED_TIMEOUT_MS = 12_000;
const POST_PLAYBACK_ECHO_GUARD_MS = 350;
const INITIAL_NOISE_FLOOR = 0.024;
const MIN_NOISE_FLOOR = 0.01;
const MAX_NOISE_FLOOR = 0.14;
const MAX_MICROPHONE_RESTARTS = 2;

type LiveCallbacks = {
  onState: (state: LiveState) => void;
  onTurns: (turns: RehearsalTurn[]) => void;
  onError: (message: string) => void;
  onStageTrace?: (stage: string) => void;
  onActorAudioLevel?: (level: number) => void;
  onActorAudioChunk?: (audio: { base64: string; sampleRate: number }) => boolean;
  onActorInterrupted?: () => void;
  onActorTurnComplete?: () => void;
  onAudioRouteChange?: (info: { speakerOn: boolean; route: LiveAudioRoute }) => void;
  onMutedChange?: (muted: boolean) => void;
  onExternalEnd?: () => void;
  audioOptions?: LiveAudioStartOptions;
  openingPrompt?: string;
};

function pcmAudioLevel(base64: string) {
  try {
    const bytes = globalThis.atob(base64);
    if (bytes.length < 2) return 0;
    const stride = Math.max(2, Math.floor(bytes.length / 96 / 2) * 2);
    let energy = 0;
    let samples = 0;

    for (let index = 0; index + 1 < bytes.length; index += stride) {
      const unsigned = bytes.charCodeAt(index) | (bytes.charCodeAt(index + 1) << 8);
      const sample = unsigned >= 0x8000 ? unsigned - 0x10000 : unsigned;
      const normalized = sample / 32_768;
      energy += normalized * normalized;
      samples += 1;
    }

    return Math.min(1, Math.sqrt(energy / Math.max(samples, 1)) * 3.4);
  } catch {
    return 0.18;
  }
}

function estimatePcm16DurationMs(base64Length: number, sampleRate: number) {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || base64Length <= 0) {
    return 0;
  }
  const approxBytes = Math.floor((base64Length * 3) / 4);
  const frames = approxBytes / 2;
  return (frames / sampleRate) * 1_000;
}

type GeminiServerMessage = {
  setupComplete?: Record<string, never>;

  error?: {
    code?: number;
    message?: string;
    status?: string;
  };

  serverContent?: {
    modelTurn?: {
      parts?: {
        inlineData?: {
          data?: string;
          mimeType?: string;
        };
      }[];
    };

    inputTranscription?: {
      text?: string;
    };

    outputTranscription?: {
      text?: string;
    };

    interrupted?: boolean;
    generationComplete?: boolean;
    turnComplete?: boolean;
  };
};

function mergeTranscript(current: string, incoming: string) {
  if (!incoming) {
    return current;
  }

  if (!current || incoming.startsWith(current)) {
    return incoming;
  }

  if (current.endsWith(incoming)) {
    return current;
  }

  const separator =
    current.endsWith(' ') || incoming.startsWith(' ') ? '' : ' ';

  return `${current}${separator}${incoming}`;
}

function playbackRate(mimeType: string | undefined) {
  const match = mimeType?.match(/rate=(\d+)/);
  return match ? Number(match[1]) : 24_000;
}

function websocketDataToText(data: unknown): string | null {
  if (typeof data === 'string') {
    return data;
  }

  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(new Uint8Array(data));
  }

  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    );
  }

  return null;
}

export class GeminiLiveSession {
  private socket: WebSocket | null = null;
  private audioSubscription: { remove: () => void } | null = null;
  private audioStateSubscription: { remove: () => void } | null = null;
  private audioRouteSubscription: { remove: () => void } | null = null;
  private callControlSubscription: { remove: () => void } | null = null;

  private closed = false;
  private setupComplete = false;
  private microphoneReady = false;
  private initialReadyStateDelivered = false;
  private openingPromptSent = false;
  private openingResponseStarted = false;
  private openingTurnCompleted = false;
  private currentState: LiveState = 'connecting';

  private connectionTimer: ReturnType<typeof setTimeout> | null = null;
  private thinkingWatchdog: ReturnType<typeof setTimeout> | null = null;
  private playbackDrainTimer: ReturnType<typeof setTimeout> | null = null;
  private microphoneWatchdog: ReturnType<typeof setTimeout> | null = null;
  private localSpeechEndTimer: ReturnType<typeof setTimeout> | null = null;

  private turns: RehearsalTurn[] = [];
  private pendingUser = '';
  private pendingActor = '';

  private actorAudioChunkCount = 0;
  private actorAudioBase64Characters = 0;
  private actorQueuedDurationMs = 0;
  private actorTurnStartedAt: number | null = null;
  private actorAudioRoutedExternally = false;
  private actorTurnCompletePendingDrain = false;
  private actorSpeaking = false;
  private postPlaybackEchoGuardUntil = 0;

  private microphoneChunkCount = 0;
  private microphoneBase64Characters = 0;
  private microphoneChunksSent = 0;
  private microphoneChunksSinceStart = 0;
  private microphoneNonSilentChunks = 0;
  private microphonePeakLevel = 0;
  private microphoneLastDiagnosticAt = 0;
  private microphoneStartedAt: number | null = null;
  private microphoneRestartCount = 0;
  private microphoneRestarting = false;

  private noiseFloor = INITIAL_NOISE_FLOOR;
  private consecutiveSpeechChunks = 0;
  private localSpeechActive = false;
  private localSpeechStartedAt = 0;

  private userTurnObserved = false;
  private userActivityObserved = false;
  private ignoredPreUserActorOutput = false;
  private microphoneMuted = false;
  private desiredSpeakerOn: boolean;

  constructor(
    private readonly provisioning: LiveTokenResponse,
    private readonly callbacks: LiveCallbacks,
  ) {
    this.desiredSpeakerOn = (callbacks.audioOptions?.initialRoute ?? 'speaker') === 'speaker';
  }

  start() {
    console.log('[GeminiLive] live_token_received', {
      model: this.provisioning.model,
      websocketUrl: this.provisioning.websocketUrl,
    });

    this.callbacks.onStageTrace?.('live_token_received');

    if (
      !this.provisioning.websocketUrl.startsWith(
        'wss://generativelanguage.googleapis.com/',
      )
    ) {
      console.error(
        '[GeminiLive] websocket_error: invalid endpoint',
        this.provisioning.websocketUrl,
      );
      this.callbacks.onStageTrace?.('websocket_error: invalid_endpoint');
      throw new Error('Invalid Gemini Live endpoint.');
    }

    this.emitState('connecting', true);

    this.clearConnectionTimer();
    this.connectionTimer = setTimeout(() => {
      if (!this.setupComplete && !this.closed) {
        console.error('[GeminiLive] timeout_10s: setup_complete missing');
        this.callbacks.onStageTrace?.('timeout_10s: setup_complete_missing');
        this.callbacks.onError('Connection timed out waiting for setup.');
        void this.end();
      }
    }, 10_000);

    const rawToken = this.provisioning.token;
    const slashIndex = rawToken.indexOf('/');
    const encodedToken =
      slashIndex >= 0
        ? `${rawToken.slice(0, slashIndex + 1)}${encodeURIComponent(
            rawToken.slice(slashIndex + 1),
          )}`
        : encodeURIComponent(rawToken);

    const baseUrl = this.provisioning.websocketUrl;
    const fullUrl = baseUrl.includes('?')
      ? `${baseUrl}&access_token=${encodedToken}`
      : `${baseUrl}?access_token=${encodedToken}`;

    console.log(
      '[GeminiLive] websocket_creating token_prefix=' +
        (slashIndex >= 0 ? rawToken.slice(0, slashIndex) : 'no_slash'),
    );

    this.callbacks.onStageTrace?.('websocket_creating');

    try {
      const socket = new WebSocket(fullUrl);
      socket.binaryType = 'arraybuffer';
      this.socket = socket;

      socket.onopen = () => {
        console.log('[GeminiLive] websocket_open');
        this.callbacks.onStageTrace?.('websocket_open');
        if (this.closed) return;

        const modelName = this.provisioning.model.startsWith('models/')
          ? this.provisioning.model
          : `models/${this.provisioning.model}`;

        socket.send(JSON.stringify({ setup: { model: modelName } }));
        console.log('[GeminiLive] setup_sent model=' + modelName);
        this.callbacks.onStageTrace?.('setup_sent');
      };

      socket.onmessage = (event) => {
        if (this.closed) return;

        const raw = websocketDataToText(event.data);
        if (raw === null) {
          console.error('[GeminiLive] unsupported_message_type', {
            type: typeof event.data,
          });
          this.callbacks.onStageTrace?.(`msg_unsupported:${typeof event.data}`);
          return;
        }

        try {
          const message = JSON.parse(raw) as GeminiServerMessage;

          if (message.error) {
            const code = message.error.code ?? 'unknown';
            const status = message.error.status ?? 'unknown';
            const safeMessage = (message.error.message ?? '').slice(0, 160);
            console.error('[GeminiLive] server_error', {
              code,
              status,
              message: safeMessage,
            });
            this.callbacks.onStageTrace?.(`server_error:${code}:${status}`);
            this.callbacks.onError('The rehearsal service returned an error.');
            return;
          }

          this.handleMessage(message);
        } catch (err) {
          console.error('[GeminiLive] websocket_error: parse_error', err);
          this.callbacks.onStageTrace?.('msg_parse_error');
        }
      };

      socket.onerror = (event: unknown) => {
        console.error('[GeminiLive] websocket_error', event);
        this.callbacks.onStageTrace?.('websocket_error');
        if (!this.closed) {
          this.callbacks.onError('The rehearsal connection was interrupted.');
        }
      };

      socket.onclose = (event: {
        code?: number;
        reason?: string;
        wasClean?: boolean;
      }) => {
        const code = event.code ?? 1005;
        const reason = (event.reason ?? '').slice(0, 200);

        console.log('[GeminiLive] websocket_close', {
          code,
          reason,
          wasClean: event.wasClean,
          setupCompleteBeforeClose: this.setupComplete,
        });

        this.callbacks.onStageTrace?.(
          `close:${code}${reason ? ` ${reason.slice(0, 60)}` : ''}`,
        );

        if (this.closed) return;

        this.closed = true;
        this.clearAllTimers();
        this.removeAudioSubscriptions();
        void ForefeltSpeech.stopLiveAudioAsync().catch(() => undefined);
        this.flushTurns();
        this.resetActorAudioMetrics();
        this.callbacks.onActorAudioLevel?.(0);
        this.emitState('ended', true);

        if (code !== 1000) {
          this.callbacks.onError(
            `Connection closed (code ${code}${reason ? `: ${reason}` : ''}).`,
          );
        }
      };
    } catch (err) {
      console.error('[GeminiLive] websocket_error: creation_exception', err);
      this.clearAllTimers();
      this.callbacks.onStageTrace?.('websocket_error: creation_exception');
      this.callbacks.onError('Failed to create WebSocket connection.');
      this.emitState('ended', true);
    }
  }

  async setMuted(muted: boolean) {
    if (!this.setupComplete || this.closed) {
      return;
    }

    await ForefeltSpeech.setLiveMutedAsync(muted);
    this.applyMuteState(muted);
  }

  private applyMuteState(muted: boolean) {
    this.microphoneMuted = muted;

    if (muted) {
      if (this.microphoneWatchdog) {
        clearTimeout(this.microphoneWatchdog);
        this.microphoneWatchdog = null;
      }
      if (this.localSpeechEndTimer) {
        clearTimeout(this.localSpeechEndTimer);
        this.localSpeechEndTimer = null;
      }
      this.localSpeechActive = false;
      this.consecutiveSpeechChunks = 0;

      // If muting while locally hearing/thinking without a confirmed server turn,
      // settle cleanly back to listening so the UI never looks stuck.
      if (!this.actorSpeaking && !this.userTurnObserved && this.initialReadyStateDelivered) {
        this.clearThinkingWatchdog();
        this.emitState('listening');
      }
    } else if (this.setupComplete && !this.closed) {
      this.armMicrophoneWatchdog();
    }
  }

  async setSpeaker(enabled: boolean): Promise<boolean> {
    this.desiredSpeakerOn = enabled;
    if (this.closed) {
      return enabled;
    }
    const actual = await ForefeltSpeech.setLiveSpeakerAsync(enabled);
    this.desiredSpeakerOn = actual;
    // Give native audio hardware a short grace window after a route toggle.
    if (this.setupComplete && !this.microphoneMuted) {
      this.armMicrophoneWatchdog();
    }
    return actual;
  }

  async end() {
    if (this.closed) {
      return this.turns;
    }

    this.closed = true;
    this.clearAllTimers();
    this.flushTurns();
    this.resetActorAudioMetrics();
    this.callbacks.onActorAudioLevel?.(0);
    this.removeAudioSubscriptions();

    await ForefeltSpeech.stopLiveAudioAsync().catch(() => undefined);

    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.close(1000);
    }

    this.socket = null;
    this.emitState('ended', true);
    return this.turns;
  }

  private emitState(next: LiveState, force = false) {
    if (!force && this.currentState === next) {
      return;
    }
    this.currentState = next;
    this.callbacks.onState(next);

    if (next === 'thinking') {
      this.armThinkingWatchdog();
    } else {
      this.clearThinkingWatchdog();
    }
  }

  private currentStartOptions(): LiveAudioStartOptions {
    return {
      ...this.callbacks.audioOptions,
      initialRoute: this.desiredSpeakerOn ? 'speaker' : 'earpiece',
    };
  }

  private removeAudioSubscriptions() {
    this.audioSubscription?.remove();
    this.audioSubscription = null;
    this.audioStateSubscription?.remove();
    this.audioStateSubscription = null;
    this.audioRouteSubscription?.remove();
    this.audioRouteSubscription = null;
    this.callControlSubscription?.remove();
    this.callControlSubscription = null;
  }

  private clearConnectionTimer() {
    if (this.connectionTimer) {
      clearTimeout(this.connectionTimer);
      this.connectionTimer = null;
    }
  }

  private clearThinkingWatchdog() {
    if (this.thinkingWatchdog) {
      clearTimeout(this.thinkingWatchdog);
      this.thinkingWatchdog = null;
    }
  }

  private clearPlaybackDrainTimer() {
    if (this.playbackDrainTimer) {
      clearTimeout(this.playbackDrainTimer);
      this.playbackDrainTimer = null;
    }
  }

  private clearMicrophoneTimers() {
    if (this.microphoneWatchdog) {
      clearTimeout(this.microphoneWatchdog);
      this.microphoneWatchdog = null;
    }
    if (this.localSpeechEndTimer) {
      clearTimeout(this.localSpeechEndTimer);
      this.localSpeechEndTimer = null;
    }
    this.localSpeechActive = false;
    this.consecutiveSpeechChunks = 0;
  }

  private clearAllTimers() {
    this.clearConnectionTimer();
    this.clearThinkingWatchdog();
    this.clearPlaybackDrainTimer();
    this.clearMicrophoneTimers();
  }

  private isWaitingForOpeningResponse() {
    // Hold outbound mic audio until the AI finishes its opening turn so ambient
    // noise or early chunks never interrupt or confuse the opening greeting.
    return (
      Boolean(this.callbacks.openingPrompt?.trim()) &&
      this.openingPromptSent &&
      !this.openingTurnCompleted
    );
  }

  private armThinkingWatchdog() {
    this.clearThinkingWatchdog();
    if (this.closed) return;

    const confirmedTurn =
      this.userTurnObserved ||
      this.isWaitingForOpeningResponse();
    const timeoutMs = confirmedTurn
      ? THINKING_CONFIRMED_TIMEOUT_MS
      : THINKING_UNCONFIRMED_TIMEOUT_MS;

    this.thinkingWatchdog = setTimeout(() => {
      this.thinkingWatchdog = null;
      if (this.closed || this.actorSpeaking || this.localSpeechActive) {
        return;
      }
      if (this.currentState !== 'thinking') {
        return;
      }
      console.warn('[GeminiLive] thinking_timeout_recovered', {
        confirmedTurn,
        timeoutMs,
      });
      this.callbacks.onStageTrace?.('thinking_timeout_recovered');
      if (this.openingPromptSent && !this.openingTurnCompleted) {
        // Never trap the mic on mute if the opening turn ghosts us
        this.openingResponseStarted = true;
        this.openingTurnCompleted = true;
      }
      this.userTurnObserved = false;
      this.emitState('listening');
    }, timeoutMs);
  }

  private completeActorPlaybackDrain() {
    this.clearPlaybackDrainTimer();
    if (this.closed) return;

    this.actorTurnCompletePendingDrain = false;
    this.resetActorAudioMetrics();
    if (this.openingPromptSent && !this.openingTurnCompleted) {
      this.openingTurnCompleted = true;
    }
    this.userTurnObserved = false;
    this.postPlaybackEchoGuardUntil = Date.now() + POST_PLAYBACK_ECHO_GUARD_MS;
    this.callbacks.onActorAudioLevel?.(0);
    this.emitState('listening');
  }

  private handleMessage(message: GeminiServerMessage) {
    if (message.setupComplete && !this.setupComplete) {
      console.log('[GeminiLive] setup_complete');
      this.callbacks.onStageTrace?.('setup_complete');
      this.setupComplete = true;
      this.clearConnectionTimer();

      console.log('[GeminiLive] native_audio_starting');
      this.callbacks.onStageTrace?.('native_audio_starting');

      this.microphoneReady = false;
      this.microphoneStartedAt = null;
      this.microphoneChunksSinceStart = 0;
      this.openingPromptSent = false;
      this.openingResponseStarted = false;
      this.openingTurnCompleted = false;

      this.removeAudioSubscriptions();

      this.audioStateSubscription = ForefeltSpeech.addListener(
        'onLiveAudioState',
        ({ state }) => {
          if (this.closed) return;
          if (state === 'playback_idle' && this.actorTurnCompletePendingDrain) {
            this.completeActorPlaybackDrain();
          }
        },
      );

      this.audioRouteSubscription = ForefeltSpeech.addListener(
        'onLiveAudioRouteChange',
        (info) => {
          if (this.closed) return;
          this.desiredSpeakerOn = info.speakerOn;
          this.callbacks.onAudioRouteChange?.(info);
          if (this.setupComplete && !this.microphoneMuted) {
            this.armMicrophoneWatchdog();
          }
        },
      );

      this.callControlSubscription = ForefeltSpeech.addListener(
        'onLiveCallControl',
        (event) => {
          if (this.closed) return;
          if (event.action === 'toggle_mute' && typeof event.muted === 'boolean') {
            this.applyMuteState(event.muted);
            this.callbacks.onMutedChange?.(event.muted);
            return;
          }
          if (event.action === 'toggle_speaker' && typeof event.speakerOn === 'boolean') {
            this.desiredSpeakerOn = event.speakerOn;
            this.callbacks.onAudioRouteChange?.({
              speakerOn: event.speakerOn,
              route: event.route ?? (event.speakerOn ? 'speaker' : 'earpiece'),
            });
            return;
          }
          if (event.action === 'end') {
            if (this.callbacks.onExternalEnd) {
              this.callbacks.onExternalEnd();
            } else {
              void this.end();
            }
          }
        },
      );

      this.audioSubscription = ForefeltSpeech.addListener(
        'onLiveAudioChunk',
        ({ data }) => {
          const level = pcmAudioLevel(data);
          this.recordMicrophoneChunk(data.length, level);

          const socket = this.socket;
          if (
            this.closed ||
            !socket ||
            socket.readyState !== WebSocket.OPEN ||
            socket.bufferedAmount > 512_000
          ) {
            return;
          }

          if (this.isWaitingForOpeningResponse()) {
            return;
          }

          socket.send(
            JSON.stringify({
              realtimeInput: {
                audio: {
                  data,
                  mimeType: 'audio/pcm;rate=16000',
                },
              },
            }),
          );

          this.microphoneChunksSent += 1;
          this.microphoneChunksSinceStart += 1;
          if (this.microphoneChunksSent === 1) {
            console.log('[GeminiLive] input_audio_first_sent');
            this.callbacks.onStageTrace?.('input_audio_first_sent');
          }
          if (this.microphoneChunksSinceStart === 25) {
            // Mic stream is stably flowing; allow future route-change recoveries.
            this.microphoneRestartCount = 0;
          }
        },
      );

      void ForefeltSpeech.startLiveAudioAsync(this.currentStartOptions())
        .then(() => {
          if (this.closed) return;
          console.log('[GeminiLive] native_audio_started');
          this.callbacks.onStageTrace?.('native_audio_started');
          this.microphoneMuted = false;
          this.armMicrophoneWatchdog();
          this.maybeCompleteInitialReadiness();
        })
        .catch((err) => {
          console.error('[GeminiLive] native_audio_error', err);
          this.callbacks.onStageTrace?.('native_audio_error');
          this.callbacks.onError('The microphone could not start.');
        });
    }

    const content = message.serverContent;
    if (!content) return;

    const userText = content.inputTranscription?.text?.trim();
    if (userText) {
      this.userActivityObserved = true;

      if (!this.userTurnObserved) {
        this.userTurnObserved = true;
        console.log('[GeminiLive] user_turn_detected');
        this.callbacks.onStageTrace?.('user_turn_detected');
      }

      this.pendingUser = mergeTranscript(this.pendingUser, userText);

      if (!this.actorSpeaking) {
        if (this.localSpeechActive) {
          // Wait for user to pause before switching from hearing to thinking.
          this.emitState('hearing');
        } else {
          this.emitState('thinking');
          // Re-arm with the confirmed-turn timeout since Gemini heard speech.
          this.armThinkingWatchdog();
        }
      }
    }

    const actorText = content.outputTranscription?.text?.trim();
    const allowActorOutput =
      this.userActivityObserved ||
      this.openingPromptSent ||
      this.microphoneChunksSent >= 6;

    if (actorText && allowActorOutput) {
      if (this.openingPromptSent) {
        this.openingResponseStarted = true;
      }
      this.flushUser();
      this.pendingActor = mergeTranscript(this.pendingActor, actorText);
    }

    for (const part of content.modelTurn?.parts ?? []) {
      const audio = part.inlineData;
      if (!audio?.data) continue;

      if (!allowActorOutput) {
        if (!this.ignoredPreUserActorOutput) {
          this.ignoredPreUserActorOutput = true;
          console.warn('[GeminiLive] pre_user_actor_audio_ignored');
          this.callbacks.onStageTrace?.('pre_user_actor_audio_ignored');
        }
        continue;
      }

      if (this.openingPromptSent) {
        this.openingResponseStarted = true;
      }

      if (this.actorTurnCompletePendingDrain) {
        // New actor turn arrived before the previous turn finished draining.
        this.clearPlaybackDrainTimer();
        this.actorTurnCompletePendingDrain = false;
      }

      if (this.actorTurnStartedAt === null) {
        this.actorSpeaking = true;
        this.actorTurnStartedAt = Date.now();
        this.actorAudioRoutedExternally = false;
        this.actorQueuedDurationMs = 0;

        if (this.localSpeechEndTimer) {
          clearTimeout(this.localSpeechEndTimer);
          this.localSpeechEndTimer = null;
        }
        this.localSpeechActive = false;
        this.consecutiveSpeechChunks = 0;

        console.log('[GeminiLive] actor_audio_started');
        this.callbacks.onStageTrace?.('actor_audio_started');
      }

      const sampleRate = playbackRate(audio.mimeType);
      this.actorAudioChunkCount += 1;
      this.actorAudioBase64Characters += audio.data.length;
      this.actorQueuedDurationMs += estimatePcm16DurationMs(
        audio.data.length,
        sampleRate,
      );

      this.emitState('speaking');
      this.callbacks.onActorAudioLevel?.(pcmAudioLevel(audio.data));

      const routedToVisualHuman =
        this.callbacks.onActorAudioChunk?.({
          base64: audio.data,
          sampleRate,
        }) ?? false;

      if (routedToVisualHuman) {
        this.actorAudioRoutedExternally = true;
      } else {
        void ForefeltSpeech.playLiveAudioAsync(audio.data, sampleRate).catch(
          (err) => {
            console.error('[GeminiLive] actor_audio_playback_error', err);
            this.callbacks.onStageTrace?.('actor_audio_playback_error');
            this.callbacks.onError('The actor audio could not be played.');
          },
        );
      }
    }

    if (content.generationComplete) {
      const generationMs =
        this.actorTurnStartedAt === null
          ? null
          : Date.now() - this.actorTurnStartedAt;

      console.log('[GeminiLive] generation_complete', {
        audioChunks: this.actorAudioChunkCount,
        audioBase64Characters: this.actorAudioBase64Characters,
        generationMs,
      });

      this.callbacks.onStageTrace?.(
        `generation_complete:chunks=${this.actorAudioChunkCount}`,
      );

      // Flush any short (<120ms) buffered reply right away without waiting for turnComplete.
      if (!this.actorAudioRoutedExternally && this.actorAudioChunkCount > 0) {
        void ForefeltSpeech.flushLivePlaybackAsync().catch(() => undefined);
      }
    }

    if (content.interrupted) {
      console.log('[GeminiLive] server_interrupted', {
        audioChunks: this.actorAudioChunkCount,
      });

      this.callbacks.onStageTrace?.('server_interrupted');
      this.callbacks.onActorInterrupted?.();
      this.clearPlaybackDrainTimer();
      this.actorTurnCompletePendingDrain = false;
      void ForefeltSpeech.stopLivePlaybackAsync().catch(() => undefined);
      this.flushActor();
      this.resetActorAudioMetrics();
      if (this.openingPromptSent && !this.openingTurnCompleted) {
        this.openingTurnCompleted = true;
      }
      this.userTurnObserved = false;
      this.callbacks.onActorAudioLevel?.(0);
      this.emitState('listening');
      return;
    }

    if (content.turnComplete) {
      const turnMs =
        this.actorTurnStartedAt === null
          ? null
          : Date.now() - this.actorTurnStartedAt;

      console.log('[GeminiLive] turn_complete', {
        audioChunks: this.actorAudioChunkCount,
        audioBase64Characters: this.actorAudioBase64Characters,
        turnMs,
      });

      this.callbacks.onStageTrace?.(
        `turn_complete:chunks=${this.actorAudioChunkCount}`,
      );

      if (this.actorTurnStartedAt !== null) {
        this.callbacks.onActorTurnComplete?.();
      }

      this.flushUser();
      this.flushActor();

      if (this.actorAudioChunkCount === 0 || this.actorAudioRoutedExternally) {
        this.clearPlaybackDrainTimer();
        this.actorTurnCompletePendingDrain = false;
        if (this.openingPromptSent && !this.openingTurnCompleted) {
          this.openingTurnCompleted = true;
        }
        if (this.actorAudioRoutedExternally) {
          this.postPlaybackEchoGuardUntil = Date.now() + POST_PLAYBACK_ECHO_GUARD_MS;
        }
        this.resetActorAudioMetrics();
        this.userTurnObserved = false;
        this.callbacks.onActorAudioLevel?.(0);
        this.emitState('listening');
        return;
      }

      // Keep UI in "speaking" until the queued native audio actually finishes playing
      // so the tail of the AI's voice cannot immediately re-trigger "hearing" -> "thinking".
      this.actorTurnCompletePendingDrain = true;
      void ForefeltSpeech.flushLivePlaybackAsync().catch(() => undefined);

      const elapsedMs =
        this.actorTurnStartedAt === null
          ? 0
          : Date.now() - this.actorTurnStartedAt;
      const estimatedRemainingMs = Math.max(
        450,
        Math.min(8_000, Math.round(this.actorQueuedDurationMs - elapsedMs + 750)),
      );

      this.clearPlaybackDrainTimer();
      this.playbackDrainTimer = setTimeout(() => {
        this.playbackDrainTimer = null;
        if (this.actorTurnCompletePendingDrain) {
          this.completeActorPlaybackDrain();
        }
      }, estimatedRemainingMs);
    }
  }

  private resetActorAudioMetrics() {
    this.actorAudioChunkCount = 0;
    this.actorAudioBase64Characters = 0;
    this.actorQueuedDurationMs = 0;
    this.actorTurnStartedAt = null;
    this.actorAudioRoutedExternally = false;
    this.actorSpeaking = false;
  }

  private recordMicrophoneChunk(base64Characters: number, level: number) {
    const now = Date.now();
    this.microphoneChunkCount += 1;
    this.microphoneBase64Characters += base64Characters;
    this.microphonePeakLevel = Math.max(this.microphonePeakLevel, level);

    if (this.microphoneChunkCount === 1) {
      this.microphoneStartedAt = now;
      this.microphoneLastDiagnosticAt = now;
      console.log('[GeminiLive] microphone_first_chunk', {
        base64Characters,
        level: Number(level.toFixed(3)),
      });
      this.callbacks.onStageTrace?.('microphone_first_chunk');

      if (!this.microphoneReady) {
        this.microphoneReady = true;
        this.maybeCompleteInitialReadiness();
      }
    }

    const inWarmup =
      this.microphoneStartedAt !== null &&
      now - this.microphoneStartedAt < MIC_WARMUP_IGNORE_MS;
    const inEchoGuard = now < this.postPlaybackEchoGuardUntil;

    if (inWarmup) {
      // Calibrate baseline noise floor during initial AEC/AGC settle window
      // without letting startup hardware clicks trigger "hearing" -> "thinking".
      this.noiseFloor = Math.min(
        MAX_NOISE_FLOOR,
        Math.max(MIN_NOISE_FLOOR, this.noiseFloor * 0.8 + Math.min(level, 0.14) * 0.2),
      );
    } else if (
      this.initialReadyStateDelivered &&
      !this.isWaitingForOpeningResponse() &&
      !this.actorSpeaking &&
      !this.microphoneMuted &&
      !inEchoGuard
    ) {
      const startThreshold = Math.max(0.06, this.noiseFloor * 2.5 + 0.022);
      const sustainThreshold = Math.max(0.038, this.noiseFloor * 1.55 + 0.012);

      if (!this.localSpeechActive) {
        if (level >= startThreshold) {
          this.consecutiveSpeechChunks += 1;
          this.microphoneNonSilentChunks += 1;

          if (this.consecutiveSpeechChunks >= SPEECH_START_CONSECUTIVE_CHUNKS) {
            this.localSpeechActive = true;
            this.localSpeechStartedAt = now;
            this.userActivityObserved = true;
            console.log('[GeminiLive] local_speech_started');
            this.callbacks.onStageTrace?.('local_speech_started');
            this.emitState('hearing');
          }
        } else {
          this.consecutiveSpeechChunks = 0;
          this.noiseFloor = Math.min(
            MAX_NOISE_FLOOR,
            Math.max(
              MIN_NOISE_FLOOR,
              this.noiseFloor * 0.94 + Math.min(level, 0.16) * 0.06,
            ),
          );
        }
      } else {
        if (level >= sustainThreshold) {
          this.microphoneNonSilentChunks += 1;
          if (this.localSpeechEndTimer) {
            clearTimeout(this.localSpeechEndTimer);
            this.localSpeechEndTimer = null;
          }

          // If sustained noise never produces inputTranscription, gradually adapt the
          // noise floor upward so continuous fan/traffic noise never pins "Listening".
          if (
            !this.userTurnObserved &&
            now - this.localSpeechStartedAt > CONTINUOUS_NOISE_ADAPT_MS
          ) {
            this.noiseFloor = Math.min(
              MAX_NOISE_FLOOR,
              this.noiseFloor * 0.96 + Math.min(level, 0.16) * 0.04,
            );
          }
        } else if (!this.localSpeechEndTimer) {
          this.localSpeechEndTimer = setTimeout(() => {
            this.localSpeechEndTimer = null;
            if (!this.closed && !this.actorSpeaking && this.localSpeechActive) {
              this.localSpeechActive = false;
              this.consecutiveSpeechChunks = 0;
              console.log('[GeminiLive] local_speech_ended');
              this.callbacks.onStageTrace?.('local_speech_ended');
              this.emitState('thinking');
            }
          }, LOCAL_SPEECH_END_MS);
        }
      }
    }

    if (now - this.microphoneLastDiagnosticAt < MICROPHONE_DIAGNOSTIC_INTERVAL_MS) {
      return;
    }

    this.microphoneLastDiagnosticAt = now;
    console.log('[GeminiLive] microphone_input_summary', {
      chunks: this.microphoneChunkCount,
      sentChunks: this.microphoneChunksSent,
      base64Characters: this.microphoneBase64Characters,
      nonSilentChunks: this.microphoneNonSilentChunks,
      noiseFloor: Number(this.noiseFloor.toFixed(3)),
      peakLevel: Number(this.microphonePeakLevel.toFixed(3)),
    });
    this.microphonePeakLevel = 0;
  }

  private armMicrophoneWatchdog() {
    if (this.microphoneWatchdog) {
      clearTimeout(this.microphoneWatchdog);
    }
    const initialChunkCount = this.microphoneChunkCount;
    this.microphoneWatchdog = setTimeout(() => {
      this.microphoneWatchdog = null;
      if (this.closed) return;
      if (
        this.microphoneMuted ||
        this.microphoneRestarting ||
        this.microphoneChunkCount > initialChunkCount
      ) {
        this.armMicrophoneWatchdog();
        return;
      }

      const canRestart = this.microphoneRestartCount < MAX_MICROPHONE_RESTARTS;
      if (canRestart) {
        console.warn('[GeminiLive] microphone_no_chunks_recovering', {
          attempt: this.microphoneRestartCount + 1,
        });
      } else {
        console.error('[GeminiLive] microphone_no_chunks');
      }
      this.callbacks.onStageTrace?.('microphone_no_chunks');

      if (canRestart) {
        this.microphoneRestartCount += 1;
        void this.restartMicrophoneCapture();
        return;
      }

      this.callbacks.onError('The microphone stopped sending audio.');
    }, MICROPHONE_WATCHDOG_MS);
  }

  private async restartMicrophoneCapture() {
    if (this.microphoneRestarting || this.closed) return;
    this.microphoneRestarting = true;
    try {
      await ForefeltSpeech.stopLiveAudioAsync();
      if (this.closed) return;
      this.microphoneStartedAt = null;
      this.microphoneChunksSinceStart = 0;
      await ForefeltSpeech.startLiveAudioAsync(this.currentStartOptions());
      if (this.closed) return;
      if (this.microphoneMuted) {
        await ForefeltSpeech.setLiveMutedAsync(true);
      }
      console.log('[GeminiLive] microphone_capture_restarted');
      this.callbacks.onStageTrace?.('microphone_capture_restarted');
      this.armMicrophoneWatchdog();
    } catch (error) {
      console.error('[GeminiLive] microphone_restart_failed', error);
      this.callbacks.onStageTrace?.('microphone_restart_failed');
      this.callbacks.onError('The microphone could not recover.');
    } finally {
      this.microphoneRestarting = false;
    }
  }

  private maybeCompleteInitialReadiness() {
    if (
      !this.setupComplete ||
      !this.microphoneReady ||
      this.initialReadyStateDelivered ||
      this.closed ||
      this.socket?.readyState !== WebSocket.OPEN
    ) {
      return;
    }

    this.initialReadyStateDelivered = true;

    const openingPrompt = this.callbacks.openingPrompt?.trim();
    if (openingPrompt && !this.openingPromptSent) {
      this.openingPromptSent = true;
      this.socket.send(
        JSON.stringify({
          clientContent: {
            turns: [
              {
                role: 'user',
                parts: [{ text: openingPrompt }],
              },
            ],
            turnComplete: true,
          },
        }),
      );
      console.log('[GeminiLive] opening_prompt_sent');
      this.callbacks.onStageTrace?.('opening_prompt_sent');
      this.emitState('thinking');
      return;
    }

    this.microphoneMuted = false;
    this.emitState('listening');
  }

  private pushTurn(speaker: RehearsalTurn['speaker'], text: string) {
    const clean = text.trim().slice(0, 1000);
    if (!clean) return;

    const previous = this.turns.at(-1);
    if (previous?.speaker === speaker) {
      previous.text = `${previous.text} ${clean}`.trim().slice(0, 1000);
    } else {
      this.turns.push({ speaker, text: clean });
    }

    this.turns = this.turns.slice(-30);
    this.callbacks.onTurns([...this.turns]);
  }

  private flushUser() {
    this.pushTurn('user', this.pendingUser);
    this.pendingUser = '';
  }

  private flushActor() {
    this.pushTurn('actor', this.pendingActor);
    this.pendingActor = '';
  }

  private flushTurns() {
    this.flushUser();
    this.flushActor();
  }
}
