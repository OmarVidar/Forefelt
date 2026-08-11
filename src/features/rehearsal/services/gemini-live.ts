import ForefeltSpeech from '../../../../modules/forefelt-speech';

import type { RehearsalTurn } from '@/features/rehearsal/model';
import type { LiveTokenResponse } from '@/services/forefelt-api';

type LiveState =
  | 'connecting'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'speaking'
  | 'ended';

const MICROPHONE_WATCHDOG_MS = 2_500;
const MICROPHONE_DIAGNOSTIC_INTERVAL_MS = 5_000;
const LOCAL_SPEECH_LEVEL = 0.045;
const LOCAL_SPEECH_END_MS = 700;

type LiveCallbacks = {
  onState: (state: LiveState) => void;
  onTurns: (turns: RehearsalTurn[]) => void;
  onError: (message: string) => void;
  onStageTrace?: (stage: string) => void;
  onActorAudioLevel?: (level: number) => void;
  onActorAudioChunk?: (audio: { base64: string; sampleRate: number }) => boolean;
  onActorInterrupted?: () => void;
  onActorTurnComplete?: () => void;
  openingPrompt?: string;
  excludeDevelopmentOpeningFromTurns?: boolean;
};

function isBriefDevelopmentIntroReaction(text: string) {
  const normalized = text.trim().toLowerCase();
  if (!normalized || normalized.length > 90) return false;

  return /(?:\b(?:ha(?:ha)+|heh|lol|lmao|funny|fair|okay|alright|true|finally)\b|\[?laugh(?:s|ing)?\]?|you got me|that(?:'s| is) (?:good|wild|funny)|nice one)/u.test(
    normalized,
  );
}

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

    /*
     * Gemini has finished GENERATING the model response.
     *
     * This does not necessarily mean all already-generated
     * audio has finished playing on the device.
     */
    generationComplete?: boolean;

    /*
     * Gemini considers the whole model turn complete.
     */
    turnComplete?: boolean;
  };
};

function mergeTranscript(
  current: string,
  incoming: string,
) {
  if (!incoming) {
    return current;
  }

  if (
    !current ||
    incoming.startsWith(current)
  ) {
    return incoming;
  }

  if (
    current.endsWith(incoming)
  ) {
    return current;
  }

  const separator =
    current.endsWith(' ') ||
    incoming.startsWith(' ')
      ? ''
      : ' ';

  return `${current}${separator}${incoming}`;
}

function playbackRate(
  mimeType: string | undefined,
) {
  const match =
    mimeType?.match(
      /rate=(\d+)/,
    );

  return match
    ? Number(match[1])
    : 24_000;
}

function websocketDataToText(
  data: unknown,
): string | null {
  if (typeof data === 'string') {
    return data;
  }

  if (
    data instanceof ArrayBuffer
  ) {
    return new TextDecoder().decode(
      new Uint8Array(data),
    );
  }

  if (
    ArrayBuffer.isView(data)
  ) {
    return new TextDecoder().decode(
      new Uint8Array(
        data.buffer,
        data.byteOffset,
        data.byteLength,
      ),
    );
  }

  return null;
}

export class GeminiLiveSession {
  private socket: WebSocket | null =
    null;

  private audioSubscription: {
    remove: () => void;
  } | null = null;

  private closed = false;

  private setupComplete = false;

  private connectionTimer:
    | ReturnType<typeof setTimeout>
    | null = null;

  private turns: RehearsalTurn[] =
    [];

  private pendingUser = '';

  private pendingActor = '';

  /*
   * Development creator-intro turns are intentionally kept out of the
   * persisted rehearsal transcript. This makes reports, highlights, timing
   * evidence, and Progress start with the real role-play rather than Omar's
   * optional reaction to the easter egg.
   */
  private developmentOpeningActive = false;

  private developmentOpeningDelivered = false;

  private developmentReactionObserved = false;

  private pendingUserExcluded = false;

  private pendingActorExcluded = false;

  /*
   * Diagnostic counters for the current Gemini actor turn.
   *
   * These do NOT affect playback.
   *
   * They let us distinguish:
   *
   * - Gemini stopped generating
   * - Gemini completed the turn normally
   * - Gemini was interrupted
   * - audio was still being delivered when playback became silent
   */
  private actorAudioChunkCount = 0;

  private actorAudioBase64Characters =
    0;

