import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  clearLocalExperience,
  readLocalExperience,
  writeLocalExperience,
} from '@/features/auth/local-experience-repository';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import type { SituationDraft, SituationInterpretation } from '@/features/situation/model';
import { discardTemporaryAudio } from '@/features/situation/services/temporary-audio';

type SituationDraftContextValue = {
  ready: boolean;
  draft: SituationDraft;
  interpretation: SituationInterpretation | null;
  setText: (text: string) => void;
  setVoiceAssetUri: (voiceAssetUri: string | undefined) => void;
  releaseVoiceAsset: () => void;
  setInterpretation: (interpretation: SituationInterpretation | null) => void;
  clearDraft: () => Promise<void>;
};

const emptyDraft: SituationDraft = { text: '' };
const SituationDraftContext = createContext<SituationDraftContextValue | null>(null);

export function SituationDraftProvider({ children }: PropsWithChildren) {
  const { ownerKey } = useEntrySession();
  const [draft, setDraft] = useState<SituationDraft>(emptyDraft);
  const [interpretation, setInterpretation] = useState<SituationInterpretation | null>(null);
  const hydratedOwner = useRef<string | null>(null);
  const [readyOwner, setReadyOwner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    hydratedOwner.current = null;

    if (!ownerKey) {
      void Promise.resolve().then(() => {
        if (!active) return;
        setDraft(emptyDraft);
        setInterpretation(null);
      });
      return () => {
        active = false;
      };
    }

    void readLocalExperience(ownerKey)
      .then((experience) => {
        if (!active) return;
        setDraft({ text: experience?.situationText ?? '' });
      })
      .catch(() => {
        if (active) setDraft(emptyDraft);
      })
      .finally(() => {
        if (!active) return;
        hydratedOwner.current = ownerKey;
        setReadyOwner(ownerKey);
      });

    return () => {
      active = false;
    };
  }, [ownerKey]);

  useEffect(() => {
    if (!ownerKey || hydratedOwner.current !== ownerKey) return;
    const timer = setTimeout(() => {
      void writeLocalExperience(ownerKey, { situationText: draft.text });
    }, 180);
    return () => clearTimeout(timer);
  }, [draft.text, ownerKey]);

  const value = useMemo<SituationDraftContextValue>(
    () => ({
      ready: !ownerKey || readyOwner === ownerKey,
      draft,
      interpretation,
      setText: (text) => {
        setDraft((current) => ({ ...current, text }));
        setInterpretation(null);
      },
      setVoiceAssetUri: (voiceAssetUri) =>
        setDraft((current) => {
          if (current.voiceAssetUri && current.voiceAssetUri !== voiceAssetUri) {
            discardTemporaryAudio(current.voiceAssetUri);
          }
          return { ...current, voiceAssetUri };
        }),
      releaseVoiceAsset: () => {
        setDraft((current) => {
          discardTemporaryAudio(current.voiceAssetUri);
          return { ...current, voiceAssetUri: undefined };
        });
      },
      setInterpretation,
      clearDraft: async () => {
        if (ownerKey) await clearLocalExperience(ownerKey);
        setDraft((current) => {
          discardTemporaryAudio(current.voiceAssetUri);
          return emptyDraft;
        });
        setInterpretation(null);
      },
    }),
    [draft, interpretation, ownerKey, readyOwner],
  );

  return <SituationDraftContext.Provider value={value}>{children}</SituationDraftContext.Provider>;
}

export function useSituationDraft() {
  const context = useContext(SituationDraftContext);
  if (!context) {
    throw new Error('useSituationDraft must be used inside SituationDraftProvider.');
  }
  return context;
}
