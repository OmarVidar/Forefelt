import type { User } from '@supabase/supabase-js';
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useEntrySession } from '@/features/auth/entry-session-provider';
import { supabase } from '@/features/auth/supabase';
import {
  cacheUserProfile,
  peekCachedUserProfile,
  readCachedUserProfile,
  subscribeToCachedUserProfile,
} from '@/features/auth/user-profile';

export type UserProfileState =
  | { status: 'not_applicable'; displayName: null }
  | { status: 'hydrating'; displayName: null }
  | { status: 'resolving'; displayName: null }
  | { status: 'ready'; displayName: string | null }
  | { status: 'unavailable'; displayName: null };

type ProfileSnapshot = {
  userId: string;
  state: UserProfileState;
};

type UserProfileContextValue = {
  localReady: boolean;
  state: UserProfileState;
};

const UserProfileContext = createContext<UserProfileContextValue | null>(null);

function metadataName(user: User | null) {
  if (!user) return null;
  const candidate =
    user.user_metadata.full_name ??
    user.user_metadata.first_name ??
    user.user_metadata.given_name;
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null;
}

function stateForUser(user: User | null): UserProfileState {
  if (!user) return { status: 'not_applicable', displayName: null };
  const name = metadataName(user);
  if (name) return { status: 'ready', displayName: name };
  const cached = peekCachedUserProfile(user.id);
  if (cached === undefined) return { status: 'hydrating', displayName: null };
  return cached
    ? { status: 'ready', displayName: cached.firstName }
    : { status: 'resolving', displayName: null };
}

export function UserProfileProvider({ children }: PropsWithChildren) {
  const { user } = useEntrySession();
  const userId = user?.id ?? null;
  const knownMetadataName = metadataName(user);
  const [snapshot, setSnapshot] = useState<ProfileSnapshot | null>(null);
  const derivedState = stateForUser(user);
  const state =
    userId && snapshot?.userId === userId && !knownMetadataName
      ? snapshot.state
      : derivedState;

  useEffect(() => {
    if (!userId) return;

    let active = true;
    let profileRevision = 0;
    const currentUserId = userId;
    const unsubscribe = subscribeToCachedUserProfile((changedUserId, profile) => {
      if (!active || changedUserId !== currentUserId) return;
      profileRevision += 1;
      setSnapshot({
        userId: currentUserId,
        state: { status: 'ready', displayName: profile?.firstName ?? null },
      });
    });

    if (knownMetadataName) {
      void cacheUserProfile(currentUserId, knownMetadataName).catch(() => undefined);
      return () => {
        active = false;
        unsubscribe();
      };
    }

    const refreshRemoteProfile = async (hasCachedName: boolean) => {
      if (!supabase) {
        if (!hasCachedName && active) {
          setSnapshot({
            userId: currentUserId,
            state: { status: 'unavailable', displayName: null },
          });
        }
        return;
      }

      const refreshRevision = profileRevision;
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('first_name')
          .eq('user_id', currentUserId)
          .maybeSingle();
        if (error) throw error;
        if (!active || profileRevision !== refreshRevision) return;
        const firstName = typeof data?.first_name === 'string' ? data.first_name.trim() : '';
        if (firstName) {
          await cacheUserProfile(currentUserId, firstName).catch(() => undefined);
        } else if (!hasCachedName && active) {
          setSnapshot({
            userId: currentUserId,
            state: { status: 'ready', displayName: null },
          });
        }
      } catch {
        if (!active || profileRevision !== refreshRevision || hasCachedName) return;
        setSnapshot({
          userId: currentUserId,
          state: { status: 'unavailable', displayName: null },
        });
      }
    };

    const cached = peekCachedUserProfile(currentUserId);
    if (cached !== undefined) {
      void refreshRemoteProfile(Boolean(cached?.firstName));
    } else {
      const readRevision = profileRevision;
      void readCachedUserProfile(currentUserId)
        .then((profile) => {
          if (!active || profileRevision !== readRevision) return;
          setSnapshot({
            userId: currentUserId,
            state: profile
              ? { status: 'ready', displayName: profile.firstName }
              : { status: 'resolving', displayName: null },
          });
          void refreshRemoteProfile(Boolean(profile?.firstName));
        })
        .catch(() => {
          if (!active || profileRevision !== readRevision) return;
          setSnapshot({
            userId: currentUserId,
            state: { status: 'resolving', displayName: null },
          });
          void refreshRemoteProfile(false);
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [knownMetadataName, userId]);

  const value = useMemo<UserProfileContextValue>(
    () => ({ localReady: state.status !== 'hydrating', state }),
    [state],
  );

  return <UserProfileContext.Provider value={value}>{children}</UserProfileContext.Provider>;
}

export function useUserProfileState() {
  const context = useContext(UserProfileContext);
  if (!context) {
    throw new Error('useUserProfileState must be used inside UserProfileProvider.');
  }
  return context;
}
