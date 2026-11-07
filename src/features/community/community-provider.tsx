import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { useEntrySession } from '@/features/auth/entry-session-provider';
import { supabase } from '@/features/auth/supabase';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import { communityService } from '@/features/community/community-service';
import { surfaceCommunityNotification } from '@/features/community/community-notifications';
import type {
  CommunityChannel,
  CommunityNotification,
  CommunityProfile,
  CommunityRealtimeEvent,
} from '@/features/community/model';

type CommunityState = 'idle' | 'loading' | 'ready' | 'error';
type ChannelListener = (event: CommunityRealtimeEvent) => void;

type CommunityContextValue = {
  state: CommunityState;
  error: string | null;
  channels: CommunityChannel[];
  profile: CommunityProfile | null;
  notifications: CommunityNotification[];
  unreadTotal: number;
  notificationUnread: number;
  presenceByChannel: Record<string, number>;
  onlineUsersByChannel: Record<string, string[]>;
  realtimeConnected: boolean;
  refresh: () => Promise<void>;
  markChannelRead: (channelId: string, messageId?: string | null) => Promise<void>;
  setChannelNotifications: (channelId: string, level: 'mentions' | 'muted') => Promise<void>;
  markNotificationsRead: () => Promise<void>;
  sendTyping: (channelId: string, typing: boolean) => void;
  subscribeToChannel: (channelId: string, listener: ChannelListener) => () => void;
};

const CommunityContext = createContext<CommunityContextValue | null>(null);

function realtimeOperation(payload: Record<string, unknown>) {
  const value = payload.eventType ?? payload.operation ?? payload.type;
  return typeof value === 'string' ? value.toUpperCase() : 'UPDATE';
}

