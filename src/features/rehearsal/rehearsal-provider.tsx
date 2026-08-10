import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  DebriefInterpretation,
  RehearsalEvaluation,
  RehearsalTurn,
} from '@/features/rehearsal/model';
import type { LiveTokenResponse } from '@/services/forefelt-api';

type RehearsalContextValue = {
  turns: RehearsalTurn[];
  evaluation: RehearsalEvaluation | null;
  debrief: DebriefInterpretation | null;
  prepareLiveToken: (token: LiveTokenResponse) => void;
  takeLiveToken: () => LiveTokenResponse | null;
  setTurns: (turns: RehearsalTurn[]) => void;
  setEvaluation: (evaluation: RehearsalEvaluation | null) => void;
  setDebrief: (debrief: DebriefInterpretation | null) => void;
  resetRehearsal: () => void;
};

const RehearsalContext = createContext<RehearsalContextValue | null>(null);

export function RehearsalProvider({ children }: PropsWithChildren) {
  const tokenRef = useRef<LiveTokenResponse | null>(null);
  const [turns, setTurns] = useState<RehearsalTurn[]>([]);
  const [evaluation, setEvaluation] = useState<RehearsalEvaluation | null>(null);
  const [debrief, setDebrief] = useState<DebriefInterpretation | null>(null);

  const prepareLiveToken = useCallback((token: LiveTokenResponse) => {
    tokenRef.current = token;
    setTurns([]);
    setEvaluation(null);
    setDebrief(null);
  }, []);

  const takeLiveToken = useCallback(() => {
    const token = tokenRef.current;
    tokenRef.current = null;
    return token;
  }, []);

  const resetRehearsal = useCallback(() => {
    tokenRef.current = null;
    setTurns([]);
    setEvaluation(null);
    setDebrief(null);
  }, []);

  const value = useMemo<RehearsalContextValue>(
    () => ({
      turns,
      evaluation,
      debrief,
      prepareLiveToken,
      takeLiveToken,
      setTurns,
      setEvaluation,
      setDebrief,
      resetRehearsal,
    }),
    [debrief, evaluation, prepareLiveToken, resetRehearsal, takeLiveToken, turns],
  );

  return <RehearsalContext.Provider value={value}>{children}</RehearsalContext.Provider>;
}

export function useRehearsal() {
  const context = useContext(RehearsalContext);
  if (!context) throw new Error('useRehearsal must be used inside RehearsalProvider.');
  return context;
}