  private actorTurnStartedAt:
    | number
    | null = null;

  private microphoneChunkCount = 0;

  private microphoneBase64Characters = 0;

  private microphoneChunksSent = 0;

  private microphoneNonSilentChunks = 0;

  private microphonePeakLevel = 0;

  private microphoneLastDiagnosticAt = 0;

  private microphoneRestartAttempted = false;

  private microphoneWatchdog:
    | ReturnType<typeof setTimeout>
    | null = null;

  private localSpeechEndTimer:
    | ReturnType<typeof setTimeout>
    | null = null;

  private actorSpeaking = false;

  private userTurnObserved = false;

  /*
   * Rehearsals start with the human by default. A mode that intentionally
   * supplies an openingPrompt unlocks actor output only after native duplex
   * audio is ready. In every other case, setup-time model audio cannot create
   * a false Speaking state or delay the first real user turn.
   */
  private userActivityObserved = false;

  private ignoredPreUserActorOutput = false;

  private localSpeechActive = false;

  private microphoneMuted = false;

  constructor(
    private readonly provisioning:
      LiveTokenResponse,

    private readonly callbacks:
      LiveCallbacks,
  ) {
    this.developmentOpeningActive =
      callbacks.excludeDevelopmentOpeningFromTurns === true;
  }

  start() {
    console.log(
      '[GeminiLive] live_token_received',
      {
        model:
          this.provisioning.model,

        websocketUrl:
          this.provisioning.websocketUrl,
      },
    );

    this.callbacks.onStageTrace?.(
      'live_token_received',
    );

    if (
      !this.provisioning.websocketUrl.startsWith(
        'wss://generativelanguage.googleapis.com/',
      )
    ) {
      console.error(
        '[GeminiLive] websocket_error: invalid endpoint',
        this.provisioning.websocketUrl,
      );

      this.callbacks.onStageTrace?.(
        'websocket_error: invalid_endpoint',
      );

      throw new Error(
        'Invalid Gemini Live endpoint.',
      );
    }

    this.callbacks.onState(
      'connecting',
    );

    /*
     * 10-second hard connection timeout.
     */
    this.clearConnectionTimer();

    this.connectionTimer =
      setTimeout(() => {
        if (
          !this.setupComplete &&
          !this.closed
        ) {
          console.error(
            '[GeminiLive] timeout_10s: setup_complete missing',
          );

          this.callbacks.onStageTrace?.(
            'timeout_10s: setup_complete_missing',
          );

          this.callbacks.onError(
            'Connection timed out waiting for setup.',
          );

          void this.end();
        }
      }, 10_000);

    /*
     * The token is a resource name such as:
     *
     * authTokens/{value}
     *
     * Preserve the literal slash but URL-encode
     * the opaque token value.
     */
    const rawToken =
      this.provisioning.token;

    const slashIndex =
      rawToken.indexOf('/');

    const encodedToken =
      slashIndex >= 0
        ? `${rawToken.slice(
            0,
            slashIndex + 1,
          )}${encodeURIComponent(
            rawToken.slice(
              slashIndex + 1,
            ),
          )}`
        : encodeURIComponent(
            rawToken,
          );

    const baseUrl =
      this.provisioning
        .websocketUrl;

    const fullUrl =
      baseUrl.includes('?')
        ? `${baseUrl}&access_token=${encodedToken}`
        : `${baseUrl}?access_token=${encodedToken}`;

    /*
     * Structural information only.
     * Never log the actual token.
     */
    console.log(
      '[GeminiLive] websocket_creating token_prefix=' +
        (slashIndex >= 0
          ? rawToken.slice(
              0,
              slashIndex,
            )
          : 'no_slash'),
    );

    this.callbacks.onStageTrace?.(
      'websocket_creating',
    );

    try {
      const socket =
        new WebSocket(fullUrl);

      /*
       * React Native delivers Gemini frames as ArrayBuffer.
       *
       * Keep this. Removing it previously caused setupComplete
       * and serverContent messages to be silently ignored.
       */
      socket.binaryType =
        'arraybuffer';

      this.socket = socket;

      socket.onopen = () => {
        console.log(
          '[GeminiLive] websocket_open',
        );

        this.callbacks.onStageTrace?.(
          'websocket_open',
        );

        if (this.closed) {
          return;
        }

        const modelName =
          this.provisioning.model.startsWith(
            'models/',
          )
            ? this.provisioning.model
            : `models/${this.provisioning.model}`;

        /*
         * BidiGenerateContentConstrained:
         *
         * The ephemeral token already locks generationConfig,
         * systemInstruction, temperature, voice, realtime config,
         * max output tokens, etc.
         *
         * Re-sending those locked fields here can conflict with
         * the token constraints.
         *
         * Send only the model.
         */
        const setupPayload = {
          setup: {
            model: modelName,
          },
        };

        socket.send(
          JSON.stringify(
            setupPayload,
          ),
        );

        console.log(
          '[GeminiLive] setup_sent model=' +
            modelName,
        );

        this.callbacks.onStageTrace?.(
          'setup_sent',
        );
      };

      socket.onmessage = (
        event,
      ) => {
        if (this.closed) {
          return;
        }

        const constructorName =
          event.data &&
          typeof event.data ===
            'object' &&
          'constructor' in event.data
            ? (
                event.data as {
                  constructor?: {
                    name?: string;
                  };
                }
              ).constructor?.name
            : undefined;

        console.log(
          '[GeminiLive] message_raw',
          {
            type:
              typeof event.data,

            constructor:
              constructorName,
          },
        );

        const raw =
          websocketDataToText(
            event.data,
          );

        if (raw === null) {
          console.error(
            '[GeminiLive] unsupported_message_type',
            {
              type:
                typeof event.data,

              constructor:
                constructorName,
            },
          );

          this.callbacks.onStageTrace?.(
            `msg_unsupported:${
              constructorName ??
              typeof event.data
            }`,
          );

          return;
        }

        try {
          const message =
            JSON.parse(
              raw,
            ) as GeminiServerMessage;

          const keys =
            Object.keys(message);

          console.log(
            '[GeminiLive] websocket_message_received',
            keys,
          );

          this.callbacks.onStageTrace?.(
            `msg:${
              keys.join(',') ||
              'empty'
            }`,
          );

          if (message.error) {
            const code =
              message.error.code ??
              'unknown';

            const status =
              message.error.status ??
              'unknown';

            const safeMessage =
              (
                message.error
                  .message ?? ''
              ).slice(0, 160);

            console.error(
              '[GeminiLive] server_error',
              {
                code,
                status,
                message:
                  safeMessage,
              },
            );

            this.callbacks.onStageTrace?.(
              `server_error:${code}:${status}`,
            );

            this.callbacks.onError(
              'The rehearsal service returned an error.',
            );

            return;
          }

          this.handleMessage(
            message,
          );
        } catch (err) {
          console.error(
            '[GeminiLive] websocket_error: parse_error',
            err,
          );

          this.callbacks.onStageTrace?.(
            'msg_parse_error',
          );
        }
      };

      socket.onerror = (
        event: unknown,
      ) => {
        console.error(
          '[GeminiLive] websocket_error',
          event,
        );

        this.callbacks.onStageTrace?.(
          'websocket_error',
        );

        if (!this.closed) {
          this.callbacks.onError(
            'The rehearsal connection was interrupted.',
          );
        }
      };

      socket.onclose = (
        event: {
          code?: number;
          reason?: string;
          wasClean?: boolean;
        },
      ) => {
        const code =
          event.code ?? 1005;

        const reason =
          (
            event.reason ?? ''
          ).slice(0, 200);

        const wasSetupComplete =
          this.setupComplete;

        console.log(
          '[GeminiLive] websocket_close',
          {
            code,
            reason,

            wasClean:
              event.wasClean,

            setupCompleteBeforeClose:
              wasSetupComplete,
          },
        );

        this.callbacks.onStageTrace?.(
          `close:${code}${
            reason
              ? ` ${reason.slice(
                  0,
                  60,
                )}`
              : ''
          }`,
        );

        if (this.closed) {
          return;
        }

        this.closed = true;

        this.clearConnectionTimer();

        void ForefeltSpeech.stopLiveAudioAsync();

        this.audioSubscription?.remove();

        this.audioSubscription =
          null;

        this.clearMicrophoneTimers();

        this.flushTurns();

        this.resetActorAudioMetrics();

        this.callbacks.onState(
          'ended',
        );

        if (code !== 1000) {
          this.callbacks.onError(
            `Connection closed (code ${code}${
              reason
                ? `: ${reason}`
                : ''
            }).`,
          );
        }
      };
    } catch (err) {
      console.error(
        '[GeminiLive] websocket_error: creation_exception',
        err,
      );

      this.clearConnectionTimer();

      this.callbacks.onStageTrace?.(
        'websocket_error: creation_exception',
      );

      this.callbacks.onError(
        'Failed to create WebSocket connection.',
      );

      this.callbacks.onState(
        'ended',
      );
    }
  }

