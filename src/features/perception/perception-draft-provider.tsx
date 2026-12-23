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
  LocalPerceptionVoiceNote,
  PerceptionInterpretationResponse,
  RegisteredPerceptionMedia,
} from '@/features/perception/model';
import type { AskTopicSlug } from '@/features/social/model';

type PerceptionSubmission = {
  contentA: string;
  contentB: string | null;
  contextOverride: string | null;
  parentTestId: string | null;
  media: LocalPerceptionMedia[];
  voiceNote?: LocalPerceptionVoiceNote | null;
  topic?: AskTopicSlug | null;
  isAnonymous?: boolean;
  idempotencyKey: string;
};

type PerceptionDraftContextValue = {
  submission: PerceptionSubmission | null;
  interpretation: PerceptionInterpretationResponse | null;
  registeredMedia: RegisteredPerceptionMedia[] | null;
  launchCount: number;
  begin: (input: Omit<PerceptionSubmission, 'idempotencyKey'>) => void;
  setInterpretation: (value: PerceptionInterpretationResponse | null) => void;
  setRegisteredMedia: (value: RegisteredPerceptionMedia[] | null) => void;
  markLaunched: () => void;
  clear: () => void;
};

const PerceptionDraftContext = createContext<PerceptionDraftContextValue | null>(null);

export function PerceptionDraftProvider({ children }: PropsWithChildren) {
  const [submission, setSubmission] = useState<PerceptionSubmission | null>(null);
  const [interpretation, setInterpretation] = useState<PerceptionInterpretationResponse | null>(null);
  const [registeredMedia, setRegisteredMedia] = useState<RegisteredPerceptionMedia[] | null>(null);
  const [launchCount, setLaunchCount] = useState(0);

  const begin = useCallback((input: Omit<PerceptionSubmission, 'idempotencyKey'>) => {
    setSubmission({
      ...input,
      voiceNote: input.voiceNote ?? null,
      topic: input.topic ?? null,
      isAnonymous: Boolean(input.isAnonymous),
      idempotencyKey: Crypto.randomUUID(),
    });
    setInterpretation(null);
    setRegisteredMedia(null);
  }, []);

  const markLaunched = useCallback(() => {
    setLaunchCount((count) => count + 1);
  }, []);

  const clear = useCallback(() => {
    setSubmission(null);
    setInterpretation(null);
    setRegisteredMedia(null);
  }, []);

  const value = useMemo(
    () => ({
      submission,
      interpretation,
      registeredMedia,
      launchCount,
      begin,
      setInterpretation,
      setRegisteredMedia,
      markLaunched,
      clear,
    }),
    [begin, clear, interpretation, launchCount, markLaunched, registeredMedia, submission],
  );

  return <PerceptionDraftContext.Provider value={value}>{children}</PerceptionDraftContext.Provider>;
}

export function usePerceptionDraft() {
  const context = useContext(PerceptionDraftContext);
  if (!context) throw new Error('usePerceptionDraft must be used inside PerceptionDraftProvider.');
  return context;
}
