import { useCallback, useEffect, useRef, useState } from 'react';

import { BeyondPresenceAudioBridge } from '@/features/visual-rehearsal/providers/beyond-presence/beyond-presence-audio-bridge';
import { BeyondPresenceHumanRenderer } from '@/features/visual-rehearsal/providers/beyond-presence/beyond-presence-human-renderer';
import type {
  VisualHumanRenderer,
  VisualHumanRendererState,
} from '@/features/visual-rehearsal/renderer/visual-human-renderer';
import type { HumanBehaviorState } from '@/features/visual-rehearsal/types';
import { analytics } from '@/services/analytics';
import { forefeltApi, type BeyondPresenceSessionResponse } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

export function useBeyondPresenceSession({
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
  const bridgeRef = useRef<BeyondPresenceAudioBridge | null>(null);
  const provisioningRef = useRef<BeyondPresenceSessionResponse | null>(null);
  const readyRef = useRef(false);
  const endedTokensRef = useRef(new Set<string>());

  const endProvisioning = useCallback(async (provisioning: BeyondPresenceSessionResponse | null) => {
    if (!provisioning || endedTokensRef.current.has(provisioning.teardownToken)) return;
    endedTokensRef.current.add(provisioning.teardownToken);
    await forefeltApi.endVisualHumanSession(provisioning.teardownToken).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!simulationToken) return;
    let disposed = false;
    debugVisual('starting', { provider: 'beyond_presence' });
    queueMicrotask(() => {
      if (disposed) return;
      setState('connecting');
      setError(null);
      setStreamURL(null);
    });

    const renderer = new BeyondPresenceHumanRenderer({
      onRemoteStream: (nextURL) => {
        if (!disposed) setStreamURL(nextURL);
      },
      onRemoteSpeechStarted: () => bridgeRef.current?.startSynchronizedPlayback(),
      onRemotePlaybackFinished: () => bridgeRef.current?.finishTurn(),
      onState: (nextState) => {
        readyRef.current = nextState === 'ready';
        if (!disposed) setState(nextState);
        if (nextState === 'ready') analytics.track('visual_provider_session_started');
      },
      onError: (message) => {
        if (!disposed) setError(message);
        analytics.track('visual_provider_session_failed');
        void endProvisioning(provisioningRef.current);
      },
    });
    rendererRef.current = renderer;
    bridgeRef.current = new BeyondPresenceAudioBridge(renderer, () => {
      if (!disposed) setError('The actor audio could not be played.');
    });

    void forefeltApi
      .issueVisualHumanSession(simulationToken)
      .then(async (provisioning) => {
        if (disposed) {
          await endProvisioning(provisioning);
          return;
        }
        provisioningRef.current = provisioning;
        setVisualVariantId(provisioning.visualVariantId);
        debugVisual('session_response_received', {
          avatarCategory: provisioning.avatarCategory,
          provider: 'beyond_presence',
        });
        await renderer.start(
          { provider: 'beyond_presence', ...provisioning },
          () => forefeltApi.startVisualHumanSession(provisioning.activationToken).then(() => undefined),
        );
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
        analytics.track('visual_provider_session_failed');
        renderer.dispose();
      });

    return () => {
      disposed = true;
      readyRef.current = false;
      bridgeRef.current = null;
      rendererRef.current = null;
      const provisioning = provisioningRef.current;
      provisioningRef.current = null;
      renderer.dispose();
      void endProvisioning(provisioning);
    };
  }, [attempt, endProvisioning, simulationToken]);

  useEffect(() => {
    rendererRef.current?.setBehaviorState(behavior);
  }, [behavior]);

  const pushActorAudio = useCallback((audio: { base64: string; sampleRate: number }) => {
    if (!readyRef.current || !bridgeRef.current) return false;
    bridgeRef.current.push(audio.base64, audio.sampleRate);
    // The bridge buffers native playback until Beyond's returned audio track
    // begins, aligning the audible Gemini PCM with the generated lips.
    return true;
  }, []);

  const interruptActor = useCallback(() => bridgeRef.current?.clear(), []);
  const completeActorTurn = useCallback(() => bridgeRef.current?.complete(), []);
  const stop = useCallback(async () => {
    readyRef.current = false;
    bridgeRef.current?.clear();
    await rendererRef.current?.stop();
    const provisioning = provisioningRef.current;
    provisioningRef.current = null;
    await endProvisioning(provisioning);
  }, [endProvisioning]);
  const retry = useCallback(async () => {
    readyRef.current = false;
    bridgeRef.current?.clear();
    await rendererRef.current?.stop();
    const provisioning = provisioningRef.current;
    provisioningRef.current = null;
    await endProvisioning(provisioning);
    setAttempt((value) => value + 1);
  }, [endProvisioning]);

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
  if (details) console.info(`[VisualRehearsal] ${event}`, details);
  else console.info(`[VisualRehearsal] ${event}`);
}
