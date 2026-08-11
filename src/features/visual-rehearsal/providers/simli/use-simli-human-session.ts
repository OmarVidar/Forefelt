import { useCallback, useEffect, useRef, useState } from 'react';

import { SimliAudioBridge } from '@/features/visual-rehearsal/providers/simli/simli-audio-bridge';
import { SimliHumanRenderer } from '@/features/visual-rehearsal/providers/simli/simli-human-renderer';
import type {
  VisualHumanRenderer,
  VisualHumanRendererState,
} from '@/features/visual-rehearsal/renderer/visual-human-renderer';
import type { HumanBehaviorState } from '@/features/visual-rehearsal/types';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

export function useSimliHumanSession({
  simulationToken,
  behavior,
}: {
  simulationToken: string | null | undefined;
  behavior: HumanBehaviorState;
}) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<VisualHumanRendererState>(
    simulationToken ? 'connecting' : 'failed',
  );
  const [streamURL, setStreamURL] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    simulationToken ? null : 'This video rehearsal needs a fresh setup.',
  );
  const [visualVariantId, setVisualVariantId] = useState<string | null>(null);
  const rendererRef = useRef<VisualHumanRenderer | null>(null);
  const bridgeRef = useRef<SimliAudioBridge | null>(null);
  const readyRef = useRef(false);

  useEffect(() => {
    if (!simulationToken) return;

    let disposed = false;
    debugVisual('starting');
    queueMicrotask(() => {
      if (disposed) return;
      setState('connecting');
      setError(null);
      setStreamURL(null);
    });

    const renderer = new SimliHumanRenderer({
      onRemoteStream: (nextURL) => {
        if (!disposed) setStreamURL(nextURL);
      },
      onState: (nextState) => {
        readyRef.current = nextState === 'ready';
        if (!disposed) setState(nextState);
        if (nextState === 'ready') analytics.track('simli_session_created');
      },
      onError: (message) => {
        if (!disposed) setError(message);
        analytics.track('simli_session_failed');
      },
    });
    rendererRef.current = renderer;
    bridgeRef.current = new SimliAudioBridge(renderer);

    void forefeltApi
      .issueSimliSession(simulationToken)
      .then(async (provisioning) => {
        if (disposed) return;
        debugVisual('session_response_received', {
          cacheKind: provisioning.cacheKind,
          iceServerCount: provisioning.iceServers.length,
        });
        setVisualVariantId(provisioning.visualVariantId);
        if (provisioning.cacheKind === 'identity_variant') {
          analytics.track('simli_face_cache_hit');
        }
        await renderer.start(provisioning);
      })
      .catch((cause: unknown) => {
        if (disposed) return;
        debugVisual('session_start_failed', {
          code: cause instanceof ForefeltApiError ? cause.code : undefined,
          errorType: cause instanceof Error ? cause.name : 'unknown',
          status: cause instanceof ForefeltApiError ? cause.status : undefined,
        });
        readyRef.current = false;
        setState('failed');
        setError('The visual rehearsal could not connect.');
        analytics.track('simli_session_failed');
        renderer.dispose();
      });

    return () => {
      disposed = true;
      readyRef.current = false;
      bridgeRef.current = null;
      rendererRef.current = null;
      renderer.dispose();
    };
  }, [attempt, simulationToken]);

  useEffect(() => {
    rendererRef.current?.setBehaviorState(behavior);
  }, [behavior]);

  const pushActorAudio = useCallback((audio: { base64: string; sampleRate: number }) => {
    if (!readyRef.current || !bridgeRef.current) return false;
    bridgeRef.current.push(audio.base64, audio.sampleRate);
    // Simli consumes this PCM for lip sync. Returning false deliberately keeps
    // playback in ForefeltSpeech, which is also capturing the user's microphone.
    return false;
  }, []);

  const interruptActor = useCallback(() => bridgeRef.current?.clear(), []);
  const completeActorTurn = useCallback(() => bridgeRef.current?.flush(), []);
  const stop = useCallback(async () => {
    readyRef.current = false;
    bridgeRef.current?.clear();
    await rendererRef.current?.stop();
  }, []);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return {
    completeActorTurn,
    error,
    interruptActor,
    pushActorAudio,
    ready: state === 'ready' && Boolean(streamURL),
    retry,
    state,
    stop,
    streamURL,
    visualVariantId,
  };
}

function debugVisual(event: string, details?: Record<string, unknown>) {
  if (!__DEV__) return;
  if (details) {
    console.info(`[VisualRehearsal] ${event}`, details);
    return;
  }
  console.info(`[VisualRehearsal] ${event}`);
}
