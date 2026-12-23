import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { LiveAudioRoute } from '../../../../modules/forefelt-speech';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { GeminiLiveSession } from '@/features/rehearsal/services/gemini-live';
import type { RehearsalTurn } from '@/features/rehearsal/model';
import type { RehearsalMode } from '@/features/visual-rehearsal/types';
import { analytics } from '@/services/analytics';

const GENERIC_DISPLAY_NAMES = new Set(['member', 'forefelt', 'someone', 'you', 'your']);

export function extractFirstName(displayName: string | null | undefined): string | null {
  const cleaned = displayName?.trim();
  if (!cleaned) return null;
  const firstWord = cleaned.split(/\s+/u)[0]?.trim() ?? '';
  if (!firstWord || GENERIC_DISPLAY_NAMES.has(firstWord.toLowerCase())) {
    return null;
  }
  return firstWord;
}

// Send an explicit stage cue via clientContent (turnComplete: true) so the AI delivers
// a full, natural opening greeting right away instead of hesitation fillers like "Oh" / "Uh".
export function buildRehearsalOpeningPrompt(
  userFirstName: string | null,
  counterpartName?: string | null,
): string {
  const actorClause = counterpartName?.trim()
    ? `in character as ${counterpartName.trim()}`
    : 'in character';

  if (userFirstName) {
    return [
      `[Call connected. Speak first immediately ${actorClause}.`,
      `Deliver a complete, natural 1 to 2 sentence spoken opening that clearly calls ${userFirstName} by name and gives them something concrete to respond to.`,
      'Do not start with filler sounds like "Oh", "Uh", "Um", or "Hmm", do not trail off silently, and do not mention or read this cue aloud.]',
    ].join(' ');
  }

  return [
    `[Call connected. Speak first immediately ${actorClause}.`,
    'Deliver a complete, natural 1 to 2 sentence spoken opening that kicks off the conversation and gives them something concrete to respond to, without inventing a name for them.',
    'Do not start with filler sounds like "Oh", "Uh", "Um", or "Hmm", do not trail off silently, and do not mention or read this cue aloud.]',
  ].join(' ');
}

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
  const isVoiceCall = mode === 'voice';
  const { takeLiveToken, setTurns } = useRehearsal();
  const { state: userProfileState } = useUserProfileState();
  const userFirstNameRef = useRef<string | null>(
    extractFirstName(userProfileState.displayName),
  );
  const [provisioning] = useState(() => takeLiveToken());
  const [stageTrace, setStageTrace] = useState('Initializing');
  const [sessionState, setSessionState] = useState<LiveSessionState>(
    provisioning ? 'connecting' : 'ended',
  );
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [audioRoute, setAudioRoute] = useState<LiveAudioRoute>('speaker');
  const [actorAudioLevel, setActorAudioLevel] = useState(0);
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
    userFirstNameRef.current = extractFirstName(userProfileState.displayName);
  }, [userProfileState.displayName]);

  useEffect(() => {
    if (!provisioning || !enabled) return;

    const session = new GeminiLiveSession(provisioning, {
      openingPrompt: buildRehearsalOpeningPrompt(userFirstNameRef.current),
      audioOptions: isVoiceCall
        ? {
            initialRoute: 'speaker',
            cellphoneEffect: true,
            proximitySensor: true,
          }
        : {
            initialRoute: 'speaker',
            cellphoneEffect: false,
            proximitySensor: false,
          },
      onState: (state) => {
        setSessionState(state);
        if (state !== 'speaking') {
          setActorAudioLevel(0);
        }
        visualCallbacks.current.onStateChange?.(state);
      },
      onTurns: (nextTurns) => {
        setTurns(nextTurns);
        visualCallbacks.current.onTurnsObserved?.(nextTurns);
      },
      onActorAudioLevel: (level) => {
        setActorAudioLevel(level);
        visualCallbacks.current.onActorAudioLevel?.(level);
      },
      onActorAudioChunk: (audio) => visualCallbacks.current.onActorAudioChunk?.(audio) ?? false,
      onActorInterrupted: () => visualCallbacks.current.onActorInterrupted?.(),
      onActorTurnComplete: () => visualCallbacks.current.onActorTurnComplete?.(),
      onAudioRouteChange: (info) => {
        setSpeakerOn(info.speakerOn);
        setAudioRoute(info.route);
      },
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
  }, [enabled, isVoiceCall, mode, provisioning, setTurns]);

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

  const toggleSpeaker = useCallback(async () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    setAudioRoute(next ? 'speaker' : 'earpiece');
    try {
      const actual = await sessionRef.current?.setSpeaker(next);
      if (typeof actual === 'boolean') {
        setSpeakerOn(actual);
      }
    } catch {
      setSpeakerOn(!next);
      setAudioRoute(!next ? 'speaker' : 'earpiece');
      setError('Speaker could not be changed.');
    }
  }, [speakerOn]);

  const end = useCallback(async () => {
    if (ending) return null;
    setEnding(true);
    const completedTurns = await sessionRef.current?.end();
    if (completedTurns) setTurns(completedTurns);
    analytics.track('rehearsal_completed', { mode, seconds });
    if (mode === 'video') analytics.track('video_rehearsal_completed', { seconds });
    return completedTurns ?? null;
  }, [ending, mode, seconds, setTurns]);

  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return {
    actorAudioLevel,
    appState,
    audioRoute,
    end,
    ending,
    error,
    muted,
    provisioningAvailable: Boolean(provisioning),
    seconds,
    sessionState,
    speakerOn,
    stageTrace,
    time,
    toggleMute,
    toggleSpeaker,
  };
}
