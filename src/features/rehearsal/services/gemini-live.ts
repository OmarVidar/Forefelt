import ForefeltSpeech from '../../../../modules/forefelt-speech';

import type { RehearsalTurn } from '@/features/rehearsal/model';
import type { LiveTokenResponse } from '@/services/forefelt-api';

type LiveState = 'connecting' | 'listening' | 'speaking' | 'ended';

type LiveCallbacks = {
  onState: (state: LiveState) => void;
  onTurns: (turns: RehearsalTurn[]) => void;
  onError: (message: string) => void;
  onStageTrace?: (stage: string) => void;
};

type GeminiServerMessage = {
  setupComplete?: Record<string, never>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
    serverContent?: {
    modelTurn?: {
      parts?: { inlineData?: { data?: string; mimeType?: string } }[];
    };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    interrupted?: boolean;
    turnComplete?: boolean;
  };
};

function mergeTranscript(current: string, incoming: string) {
  if (!incoming) return current;
  if (!current || incoming.startsWith(current)) return incoming;
  if (current.endsWith(incoming)) return current;
  const separator = current.endsWith(' ') || incoming.startsWith(' ') ? '' : ' ';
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
  private closed = false;
  private setupComplete = false;
  private connectionTimer: ReturnType<typeof setTimeout> | null = null;
  private turns: RehearsalTurn[] = [];
  private pendingUser = '';
  private pendingActor = '';

  constructor(
    private readonly provisioning: LiveTokenResponse,
    private readonly callbacks: LiveCallbacks,
  ) {}

  start() {
    console.log('[GeminiLive] live_token_received', {
      model: this.provisioning.model,
      websocketUrl: this.provisioning.websocketUrl,
    });
    this.callbacks.onStageTrace?.('live_token_received');

    if (
      !this.provisioning.websocketUrl.startsWith('wss://generativelanguage.googleapis.com/')
    ) {
      console.error('[GeminiLive] websocket_error: invalid endpoint', this.provisioning.websocketUrl);
      this.callbacks.onStageTrace?.('websocket_error: invalid_endpoint');
      throw new Error('Invalid Gemini Live endpoint.');
    }

    this.callbacks.onState('connecting');

    // 10-second hard connection timeout
    this.clearConnectionTimer();
    this.connectionTimer = setTimeout(() => {
      if (!this.setupComplete && !this.closed) {
        console.error('[GeminiLive] timeout_10s: setup_complete missing');
        this.callbacks.onStageTrace?.('timeout_10s: setup_complete_missing');
        this.callbacks.onError('Connection timed out waiting for setup.');
        void this.end();
      }
    }, 10_000);

    // The token is a resource name like 'authTokens/{value}'.
    // We must preserve the literal '/' separator but must URL-encode the value
    // portion — if it contains '+' or '=' (common in opaque tokens), raw string
    // concatenation corrupts the query parameter and Gemini silently ignores the session.
    const rawToken = this.provisioning.token;
    const slashIndex = rawToken.indexOf('/');
    const encodedToken =
      slashIndex >= 0
        ? `${rawToken.slice(0, slashIndex + 1)}${encodeURIComponent(rawToken.slice(slashIndex + 1))}`
        : encodeURIComponent(rawToken);

    const baseUrl = this.provisioning.websocketUrl;
    const fullUrl = baseUrl.includes('?')
      ? `${baseUrl}&access_token=${encodedToken}`
      : `${baseUrl}?access_token=${encodedToken}`;

    // Structural log only — never log the token value.
    console.log('[GeminiLive] websocket_creating token_prefix=' + (slashIndex >= 0 ? rawToken.slice(0, slashIndex) : 'no_slash'));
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

        // BidiGenerateContentConstrained: the ephemeral token already locks
        // generationConfig, systemInstruction, temperature, etc. via
        // liveConnectConstraints. Sending those fields again in the client
        // setup message conflicts with the locked constraints and causes
        // Gemini to silently close the connection without sending setupComplete.
        // Send only the required `model` field.
        const setupPayload = {
          setup: {
            model: modelName,
          },
        };
        socket.send(JSON.stringify(setupPayload));
        // Log after send so trace order matches actual execution.
        console.log('[GeminiLive] setup_sent model=' + modelName);
        this.callbacks.onStageTrace?.('setup_sent');
      };

        socket.onmessage = (event) => {
          if (this.closed) return;

          const constructorName =
            event.data &&
            typeof event.data === 'object' &&
            'constructor' in event.data
              ? (event.data as { constructor?: { name?: string } }).constructor?.name
              : undefined;

          console.log('[GeminiLive] message_raw', {
            type: typeof event.data,
            constructor: constructorName,
          });

          const raw = websocketDataToText(event.data);

          if (raw === null) {
            console.error('[GeminiLive] unsupported_message_type', {
              type: typeof event.data,
              constructor: constructorName,
            });
            this.callbacks.onStageTrace?.(
              `msg_unsupported:${constructorName ?? typeof event.data}`,
            );
            return;
          }

          try {
            const message = JSON.parse(raw) as GeminiServerMessage;
            const keys = Object.keys(message);

            console.log('[GeminiLive] websocket_message_received', keys);
            this.callbacks.onStageTrace?.(`msg:${keys.join(',') || 'empty'}`);

            if (message.error) {
              const code = message.error.code ?? 'unknown';
              const status = message.error.status ?? 'unknown';
              const safeMessage = (message.error.message ?? '').slice(0, 160);

              console.error('[GeminiLive] server_error', {
                code,
                status,
                message: safeMessage,
              });

              this.callbacks.onStageTrace?.(
                `server_error:${code}:${status}`,
              );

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

      socket.onclose = (event: { code?: number; reason?: string; wasClean?: boolean }) => {
        const code = event.code ?? 1005;
        const reason = (event.reason ?? '').slice(0, 200);
        const wasSetupComplete = this.setupComplete;
        console.log('[GeminiLive] websocket_close', {
          code,
          reason,
          wasClean: event.wasClean,
          setupCompleteBeforeClose: wasSetupComplete,
        });
        this.callbacks.onStageTrace?.(`close:${code}${reason ? ' ' + reason.slice(0, 60) : ''}`); 
        if (this.closed) return;
        this.closed = true;
        this.clearConnectionTimer();
        void ForefeltSpeech.stopLiveAudioAsync();
        this.audioSubscription?.remove();
        this.audioSubscription = null;
        this.flushTurns();
        this.callbacks.onState('ended');
        if (code !== 1000) {
          this.callbacks.onError(
            `Connection closed (code ${code}${reason ? `: ${reason}` : ''}).`,
          );
        }
      };
    } catch (err) {
      console.error('[GeminiLive] websocket_error: creation_exception', err);
      this.clearConnectionTimer();
      this.callbacks.onStageTrace?.('websocket_error: creation_exception');
      this.callbacks.onError('Failed to create WebSocket connection.');
      this.callbacks.onState('ended');
    }
  }

  async setMuted(muted: boolean) {
    if (!this.setupComplete || this.closed) return;
    await ForefeltSpeech.setLiveMutedAsync(muted);
  }

  async end() {
    if (this.closed) return this.turns;
    this.closed = true;
    this.clearConnectionTimer();
    this.flushTurns();
    this.audioSubscription?.remove();
    this.audioSubscription = null;
    await ForefeltSpeech.stopLiveAudioAsync().catch(() => undefined);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.close(1000);
    this.socket = null;
    this.callbacks.onState('ended');
    return this.turns;
  }

  private clearConnectionTimer() {
    if (this.connectionTimer) {
      clearTimeout(this.connectionTimer);
      this.connectionTimer = null;
    }
  }

  private handleMessage(message: GeminiServerMessage) {
    if (message.setupComplete && !this.setupComplete) {
      console.log('[GeminiLive] setup_complete');
      this.callbacks.onStageTrace?.('setup_complete');
      this.setupComplete = true;
      this.clearConnectionTimer();

      console.log('[GeminiLive] native_audio_starting');
      this.callbacks.onStageTrace?.('native_audio_starting');

      this.audioSubscription = ForefeltSpeech.addListener('onLiveAudioChunk', ({ data }) => {
        const socket = this.socket;
        if (
          this.closed ||
          !socket ||
          socket.readyState !== WebSocket.OPEN ||
          socket.bufferedAmount > 512_000
        ) {
          return;
        }
        socket.send(
          JSON.stringify({
            realtimeInput: {
              audio: { data, mimeType: 'audio/pcm;rate=16000' },
            },
          }),
        );
      });

      void ForefeltSpeech.startLiveAudioAsync()
        .then(() => {
          console.log('[GeminiLive] native_audio_started');
          this.callbacks.onStageTrace?.('native_audio_started');
          this.callbacks.onState('listening');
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
    if (userText) this.pendingUser = mergeTranscript(this.pendingUser, userText);

    const actorText = content.outputTranscription?.text?.trim();
    if (actorText) {
      this.flushUser();
      this.pendingActor = mergeTranscript(this.pendingActor, actorText);
    }

    for (const part of content.modelTurn?.parts ?? []) {
      const audio = part.inlineData;
      if (!audio?.data) continue;
      this.callbacks.onState('speaking');
      void ForefeltSpeech.playLiveAudioAsync(audio.data, playbackRate(audio.mimeType)).catch(() => {
        this.callbacks.onError('The actor audio could not be played.');
      });
    }

      if (content.interrupted) {
        console.log('[GeminiLive] server_interrupted');
        this.callbacks.onStageTrace?.('server_interrupted');

        void ForefeltSpeech.stopLivePlaybackAsync();
      this.flushActor();
      this.callbacks.onState('listening');
    } else if (content.turnComplete) {
      this.flushUser();
      this.flushActor();
      this.callbacks.onState('listening');
    }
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
