import { Camera } from 'expo-camera';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import ForefeltSpeech from '../../../../modules/forefelt-speech';
import type { RehearsalEvaluation, RehearsalTurn } from '@/features/rehearsal/model';
import { GeminiLiveSession } from '@/features/rehearsal/services/gemini-live';
import type { ActiveMission } from '@/features/rehearsal/training-repository';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';

export type DebriefVoiceState = 'idle' | 'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'ended';

export function useLiveDebriefSession({
  mission,
  evaluation,
}: {
  mission: ActiveMission | null;
  evaluation: RehearsalEvaluation | null;
}) {
  const [state, setState] = useState<DebriefVoiceState>('idle');
  const [turns, setTurns] = useState<RehearsalTurn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<GeminiLiveSession | null>(null);
  const completedRef = useRef(false);

  const stop = useCallback(async () => {
    const session = sessionRef.current;
    sessionRef.current = null;
    const completedTurns = session ? await session.end() : turns;
    setTurns(completedTurns);
    setState('ended');
    if (!completedRef.current) {
      completedRef.current = true;
      analytics.track('real_world_debrief_completed', { turns: completedTurns.length });
    }
    return completedTurns;
  }, [turns]);

  const start = useCallback(async () => {
    if (!mission || sessionRef.current || state === 'connecting') return;
    setError(null);
    setTurns([]);
    completedRef.current = false;
    setState('connecting');

    try {
      const microphoneGranted =
        Platform.OS === 'android'
          ? (await Camera.requestMicrophonePermissionsAsync()).granted
          : await ForefeltSpeech.requestMicrophonePermissionAsync();
      if (!microphoneGranted) {
        setError('Microphone access is needed. You can add a quick note instead.');
        setState('idle');
        return;
      }
      const provisioning = await forefeltApi.issueDebriefLiveToken({
        locale: 'en-US',
        scenarioTitle: mission.scenarioTitle ?? mission.title,
        situationText: mission.situationText,
        targetSkill: mission.targetSkill,
        missionTitle: mission.title,
        missionInstruction: mission.instruction,
        rehearsalSummary: evaluation?.summary,
        strengths: evaluation?.strengths,
        nextPractice: evaluation?.nextPractice,
      });
      const session = new GeminiLiveSession(provisioning, {
        openingPrompt: [
          '[Debrief connected. Speak first immediately.',
          'In one clear, natural sentence, ask them what happened in the real-life situation they just had, using the situation context naturally.',
          'Do not open with filler words like "Oh" or "Uh", do not give feedback yet, and do not read this cue aloud.]',
        ].join(' '),
        onState: setState,
        onTurns: setTurns,
        onError: (message) => {
          const failedSession = sessionRef.current;
          sessionRef.current = null;
          void failedSession?.end();
          setError(message);
          setState('ended');
        },
      });
      sessionRef.current = session;
      session.start();
      analytics.track('real_world_debrief_started');
    } catch {
      sessionRef.current = null;
      setError('Forefelt couldn’t start the debrief. Try again or add a quick note.');
      setState('ended');
    }
  }, [evaluation, mission, state]);

  useEffect(() => () => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) {
      void session.end();
      if (!completedRef.current) analytics.track('real_world_debrief_abandoned');
    }
  }, []);

  return { error, start, state, stop, turns };
}