  async setMuted(
    muted: boolean,
  ) {
    if (
      !this.setupComplete ||
      this.closed
    ) {
      return;
    }

    await ForefeltSpeech.setLiveMutedAsync(muted);
    this.microphoneMuted = muted;
    if (muted) {
      if (this.microphoneWatchdog) clearTimeout(this.microphoneWatchdog);
      this.microphoneWatchdog = null;
    } else {
      this.armMicrophoneWatchdog(!this.microphoneRestartAttempted);
    }
  }

  async end() {
    if (this.closed) {
      return this.turns;
    }

    this.closed = true;

    this.clearConnectionTimer();

    this.flushTurns();

    this.resetActorAudioMetrics();

    this.audioSubscription?.remove();

    this.audioSubscription =
      null;

    this.clearMicrophoneTimers();

    await ForefeltSpeech.stopLiveAudioAsync().catch(
      () => undefined,
    );

    if (
      this.socket?.readyState ===
      WebSocket.OPEN
    ) {
      this.socket.close(1000);
    }

    this.socket = null;

    this.callbacks.onState(
      'ended',
    );

    return this.turns;
  }

  private clearConnectionTimer() {
    if (
      this.connectionTimer
    ) {
      clearTimeout(
        this.connectionTimer,
      );

      this.connectionTimer =
        null;
    }
  }

