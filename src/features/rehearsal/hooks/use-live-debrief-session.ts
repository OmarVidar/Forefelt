import { useCallback, useEffect, useRef, useState } from 'react';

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
      const microphoneGranted = await ForefeltSpeech.requestMicrophonePermissionAsync();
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
          'Begin the debrief now.',
          'Speak first.',
          'In one very short, natural sentence, ask the user what happened in the real-life situation they just completed.',
          'Use the provided situation context naturally when possible.',
          'Do not give feedback yet. Just invite them to tell you what happened.',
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
