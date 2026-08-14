import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import type { LocalOwnerKey } from '@/features/auth/local-experience-repository';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  type ActiveMission,
  readActiveMission,
  subscribeToActiveMission,
} from '@/features/rehearsal/training-repository';

export type ActiveMissionState =
  | { status: 'hydrating'; mission: null }
  | { status: 'none'; mission: null }
  | { status: 'available'; mission: ActiveMission }
  | { status: 'unavailable'; mission: null };

type OwnerSnapshot = {
  ownerKey: LocalOwnerKey | null;
  state: ActiveMissionState;
};

type ActiveMissionContextValue = {
  ready: boolean;
  state: ActiveMissionState;
};

const resolvedMissionCache = new Map<LocalOwnerKey, ActiveMission | null>();
const ActiveMissionContext = createContext<ActiveMissionContextValue | null>(null);

function resolvedState(mission: ActiveMission | null): ActiveMissionState {
  return mission
    ? { status: 'available', mission }
    : { status: 'none', mission: null };
}

function stateForOwner(ownerKey: LocalOwnerKey | null): ActiveMissionState {
  if (!ownerKey) return { status: 'none', mission: null };
  if (!resolvedMissionCache.has(ownerKey)) return { status: 'hydrating', mission: null };
  return resolvedState(resolvedMissionCache.get(ownerKey) ?? null);
}

export function ActiveMissionProvider({ children }: PropsWithChildren) {
  const { ownerKey } = useEntrySession();
  const [snapshot, setSnapshot] = useState<OwnerSnapshot>(() => ({
    ownerKey,
    state: stateForOwner(ownerKey),
  }));

  const state = snapshot.ownerKey === ownerKey ? snapshot.state : stateForOwner(ownerKey);

  useEffect(() => {
    if (!ownerKey) return;

    let active = true;
    let repositoryRevision = 0;
    const unsubscribe = subscribeToActiveMission((changedOwner, mission) => {
      if (!active || changedOwner !== ownerKey) return;
      repositoryRevision += 1;
      resolvedMissionCache.set(ownerKey, mission);
      setSnapshot({ ownerKey, state: resolvedState(mission) });
    });

    if (!resolvedMissionCache.has(ownerKey)) {
      const readRevision = repositoryRevision;
      void readActiveMission(ownerKey)
        .then((mission) => {
          if (!active || repositoryRevision !== readRevision) return;
          resolvedMissionCache.set(ownerKey, mission);
          setSnapshot({ ownerKey, state: resolvedState(mission) });
        })
        .catch(() => {
          if (!active || repositoryRevision !== readRevision) return;
          setSnapshot({ ownerKey, state: { status: 'unavailable', mission: null } });
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [ownerKey]);

  const value = useMemo<ActiveMissionContextValue>(
    () => ({ ready: state.status !== 'hydrating', state }),
    [state],
  );

  return <ActiveMissionContext.Provider value={value}>{children}</ActiveMissionContext.Provider>;
}

export function useActiveMissionState() {
  const context = useContext(ActiveMissionContext);
  if (!context) {
    throw new Error('useActiveMissionState must be used inside ActiveMissionProvider.');
  }
  return context;
}