  private handleMessage(
    message: GeminiServerMessage,
  ) {
    /*
     * Initial Gemini handshake.
     */
    if (
      message.setupComplete &&
      !this.setupComplete
    ) {
      console.log(
        '[GeminiLive] setup_complete',
      );

      this.callbacks.onStageTrace?.(
        'setup_complete',
      );

      this.setupComplete = true;

      this.clearConnectionTimer();

      console.log(
        '[GeminiLive] native_audio_starting',
      );

      this.callbacks.onStageTrace?.(
        'native_audio_starting',
      );

      this.audioSubscription =
        ForefeltSpeech.addListener(
          'onLiveAudioChunk',
          ({ data }) => {
            const level = pcmAudioLevel(data);
            this.recordMicrophoneChunk(data.length, level);

            const socket =
              this.socket;

            if (
              this.closed ||
              !socket ||
              socket.readyState !==
                WebSocket.OPEN ||
              socket.bufferedAmount >
                512_000
            ) {
              return;
            }

            socket.send(
              JSON.stringify({
                realtimeInput: {
                  audio: {
                    data,

                    mimeType:
                      'audio/pcm;rate=16000',
                  },
                },
              }),
            );

            this.microphoneChunksSent += 1;
            if (this.microphoneChunksSent === 1) {
              console.log('[GeminiLive] input_audio_first_sent');
              this.callbacks.onStageTrace?.('input_audio_first_sent');
            }

          },
        );

      void ForefeltSpeech.startLiveAudioAsync()
        .then(() => {
          console.log(
            '[GeminiLive] native_audio_started',
          );

          this.callbacks.onStageTrace?.(
            'native_audio_started',
          );

          this.armMicrophoneWatchdog(true);

          this.microphoneMuted = false;

          this.callbacks.onState(
            'listening',
          );

          const openingPrompt = this.callbacks.openingPrompt?.trim();
          if (openingPrompt && this.socket?.readyState === WebSocket.OPEN) {
            /*
             * Gemini 3.1 uses realtimeInput.text for conversational text
             * after setup. Send the debrief opener only after native duplex
             * audio is ready so the first response is audible, not merely a
             * transient Speaking state.
             */
            this.userActivityObserved = true;
            this.socket.send(JSON.stringify({
              realtimeInput: {
                text: openingPrompt,
              },
            }));
            console.log('[GeminiLive] opening_prompt_sent');
            this.callbacks.onStageTrace?.('opening_prompt_sent');
            this.callbacks.onState('thinking');
          }
        })
        .catch((err) => {
          console.error(
            '[GeminiLive] native_audio_error',
            err,
          );

          this.callbacks.onStageTrace?.(
            'native_audio_error',
          );

          this.callbacks.onError(
            'The microphone could not start.',
          );
        });
    }

    const content =
      message.serverContent;

    if (!content) {
      return;
    }

    /*
     * User transcription.
     */
    const userText =
      content.inputTranscription
        ?.text?.trim();

    if (userText) {
      this.userActivityObserved = true;

      if (
        this.developmentOpeningActive &&
        this.developmentOpeningDelivered
      ) {
        const candidate = mergeTranscript(
          this.pendingUser,
          userText,
        );

        if (isBriefDevelopmentIntroReaction(candidate)) {
          this.developmentReactionObserved = true;
          this.pendingUserExcluded = true;
        } else {
          /*
           * The first substantive response is rehearsal evidence. Drop any
           * short meta fragment accumulated before it, then begin the real
           * transcript with this utterance.
           */
          this.developmentOpeningActive = false;
          this.pendingUser = '';
          this.pendingUserExcluded = false;
          console.log('[GeminiLive] development_intro_complete');
          this.callbacks.onStageTrace?.('development_intro_complete');
        }
      } else if (this.developmentOpeningActive) {
        this.pendingUserExcluded = true;
      }

      if (!this.userTurnObserved) {
        this.userTurnObserved = true;
        console.log(
          '[GeminiLive] user_turn_detected',
        );
        this.callbacks.onStageTrace?.(
          'user_turn_detected',
        );
      }

      this.pendingUser =
        mergeTranscript(
          this.pendingUser,
          userText,
        );

      if (!this.actorSpeaking) {
        this.callbacks.onState(
          'thinking',
        );
      }
    }

    /*
     * Actor transcription.
     */
    const actorText =
      content.outputTranscription
        ?.text?.trim();

    if (actorText && this.userActivityObserved) {
      /*
       * Once Gemini starts answering,
       * the user's pending turn is complete.
       */
      this.flushUser();

      this.pendingActor =
        mergeTranscript(
          this.pendingActor,
          actorText,
        );

      if (this.developmentOpeningActive) {
        this.pendingActorExcluded = true;
      }
    }

    /*
     * Gemini audio chunks.
     */
    for (
      const part of
      content.modelTurn?.parts ??
      []
    ) {
      const audio =
        part.inlineData;

      if (!audio?.data) {
        continue;
      }

      if (!this.userActivityObserved) {
        if (!this.ignoredPreUserActorOutput) {
          this.ignoredPreUserActorOutput = true;
          console.warn('[GeminiLive] pre_user_actor_audio_ignored');
          this.callbacks.onStageTrace?.('pre_user_actor_audio_ignored');
        }
        continue;
      }

      /*
       * First audio chunk marks the start of this actor turn
       * for diagnostics.
       */
      if (
        this.actorTurnStartedAt ===
        null
      ) {
        this.actorSpeaking = true;
        this.actorTurnStartedAt =
          Date.now();

        console.log(
          '[GeminiLive] actor_audio_started',
        );

        this.callbacks.onStageTrace?.(
          'actor_audio_started',
        );
      }

      this.actorAudioChunkCount +=
        1;

      this.actorAudioBase64Characters +=
        audio.data.length;

      this.callbacks.onState(
        'speaking',
      );

      this.callbacks.onActorAudioLevel?.(
        pcmAudioLevel(audio.data),
      );

      const sampleRate = playbackRate(audio.mimeType);
      const routedToVisualHuman = this.callbacks.onActorAudioChunk?.({
        base64: audio.data,
        sampleRate,
      }) ?? false;

      /*
       * Voice Call keeps Forefelt's proven native playback path. Video Call
       * also forwards this exact PCM to its visual renderer, but returns false
       * so Forefelt's native duplex audio path remains responsible for both
       * microphone capture and actor playback.
       */
      if (!routedToVisualHuman) {
        void ForefeltSpeech.playLiveAudioAsync(audio.data, sampleRate).catch((err) => {
          console.error('[GeminiLive] actor_audio_playback_error', err);
          this.callbacks.onStageTrace?.('actor_audio_playback_error');
          this.callbacks.onError('The actor audio could not be played.');
        });
      }
    }

    /*
     * generationComplete means Gemini has finished producing
     * this response.
     *
     * IMPORTANT:
     *
     * Do NOT stop playback.
     * Do NOT switch to listening.
     * Do NOT flush/reset audio here.
     *
     * Already-generated PCM may still be queued for playback.
     */
    if (
      content.generationComplete
    ) {
      const generationMs =
        this.actorTurnStartedAt ===
        null
          ? null
          : Date.now() -
            this.actorTurnStartedAt;

      console.log(
        '[GeminiLive] generation_complete',
        {
          audioChunks:
            this.actorAudioChunkCount,

          audioBase64Characters:
            this
              .actorAudioBase64Characters,

          generationMs,
        },
      );

      this.callbacks.onStageTrace?.(
        `generation_complete:chunks=${this.actorAudioChunkCount}`,
      );
    }

    /*
     * Interruption.
     *
     * Current backend uses NO_INTERRUPTION, so seeing this
     * during normal actor speech is especially important.
     */
    if (content.interrupted) {
      console.log(
        '[GeminiLive] server_interrupted',
        {
          audioChunks:
            this.actorAudioChunkCount,
        },
      );

      this.callbacks.onStageTrace?.(
        'server_interrupted',
      );

      this.callbacks.onActorInterrupted?.();
      void ForefeltSpeech.stopLivePlaybackAsync();

      this.flushActor();
      this.advanceDevelopmentOpeningAfterActorTurn();

      this.resetActorAudioMetrics();

      this.callbacks.onState(
        'listening',
      );

      return;
    }

    /*
     * Entire Gemini turn is complete.
     *
     * This remains the point where Forefelt transitions back
     * to listening.
     */
    if (content.turnComplete) {
      const turnMs =
        this.actorTurnStartedAt ===
        null
          ? null
          : Date.now() -
            this.actorTurnStartedAt;

      console.log(
        '[GeminiLive] turn_complete',
        {
          audioChunks:
            this.actorAudioChunkCount,

          audioBase64Characters:
            this
              .actorAudioBase64Characters,

          turnMs,
        },
      );

      this.callbacks.onStageTrace?.(
        `turn_complete:chunks=${this.actorAudioChunkCount}`,
      );

      if (this.actorTurnStartedAt !== null) {
        this.callbacks.onActorTurnComplete?.();
      }

      this.flushUser();

      this.flushActor();

      this.advanceDevelopmentOpeningAfterActorTurn();

      this.resetActorAudioMetrics();

      this.userTurnObserved = false;

      this.callbacks.onState(
        'listening',
      );
    }
  }

