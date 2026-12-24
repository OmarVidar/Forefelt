import type { Session, User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';

import { capabilities } from '@/config/env';
import {
  completeAuthFromUrl,
  createAccountWithoutEmailSession,
  sendEmailLink,
  signInWithApple,
  signInWithGoogle,
  verifyEmailChangeOtp,
  verifyEmailOtpCode,
  type AuthActionResult,
} from '@/features/auth/auth-service';
import {
  associateGuestExperience,
  type LocalOwnerKey,
} from '@/features/auth/local-experience-repository';
import { establishBackendGuestSession } from '@/features/auth/backend-guest-session';
import { getOrCreateGuestId } from '@/features/auth/guest-identity';
import { supabase } from '@/features/auth/supabase';
import {
  clearPendingEmailProfile,
  persistPendingEmailProfile,
  type UserProfileInput,
} from '@/features/auth/user-profile';
import {
  clearCompletedEntryMode,
  getCompletedEntryMode,
  saveCompletedEntryMode,
  type CompletedEntryMode,
} from '@/lib/preferences';
import { clearAllVoiceNoteCache } from '@/features/perception/voice-note-cache';
import { clearPendingJudgeFeedItem } from '@/features/social/social-service';
import { purgeCachedImages } from '@/lib/media-cache';
import { clearAllPersistentCache, ensureCacheOwner } from '@/lib/persistent-cache';
import { forefeltApi } from '@/services/forefelt-api';

export type EntrySessionStatus = 'loading' | 'entry' | 'guest' | 'authenticated';

type ProviderAvailability = {
  apple: boolean;
  google: boolean;
  email: boolean;
};

type EntrySessionContextValue = {
  status: EntrySessionStatus;
  ownerKey: LocalOwnerKey | null;
  user: User | null;
  providers: ProviderAvailability;
  migrationNotice: string | null;
  enterAsGuest: () => Promise<void>;
  authenticateWithApple: () => Promise<AuthActionResult>;
  authenticateWithGoogle: () => Promise<AuthActionResult>;
  requestEmailLink: (input: {
    email: string;
    profile: UserProfileInput | null;
  }) => Promise<void>;
  verifyEmailCode: (input: {
    email: string;
    token: string;
  }) => Promise<void>;
  signUpWithoutEmail: (profile: UserProfileInput) => Promise<void>;
  verifyAccountEmailChange: (input: {
    email: string;
    token: string;
  }) => Promise<void>;
  completeEmailAuth: (url: string) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
};

const EntrySessionContext = createContext<EntrySessionContextValue | null>(null);

export function EntrySessionProvider({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(false);
  const [entryMode, setEntryMode] = useState<CompletedEntryMode | null>(null);
  const [guestId, setGuestId] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [associatedUserId, setAssociatedUserId] = useState<string | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [providerAvailabilityReady, setProviderAvailabilityReady] = useState(
    !capabilities.appleAuthentication || Platform.OS !== 'ios',
  );
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);

  const updateSession = useCallback((nextSession: Session | null) => {
    setSession((current) => {
      if (!nextSession) return null;
      if (
        current
        && current.user.id === nextSession.user.id
        && current.user.email === nextSession.user.email
        && current.user.new_email === nextSession.user.new_email
        && current.user.updated_at === nextSession.user.updated_at
      ) {
        return current.access_token === nextSession.access_token
          ? current
          : { ...nextSession, user: current.user };
      }
      return nextSession;
    });
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      getCompletedEntryMode(),
      getOrCreateGuestId(),
      supabase?.auth.getSession() ?? Promise.resolve({ data: { session: null }, error: null }),
    ])
      .then(([storedEntryMode, storedGuestId, sessionResult]) => {
        if (!active) return;
        setEntryMode(storedEntryMode);
        setGuestId(storedGuestId);
        updateSession(sessionResult.data.session);
      })
      .finally(() => {
        if (active) setReady(true);
      });

    return () => {
      active = false;
    };
  }, [updateSession]);

  useEffect(() => {
    if (!capabilities.appleAuthentication || Platform.OS !== 'ios') return;
    let active = true;
    void AppleAuthentication.isAvailableAsync()
      .then((available) => {
        if (active) setAppleAvailable(available);
      })
      .catch(() => {
        if (active) setAppleAvailable(false);
      })
      .finally(() => {
        if (active) setProviderAvailabilityReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // Interactive sign-in methods commit their app session only after their
      // account/profile work has completed. Other auth events still keep tokens current.
      if (event === 'SIGNED_IN') return;
      updateSession(nextSession);
    });
    return () => data.subscription.unsubscribe();
  }, [updateSession]);

  useEffect(() => {
    if (!session) return;
    void persistPendingEmailProfile(session).catch(() => undefined);
    void ensureCacheOwner(session.user.id).then((switchedOwner) => {
      if (!switchedOwner) return;
      clearPendingJudgeFeedItem();
      clearAllVoiceNoteCache();
      void purgeCachedImages();
    });
  }, [session]);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let wasActive = AppState.currentState === 'active';
    if (wasActive) client.auth.startAutoRefresh();
    const subscription = AppState.addEventListener('change', (state) => {
      const isActive = state === 'active';
      if (isActive === wasActive) return;
      wasActive = isActive;
      if (isActive) client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!session || associatedUserId === session.user.id) return;
    let active = true;
    if (!guestId) {
      void Promise.resolve().then(() => {
        if (active) setAssociatedUserId(session.user.id);
      });
      return () => {
        active = false;
      };
    }
    let localAssociationFinished = false;
    const finishLocalAssociation = () => {
      localAssociationFinished = true;
      if (!active) return;
      setEntryMode('account');
      setAssociatedUserId(session.user.id);
    };
    void associateGuestExperience({
      guestId,
      userId: session.user.id,
      accessToken: session.access_token,
      onLocalAssociated: finishLocalAssociation,
    })
      .then(async ({ migratedLocal, serverSyncPending, guestIdentityRetired }) => {
        await saveCompletedEntryMode('account');
        if (active) {
          if (guestIdentityRetired) setGuestId(await getOrCreateGuestId());
          setEntryMode('account');
          setMigrationNotice(
            serverSyncPending
              ? 'Your progress is safe on this device and will sync when Forefelt reconnects.'
              : migratedLocal
                ? 'Your guest progress is now part of this account.'
                : null,
          );
        }
      })
      .catch((error: unknown) => {
        if (active) {
          if (!localAssociationFinished) setAssociatedUserId(session.user.id);
          setMigrationNotice(
            error instanceof Error
              ? error.message
              : 'Your guest history is still safe on this device and will sync later.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [associatedUserId, guestId, session]);

  useEffect(() => {
    if (!ready || entryMode !== 'guest' || session || !guestId || !capabilities.remoteSituationInterpretation) {
      return;
    }
    let active = true;
    void forefeltApi
      .health()
      .then(() => (active ? establishBackendGuestSession(guestId) : undefined))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [entryMode, guestId, ready, session]);

  const enterAsGuest = useCallback(async () => {
    const id = guestId ?? (await getOrCreateGuestId());
    setGuestId(id);
    await saveCompletedEntryMode('guest');
    setEntryMode('guest');
  }, [guestId]);

  const authenticateWithApple = useCallback(async () => {
    const result = await signInWithApple();
    if (result.status === 'success') {
      setSession(result.session);
      await saveCompletedEntryMode('account');
      setEntryMode('account');
    }
    return result;
  }, []);
  const authenticateWithGoogle = useCallback(async () => {
    const result = await signInWithGoogle();
    if (result.status === 'success') {
      setSession(result.session);
      await saveCompletedEntryMode('account');
      setEntryMode('account');
    }
    return result;
  }, []);
  const requestEmailLink = useCallback(
    (input: { email: string; profile: UserProfileInput | null }) => sendEmailLink(input),
    [],
  );

  const verifyEmailCode = useCallback(
    async (input: { email: string; token: string }) => {
      const nextSession = await verifyEmailOtpCode(input);
      let profileError: unknown = null;
      try {
        await persistPendingEmailProfile(nextSession);
      } catch (caught) {
        profileError = caught;
        await clearPendingEmailProfile();
      }
      setSession(nextSession);
      await saveCompletedEntryMode('account');
      setEntryMode('account');
      if (profileError) throw profileError;
    },
    [],
  );

  const signUpWithoutEmail = useCallback(async (profile: UserProfileInput) => {
    const { session: nextSession } = await createAccountWithoutEmailSession(profile);
    setSession(nextSession);
    await saveCompletedEntryMode('account');
    setEntryMode('account');
  }, []);

  const verifyAccountEmailChange = useCallback(
    async (input: { email: string; token: string }) => {
      const nextSession = await verifyEmailChangeOtp(input);
      updateSession(nextSession);
    },
    [updateSession],
  );

  const completeEmailAuth = useCallback(async (url: string) => {
    const nextSession = await completeAuthFromUrl(url);
    if (!nextSession) throw new Error('Email sign-in did not create a session.');
    let profileError: unknown = null;
    try {
      await persistPendingEmailProfile(nextSession);
    } catch (caught) {
      profileError = caught;
      await clearPendingEmailProfile();
    }
    setSession(nextSession);
    await saveCompletedEntryMode('account');
    setEntryMode('account');
    if (profileError) throw profileError;
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    }
    clearPendingJudgeFeedItem();
    clearAllVoiceNoteCache();
    await Promise.all([
      clearCompletedEntryMode(),
      clearAllPersistentCache(),
      purgeCachedImages(),
    ]);
    setSession(null);
    setAssociatedUserId(null);
    setEntryMode(null);
    setMigrationNotice(null);
  }, []);

  const deleteAccount = useCallback(async () => {
    await forefeltApi.deleteAccount();
    if (supabase) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    }
    clearPendingJudgeFeedItem();
    clearAllVoiceNoteCache();
    await Promise.all([
      clearCompletedEntryMode(),
      clearAllPersistentCache(),
      purgeCachedImages(),
    ]);
    setSession(null);
    setAssociatedUserId(null);
    setEntryMode(null);
    setMigrationNotice(null);
  }, []);

  const sessionOwnerReady = !session || associatedUserId === session.user.id;
  const status: EntrySessionStatus = !ready || !providerAvailabilityReady || !sessionOwnerReady
    ? 'loading'
    : session
      ? 'authenticated'
      : entryMode === 'guest'
        ? 'guest'
        : 'entry';

  const user = session?.user ?? null;

  const ownerKey = useMemo<LocalOwnerKey | null>(() => {
    if (user && associatedUserId === user.id) return `user:${user.id}`;
    if (!session && status === 'guest' && guestId) return `guest:${guestId}`;
    return null;
  }, [associatedUserId, guestId, session, status, user]);

  const value = useMemo<EntrySessionContextValue>(
    () => ({
      status,
      ownerKey,
      user,
      providers: {
        apple: appleAvailable,
        google: capabilities.googleAuthentication,
        email: capabilities.emailAuthentication,
      },
      migrationNotice,
      enterAsGuest,
      authenticateWithApple,
      authenticateWithGoogle,
      requestEmailLink,
      verifyEmailCode,
      signUpWithoutEmail,
      verifyAccountEmailChange,
      completeEmailAuth,
      signOut,
      deleteAccount,
    }),
    [
      appleAvailable,
      authenticateWithApple,
      authenticateWithGoogle,
      completeEmailAuth,
      deleteAccount,
      enterAsGuest,
      migrationNotice,
      ownerKey,
      requestEmailLink,
      signUpWithoutEmail,
      user,
      verifyAccountEmailChange,
      verifyEmailCode,
      signOut,
      status,
    ],
  );

  return <EntrySessionContext.Provider value={value}>{children}</EntrySessionContext.Provider>;
}

export function useEntrySession() {
  const context = useContext(EntrySessionContext);
  if (!context) throw new Error('useEntrySession must be used inside EntrySessionProvider.');
  return context;
}
