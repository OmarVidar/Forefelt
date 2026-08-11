import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { creatorIntroOpeningPrompt } from '@/features/rehearsal/development-creator-intro';
import { GeminiLiveSession } from '@/features/rehearsal/services/gemini-live';
import type { RehearsalTurn } from '@/features/rehearsal/model';
import type { RehearsalMode } from '@/features/visual-rehearsal/types';
import { analytics } from '@/services/analytics';

export type LiveSessionState =
  | 'connecting'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'speaking'
  | 'ended';

export function useLiveRehearsalSession({
  mode,
  enabled = true,
  onActorAudioLevel,
  onActorAudioChunk,
  onActorInterrupted,
  onActorTurnComplete,
  onStateChange,
  onTurnsObserved,
}: {
  mode: RehearsalMode;
  enabled?: boolean;
  onActorAudioLevel?: (level: number) => void;
  onActorAudioChunk?: (audio: { base64: string; sampleRate: number }) => boolean;
  onActorInterrupted?: () => void;
  onActorTurnComplete?: () => void;
  onStateChange?: (state: LiveSessionState) => void;
  onTurnsObserved?: (turns: RehearsalTurn[]) => void;
}) {
  const { takeLiveToken, setTurns } = useRehearsal();
  const [provisioning] = useState(() => takeLiveToken());
  const [stageTrace, setStageTrace] = useState('Initializing');
  const [sessionState, setSessionState] = useState<LiveSessionState>(
    provisioning ? 'connecting' : 'ended',
  );
  const [muted, setMuted] = useState(false);
  const [ending, setEnding] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
  const [error, setError] = useState<string | null>(
    provisioning ? null : 'This rehearsal needs a fresh connection.',
  );
  const sessionRef = useRef<GeminiLiveSession | null>(null);
  const visualCallbacks = useRef({
    onActorAudioLevel,
    onActorAudioChunk,
    onActorInterrupted,
    onActorTurnComplete,
    onStateChange,
    onTurnsObserved,
  });

  useEffect(() => {
    visualCallbacks.current = {
      onActorAudioLevel,
      onActorAudioChunk,
      onActorInterrupted,
      onActorTurnComplete,
      onStateChange,
      onTurnsObserved,
    };
  }, [
    onActorAudioChunk,
    onActorAudioLevel,
    onActorInterrupted,
    onActorTurnComplete,
    onStateChange,
    onTurnsObserved,
  ]);

  useEffect(() => {
    if (!provisioning || !enabled) return;

    const creatorIntroPrompt = creatorIntroOpeningPrompt(
      provisioning.developmentCreatorIntroEnabled,
    );

    const session = new GeminiLiveSession(provisioning, {
      openingPrompt: creatorIntroPrompt,
      excludeDevelopmentOpeningFromTurns: Boolean(creatorIntroPrompt),
      onState: (state) => {
        setSessionState(state);
        visualCallbacks.current.onStateChange?.(state);
      },
      onTurns: (nextTurns) => {
        setTurns(nextTurns);
        visualCallbacks.current.onTurnsObserved?.(nextTurns);
      },
      onActorAudioLevel: (level) => visualCallbacks.current.onActorAudioLevel?.(level),
      onActorAudioChunk: (audio) => visualCallbacks.current.onActorAudioChunk?.(audio) ?? false,
      onActorInterrupted: () => visualCallbacks.current.onActorInterrupted?.(),
      onActorTurnComplete: () => visualCallbacks.current.onActorTurnComplete?.(),
      onError: setError,
      onStageTrace: setStageTrace,
    });
    sessionRef.current = session;

    try {
      session.start();
      analytics.track('rehearsal_started', { mode });
      if (mode === 'video') analytics.track('video_rehearsal_started');
    } catch {
      queueMicrotask(() => {
        setError('The rehearsal connection could not open.');
        setSessionState('ended');
      });
    }

    return () => {
      sessionRef.current = null;
      void session.end();
    };
  }, [enabled, mode, provisioning, setTurns]);

  useEffect(() => {
    if (sessionState === 'connecting' || sessionState === 'ended') return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1_000);
    return () => clearInterval(timer);
  }, [sessionState]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
      if (mode !== 'video' || nextState === 'active' || !sessionRef.current) return;
      setMuted(true);
      void sessionRef.current.setMuted(true).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [mode]);

  const toggleMute = useCallback(async () => {
    const next = !muted;
    setMuted(next);
    await sessionRef.current?.setMuted(next).catch(() => {
      setMuted(!next);
      setError('Mute could not be changed.');
    });
  }, [muted]);

  const end = useCallback(async () => {
    if (ending) return null;
    setEnding(true);
    const completedTurns = await sessionRef.current?.end();
    if (completedTurns) setTurns(completedTurns);
    analytics.track('rehearsal_completed', { mode, seconds });
    if (mode === 'video') analytics.track('video_rehearsal_completed', { seconds });
    return completedTurns ?? null;
  }, [ending, mode, seconds, setTurns]);

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return {
    appState,
    end,
    ending,
    error,
    muted,
    provisioningAvailable: Boolean(provisioning),
    seconds,
    sessionState,
    stageTrace,
    time,
    toggleMute,
  };
}