  private resetActorAudioMetrics() {
    this.actorAudioChunkCount = 0;

    this.actorAudioBase64Characters =
      0;

    this.actorTurnStartedAt =
      null;

    this.actorSpeaking = false;
  }

  private advanceDevelopmentOpeningAfterActorTurn() {
    if (!this.developmentOpeningActive) return;

    if (!this.developmentOpeningDelivered) {
      this.developmentOpeningDelivered = true;
      console.log('[GeminiLive] development_intro_delivered');
      this.callbacks.onStageTrace?.('development_intro_delivered');
      return;
    }

    if (this.developmentReactionObserved) {
      this.developmentOpeningActive = false;
      console.log('[GeminiLive] development_intro_complete');
      this.callbacks.onStageTrace?.('development_intro_complete');
    }
  }

  private recordMicrophoneChunk(
    base64Characters: number,
    level: number,
  ) {
    this.microphoneChunkCount += 1;
    this.microphoneBase64Characters += base64Characters;
    this.microphonePeakLevel = Math.max(this.microphonePeakLevel, level);

    if (level >= LOCAL_SPEECH_LEVEL) {
      this.microphoneNonSilentChunks += 1;
      this.userActivityObserved = true;
      if (!this.actorSpeaking) {
        if (!this.localSpeechActive) {
          this.localSpeechActive = true;
          console.log('[GeminiLive] local_speech_started');
          this.callbacks.onStageTrace?.('local_speech_started');
          this.callbacks.onState('hearing');
        }
        if (this.localSpeechEndTimer) clearTimeout(this.localSpeechEndTimer);
        this.localSpeechEndTimer = setTimeout(() => {
          this.localSpeechEndTimer = null;
          if (!this.closed && !this.actorSpeaking) {
            this.localSpeechActive = false;
            console.log('[GeminiLive] local_speech_ended');
            this.callbacks.onStageTrace?.('local_speech_ended');
            this.callbacks.onState('thinking');
          }
        }, LOCAL_SPEECH_END_MS);
      }
    }

    if (this.microphoneChunkCount === 1) {
      console.log('[GeminiLive] microphone_first_chunk', {
        base64Characters,
        level: Number(level.toFixed(3)),
      });
      this.callbacks.onStageTrace?.('microphone_first_chunk');
      this.microphoneLastDiagnosticAt = Date.now();
    }

    const now = Date.now();
    if (now - this.microphoneLastDiagnosticAt < MICROPHONE_DIAGNOSTIC_INTERVAL_MS) {
      return;
    }

    this.microphoneLastDiagnosticAt = now;
    console.log('[GeminiLive] microphone_input_summary', {
      chunks: this.microphoneChunkCount,
      sentChunks: this.microphoneChunksSent,
      base64Characters: this.microphoneBase64Characters,
      nonSilentChunks: this.microphoneNonSilentChunks,
      peakLevel: Number(this.microphonePeakLevel.toFixed(3)),
    });
    this.microphonePeakLevel = 0;
  }

