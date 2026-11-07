import type { User } from '@supabase/supabase-js';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  fetchMyPublicProfile,
  peekCachedUserProfile,
  readCachedUserProfile,
  subscribeToCachedUserProfile,
  type PublicUserProfile,
} from '@/features/auth/user-profile';

export type UserProfileState =
  | { status: 'not_applicable'; displayName: null; profile: null }
  | { status: 'hydrating'; displayName: null; profile: null }
  | { status: 'resolving'; displayName: null; profile: null }
  | { status: 'ready'; displayName: string; profile: PublicUserProfile }
  | { status: 'unavailable'; displayName: null; profile: null };

type ProfileSnapshot = {
  userId: string;
  state: UserProfileState;
};

type UserProfileContextValue = {
  localReady: boolean;
  state: UserProfileState;
  refresh: () => Promise<PublicUserProfile | null>;
};

const UserProfileContext = createContext<UserProfileContextValue | null>(null);

function readyState(profile: PublicUserProfile): UserProfileState {
  return { status: 'ready', displayName: profile.displayName, profile };
}

function stateForUser(user: User | null): UserProfileState {
  if (!user) return { status: 'not_applicable', displayName: null, profile: null };
  const cached = peekCachedUserProfile(user.id);
  if (cached === undefined) return { status: 'hydrating', displayName: null, profile: null };
  return cached
    ? readyState(cached)
    : { status: 'resolving', displayName: null, profile: null };
}

export function UserProfileProvider({ children }: PropsWithChildren) {
  const { user } = useEntrySession();
  const userId = user?.id ?? null;
  const [snapshot, setSnapshot] = useState<ProfileSnapshot | null>(null);
  const derivedState = stateForUser(user);
  const state = userId && snapshot?.userId === userId ? snapshot.state : derivedState;

  const refresh = useCallback(async () => {
    if (!userId) return null;
    try {
      const profile = await fetchMyPublicProfile();
      setSnapshot({ userId, state: readyState(profile) });
      return profile;
    } catch {
      const cached = peekCachedUserProfile(userId);
      setSnapshot({
        userId,
        state: cached
          ? readyState(cached)
          : { status: 'unavailable', displayName: null, profile: null },
      });
      return cached ?? null;
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const currentUserId = userId;
    const unsubscribe = subscribeToCachedUserProfile((changedUserId, profile) => {
      if (!active || changedUserId !== currentUserId) return;
      setSnapshot({
        userId: currentUserId,
        state: profile
          ? readyState(profile)
          : { status: 'resolving', displayName: null, profile: null },
      });
    });

    const cached = peekCachedUserProfile(currentUserId);
    if (cached !== undefined) {
      setSnapshot({
        userId: currentUserId,
        state: cached
          ? readyState(cached)
          : { status: 'resolving', displayName: null, profile: null },
      });
      void refresh();
    } else {
      void readCachedUserProfile(currentUserId)
        .then((profile) => {
          if (!active) return;
          setSnapshot({
            userId: currentUserId,
            state: profile
              ? readyState(profile)
              : { status: 'resolving', displayName: null, profile: null },
          });
          void refresh();
        })
        .catch(() => {
          if (!active) return;
          setSnapshot({
            userId: currentUserId,
            state: { status: 'resolving', displayName: null, profile: null },
          });
          void refresh();
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [refresh, userId]);

  const value = useMemo<UserProfileContextValue>(() => ({
    localReady: state.status !== 'hydrating',
    state,
    refresh,
  }), [refresh, state]);

  return <UserProfileContext.Provider value={value}>{children}</UserProfileContext.Provider>;
}

export function useUserProfileState() {
  const context = useContext(UserProfileContext);
  if (!context) {
    throw new Error('useUserProfileState must be used inside UserProfileProvider.');
  }
  return context;
}
