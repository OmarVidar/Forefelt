import { router, type Href } from 'expo-router';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import ForefeltSpeech, { type LiveAudioRoute } from '../../../modules/forefelt-speech';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import {
  buildRehearsalOpeningPrompt,
  extractFirstName,
  type LiveSessionState,
} from '@/features/rehearsal/hooks/use-live-rehearsal-session';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { GeminiLiveSession } from '@/features/rehearsal/services/gemini-live';
import { analytics } from '@/services/analytics';
import type { LiveTokenResponse } from '@/services/forefelt-api';

export type ActiveVoiceCallMeta = {
  counterpartName: string;
  counterpartRole: string;
  ambientTint: string;
};

type ActiveVoiceCallContextValue = {
  active: boolean;
  actorAudioLevel: number;
  ambientTint: string;
  audioRoute: LiveAudioRoute;
  counterpartName: string;
  counterpartRole: string;
  ending: boolean;
  error: string | null;
  muted: boolean;
  seconds: number;
  sessionState: LiveSessionState;
  speakerOn: boolean;
  stageTrace: string;
  time: string;
  startCall: (provisioning: LiveTokenResponse, meta: ActiveVoiceCallMeta) => void;
  popOut: () => void;
  openCallScreen: () => void;
  toggleMute: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
  endCall: (options?: { navigateToResult?: boolean }) => Promise<void>;
};

const ActiveVoiceCallContext = createContext<ActiveVoiceCallContextValue | null>(null);

const DEFAULT_META: ActiveVoiceCallMeta = {
  counterpartName: 'Your Actor',
  counterpartRole: 'Voice rehearsal',
  ambientTint: '#2C2A27',
};

function notificationStatusText(state: LiveSessionState, muted: boolean): string {
  if (state === 'connecting') return 'Calling';
  if (state === 'ended') return 'Call ended';
  if (muted) return 'Muted';
  if (state === 'speaking') return 'Speaking';
  if (state === 'hearing') return 'Listening';
  if (state === 'thinking') return 'Thinking';
  return 'On call';
}