  private armMicrophoneWatchdog(allowRestart: boolean) {
    if (this.microphoneWatchdog) clearTimeout(this.microphoneWatchdog);
    const initialChunkCount = this.microphoneChunkCount;
    this.microphoneWatchdog = setTimeout(() => {
      this.microphoneWatchdog = null;
      if (this.closed) return;
      if (this.microphoneMuted || this.microphoneChunkCount > initialChunkCount) {
        this.armMicrophoneWatchdog(allowRestart);
        return;
      }

      if (allowRestart) {
        console.warn('[GeminiLive] microphone_no_chunks_recovering');
      } else {
        console.error('[GeminiLive] microphone_no_chunks');
      }
      this.callbacks.onStageTrace?.('microphone_no_chunks');

      if (allowRestart && !this.microphoneRestartAttempted) {
        this.microphoneRestartAttempted = true;
        void this.restartMicrophoneCapture();
        return;
      }

      this.callbacks.onError('The microphone stopped sending audio.');
    }, MICROPHONE_WATCHDOG_MS);
  }

  private async restartMicrophoneCapture() {
    try {
      await ForefeltSpeech.stopLiveAudioAsync();
      if (this.closed) return;
      await ForefeltSpeech.startLiveAudioAsync();
      console.log('[GeminiLive] microphone_capture_restarted');
      this.callbacks.onStageTrace?.('microphone_capture_restarted');
      this.armMicrophoneWatchdog(false);
    } catch (error) {
      console.error('[GeminiLive] microphone_restart_failed', error);
      this.callbacks.onStageTrace?.('microphone_restart_failed');
      this.callbacks.onError('The microphone could not recover.');
    }
  }

