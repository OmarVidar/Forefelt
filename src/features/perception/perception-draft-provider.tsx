import * as Crypto from 'expo-crypto';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

import type {
  LocalPerceptionMedia,
  PerceptionInterpretationResponse,
  RegisteredPerceptionMedia,
} from '@/features/perception/model';

type PerceptionSubmission = {
  contentA: string;
  contentB: string | null;
  contextOverride: string | null;
  parentTestId: string | null;
  media: LocalPerceptionMedia[];
  idempotencyKey: string;
};

type PerceptionDraftContextValue = {
  submission: PerceptionSubmission | null;
  interpretation: PerceptionInterpretationResponse | null;
  registeredMedia: RegisteredPerceptionMedia[] | null;
  begin: (input: Omit<PerceptionSubmission, 'idempotencyKey'>) => void;
  setInterpretation: (value: PerceptionInterpretationResponse | null) => void;
  setRegisteredMedia: (value: RegisteredPerceptionMedia[] | null) => void;
  clear: () => void;
};

const PerceptionDraftContext = createContext<PerceptionDraftContextValue | null>(null);

export function PerceptionDraftProvider({ children }: PropsWithChildren) {
  const [submission, setSubmission] = useState<PerceptionSubmission | null>(null);
  const [interpretation, setInterpretation] = useState<PerceptionInterpretationResponse | null>(null);
  const [registeredMedia, setRegisteredMedia] = useState<RegisteredPerceptionMedia[] | null>(null);

  const begin = useCallback((input: Omit<PerceptionSubmission, 'idempotencyKey'>) => {
    setSubmission({ ...input, idempotencyKey: Crypto.randomUUID() });
    setInterpretation(null);
    setRegisteredMedia(null);
  }, []);

  const clear = useCallback(() => {
    setSubmission(null);
    setInterpretation(null);
    setRegisteredMedia(null);
  }, []);

  const value = useMemo(
    () => ({ submission, interpretation, registeredMedia, begin, setInterpretation, setRegisteredMedia, clear }),
    [begin, clear, interpretation, registeredMedia, submission],
  );

  return <PerceptionDraftContext.Provider value={value}>{children}</PerceptionDraftContext.Provider>;
}

export function usePerceptionDraft() {
  const context = useContext(PerceptionDraftContext);
  if (!context) throw new Error('usePerceptionDraft must be used inside PerceptionDraftProvider.');
  return context;
}