export function ActiveVoiceCallProvider({ children }: PropsWithChildren) {
  const { resetRehearsal, setTurns } = useRehearsal();
  const { state: userProfileState } = useUserProfileState();
  const userFirstNameRef = useRef<string | null>(
    extractFirstName(userProfileState.displayName),
  );

  const sessionRef = useRef<GeminiLiveSession | null>(null);
  const endingRef = useRef(false);
  const secondsRef = useRef(0);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const pendingResultNavRef = useRef(false);
  const openedFromPopoutRef = useRef(false);

  const [meta, setMeta] = useState<ActiveVoiceCallMeta>(DEFAULT_META);
  const [hasLiveSession, setHasLiveSession] = useState(false);
  const [sessionState, setSessionState] = useState<LiveSessionState>('ended');
  const [stageTrace, setStageTrace] = useState('Initializing');
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [audioRoute, setAudioRoute] = useState<LiveAudioRoute>('speaker');
  const [actorAudioLevel, setActorAudioLevel] = useState(0);
  const [ending, setEnding] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    userFirstNameRef.current = extractFirstName(userProfileState.displayName);
  }, [userProfileState.displayName]);

  useEffect(() => {
    secondsRef.current = seconds;
  }, [seconds]);

  useEffect(() => {
    if (!hasLiveSession || sessionState === 'connecting' || sessionState === 'ended') {
      return;
    }
    const timer = setInterval(() => {
      setSeconds((value) => value + 1);
    }, 1_000);
    return () => clearInterval(timer);
  }, [hasLiveSession, sessionState]);

  useEffect(() => {
    if (!hasLiveSession || sessionState === 'ended') return;
    void ForefeltSpeech.updateLiveCallNotificationAsync({
      title: meta.counterpartName,
      subtitle: notificationStatusText(sessionState, muted),
      muted,
      speakerOn,
    }).catch(() => undefined);
  }, [hasLiveSession, meta.counterpartName, muted, sessionState, speakerOn]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      if (nextState === 'active' && pendingResultNavRef.current) {
        pendingResultNavRef.current = false;
        router.replace('/rehearsal/result' as Href);
      }
    });
    return () => subscription.remove();
  }, []);

  const endCall = useCallback(
    async ({ navigateToResult = true }: { navigateToResult?: boolean } = {}) => {
      if (endingRef.current) return;
      const currentSession = sessionRef.current;
      if (!currentSession) {
        setHasLiveSession(false);
        setSessionState('ended');
        if (navigateToResult) {
          router.replace('/rehearsal/result' as Href);
        }
        return;
      }

      endingRef.current = true;
      setEnding(true);
      sessionRef.current = null;

      try {
        const completedTurns = await currentSession.end();
        if (completedTurns) setTurns(completedTurns);
        analytics.track('rehearsal_completed', {
          mode: 'voice',
          seconds: secondsRef.current,
        });
      } finally {
        setHasLiveSession(false);
        setSessionState('ended');
        setActorAudioLevel(0);
        setEnding(false);
        endingRef.current = false;
      }

      if (navigateToResult) {
        if (appStateRef.current === 'active') {
          router.replace('/rehearsal/result' as Href);
        } else {
          pendingResultNavRef.current = true;
        }
      }
    },
    [setTurns],
  );

  const startCall = useCallback(
    (provisioning: LiveTokenResponse, nextMeta: ActiveVoiceCallMeta) => {
      const existing = sessionRef.current;
      if (existing) {
        sessionRef.current = null;
        void existing.end();
      }

      resetRehearsal();
      pendingResultNavRef.current = false;
      openedFromPopoutRef.current = false;
      setMeta(nextMeta);
      setHasLiveSession(true);
      setSessionState('connecting');
      setStageTrace('Initializing');
      setMuted(false);
      setSpeakerOn(true);
      setAudioRoute('speaker');
      setActorAudioLevel(0);
      setEnding(false);
      endingRef.current = false;
      setSeconds(0);
      secondsRef.current = 0;
      setError(null);

      const session = new GeminiLiveSession(provisioning, {
        openingPrompt: buildRehearsalOpeningPrompt(
          userFirstNameRef.current,
          nextMeta.counterpartName,
        ),
        audioOptions: {
          initialRoute: 'speaker',
          cellphoneEffect: true,
          proximitySensor: true,
          backgroundCall: true,
          callTitle: nextMeta.counterpartName,
          callSubtitle: 'Calling',
        },
        onState: (nextState) => {
          setSessionState(nextState);
          if (nextState !== 'speaking') {
            setActorAudioLevel(0);
          }
          if (nextState === 'ended') {
            if (sessionRef.current === session) {
              sessionRef.current = null;
            }
            setHasLiveSession(false);
          }
        },
        onTurns: (nextTurns) => {
          setTurns(nextTurns);
        },
        onActorAudioLevel: (level) => {
          setActorAudioLevel(level);
        },
        onAudioRouteChange: (info) => {
          setSpeakerOn(info.speakerOn);
          setAudioRoute(info.route);
        },
        onMutedChange: (nextMuted) => {
          setMuted(nextMuted);
        },
        onExternalEnd: () => {
          void endCall({ navigateToResult: true });
        },
        onError: setError,
        onStageTrace: setStageTrace,
      });

      sessionRef.current = session;

      try {
        session.start();
        analytics.track('rehearsal_started', { mode: 'voice' });
      } catch {
        sessionRef.current = null;
        setHasLiveSession(false);
        setError('The rehearsal connection could not open.');
        setSessionState('ended');
      }
    },
    [endCall, resetRehearsal, setTurns],
  );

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

  const popOut = useCallback(() => {
    if (openedFromPopoutRef.current && router.canGoBack()) {
      openedFromPopoutRef.current = false;
      router.back();
      return;
    }
    openedFromPopoutRef.current = false;
    router.replace('/(tabs)/practice' as Href);
  }, []);

  const openCallScreen = useCallback(() => {
    openedFromPopoutRef.current = true;
    router.push('/rehearsal/live' as Href);
  }, []);

  useEffect(() => () => {
    const activeSession = sessionRef.current;
    sessionRef.current = null;
    if (activeSession) {
      void activeSession.end();
    }
  }, []);

  const active = hasLiveSession && sessionState !== 'ended';
  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  const value = useMemo<ActiveVoiceCallContextValue>(
    () => ({
      active,
      actorAudioLevel,
      ambientTint: meta.ambientTint,
      audioRoute,
      counterpartName: meta.counterpartName,
      counterpartRole: meta.counterpartRole,
      ending,
      error,
      muted,
      seconds,
      sessionState,
      speakerOn,
      stageTrace,
      time,
      startCall,
      popOut,
      openCallScreen,
      toggleMute,
      toggleSpeaker,
      endCall,
    }),
    [
      active,
      actorAudioLevel,
      audioRoute,
      endCall,
      ending,
      error,
      meta.ambientTint,
      meta.counterpartName,
      meta.counterpartRole,
      muted,
      openCallScreen,
      popOut,
      seconds,
      sessionState,
      speakerOn,
      stageTrace,
      startCall,
      time,
      toggleMute,
      toggleSpeaker,
    ],
  );

  return (
    <ActiveVoiceCallContext.Provider value={value}>
      {children}
    </ActiveVoiceCallContext.Provider>
  );
}

export function useActiveVoiceCall() {
  const context = useContext(ActiveVoiceCallContext);
  if (!context) {
    throw new Error('useActiveVoiceCall must be used inside ActiveVoiceCallProvider.');
  }
  return context;
}