  private clearMicrophoneTimers() {
    if (this.microphoneWatchdog) clearTimeout(this.microphoneWatchdog);
    if (this.localSpeechEndTimer) clearTimeout(this.localSpeechEndTimer);
    this.microphoneWatchdog = null;
    this.localSpeechEndTimer = null;
    this.localSpeechActive = false;
  }

  private pushTurn(
    speaker:
      RehearsalTurn['speaker'],

    text: string,
  ) {
    const clean =
      text
        .trim()
        .slice(0, 1000);

    if (!clean) {
      return;
    }

    const previous =
      this.turns.at(-1);

    if (
      previous?.speaker ===
      speaker
    ) {
      previous.text =
        `${previous.text} ${clean}`
          .trim()
          .slice(0, 1000);
    } else {
      this.turns.push({
        speaker,
        text: clean,
      });
    }

    this.turns =
      this.turns.slice(-30);

    this.callbacks.onTurns([
      ...this.turns,
    ]);
  }

  private flushUser() {
    if (!this.pendingUserExcluded) {
      this.pushTurn(
        'user',
        this.pendingUser,
      );
    }

    this.pendingUser = '';
    this.pendingUserExcluded = false;
  }

  private flushActor() {
    if (!this.pendingActorExcluded) {
      this.pushTurn(
        'actor',
        this.pendingActor,
      );
    }

    this.pendingActor = '';
    this.pendingActorExcluded = false;
  }

  private flushTurns() {
    this.flushUser();
    this.flushActor();
  }
}