export function CommunityProvider({ children }: PropsWithChildren) {
  const { status, user } = useEntrySession();
  const { state: userProfileState } = useUserProfileState();
  const [state, setState] = useState<CommunityState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [channels, setChannels] = useState<CommunityChannel[]>([]);
  const [profile, setProfile] = useState<CommunityProfile | null>(null);
  const [notifications, setNotifications] = useState<CommunityNotification[]>([]);
  const [presenceByChannel, setPresenceByChannel] = useState<Record<string, number>>({});
  const [onlineUsersByChannel, setOnlineUsersByChannel] = useState<Record<string, string[]>>({});
  const [connectedChannels, setConnectedChannels] = useState<Set<string>>(new Set());
  const listenersRef = useRef(new Map<string, Set<ChannelListener>>());
  const realtimeChannelsRef = useRef(new Map<string, RealtimeChannel>());
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profileRef = useRef<CommunityProfile | null>(null);
  const knownNotificationIdsRef = useRef<Set<string> | null>(null);
  const channelKey = channels.map((channel) => channel.id).join(':');

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    if (userProfileState.status !== 'ready') return;
    const socialProfile = userProfileState.profile;
    setProfile((current) => {
      if (!current || current.id !== socialProfile.userId) return current;
      return {
        ...current,
        displayName: socialProfile.displayName,
        username: socialProfile.username,
        avatarPath: socialProfile.avatarPath,
        avatarVersion: socialProfile.avatarVersion,
        avatarUrl: socialProfile.avatarUrl,
      };
    });
    realtimeChannelsRef.current.forEach((realtimeChannel) => {
      void realtimeChannel.track({
        userId: socialProfile.userId,
        displayName: socialProfile.displayName,
        onlineAt: new Date().toISOString(),
      });
    });
    listenersRef.current.forEach((listeners) => {
      listeners.forEach((listener) => listener({
        kind: 'profile',
        userId: socialProfile.userId,
      }));
    });
  }, [userProfileState]);

  const refresh = useCallback(async () => {
    if (status !== 'authenticated') return;
    try {
      const [nextChannels, nextNotifications] = await Promise.all([
        communityService.channels(),
        communityService.notifications(),
      ]);
      setChannels(nextChannels);
      setNotifications(nextNotifications);
      const knownIds = knownNotificationIdsRef.current;
      if (knownIds && AppState.currentState !== 'active') {
        const newest = nextNotifications.find((notification) => (
          !notification.readAt && !knownIds.has(notification.id)
        ));
        if (newest) void surfaceCommunityNotification(newest);
      }
      knownNotificationIdsRef.current = new Set(nextNotifications.map((notification) => notification.id));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Community couldn’t refresh.');
    }
  }, [status]);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => void refresh(), 220);
  }, [refresh]);

  useEffect(() => {
    let active = true;
    if (status !== 'authenticated' || !user || !supabase) {
      queueMicrotask(() => {
        if (!active) return;
        setState('idle');
        setChannels([]);
        setProfile(null);
        setNotifications([]);
        knownNotificationIdsRef.current = null;
        setError(null);
      });
      return () => {
        active = false;
      };
    }

    queueMicrotask(() => {
      if (active) setState('loading');
    });
    void communityService.bootstrap()
      .then(async (bootstrap) => {
        if (!active) return;
        setProfile(bootstrap.profile);
        setChannels(bootstrap.channels);
        const nextNotifications = await communityService.notifications();
        if (!active) return;
        setNotifications(nextNotifications);
        knownNotificationIdsRef.current = new Set(nextNotifications.map((notification) => notification.id));
        setState('ready');
        setError(null);
      })
      .catch((caught) => {
        if (!active) return;
        setState('error');
        setError(caught instanceof Error ? caught.message : 'Community is unavailable.');
      });

    return () => {
      active = false;
    };
  }, [status, user]);

  useEffect(() => {
    if (state !== 'ready' || !user || !supabase || !channelKey) return;
    const realtimeClient = supabase;
    const realtimeMap = realtimeChannelsRef.current;
    let active = true;
    const created: RealtimeChannel[] = [];

    const notify = (channelId: string, event: CommunityRealtimeEvent) => {
      listenersRef.current.get(channelId)?.forEach((listener) => listener(event));
    };

    void realtimeClient.auth.getSession().then(async ({ data }) => {
      const accessToken = data.session?.access_token;
      if (!active || !accessToken) return;
      await realtimeClient.realtime.setAuth(accessToken);
      if (!active) return;

      channels.forEach((channelSummary) => {
        const channelId = channelSummary.id;
        const realtimeChannel = realtimeClient
          .channel(`community:${channelId}`, {
            config: {
              private: true,
              broadcast: { ack: true, self: false },
              presence: { key: user.id },
            },
          })
          .on('broadcast', { event: 'message' }, ({ payload }) => {
            const operation = realtimeOperation(payload as Record<string, unknown>);
            notify(channelId, {
              kind: 'message',
              operation: operation === 'INSERT' || operation === 'DELETE' ? operation : 'UPDATE',
            });
            scheduleRefresh();
          })
          .on('broadcast', { event: 'reaction' }, ({ payload }) => {
            const operation = realtimeOperation(payload as Record<string, unknown>);
            notify(channelId, {
              kind: 'reaction',
              operation: operation === 'DELETE' ? 'DELETE' : 'INSERT',
            });
          })
          .on('broadcast', { event: 'profile' }, ({ payload }) => {
            const change = payload as {
              new?: { user_id?: string };
              record?: { user_id?: string };
            };
            const changedUserId = change.new?.user_id ?? change.record?.user_id;
            if (!changedUserId) return;
            notify(channelId, { kind: 'profile', userId: changedUserId });
            scheduleRefresh();
          })
          .on('broadcast', { event: 'typing' }, ({ payload }) => {
            const typing = payload as Partial<{
              userId: string;
              displayName: string;
              typing: boolean;
            }>;
            if (!typing.userId || typing.userId === user.id || !typing.displayName) return;
            notify(channelId, {
              kind: 'typing',
              userId: typing.userId,
              displayName: typing.displayName,
              typing: Boolean(typing.typing),
            });
          })
          .on('presence', { event: 'sync' }, () => {
            const onlineUserIds = Object.keys(realtimeChannel.presenceState());
            const count = onlineUserIds.length;
            setPresenceByChannel((current) => ({ ...current, [channelId]: count }));
            setOnlineUsersByChannel((current) => ({ ...current, [channelId]: onlineUserIds }));
          })
          .subscribe(async (realtimeStatus) => {
            const connected = realtimeStatus === 'SUBSCRIBED';
            setConnectedChannels((current) => {
              const next = new Set(current);
              if (connected) next.add(channelId);
              else next.delete(channelId);
              return next;
            });
            if (connected) {
              const identity = profileRef.current;
              await realtimeChannel.track({
                userId: user.id,
                displayName: identity?.displayName ?? 'Member',
                onlineAt: new Date().toISOString(),
              });
            }
          });

        created.push(realtimeChannel);
        realtimeMap.set(channelId, realtimeChannel);
      });
    });

    return () => {
      active = false;
      created.forEach((realtimeChannel) => {
        void realtimeChannel.untrack();
        void realtimeClient.removeChannel(realtimeChannel);
      });
      realtimeMap.clear();
      setConnectedChannels(new Set());
      setPresenceByChannel({});
      setOnlineUsersByChannel({});
    };
    // Reconnect only when channel membership changes, not when unread summaries refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelKey, scheduleRefresh, state, user?.id]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh, status]);

  useEffect(() => () => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
  }, []);

  const markChannelRead = useCallback(async (channelId: string, messageId?: string | null) => {
    const nextChannels = await communityService.markRead(channelId, messageId);
    setChannels(nextChannels);
    setNotifications((current) => current.map((notification) => (
      notification.channelId === channelId && !notification.readAt
        ? { ...notification, readAt: new Date().toISOString() }
        : notification
    )));
  }, []);

  const markNotificationsRead = useCallback(async () => {
    await communityService.markNotificationsRead();
    const readAt = new Date().toISOString();
    setNotifications((current) => current.map((notification) => ({ ...notification, readAt })));
  }, []);

  const setChannelNotifications = useCallback(async (
    channelId: string,
    level: 'mentions' | 'muted',
  ) => {
    const nextChannels = await communityService.setNotifications(channelId, level);
    setChannels(nextChannels);
  }, []);

  const subscribeToChannel = useCallback((channelId: string, listener: ChannelListener) => {
    const listeners = listenersRef.current.get(channelId) ?? new Set<ChannelListener>();
    listeners.add(listener);
    listenersRef.current.set(channelId, listeners);
    return () => {
      const current = listenersRef.current.get(channelId);
      current?.delete(listener);
      if (current?.size === 0) listenersRef.current.delete(channelId);
    };
  }, []);

  const sendTyping = useCallback((channelId: string, typing: boolean) => {
    const identity = profileRef.current;
    const realtimeChannel = realtimeChannelsRef.current.get(channelId);
    if (!identity || !realtimeChannel || !user) return;
    void realtimeChannel.send({
      type: 'broadcast',
      event: 'typing',
      payload: {
        userId: user.id,
        displayName: identity.displayName,
        typing,
      },
    });
  }, [user]);

  const unreadTotal = useMemo(
    () => channels.reduce((total, channel) => total + channel.unreadCount, 0),
    [channels],
  );
  const notificationUnread = useMemo(
    () => notifications.filter((notification) => !notification.readAt).length,
    [notifications],
  );

  const value = useMemo<CommunityContextValue>(() => ({
    state,
    error,
    channels,
    profile,
    notifications,
    unreadTotal,
    notificationUnread,
    presenceByChannel,
    onlineUsersByChannel,
    realtimeConnected: channels.length > 0 && connectedChannels.size === channels.length,
    refresh,
    markChannelRead,
    setChannelNotifications,
    markNotificationsRead,
    sendTyping,
    subscribeToChannel,
  }), [
    channels,
    connectedChannels.size,
    error,
    markChannelRead,
    markNotificationsRead,
    notificationUnread,
    notifications,
    onlineUsersByChannel,
    presenceByChannel,
    profile,
    refresh,
    sendTyping,
    setChannelNotifications,
    state,
    subscribeToChannel,
    unreadTotal,
  ]);

  return <CommunityContext.Provider value={value}>{children}</CommunityContext.Provider>;
}

export function useCommunity() {
  const value = useContext(CommunityContext);
  if (!value) throw new Error('useCommunity must be used inside CommunityProvider.');
  return value;
}

