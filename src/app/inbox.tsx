import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';

import { BackButton } from '@/components/core/back-button';
import { BottomSheetOverlay } from '@/components/core/bottom-sheet-overlay';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  CommunityComposer,
  type PendingCommunityImage,
} from '@/features/community/components/community-composer';
import { CommunityAvatar } from '@/features/community/components/community-avatar';
import { CommunityImageViewer } from '@/features/community/components/community-image-viewer';
import { CommunityMessageRow } from '@/features/community/components/community-message-row';
import { useCommunity } from '@/features/community/community-provider';
import { communityService } from '@/features/community/community-service';
import type {
  CommunityChannel,
  CommunityEmoji,
  CommunityMessage,
  CommunityProfile,
  CommunityReportReason,
} from '@/features/community/model';
import { communityEmojis } from '@/features/community/model';
import { layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import { analytics } from '@/services/analytics';

type PendingSend = {
  nonce: string;
  body: string;
  replyTo: CommunityMessage | null;
  mentionUserIds: string[];
  image: PendingCommunityImage | null;
  attachmentId?: string;
};

const reportReasons: { label: string; value: CommunityReportReason }[] = [
  { label: 'Spam or scam', value: 'spam' },
  { label: 'Harassment', value: 'harassment' },
  { label: 'Hate or abuse', value: 'hate' },
  { label: 'Threat or safety concern', value: 'threat' },
  { label: 'Private information', value: 'private_information' },
  { label: 'Sexual content', value: 'sexual_content' },
  { label: 'Something else', value: 'other' },
];

const communityComposerTopInset = 6;

type TimelineRow = {
  message: CommunityMessage;
  grouped: boolean;
  dayText: string | null;
};

type PendingLatestScroll = {
  animated: boolean;
  reason: 'initial' | 'outgoing' | 'incoming' | 'manual';
  targetNonce?: string;
};

const preservedReadingPosition = { minIndexForVisible: 0 } as const;
const minimumLatestProximity = 64;
const maximumLatestProximity = 160;

const shortDayFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});

const fullDayFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const memberJoinedFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  year: 'numeric',
});

function sameDay(left: string, right: string) {
  const first = new Date(left);
  const second = new Date(right);
  return first.getFullYear() === second.getFullYear()
    && first.getMonth() === second.getMonth()
    && first.getDate() === second.getDate();
}

function dayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  if (
    date.getFullYear() === today.getFullYear()
    && date.getMonth() === today.getMonth()
    && date.getDate() === today.getDate()
  ) {
    return 'Today';
  }
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear()
    && date.getMonth() === yesterday.getMonth()
    && date.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }
  return date.getFullYear() === today.getFullYear()
    ? shortDayFormatter.format(date)
    : fullDayFormatter.format(date);
}

function groupedWithOlder(message: CommunityMessage, older?: CommunityMessage) {
  if (!older || message.author.id !== older.author.id) return false;
  return Math.abs(new Date(message.createdAt).getTime() - new Date(older.createdAt).getTime()) < 5 * 60_000;
}

function uniqueMessages(latest: CommunityMessage[], existing: CommunityMessage[]) {
  const latestIds = new Set(latest.map((message) => message.id));
  const latestNonces = new Set(latest.map((message) => message.clientNonce));
  const existingByNonce = new Map(existing.map((message) => [message.clientNonce, message]));
  const reconciledLatest = latest.map((message) => {
    const current = existingByNonce.get(message.clientNonce);
    // Keep the local optimistic timestamp stable when the server acknowledges
    // the same nonce. Changing its sort key during reconciliation can reorder
    // adjacent rapid sends even though it is still the same rendered message.
    return current ? { ...message, createdAt: current.createdAt } : message;
  });
  return [
    ...reconciledLatest,
    ...existing.filter((message) => !latestIds.has(message.id) && !latestNonces.has(message.clientNonce)),
  ].sort((left, right) => (
    new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
  ));
}

function collectDeletedAttachmentPaths(
  previous: CommunityMessage[],
  next: CommunityMessage[],
): { evictedPaths: string[]; removedIds: Set<string> } {
  const nextById = new Map(next.map((m) => [m.id, m]));
  const evictedPaths: string[] = [];
  const removedIds = new Set<string>();

  for (const prev of previous) {
    if (prev.id.startsWith('optimistic:')) continue;
    const updated = nextById.get(prev.id);
    if (!updated) {
      removedIds.add(prev.id);
      if (prev.attachment?.objectPath) evictedPaths.push(prev.attachment.objectPath);
      continue;
    }
    if (updated.deletedAt && !prev.deletedAt) {
      removedIds.add(prev.id);
      if (prev.attachment?.objectPath) evictedPaths.push(prev.attachment.objectPath);
    } else if (prev.attachment?.objectPath && !updated.attachment) {
      evictedPaths.push(prev.attachment.objectPath);
    }
  }
  return { evictedPaths, removedIds };
}

/**
 * Reconciles the latest server page against local state so both soft-deleted
 * (deletedAt != null) and hard-deleted (row removed server-side) messages
 * inside the top page window disappear immediately from state and cache.
 */
function reconcileLatestMessages(
  latest: CommunityMessage[],
  existing: CommunityMessage[],
  pageLimit = 30,
): { messages: CommunityMessage[]; evictedPaths: string[]; removedIds: Set<string> } {
  const latestIds = new Set(latest.map((message) => message.id));
  const latestNonces = new Set(latest.map((message) => message.clientNonce));
  const existingByNonce = new Map(existing.map((message) => [message.clientNonce, message]));

  const reconciledLatest = latest.map((message) => {
    const current = existingByNonce.get(message.clientNonce);
    return current ? { ...message, createdAt: current.createdAt } : message;
  });

  const hasOlderWindow = latest.length >= pageLimit;
  const oldestLatestTs = hasOlderWindow
    ? Math.min(...latest.map((m) => Date.parse(m.createdAt) || 0))
    : Number.NEGATIVE_INFINITY;

  const keptExisting: CommunityMessage[] = [];
  for (const message of existing) {
    if (latestIds.has(message.id) || latestNonces.has(message.clientNonce)) continue;
    // Keep only still-in-flight local sends or paginated messages strictly older
    // than the refreshed server page. Anything inside the refreshed window that
    // the server no longer returns has been deleted server-side.
    if (message.delivery === 'sending' || message.delivery === 'failed') {
      keptExisting.push(message);
      continue;
    }
    const ts = Date.parse(message.createdAt) || 0;
    if (hasOlderWindow && ts < oldestLatestTs) {
      keptExisting.push(message);
    }
  }

  const merged = [...reconciledLatest, ...keptExisting].sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  );
  const { evictedPaths, removedIds } = collectDeletedAttachmentPaths(existing, merged);
  return { messages: merged, evictedPaths, removedIds };
}

export default function InboxScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { status, user } = useEntrySession();
  const {
    state,
    error: communityError,
    channels,
    profile,
    notifications,
    notificationUnread,
    presenceByChannel,
    onlineUsersByChannel,
    realtimeConnected,
    refresh,
    markChannelRead,
    setChannelNotifications,
    markNotificationsRead,
    sendTyping,
    subscribeToChannel,
  } = useCommunity();
  const [preferredChannelId, setPreferredChannelId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<CommunityMessage | null>(null);
  const [editing, setEditing] = useState<CommunityMessage | null>(null);
  const [pendingImage, setPendingImage] = useState<PendingCommunityImage | null>(null);
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mentionSuggestions, setMentionSuggestions] = useState<CommunityProfile[]>([]);
  const [mentionIds, setMentionIds] = useState<Record<string, string>>({});
  const [contextMessage, setContextMessage] = useState<CommunityMessage | null>(null);
  const [previewImageMessage, setPreviewImageMessage] = useState<CommunityMessage | null>(null);
  const [reportMessage, setReportMessage] = useState<CommunityMessage | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [channelInfoOpen, setChannelInfoOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [memberProfile, setMemberProfile] = useState<CommunityProfile | null>(null);
  const [memberProfileLoading, setMemberProfileLoading] = useState(false);
  const [typingMembers, setTypingMembers] = useState<Record<string, string>>({});
  const [newMessageCount, setNewMessageCount] = useState(0);
  const [preserveReadingPosition, setPreserveReadingPosition] = useState(false);
  const [composerContentHeight, setComposerContentHeight] = useState(56);
  const [measuredHeaderHeight, setMeasuredHeaderHeight] = useState(184);
  const listRef = useRef<FlatList<TimelineRow>>(null);
  const focusedRef = useRef(false);
  const nearBottomRef = useRef(true);
  const scrollOffsetRef = useRef(0);
  const listViewportHeightRef = useRef(0);
  const messageCountRef = useRef(0);
  const latestMessageIdRef = useRef<string | null>(null);
  const oldestMessageRef = useRef<{ createdAt: string; id: string } | null>(null);
  const listLayoutReadyRef = useRef(false);
  const listContentReadyRef = useRef(false);
  const laidOutLatestNonceRef = useRef<string | null>(null);
  const pendingLatestScrollRef = useRef<PendingLatestScroll | null>({
    animated: false,
    reason: 'initial',
  });
  const latestScrollInFlightRef = useRef(false);
  const knownMessageNoncesRef = useRef(new Set<string>());
  const liveArrivalNoncesRef = useRef(new Set<string>());
  const loadedChannelIdRef = useRef<string | null>(null);
  const channelLoadGenerationRef = useRef(0);
  const realtimeReloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mentionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingSentRef = useRef(false);
  const typingExpiryRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pendingSendsRef = useRef(new Map<string, PendingSend>());
  const deliveringNoncesRef = useRef(new Set<string>());
  const keyboard = useReanimatedKeyboardAnimation();
  const baseFrameHeight = useSharedValue(0);
  const currentFrameHeight = useSharedValue(0);
  const headerHeight = useSharedValue(184);

  const navigationClearance = Math.max(insets.bottom, space.xs);
  const navDelta = Math.max(0, navigationClearance - space.xs);

  const defaultChannel = channels.find((channel) => channel.isDefault) ?? channels[0] ?? null;
  const selectedChannelId = channels.some((channel) => channel.id === preferredChannelId)
    ? preferredChannelId
    : defaultChannel?.id ?? null;
  const activeChannel = channels.find((channel) => channel.id === selectedChannelId) ?? null;
  const onlineCount = activeChannel ? presenceByChannel[activeChannel.id] ?? 0 : 0;
  const onlineUserIds = activeChannel ? onlineUsersByChannel[activeChannel.id] : undefined;
  const onlineUserIdSet = useMemo(() => new Set(onlineUserIds ?? []), [onlineUserIds]);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setEmojiOpen(false));
    return () => shown.remove();
  }, []);

  // Re-anchor baseline height whenever the app returns from background with the
  // keyboard closed so Android's adjustResize never double-lifts the composer.
  useEffect(() => {
    let wasActive = AppState.currentState === 'active';
    const sub = AppState.addEventListener('change', (nextState) => {
      const isActive = nextState === 'active';
      if (isActive === wasActive) return;
      wasActive = isActive;
      const latestHeight = currentFrameHeight.get();
      if (isActive && !Keyboard.isVisible() && latestHeight > 0) {
        baseFrameHeight.set(latestHeight);
      }
    });
    return () => sub.remove();
  }, [baseFrameHeight, currentFrameHeight]);

  const handleFrameLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextHeight <= 0) return;
    currentFrameHeight.set(nextHeight);
    if (
      (Math.abs(keyboard.height.get()) < 8 && !Keyboard.isVisible())
      || baseFrameHeight.get() === 0
      || nextHeight > baseFrameHeight.get()
    ) {
      baseFrameHeight.set(nextHeight);
    }
  }, [baseFrameHeight, currentFrameHeight, keyboard.height]);

  const handleHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextHeight <= 0) return;
    headerHeight.set(nextHeight);
    setMeasuredHeaderHeight((current) => (Math.abs(nextHeight - current) <= 1 ? current : nextHeight));
  }, [headerHeight]);

  const headerCollapseStyle = useAnimatedStyle(() => {
    const progress = Math.max(0, Math.min(1, keyboard.progress.value));
    const measured = headerHeight.value > 0 ? headerHeight.value : 184;
    return {
      opacity: 1 - progress,
      transform: [{ translateY: -measured * progress }],
    };
  });

  const headerAnimatedProps = useAnimatedProps<ViewProps>(() => ({
    pointerEvents: keyboard.progress.value > 0.5 ? 'none' : 'auto',
  }));

  // Absorb nav-bar clearance reduction into the outer frame lift whenever
  // Android edge-to-edge or iOS lifts the frame, falling back to shrinking
  // composer bottom padding if Android adjustResize already shrank the window.
  // Keeps the composer pill flush to the keyboard and messages 8px above the
  // composer across gesture nav, 3-button nav, and iOS with zero JS re-renders.
  const keyboardInsetStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -keyboard.height.value);
    const progress = Math.max(0, Math.min(1, keyboard.progress.value));
    const nativeShrink =
      baseFrameHeight.value > 0 && currentFrameHeight.value > 0
        ? Math.max(0, baseFrameHeight.value - currentFrameHeight.value)
        : 0;
    const effectiveLift = Math.max(0, kbHeight - nativeShrink);
    const navReduction = navDelta * progress;
    return {
      paddingBottom: Math.max(0, effectiveLift - navReduction),
    };
  }, [navDelta]);

  const composerSafeBottomStyle = useAnimatedStyle(() => {
    const kbHeight = Math.max(0, -keyboard.height.value);
    const progress = Math.max(0, Math.min(1, keyboard.progress.value));
    const nativeShrink =
      baseFrameHeight.value > 0 && currentFrameHeight.value > 0
        ? Math.max(0, baseFrameHeight.value - currentFrameHeight.value)
        : 0;
    const effectiveLift = Math.max(0, kbHeight - nativeShrink);
    const shortfall = Math.max(0, navDelta * progress - effectiveLift);
    return {
      paddingBottom: Math.max(space.xs, navigationClearance - shortfall),
    };
  }, [navDelta, navigationClearance]);

  const flushPendingLatestScroll = useCallback((laidOutNonce?: string) => {
    const pending = pendingLatestScrollRef.current;
    // A zero offset is the latest edge of this always-inverted list. Waiting for
    // the target row's layout prevents an early scroll against stale content.
    if (
      !pending
      || (pending.targetNonce && pending.targetNonce !== laidOutNonce)
      || !listLayoutReadyRef.current
      || !listContentReadyRef.current
      || messageCountRef.current === 0
      || !listRef.current
    ) return;

    pendingLatestScrollRef.current = null;
    if (pending.reason === 'initial' && !nearBottomRef.current) {
      return;
    }
    if (scrollOffsetRef.current <= 1 || latestScrollInFlightRef.current) {
      return;
    }

    latestScrollInFlightRef.current = pending.animated;
    listRef.current.scrollToOffset({ offset: 0, animated: pending.animated });
  }, []);

  const requestLatestScroll = useCallback((request: PendingLatestScroll, waitForTargetLayout = false) => {
    nearBottomRef.current = true;
    setPreserveReadingPosition(false);
    setNewMessageCount(0);
    if (waitForTargetLayout) listContentReadyRef.current = false;
    pendingLatestScrollRef.current = request;
    flushPendingLatestScroll(laidOutLatestNonceRef.current ?? undefined);
  }, [flushPendingLatestScroll]);

  const handleListLayout = useCallback((event: LayoutChangeEvent) => {
    const viewportHeight = event.nativeEvent.layout.height;
    listViewportHeightRef.current = viewportHeight;
    listLayoutReadyRef.current = viewportHeight > 0;
    flushPendingLatestScroll(laidOutLatestNonceRef.current ?? undefined);
  }, [flushPendingLatestScroll]);

  const handleListContentSizeChange = useCallback((_width: number, height: number) => {
    listContentReadyRef.current = height > 0;
    flushPendingLatestScroll(laidOutLatestNonceRef.current ?? undefined);
  }, [flushPendingLatestScroll]);

  const handleLatestMessageLayout = useCallback((clientNonce: string) => {
    laidOutLatestNonceRef.current = clientNonce;
    const pending = pendingLatestScrollRef.current;
    if (!pending?.targetNonce || pending.targetNonce !== clientNonce) return;
    listContentReadyRef.current = true;
    messageCountRef.current = Math.max(messageCountRef.current, 1);
    flushPendingLatestScroll(clientNonce);
  }, [flushPendingLatestScroll]);

  useEffect(() => {
    messageCountRef.current = messages.length;
    latestMessageIdRef.current = messages[0]?.id ?? null;
    const oldest = messages.at(-1);
    oldestMessageRef.current = oldest ? { createdAt: oldest.createdAt, id: oldest.id } : null;
    flushPendingLatestScroll(laidOutLatestNonceRef.current ?? undefined);
  }, [flushPendingLatestScroll, messages]);

  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    requestLatestScroll({ animated: false, reason: 'initial' });
    analytics.track('community_opened');
    void refresh();
    return () => {
      focusedRef.current = false;
      if (selectedChannelId) sendTyping(selectedChannelId, false);
    };
  }, [refresh, requestLatestScroll, selectedChannelId, sendTyping]));

  const clearDeletedUiTargets = useCallback((removedIds: Set<string>) => {
    if (removedIds.size === 0) return;
    setPreviewImageMessage((current) => (current && removedIds.has(current.id) ? null : current));
    setContextMessage((current) => (current && removedIds.has(current.id) ? null : current));
    setEditing((current) => (current && removedIds.has(current.id) ? null : current));
    setReplyTo((current) => (current && removedIds.has(current.id) ? null : current));
  }, []);

  const loadChannel = useCallback(async (channelId: string) => {
    const loadGeneration = channelLoadGenerationRef.current + 1;
    channelLoadGenerationRef.current = loadGeneration;
    loadedChannelIdRef.current = null;
    knownMessageNoncesRef.current = new Set();
    liveArrivalNoncesRef.current = new Set();
    latestScrollInFlightRef.current = false;
    scrollOffsetRef.current = Number.POSITIVE_INFINITY;
    listLayoutReadyRef.current = listViewportHeightRef.current > 0;
    listContentReadyRef.current = false;
    laidOutLatestNonceRef.current = null;
    pendingLatestScrollRef.current = { animated: false, reason: 'initial' };
    nearBottomRef.current = true;
    setPreserveReadingPosition(false);
    setLoadingOlder(false);
    setMessageError(null);
    setHasMore(true);
    setNewMessageCount(0);
    setText('');
    setReplyTo(null);
    setEditing(null);
    setPendingImage(null);
    setMentionSuggestions([]);
    setEmojiOpen(false);

    // Immediately show memory-cached messages if available to eliminate loading flash.
    const memoryCached = communityService.getMemoryCachedMessages(channelId);
    let cachedSnapshot: CommunityMessage[] = memoryCached ?? [];
    let hydratedFromCache = Boolean(memoryCached && memoryCached.length > 0);
    if (memoryCached && memoryCached.length > 0) {
      knownMessageNoncesRef.current = new Set(memoryCached.map((m) => m.clientNonce));
      messageCountRef.current = memoryCached.length;
      loadedChannelIdRef.current = channelId;
      setMessages(memoryCached);
      setLoadingMessages(false);
    } else {
      messageCountRef.current = 0;
      setMessages([]);
      setLoadingMessages(true);
      // Warm from AsyncStorage disk cache while the network fetch is in flight.
      void communityService.getCachedMessages(channelId).then((diskCached) => {
        if (
          loadGeneration !== channelLoadGenerationRef.current
          || hydratedFromCache
          || !diskCached
          || diskCached.length === 0
        ) {
          return;
        }
        hydratedFromCache = true;
        cachedSnapshot = diskCached;
        knownMessageNoncesRef.current = new Set(diskCached.map((m) => m.clientNonce));
        messageCountRef.current = diskCached.length;
        loadedChannelIdRef.current = channelId;
        setMessages(diskCached);
        setLoadingMessages(false);
      });
    }

    try {
      const next = await communityService.messages({ channelId, limit: 30 });
      if (loadGeneration !== channelLoadGenerationRef.current) return;
      if (cachedSnapshot.length > 0) {
        const { evictedPaths, removedIds } = collectDeletedAttachmentPaths(cachedSnapshot, next);
        if (evictedPaths.length > 0) communityService.evictAttachments(evictedPaths);
        clearDeletedUiTargets(removedIds);
      }
      hydratedFromCache = true;
      knownMessageNoncesRef.current = new Set(next.map((message) => message.clientNonce));
      pendingLatestScrollRef.current = {
        animated: false,
        reason: 'initial',
        targetNonce: next[0]?.clientNonce,
      };
      loadedChannelIdRef.current = channelId;
      setMessages(next);
      setHasMore(next.length === 30);
      if (next[0]) await markChannelRead(channelId, next[0].id);
      else await markChannelRead(channelId);
    } catch (caught) {
      if (loadGeneration !== channelLoadGenerationRef.current) return;
      if (!hydratedFromCache) {
        setMessageError(caught instanceof Error ? caught.message : 'Messages couldn’t load.');
      }
    } finally {
      if (loadGeneration === channelLoadGenerationRef.current) setLoadingMessages(false);
    }
  }, [clearDeletedUiTargets, markChannelRead]);

  useEffect(() => {
    if (state !== 'ready' || !selectedChannelId) return;
    let active = true;
    queueMicrotask(() => {
      if (active) void loadChannel(selectedChannelId);
    });
    return () => {
      active = false;
    };
  }, [loadChannel, selectedChannelId, state]);

  const reloadLatest = useCallback(async (channelId: string) => {
    if (loadedChannelIdRef.current !== channelId) return;
    try {
      const latest = await communityService.messages({ channelId, limit: 30 });
      if (loadedChannelIdRef.current !== channelId) return;

      const newMessages = latest.filter((message) => (
        !knownMessageNoncesRef.current.has(message.clientNonce)
      ));
      newMessages.forEach((message) => liveArrivalNoncesRef.current.add(message.clientNonce));
      latest.forEach((message) => knownMessageNoncesRef.current.add(message.clientNonce));

      const wasFollowingLatest = nearBottomRef.current;
      if (focusedRef.current && newMessages.length > 0 && latest[0]) {
        if (wasFollowingLatest) {
          requestLatestScroll({
            animated: true,
            reason: 'incoming',
            targetNonce: latest[0].clientNonce,
          }, true);
        } else {
          setNewMessageCount((count) => count + newMessages.length);
        }
      }

      let evictedPaths: string[] = [];
      let removedIds = new Set<string>();
      setMessages((current) => {
        const reconciled = reconcileLatestMessages(latest, current, 30);
        evictedPaths = reconciled.evictedPaths;
        removedIds = reconciled.removedIds;
        communityService.setCachedMessages(channelId, reconciled.messages);
        return reconciled.messages;
      });
      if (evictedPaths.length > 0) communityService.evictAttachments(evictedPaths);
      clearDeletedUiTargets(removedIds);
      if (focusedRef.current && wasFollowingLatest && latest[0]) {
        await markChannelRead(channelId, latest[0].id);
      }
    } catch {
      // The channel's next reconnect or foreground refresh will reconcile state.
    }
  }, [clearDeletedUiTargets, markChannelRead, requestLatestScroll]);

  // Immediately reconcile server-side deletions that occurred while the app was
  // backgrounded so removed messages or attachments never linger on resume.
  useEffect(() => {
    if (!selectedChannelId) return undefined;
    let wasActive = AppState.currentState === 'active';
    const sub = AppState.addEventListener('change', (nextState) => {
      const isActive = nextState === 'active';
      if (isActive === wasActive) return;
      wasActive = isActive;
      if (isActive && focusedRef.current) {
        void reloadLatest(selectedChannelId);
      }
    });
    return () => sub.remove();
  }, [reloadLatest, selectedChannelId]);

  useEffect(() => {
    if (!selectedChannelId) return;
    return subscribeToChannel(selectedChannelId, (event) => {
      if (event.kind === 'typing') {
        const existing = typingExpiryRef.current.get(event.userId);
        if (existing) clearTimeout(existing);
        setTypingMembers((current) => {
          const next = { ...current };
          if (event.typing) next[event.userId] = event.displayName;
          else delete next[event.userId];
          return next;
        });
        if (event.typing) {
          const timer = setTimeout(() => {
            setTypingMembers((current) => {
              const next = { ...current };
              delete next[event.userId];
              return next;
            });
            typingExpiryRef.current.delete(event.userId);
          }, 2_800);
          typingExpiryRef.current.set(event.userId, timer);
        }
        return;
      }

      if (realtimeReloadTimer.current) {
        clearTimeout(realtimeReloadTimer.current);
        realtimeReloadTimer.current = null;
      }
      // Propagate server-side deletions and edits with zero debounce delay.
      if (event.kind === 'message' && (event.operation === 'DELETE' || event.operation === 'UPDATE')) {
        void reloadLatest(selectedChannelId);
        return;
      }
      realtimeReloadTimer.current = setTimeout(() => void reloadLatest(selectedChannelId), 90);
    });
  }, [reloadLatest, selectedChannelId, subscribeToChannel]);

  useEffect(() => () => {
    if (realtimeReloadTimer.current) clearTimeout(realtimeReloadTimer.current);
    if (mentionTimer.current) clearTimeout(mentionTimer.current);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingExpiryRef.current.forEach(clearTimeout);
  }, []);

  const loadOlder = useCallback(async () => {
    if (!selectedChannelId || loadingOlder || loadingMessages || !hasMore) return;
    const channelId = selectedChannelId;
    const oldest = oldestMessageRef.current;
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const older = await communityService.messages({
        channelId,
        before: { createdAt: oldest.createdAt, id: oldest.id },
        limit: 30,
      });
      if (loadedChannelIdRef.current !== channelId) return;
      older.forEach((message) => knownMessageNoncesRef.current.add(message.clientNonce));
      setMessages((current) => uniqueMessages(current, older));
      setHasMore(older.length === 30);
    } catch (caught) {
      setMessageError(caught instanceof Error ? caught.message : 'Older messages couldn’t load.');
    } finally {
      setLoadingOlder(false);
    }
  }, [hasMore, loadingMessages, loadingOlder, selectedChannelId]);

  const onRefresh = useCallback(async () => {
    if (!selectedChannelId) return;
    setRefreshing(true);
    await Promise.all([refresh(), reloadLatest(selectedChannelId)]);
    setRefreshing(false);
  }, [refresh, reloadLatest, selectedChannelId]);

  const updateTyping = useCallback((nextText: string) => {
    if (!selectedChannelId || editing) return;
    const active = Boolean(nextText.trim());
    if (active && !typingSentRef.current) {
      typingSentRef.current = true;
      sendTyping(selectedChannelId, true);
    }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      if (typingSentRef.current) sendTyping(selectedChannelId, false);
      typingSentRef.current = false;
    }, 1_600);
  }, [editing, selectedChannelId, sendTyping]);

  const handleTextChange = useCallback((nextText: string) => {
    setText(nextText);
    updateTyping(nextText);
    if (mentionTimer.current) clearTimeout(mentionTimer.current);
    const match = nextText.match(/@([\p{L}\p{N}_-]*)$/u);
    if (!match || !selectedChannelId || editing) {
      setMentionSuggestions([]);
      return;
    }
    mentionTimer.current = setTimeout(() => {
      void communityService.searchMembers(selectedChannelId, match[1] ?? '')
        .then(setMentionSuggestions)
        .catch(() => setMentionSuggestions([]));
    }, 170);
  }, [editing, selectedChannelId, updateTyping]);

  const chooseMention = useCallback((member: CommunityProfile) => {
    const token = member.username ?? member.displayName.replace(/\s+/gu, '_');
    setText((current) => current.replace(/@[\p{L}\p{N}_-]*$/u, `@${token} `));
    setMentionIds((current) => ({ ...current, [token.toLocaleLowerCase()]: member.id }));
    setMentionSuggestions([]);
    selectionHaptic();
  }, []);

  const pickPhoto = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync(false);
    if (!permission.granted) {
      Alert.alert('Photo access is off', 'Allow photo access in Settings to share an image with the community.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.82,
      allowsEditing: false,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return;
    if (asset.fileSize && asset.fileSize > 10_485_760) {
      Alert.alert('Photo is too large', 'Choose an image smaller than 10 MB.');
      return;
    }
    setPendingImage({
      uri: asset.uri,
      mimeType: asset.mimeType ?? null,
      width: asset.width,
      height: asset.height,
    });
    transitionHaptic();
  }, []);

  const makeOptimisticMessage = useCallback((pending: PendingSend): CommunityMessage => ({
    id: `optimistic:${pending.nonce}`,
    channelId: selectedChannelId ?? '',
    body: pending.body,
    createdAt: new Date().toISOString(),
    editedAt: null,
    deletedAt: null,
    clientNonce: pending.nonce,
    mentionUserIds: pending.mentionUserIds,
    author: profile ?? {
      id: user?.id ?? '',
      displayName: 'You',
      username: null,
      avatarUrl: null,
      role: 'member',
    },
    replyTo: pending.replyTo ? {
      id: pending.replyTo.id,
      body: pending.replyTo.body,
      deleted: Boolean(pending.replyTo.deletedAt),
      authorName: pending.replyTo.author.displayName,
    } : null,
    attachment: pending.image ? {
      id: `local:${pending.nonce}`,
      objectPath: '',
      kind: 'image',
      mimeType: pending.image.mimeType ?? 'image/jpeg',
      width: pending.image.width,
      height: pending.image.height,
      url: pending.image.uri,
    } : null,
    reactions: [],
    delivery: 'sending',
  }), [profile, selectedChannelId, user?.id]);

  const deliver = useCallback(async (pending: PendingSend, addOptimistic: boolean) => {
    if (!selectedChannelId || !user) return;
    if (deliveringNoncesRef.current.has(pending.nonce)) return;
    deliveringNoncesRef.current.add(pending.nonce);
    if (addOptimistic) {
      knownMessageNoncesRef.current.add(pending.nonce);
      liveArrivalNoncesRef.current.add(pending.nonce);
      // Sending is an explicit request to follow the new message, even when the
      // user was reading older history. The coordinator waits for this exact row
      // and issues at most one animated move to the inverted list's zero edge.
      requestLatestScroll({
        animated: true,
        reason: 'outgoing',
        targetNonce: pending.nonce,
      }, true);
      setMessages((current) => [makeOptimisticMessage(pending), ...current]);
    } else {
      setMessages((current) => current.map((message) => (
        message.clientNonce === pending.nonce ? { ...message, delivery: 'sending' } : message
      )));
    }
    pendingSendsRef.current.set(pending.nonce, pending);

    try {
      let attachmentId = pending.attachmentId;
      if (pending.image && !attachmentId) {
        const attachment = await communityService.uploadImage({
          userId: user.id,
          ...pending.image,
        });
        attachmentId = attachment.id;
        pending.attachmentId = attachment.id;
        pendingSendsRef.current.set(pending.nonce, pending);
      }

      const delivered = await communityService.sendMessage({
        channelId: selectedChannelId,
        body: pending.body,
        clientNonce: pending.nonce,
        replyToId: pending.replyTo?.id,
        mentionUserIds: pending.mentionUserIds,
        attachmentId,
      });
      setMessages((current) => {
        const merged = uniqueMessages([delivered], current);
        communityService.setCachedMessages(selectedChannelId, merged);
        return merged;
      });
      pendingSendsRef.current.delete(pending.nonce);
      await markChannelRead(selectedChannelId, delivered.id);
      analytics.track('community_message_sent', {
        has_attachment: Boolean(pending.image),
        is_reply: Boolean(pending.replyTo),
      });
      confirmationHaptic();
    } catch (caught) {
      setMessages((current) => current.map((message) => (
        message.clientNonce === pending.nonce ? { ...message, delivery: 'failed' } : message
      )));
      setMessageError(caught instanceof Error ? caught.message : 'Message didn’t send. Tap it to retry.');
    } finally {
      deliveringNoncesRef.current.delete(pending.nonce);
    }
  }, [makeOptimisticMessage, markChannelRead, requestLatestScroll, selectedChannelId, user]);

  const submit = useCallback(async () => {
    if (!selectedChannelId || sending) return;
    if (editing) {
      const clean = text.trim();
      if (!clean && !editing.attachment) return;
      setSending(true);
      try {
        const updated = await communityService.editMessage(editing.id, clean);
        setMessages((current) => {
          const next = current.map((message) => message.id === updated.id ? updated : message);
          communityService.setCachedMessages(selectedChannelId, next);
          return next;
        });
        setText('');
        setEditing(null);
        confirmationHaptic();
      } catch (caught) {
        setMessageError(caught instanceof Error ? caught.message : 'Message couldn’t be edited.');
      } finally {
        setSending(false);
      }
      return;
    }

    const clean = text.trim();
    if (!clean && !pendingImage) return;
    const normalizedText = clean.toLocaleLowerCase();
    const mentionedIds = Object.entries(mentionIds)
      .filter(([token]) => normalizedText.includes(`@${token}`))
      .map(([, id]) => id);
    const pending: PendingSend = {
      nonce: Crypto.randomUUID(),
      body: clean,
      replyTo,
      mentionUserIds: mentionedIds,
      image: pendingImage,
    };
    setText('');
    setReplyTo(null);
    setPendingImage(null);
    setMentionIds({});
    setMentionSuggestions([]);
    setEmojiOpen(false);
    if (typingSentRef.current) sendTyping(selectedChannelId, false);
    typingSentRef.current = false;
    void deliver(pending, true);
  }, [deliver, editing, mentionIds, pendingImage, replyTo, selectedChannelId, sendTyping, sending, text]);

  const retryMessage = useCallback((message: CommunityMessage) => {
    const pending = pendingSendsRef.current.get(message.clientNonce);
    setContextMessage(null);
    if (pending) void deliver(pending, false);
  }, [deliver]);

  const toggleReaction = useCallback(async (message: CommunityMessage, emoji: CommunityEmoji) => {
    if (message.id.startsWith('optimistic:') || message.deletedAt) return;
    setMessages((current) => current.map((item) => {
      if (item.id !== message.id) return item;
      const existing = item.reactions.find((reaction) => reaction.emoji === emoji);
      const reactions = existing
        ? item.reactions
          .map((reaction) => reaction.emoji === emoji
            ? {
              ...reaction,
              count: reaction.count + (reaction.reactedByMe ? -1 : 1),
              reactedByMe: !reaction.reactedByMe,
            }
            : reaction)
          .filter((reaction) => reaction.count > 0)
        : [...item.reactions, { emoji, count: 1, reactedByMe: true }];
      return { ...item, reactions };
    }));
    selectionHaptic();
    try {
      const result = await communityService.toggleReaction(message.id, emoji);
      setMessages((current) => {
        const next = current.map((item) => item.id === message.id ? result.message : item);
        if (selectedChannelId) communityService.setCachedMessages(selectedChannelId, next);
        return next;
      });
      if (result.active) analytics.track('community_reaction_added');
    } catch {
      if (selectedChannelId) void reloadLatest(selectedChannelId);
    }
  }, [reloadLatest, selectedChannelId]);

  const beginReply = useCallback((message: CommunityMessage) => {
    setContextMessage(null);
    setEditing(null);
    setReplyTo(message);
    setEmojiOpen(false);
    transitionHaptic();
  }, []);

  const beginEdit = useCallback((message: CommunityMessage) => {
    setContextMessage(null);
    setReplyTo(null);
    setPendingImage(null);
    setEditing(message);
    setText(message.body);
    setEmojiOpen(false);
  }, []);

  const deleteMessage = useCallback((message: CommunityMessage) => {
    setContextMessage(null);
    Alert.alert('Remove this message?', 'It will remain in the conversation as “Message removed.”', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          const oldAttachmentPath = message.attachment?.objectPath;
          void communityService.deleteMessage(message.id)
            .then((deleted) => {
              if (oldAttachmentPath) communityService.evictAttachments([oldAttachmentPath]);
              clearDeletedUiTargets(new Set([deleted.id]));
              setMessages((current) => {
                const next = current.map((item) => item.id === deleted.id ? deleted : item);
                if (selectedChannelId) communityService.setCachedMessages(selectedChannelId, next);
                return next;
              });
            })
            .catch((caught) => setMessageError(caught instanceof Error ? caught.message : 'Message couldn’t be removed.'));
        },
      },
    ]);
  }, [clearDeletedUiTargets, selectedChannelId]);

  const openMemberProfile = useCallback((member: CommunityProfile) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    setProfileOpen(true);
    setMemberProfileLoading(true);
    setMemberProfile(member);
    void communityService.profile(member.id)
      .then(setMemberProfile)
      .catch(() => undefined)
      .finally(() => setMemberProfileLoading(false));
  }, []);

  const toggleBlock = useCallback(() => {
    if (!memberProfile || memberProfile.id === user?.id) return;
    const willBlock = !memberProfile.isBlocked;
    Alert.alert(
      willBlock ? `Block ${memberProfile.displayName}?` : `Unblock ${memberProfile.displayName}?`,
      willBlock ? 'You won’t see each other’s messages in Community.' : 'You’ll be able to see each other’s messages again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: willBlock ? 'Block' : 'Unblock',
          style: willBlock ? 'destructive' : 'default',
          onPress: () => {
            void communityService.toggleBlock(memberProfile.id).then((blocked) => {
              setMemberProfile((current) => current ? { ...current, isBlocked: blocked } : current);
              if (selectedChannelId) {
                communityService.clearCachedMessages(selectedChannelId);
                void loadChannel(selectedChannelId);
              }
            });
          },
        },
      ],
    );
  }, [loadChannel, memberProfile, selectedChannelId, user?.id]);

  const submitReport = useCallback((reason: CommunityReportReason) => {
    const message = reportMessage;
    setReportMessage(null);
    if (!message) return;
    void communityService.reportMessage(message.id, reason)
      .then(() => {
        analytics.track('community_report_submitted');
        Alert.alert('Report received', 'Thanks for helping keep Community thoughtful and safe.');
      })
      .catch((caught) => setMessageError(caught instanceof Error ? caught.message : 'The report couldn’t be sent.'));
  }, [reportMessage]);

  const chooseChannel = useCallback((channel: CommunityChannel) => {
    selectionHaptic();
    if (channel.id === selectedChannelId) {
      void onRefresh();
      return;
    }
    analytics.track('community_channel_changed');
    setPreferredChannelId(channel.id);
  }, [onRefresh, selectedChannelId]);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = Math.max(0, event.nativeEvent.contentOffset.y);
    const viewportHeight = event.nativeEvent.layoutMeasurement.height || listViewportHeightRef.current;
    const latestProximity = Math.min(
      maximumLatestProximity,
      Math.max(minimumLatestProximity, viewportHeight * 0.15),
    );
    const nearBottom = offset <= latestProximity;
    scrollOffsetRef.current = offset;

    if (latestScrollInFlightRef.current) {
      if (!nearBottom) return;
      const reachedLatestRegion = !nearBottomRef.current;
      nearBottomRef.current = true;
      setPreserveReadingPosition(false);
      if (reachedLatestRegion) setNewMessageCount(0);
      if (reachedLatestRegion && selectedChannelId && latestMessageIdRef.current) {
        void markChannelRead(selectedChannelId, latestMessageIdRef.current);
      }
      if (offset <= 1) latestScrollInFlightRef.current = false;
      return;
    }

    if (!nearBottom && pendingLatestScrollRef.current?.reason === 'initial') {
      pendingLatestScrollRef.current = null;
    }

    if (nearBottom !== nearBottomRef.current) {
      setPreserveReadingPosition(!nearBottom);
      if (nearBottom && selectedChannelId && latestMessageIdRef.current) {
        setNewMessageCount(0);
        void markChannelRead(selectedChannelId, latestMessageIdRef.current);
      }
    }
    nearBottomRef.current = nearBottom;
  }, [markChannelRead, selectedChannelId]);

  const handleScrollBeginDrag = useCallback(() => {
    // A direct drag always wins over an in-progress automatic move.
    latestScrollInFlightRef.current = false;
    pendingLatestScrollRef.current = null;
  }, []);

  const handleScrollSettled = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    latestScrollInFlightRef.current = false;
    handleScroll(event);
    flushPendingLatestScroll(laidOutLatestNonceRef.current ?? undefined);
  }, [flushPendingLatestScroll, handleScroll]);

  const timelineItems = useMemo<TimelineRow[]>(() => (
    messages.map((message, index) => {
      const older = messages[index + 1];
      const showDay = !older || !sameDay(message.createdAt, older.createdAt);
      return {
        message,
        grouped: groupedWithOlder(message, older),
        dayText: showDay ? dayLabel(message.createdAt) : null,
      };
    })
  ), [messages]);

  const keyExtractor = useCallback(
    (row: TimelineRow) => `${row.message.author.id}:${row.message.clientNonce}`,
    [],
  );

  const handleMessageLongPress = useCallback((item: CommunityMessage) => {
    if (item.delivery === 'failed') {
      retryMessage(item);
      return;
    }
    if (Keyboard.isVisible()) Keyboard.dismiss();
    pendingLatestScrollRef.current = null;
    latestScrollInFlightRef.current = false;
    selectionHaptic();
    setContextMessage(item);
  }, [retryMessage]);

  const handleOpenMessageImage = useCallback((item: CommunityMessage) => {
    if (!item.attachment?.url || item.deletedAt) return;
    if (Keyboard.isVisible()) Keyboard.dismiss();
    pendingLatestScrollRef.current = null;
    latestScrollInFlightRef.current = false;
    selectionHaptic();
    setPreviewImageMessage(item);
  }, []);

  const handleMessageReaction = useCallback((item: CommunityMessage, emoji: CommunityEmoji) => {
    void toggleReaction(item, emoji);
  }, [toggleReaction]);

  const handleComposerBlur = useCallback(() => {
    if (selectedChannelId) sendTyping(selectedChannelId, false);
    typingSentRef.current = false;
  }, [selectedChannelId, sendTyping]);

  const handleCancelComposerMode = useCallback(() => {
    setReplyTo(null);
    setEditing(null);
    setText('');
  }, []);

  const handleInsertEmoji = useCallback((emoji: string) => {
    setText((current) => `${current}${emoji}`);
  }, []);

  const handlePickPhotoPress = useCallback(() => {
    void pickPhoto();
  }, [pickPhoto]);

  const handleRemovePendingImage = useCallback(() => {
    setPendingImage(null);
  }, []);

  const handleSubmitPress = useCallback(() => {
    void submit();
  }, [submit]);

  const handleToggleEmoji = useCallback(() => {
    Keyboard.dismiss();
    setEmojiOpen((open) => !open);
  }, []);

  const handleComposerLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextHeight <= 0) return;
    setComposerContentHeight((prev) => (Math.abs(prev - nextHeight) >= 2 ? nextHeight : prev));
  }, []);

  const listContentContainerStyle = useMemo(() => [
    styles.messageList,
    {
      paddingTop: composerContentHeight + communityComposerTopInset + navigationClearance + space.xs,
      paddingBottom: space.sm + measuredHeaderHeight,
    },
    messages.length === 0 && styles.messageListEmpty,
  ], [composerContentHeight, measuredHeaderHeight, messages.length, navigationClearance]);

  const listEmptyElement = useMemo(
    () => <CommunityEmpty channel={activeChannel} />,
    [activeChannel],
  );

  const listFooterElement = useMemo(
    () => (loadingOlder ? <ActivityIndicator color={colors.textSecondary} style={styles.olderLoader} /> : null),
    [colors.textSecondary, loadingOlder],
  );

  const iosRefreshControl = useMemo(
    () => (
      Platform.OS === 'ios' ? (
        <RefreshControl
          onRefresh={() => void onRefresh()}
          refreshing={refreshing}
          tintColor={colors.text}
        />
      ) : undefined
    ),
    [colors.text, onRefresh, refreshing],
  );

  const renderTimelineItem = useCallback(({ item, index }: { item: TimelineRow; index: number }) => (
    <CommunityTimelineItem
      animateEnter={liveArrivalNoncesRef.current.has(item.message.clientNonce)}
      dayText={item.dayText}
      grouped={item.grouped}
      isLatest={index === 0}
      message={item.message}
      onLatestLayout={handleLatestMessageLayout}
      onLongPress={handleMessageLongPress}
      onOpenImage={handleOpenMessageImage}
      onOpenProfile={openMemberProfile}
      onReaction={handleMessageReaction}
      onRetry={retryMessage}
      online={onlineUserIdSet.has(item.message.author.id)}
      own={item.message.author.id === user?.id}
    />
  ), [
    handleLatestMessageLayout,
    handleMessageLongPress,
    handleMessageReaction,
    handleOpenMessageImage,
    onlineUserIdSet,
    openMemberProfile,
    retryMessage,
    user?.id,
  ]);

  if (status !== 'authenticated') {
    return <CommunitySignIn />;
  }

  if (state === 'loading' || state === 'idle') {
    return <CommunityLoading />;
  }

  if (state === 'error') {
    return (
      <Screen edges={['top', 'left', 'right']} contentStyle={styles.centerScreen}>
        <View style={[styles.errorMark, { backgroundColor: colors.surface }]}>
          <ForefeltIcon color={colors.text} name={icons.tabCommunity} size={30} />
        </View>
        <Text style={[styles.stateTitle, { color: colors.text }]}>Community is almost ready.</Text>
        <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
          {communityError ?? 'We couldn’t connect to the community right now.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void refresh()}
          style={({ pressed }) => [styles.retry, { backgroundColor: colors.inverse }, pressed && styles.pressed]}>
          <Text style={[styles.retryLabel, { color: colors.inverseText }]}>Try again</Text>
        </Pressable>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
      <Animated.View
        onLayout={handleFrameLayout}
        style={[styles.keyboardFrame, keyboardInsetStyle]}>
        <View style={styles.timeline}>
          {loadingMessages ? (
            <MessageSkeleton topOffset={measuredHeaderHeight} />
          ) : messageError && messages.length === 0 ? (
            <View style={[styles.timelineState, { paddingTop: measuredHeaderHeight }]}>
              <Text style={[styles.timelineStateTitle, { color: colors.text }]}>The room is quiet for a moment.</Text>
              <Text style={[styles.timelineStateBody, { color: colors.textSecondary }]}>{messageError}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => selectedChannelId && void loadChannel(selectedChannelId)}
                style={({ pressed }) => [styles.inlineRetry, pressed && styles.pressed]}>
                <Text style={[styles.inlineRetryLabel, { color: colors.text }]}>Reconnect</Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              ref={listRef}
              contentContainerStyle={listContentContainerStyle}
              data={timelineItems}
              initialNumToRender={16}
              inverted
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
              keyboardShouldPersistTaps="handled"
              keyExtractor={keyExtractor}
              ListEmptyComponent={listEmptyElement}
              ListFooterComponent={listFooterElement}
              maintainVisibleContentPosition={preserveReadingPosition ? preservedReadingPosition : undefined}
              maxToRenderPerBatch={8}
              onContentSizeChange={handleListContentSizeChange}
              onEndReached={() => void loadOlder()}
              onEndReachedThreshold={0.35}
              onLayout={handleListLayout}
              onMomentumScrollEnd={handleScrollSettled}
              onScroll={handleScroll}
              onScrollBeginDrag={handleScrollBeginDrag}
              refreshControl={iosRefreshControl}
              renderItem={renderTimelineItem}
              scrollEventThrottle={32}
              showsVerticalScrollIndicator={false}
              updateCellsBatchingPeriod={40}
              windowSize={7}
            />
          )}

          {Platform.OS === 'android' && refreshing ? (
            <View
              pointerEvents="none"
              style={[styles.androidRefreshIndicator, { top: measuredHeaderHeight + space.sm }]}>
              <View style={[
                styles.androidRefreshIndicatorSurface,
                { backgroundColor: colors.elevated, borderColor: colors.border },
              ]}>
                <ActivityIndicator color={colors.text} size="small" />
              </View>
            </View>
          ) : null}

          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.composerArea,
              composerSafeBottomStyle,
            ]}>
            {newMessageCount > 0 ? (
              <Animated.View
                entering={FadeIn.duration(motion.duration.fast)}
                exiting={FadeOut.duration(motion.duration.fast)}
                style={styles.newMessagePillWrap}>
                <Pressable
                  accessibilityLabel={`${newMessageCount} new messages. Jump to latest.`}
                  accessibilityRole="button"
                  onPress={() => {
                    requestLatestScroll({ animated: true, reason: 'manual' });
                  }}
                  style={({ pressed }) => [
                    styles.newMessagePill,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.newMessagePillText, { color: colors.inverseText }]}>New messages ↓</Text>
                </Pressable>
              </Animated.View>
            ) : null}
            <View onLayout={handleComposerLayout} pointerEvents="box-none">
              <TypingIndicator names={Object.values(typingMembers)} />
              {messageError && messages.length > 0 ? (
                <View
                  style={[
                    styles.composerErrorPill,
                    {
                      backgroundColor: isDark ? 'rgba(20, 20, 19, 0.90)' : 'rgba(248, 246, 241, 0.94)',
                      borderColor: colors.border,
                    },
                  ]}>
                  <Text accessibilityLiveRegion="polite" numberOfLines={2} style={[styles.composerError, { color: colors.danger }]}>
                    {messageError}
                  </Text>
                </View>
              ) : null}
              <CommunityComposer
                channelName={activeChannel?.name ?? 'Community'}
                editing={editing}
                emojiOpen={emojiOpen}
                mentionSuggestions={mentionSuggestions}
                onBlur={handleComposerBlur}
                onCancelMode={handleCancelComposerMode}
                onChange={handleTextChange}
                onChooseMention={chooseMention}
                onEmoji={handleInsertEmoji}
                onPhoto={handlePickPhotoPress}
                onRemoveImage={handleRemovePendingImage}
                onSubmit={handleSubmitPress}
                onToggleEmoji={handleToggleEmoji}
                pendingImage={pendingImage}
                replyTo={replyTo}
                sending={sending}
                value={text}
              />
            </View>
          </Animated.View>
        </View>

        <Animated.View
          animatedProps={headerAnimatedProps}
          renderToHardwareTextureAndroid
          style={[styles.headerOverlay, { backgroundColor: colors.canvas }, headerCollapseStyle]}>
          <View
            onLayout={handleHeaderLayout}
            style={[styles.header, { borderBottomColor: colors.hairline }]}>
            <View style={styles.titleRow}>
              <View style={styles.inboxTitleCluster}>
                <BackButton onPress={() => router.back()} />
                <View>
                  <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>FOREFELT</Text>
                  <Text style={[styles.title, { color: colors.text }]}>Inbox</Text>
                </View>
              </View>
              <Pressable
                accessibilityLabel={`Community notifications${notificationUnread ? `, ${notificationUnread} unread` : ''}`}
                accessibilityRole="button"
                onPress={() => {
                  setNotificationsOpen(true);
                  void markNotificationsRead();
                }}
                style={({ pressed }) => [
                  styles.notificationButton,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}>
                <ForefeltIcon color={colors.text} name={icons.bell} size={20} />
                {notificationUnread > 0 ? (
                  <View style={[styles.notificationBadge, { backgroundColor: colors.inverse }]}>
                    <Text style={[styles.notificationBadgeText, { color: colors.inverseText }]}>
                      {notificationUnread > 9 ? '9+' : notificationUnread}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.channelRail}
              horizontal
              showsHorizontalScrollIndicator={false}>
              {channels.map((channel) => {
                const selected = channel.id === selectedChannelId;
                return (
                  <Pressable
                    accessibilityLabel={`${channel.name}${channel.unreadCount ? `, ${channel.unreadCount} unread` : ''}`}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    key={channel.id}
                    onPress={() => chooseChannel(channel)}
                    style={({ pressed }) => [
                      styles.channelChip,
                      {
                        backgroundColor: selected ? colors.inverse : colors.surface,
                        borderColor: selected ? colors.inverse : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.hash, { color: selected ? colors.inverseText : colors.textTertiary }]}>#</Text>
                    <Text style={[styles.channelChipLabel, { color: selected ? colors.inverseText : colors.text }]}>
                      {channel.name.replace(' Chat', '')}
                    </Text>
                    {channel.unreadCount > 0 ? (
                      <View style={[
                        styles.unreadDot,
                        { backgroundColor: selected ? colors.inverseText : colors.text },
                      ]} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>

            {activeChannel ? (
              <Pressable
                accessibilityHint="Opens channel details and notification preferences"
                accessibilityLabel={`${activeChannel.name} details`}
                accessibilityRole="button"
                onPress={() => setChannelInfoOpen(true)}
                style={({ pressed }) => [styles.channelHeader, pressed && styles.headerPressed]}>
                <View style={styles.channelCopy}>
                  <Text style={[styles.channelName, { color: colors.text }]}>{activeChannel.name}</Text>
                  <Text numberOfLines={1} style={[styles.channelDescription, { color: colors.textSecondary }]}>
                    {activeChannel.description}
                  </Text>
                </View>
                <View style={styles.liveCount}>
                  <View style={[
                    styles.liveDot,
                    { backgroundColor: realtimeConnected ? '#71C497' : colors.textTertiary },
                  ]} />
                  <Text style={[styles.liveLabel, { color: colors.textTertiary }]}>
                    {onlineCount > 0 ? `${onlineCount} online` : `${activeChannel.memberCount} members`}
                  </Text>
                </View>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      </Animated.View>

      <CommunityImageViewer
        message={previewImageMessage}
        onClose={() => setPreviewImageMessage(null)}
      />

      <MessageActions
        canModerate={Boolean(profile?.isModerator)}
        message={contextMessage}
        own={contextMessage?.author.id === user?.id}
        onClose={() => setContextMessage(null)}
        onCopy={() => {
          if (contextMessage?.body) void Clipboard.setStringAsync(contextMessage.body);
          setContextMessage(null);
          confirmationHaptic();
        }}
        onDelete={() => contextMessage && deleteMessage(contextMessage)}
        onEdit={() => contextMessage && beginEdit(contextMessage)}
        onPreviewImage={() => {
          if (contextMessage?.attachment?.url && !contextMessage.deletedAt) {
            const target = contextMessage;
            setContextMessage(null);
            setPreviewImageMessage(target);
          }
        }}
        onProfile={() => {
          if (contextMessage) openMemberProfile(contextMessage.author);
          setContextMessage(null);
        }}
        onReaction={(emoji) => {
          if (contextMessage) void toggleReaction(contextMessage, emoji);
          setContextMessage(null);
        }}
        onReply={() => contextMessage && beginReply(contextMessage)}
        onReport={() => {
          setReportMessage(contextMessage);
          setContextMessage(null);
        }}
      />

      <ReportSheet
        message={reportMessage}
        onClose={() => setReportMessage(null)}
        onReport={submitReport}
      />

      <NotificationsSheet
        notifications={notifications}
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        onOpen={(channelId) => {
          setPreferredChannelId(channelId);
          setNotificationsOpen(false);
        }}
      />

      <ChannelInfoSheet
        channel={activeChannel}
        onlineCount={onlineCount}
        open={channelInfoOpen}
        onClose={() => setChannelInfoOpen(false)}
        onPreference={(level) => {
          if (!activeChannel) return;
          void setChannelNotifications(activeChannel.id, level)
            .catch((caught) => setMessageError(caught instanceof Error ? caught.message : 'Preference couldn’t be saved.'));
        }}
      />

      <MemberProfileSheet
        currentUserId={user?.id ?? ''}
        loading={memberProfileLoading}
        open={profileOpen}
        profile={memberProfile}
        onBlock={toggleBlock}
        onClose={() => setProfileOpen(false)}
      />
    </Screen>
  );
}

function CommunitySignIn() {
  const { colors } = useForefeltTheme();
  return (
    <Screen edges={['top', 'left', 'right']} contentStyle={styles.signInScreen}>
      <View style={styles.signInHero}>
        <View style={[styles.communityMark, { backgroundColor: colors.inverse }]}>
          <ForefeltIcon color={colors.inverseText} name={icons.tabCommunity} size={34} />
        </View>
        <Text style={[styles.signInEyebrow, { color: colors.textTertiary }]}>COMMUNITY</Text>
        <Text style={[styles.signInTitle, { color: colors.text }]}>You don’t have to figure it out alone.</Text>
        <Text style={[styles.signInBody, { color: colors.textSecondary }]}>
          Join real conversations about the moments before, during, and after showing up.
        </Text>
      </View>
      <View style={[styles.signInCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.signInCardTitle, { color: colors.text }]}>Join the room</Text>
        <Text style={[styles.signInCardBody, { color: colors.textSecondary }]}>An account keeps Community human, safe, and consistent across devices.</Text>
        <AuthOptions includeGuest={false} />
      </View>
    </Screen>
  );
}

function CommunityLoading() {
  const { colors } = useForefeltTheme();
  return (
    <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
      <View style={styles.loadingHeader}>
        <View style={[styles.loadingTitle, { backgroundColor: colors.surface }]} />
        <View style={[styles.loadingChannel, { backgroundColor: colors.surface }]} />
      </View>
      <MessageSkeleton />
    </Screen>
  );
}

const CommunityTimelineItem = memo(function CommunityTimelineItem({
  animateEnter,
  message,
  grouped,
  dayText,
  isLatest,
  online,
  own,
  onLatestLayout,
  onLongPress,
  onOpenImage,
  onRetry,
  onOpenProfile,
  onReaction,
}: {
  animateEnter: boolean;
  message: CommunityMessage;
  grouped: boolean;
  dayText: string | null;
  isLatest: boolean;
  online: boolean;
  own: boolean;
  onLatestLayout: (clientNonce: string) => void;
  onLongPress: (message: CommunityMessage) => void;
  onOpenImage: (message: CommunityMessage) => void;
  onRetry: (message: CommunityMessage) => void;
  onOpenProfile: (author: CommunityProfile) => void;
  onReaction: (message: CommunityMessage, emoji: CommunityEmoji) => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <View onLayout={isLatest ? () => onLatestLayout(message.clientNonce) : undefined}>
      {dayText ? (
        <View style={styles.dayDivider}>
          <View style={[styles.dayLine, { backgroundColor: colors.hairline }]} />
          <Text style={[styles.dayText, { color: colors.textTertiary }]}>{dayText}</Text>
          <View style={[styles.dayLine, { backgroundColor: colors.hairline }]} />
        </View>
      ) : null}
      <CommunityMessageRow
        animateEnter={animateEnter}
        grouped={grouped}
        message={message}
        onLongPress={onLongPress}
        onOpenImage={onOpenImage}
        onOpenProfile={onOpenProfile}
        onReaction={onReaction}
        onRetry={onRetry}
        online={online}
        own={own}
      />
    </View>
  );
});

function MessageSkeleton({ topOffset = 0 }: { topOffset?: number }) {
  const { colors } = useForefeltTheme();
  const pulse = useSharedValue(0.42);
  useEffect(() => {
    pulse.set(withRepeat(withTiming(0.86, { duration: 820 }), -1, true));
    return () => cancelAnimation(pulse);
  }, [pulse]);
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return (
    <Animated.View
      accessibilityLabel="Loading community messages"
      style={[styles.skeleton, { paddingTop: space['2xl'] + topOffset }, style]}>
      {[0, 1, 2, 3, 4].map((index) => (
        <View key={index} style={[styles.skeletonRow, index % 3 === 2 && styles.skeletonRowOwn]}>
          {index % 3 !== 2 ? <View style={[styles.skeletonAvatar, { backgroundColor: colors.surface }]} /> : null}
          <View
            style={[
              styles.skeletonBubble,
              { backgroundColor: colors.surface },
              { width: index % 2 === 0 ? '58%' : '70%' },
            ]}
          />
        </View>
      ))}
    </Animated.View>
  );
}

function CommunityEmpty({
  channel,
  style,
  ...viewProps
}: {
  channel: CommunityChannel | null;
} & ViewProps) {
  const { colors } = useForefeltTheme();
  return (
    <View {...viewProps} style={[styles.emptyRoom, style]}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.surface }]}>
        <ForefeltIcon color={colors.text} name={icons.tabCommunity} size={28} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>Start something real.</Text>
      <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
        {channel?.slug === 'wins-and-wobbles'
          ? 'Share a small win or the part that felt awkward. Both belong here.'
          : 'Say hello, ask what’s on your mind, or share the moment you’re walking into.'}
      </Text>
    </View>
  );
}

function TypingIndicator({ names }: { names: string[] }) {
  const { colors, isDark } = useForefeltTheme();
  if (names.length === 0) return null;
  const label = names.length === 1
    ? `${names[0]} is typing`
    : names.length === 2
      ? `${names[0]} and ${names[1]} are typing`
      : 'A few people are typing';
  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(150)}
      style={[
        styles.typingLine,
        {
          backgroundColor: isDark ? 'rgba(20, 20, 19, 0.86)' : 'rgba(248, 246, 241, 0.92)',
          borderColor: colors.border,
        },
      ]}>
      <View style={styles.typingDots}>
        {[0, 1, 2].map((dot) => <View key={dot} style={[styles.typingDot, { backgroundColor: colors.textTertiary }]} />)}
      </View>
      <Text style={[styles.typingText, { color: colors.textTertiary }]}>{label}</Text>
    </Animated.View>
  );
}

function SheetFrame({
  open,
  onClose,
  portalName = 'inbox-sheet',
  children,
}: {
  open: boolean;
  onClose: () => void;
  portalName?: string;
  children: React.ReactNode;
}) {
  const { colors } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  return (
    <BottomSheetOverlay
      backdropOpacity={0.54}
      backgroundColor={colors.elevated}
      onClose={onClose}
      portalName={portalName}
      restingBottomPadding={Math.max(insets.bottom, 14) + space.xs}
      sheetStyle={styles.sheet}
      visible={open}>
      {children}
    </BottomSheetOverlay>
  );
}

function SheetAction({
  icon,
  label,
  destructive = false,
  onPress,
}: {
  icon: React.ComponentProps<typeof ForefeltIcon>['name'];
  label: string;
  destructive?: boolean;
  onPress: () => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.sheetAction, { borderBottomColor: colors.hairline }, pressed && styles.pressed]}>
      <ForefeltIcon color={destructive ? colors.danger : colors.text} name={icon} size={20} />
      <Text style={[styles.sheetActionLabel, { color: destructive ? colors.danger : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

function MessageActions({
  canModerate,
  message,
  own,
  onClose,
  onCopy,
  onDelete,
  onEdit,
  onPreviewImage,
  onProfile,
  onReaction,
  onReply,
  onReport,
}: {
  canModerate: boolean;
  message: CommunityMessage | null;
  own: boolean;
  onClose: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onPreviewImage: () => void;
  onProfile: () => void;
  onReaction: (emoji: CommunityEmoji) => void;
  onReply: () => void;
  onReport: () => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <SheetFrame onClose={onClose} open={Boolean(message)} portalName="inbox-message-actions">
      <Text style={[styles.sheetEyebrow, { color: colors.textTertiary }]}>MESSAGE</Text>
      <View style={styles.quickReactions}>
        {communityEmojis.map((emoji) => (
          <Pressable
            accessibilityLabel={`React ${emoji}`}
            accessibilityRole="button"
            key={emoji}
            onPress={() => onReaction(emoji)}
            style={({ pressed }) => [styles.quickReaction, { backgroundColor: colors.surface }, pressed && styles.pressed]}>
            <Text style={styles.quickReactionEmoji}>{emoji}</Text>
          </Pressable>
        ))}
      </View>
      <SheetAction icon={icons.reply} label="Reply" onPress={onReply} />
      {message?.attachment?.url && !message?.deletedAt ? (
        <SheetAction icon={icons.photo} label="View photo" onPress={onPreviewImage} />
      ) : null}
      {message?.body ? <SheetAction icon={icons.copy} label="Copy message" onPress={onCopy} /> : null}
      <SheetAction icon={icons.tabYou} label={`View ${message?.author.displayName ?? 'member'}`} onPress={onProfile} />
      {own && !message?.deletedAt ? <SheetAction icon={icons.edit} label="Edit message" onPress={onEdit} /> : null}
      {(own || canModerate) && !message?.deletedAt ? (
        <SheetAction
          destructive
          icon={icons.delete}
          label={own ? 'Remove message' : 'Remove as moderator'}
          onPress={onDelete}
        />
      ) : null}
      {!own ? <SheetAction destructive icon={icons.info} label="Report message" onPress={onReport} /> : null}
    </SheetFrame>
  );
}

function ReportSheet({
  message,
  onClose,
  onReport,
}: {
  message: CommunityMessage | null;
  onClose: () => void;
  onReport: (reason: CommunityReportReason) => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <SheetFrame onClose={onClose} open={Boolean(message)} portalName="inbox-report">
      <Text style={[styles.sheetTitle, { color: colors.text }]}>What should we know?</Text>
      <Text style={[styles.sheetBody, { color: colors.textSecondary }]}>Reports are private and help moderators keep the room safe.</Text>
      <View style={styles.reportReasons}>
        {reportReasons.map((reason) => (
          <Pressable
            accessibilityRole="button"
            key={reason.value}
            onPress={() => onReport(reason.value)}
            style={({ pressed }) => [
              styles.reportReason,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && styles.pressed,
            ]}>
            <Text style={[styles.reportReasonText, { color: colors.text }]}>{reason.label}</Text>
          </Pressable>
        ))}
      </View>
    </SheetFrame>
  );
}

function NotificationsSheet({
  notifications,
  open,
  onClose,
  onOpen,
}: {
  notifications: ReturnType<typeof useCommunity>['notifications'];
  open: boolean;
  onClose: () => void;
  onOpen: (channelId: string) => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <SheetFrame onClose={onClose} open={open} portalName="inbox-notifications">
      <Text style={[styles.sheetTitle, { color: colors.text }]}>For you</Text>
      <Text style={[styles.sheetBody, { color: colors.textSecondary }]}>Mentions and replies, without the noise.</Text>
      <ScrollView
        contentContainerStyle={styles.notificationList}
        showsVerticalScrollIndicator={false}
        style={styles.notificationScroll}>
        {notifications.length === 0 ? (
          <View style={styles.notificationEmpty}>
            <Text style={[styles.notificationEmptyTitle, { color: colors.text }]}>All caught up.</Text>
            <Text style={[styles.notificationEmptyBody, { color: colors.textSecondary }]}>Replies and mentions will appear here.</Text>
          </View>
        ) : notifications.map((notification) => (
          <Pressable
            accessibilityLabel={`${notification.actor.displayName} ${notification.kind === 'mention' ? 'mentioned you' : 'replied to you'} in ${notification.channelName}`}
            accessibilityRole="button"
            key={notification.id}
            onPress={() => onOpen(notification.channelId)}
            style={({ pressed }) => [
              styles.notificationRow,
              { borderBottomColor: colors.hairline },
              pressed && styles.pressed,
            ]}>
            <CommunityAvatar
              avatarUrl={notification.actor.avatarUrl}
              displayName={notification.actor.displayName}
              size={38}
            />
            <View style={styles.notificationCopy}>
              <Text style={[styles.notificationTitle, { color: colors.text }]}>
                <Text style={styles.notificationActor}>{notification.actor.displayName}</Text>
                {notification.kind === 'mention' ? ' mentioned you' : ' replied to you'}
              </Text>
              <Text numberOfLines={2} style={[styles.notificationBody, { color: colors.textSecondary }]}>
                {notification.messageBody || 'Shared a photo'}
              </Text>
              <Text style={[styles.notificationMeta, { color: colors.textTertiary }]}>#{notification.channelName}</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </SheetFrame>
  );
}

function ChannelInfoSheet({
  channel,
  onlineCount,
  open,
  onClose,
  onPreference,
}: {
  channel: CommunityChannel | null;
  onlineCount: number;
  open: boolean;
  onClose: () => void;
  onPreference: (level: 'mentions' | 'muted') => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <SheetFrame onClose={onClose} open={open} portalName="inbox-channel-info">
      {channel ? (
        <>
          <Text style={[styles.sheetEyebrow, { color: colors.textTertiary }]}>CHANNEL</Text>
          <Text style={[styles.sheetTitle, { color: colors.text }]}># {channel.name}</Text>
          <Text style={[styles.sheetBody, { color: colors.textSecondary }]}>{channel.description}</Text>
          <View style={[styles.channelStats, { borderColor: colors.border }]}>
            <View style={styles.channelStat}>
              <Text style={[styles.channelStatValue, { color: colors.text }]}>{channel.memberCount}</Text>
              <Text style={[styles.channelStatLabel, { color: colors.textTertiary }]}>members</Text>
            </View>
            <View style={[styles.memberStatDivider, { backgroundColor: colors.hairline }]} />
            <View style={styles.channelStat}>
              <Text style={[styles.channelStatValue, { color: colors.text }]}>{onlineCount}</Text>
              <Text style={[styles.channelStatLabel, { color: colors.textTertiary }]}>online</Text>
            </View>
          </View>
          <Text style={[styles.preferenceLabel, { color: colors.textTertiary }]}>NOTIFICATIONS</Text>
          {([
            { level: 'mentions' as const, title: 'Mentions & replies', detail: 'Only activity meant for you' },
            { level: 'muted' as const, title: 'Muted', detail: 'Unread counts stay visible' },
          ]).map((option) => {
            const selected = channel.notificationLevel === option.level;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                key={option.level}
                onPress={() => onPreference(option.level)}
                style={({ pressed }) => [
                  styles.preferenceRow,
                  { borderBottomColor: colors.hairline },
                  pressed && styles.pressed,
                ]}>
                <View style={styles.preferenceCopy}>
                  <Text style={[styles.preferenceTitle, { color: colors.text }]}>{option.title}</Text>
                  <Text style={[styles.preferenceDetail, { color: colors.textSecondary }]}>{option.detail}</Text>
                </View>
                <View style={[styles.radio, { borderColor: selected ? colors.text : colors.border }]}>
                  {selected ? <View style={[styles.radioCore, { backgroundColor: colors.text }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </>
      ) : null}
    </SheetFrame>
  );
}

function MemberProfileSheet({
  currentUserId,
  loading,
  open,
  profile,
  onBlock,
  onClose,
}: {
  currentUserId: string;
  loading: boolean;
  open: boolean;
  profile: CommunityProfile | null;
  onBlock: () => void;
  onClose: () => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <SheetFrame onClose={onClose} open={open} portalName="inbox-member-profile">
      {profile ? (
        <View style={styles.memberProfile}>
          <CommunityAvatar avatarUrl={profile.avatarUrl} displayName={profile.displayName} size={72} />
          <Text style={[styles.memberName, { color: colors.text }]}>{profile.displayName}</Text>
          {profile.username ? (
            <Text style={[styles.memberUsername, { color: colors.textSecondary }]}>@{profile.username}</Text>
          ) : null}
          <Text style={[styles.memberRole, { color: colors.textTertiary }]}>{profile.role.toLocaleUpperCase()}</Text>
          {profile.bio ? <Text style={[styles.memberBio, { color: colors.textSecondary }]}>{profile.bio}</Text> : null}
          <View style={[styles.memberStats, { borderColor: colors.border }]}>
            <View style={styles.memberStat}>
              <Text style={[styles.memberStatValue, { color: colors.text }]}>{profile.messageCount ?? '—'}</Text>
              <Text style={[styles.memberStatLabel, { color: colors.textTertiary }]}>messages</Text>
            </View>
            <View style={[styles.memberStatDivider, { backgroundColor: colors.hairline }]} />
            <View style={styles.memberStat}>
              <Text style={[styles.memberStatValue, { color: colors.text }]}>
                {profile.joinedAt ? memberJoinedFormatter.format(new Date(profile.joinedAt)) : '—'}
              </Text>
              <Text style={[styles.memberStatLabel, { color: colors.textTertiary }]}>joined</Text>
            </View>
          </View>
          {loading ? <ActivityIndicator color={colors.textSecondary} /> : null}
          {profile.id !== currentUserId ? (
            <Pressable
              accessibilityRole="button"
              onPress={onBlock}
              style={({ pressed }) => [
                styles.blockButton,
                { borderColor: colors.border },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.blockButtonText, { color: profile.isBlocked ? colors.text : colors.danger }]}>
                {profile.isBlocked ? 'Unblock member' : 'Block member'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : <ActivityIndicator color={colors.textSecondary} />}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  keyboardFrame: { flex: 1, overflow: 'hidden' },
  headerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 6,
    overflow: 'hidden',
  },
  header: { borderBottomWidth: StyleSheet.hairlineWidth, paddingTop: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: layout.gutter },
  inboxTitleCluster: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginLeft: -space.sm },
  eyebrow: { ...type.eyebrow, marginBottom: 2 },
  title: { ...type.title, fontSize: 31, lineHeight: 35 },
  notificationButton: { width: 46, height: 46, borderRadius: 23, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  notificationBadge: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  notificationBadgeText: { ...type.caption, fontSize: 9, lineHeight: 12, fontWeight: '800' },
  channelRail: { gap: space.xs, paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.sm },
  channelChip: { minHeight: 38, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: space.md },
  hash: { ...type.bodyStrong, fontSize: 15 },
  channelChipLabel: { ...type.caption, fontWeight: '700' },
  unreadDot: { width: 6, height: 6, borderRadius: 3, marginLeft: 2 },
  channelHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: layout.gutter, paddingBottom: space.sm },
  headerPressed: { opacity: opacity.pressed },
  channelCopy: { flex: 1 },
  channelName: { ...type.bodyStrong, fontSize: 15, lineHeight: 20 },
  channelDescription: { ...type.caption, fontSize: 11, lineHeight: 15 },
  liveCount: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveLabel: { ...type.caption, fontSize: 11 },
  timeline: { flex: 1 },
  messageList: { paddingTop: space.md, paddingBottom: space.sm },
  messageListEmpty: { flexGrow: 1, justifyContent: 'center' },
  dayDivider: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: layout.gutter, marginTop: space.lg, marginBottom: 2 },
  dayLine: { flex: 1, height: StyleSheet.hairlineWidth },
  dayText: { ...type.eyebrow, fontSize: 9, lineHeight: 12 },
  olderLoader: { paddingVertical: space.lg },
  timelineState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space['2xl'] },
  timelineStateTitle: { ...type.bodyStrong, textAlign: 'center', marginBottom: space.xs },
  timelineStateBody: { ...type.caption, textAlign: 'center' },
  inlineRetry: { padding: space.md },
  inlineRetryLabel: { ...type.caption, fontWeight: '700', textDecorationLine: 'underline' },
  androidRefreshIndicator: {
    position: 'absolute',
    top: space.sm,
    left: 0,
    right: 0,
    zIndex: 4,
    alignItems: 'center',
  },
  androidRefreshIndicatorSurface: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  newMessagePillWrap: { alignSelf: 'center', marginBottom: space.sm, zIndex: 4 },
  newMessagePill: { minHeight: 38, borderRadius: radius.pill, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  newMessagePillText: { ...type.caption, fontWeight: '700' },
  composerArea: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 5,
    paddingHorizontal: space.md,
    paddingTop: communityComposerTopInset,
    paddingBottom: space.xs,
    backgroundColor: 'transparent',
  },
  composerErrorPill: {
    alignSelf: 'center',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    marginBottom: 4,
  },
  composerError: { ...type.caption, fontSize: 11, lineHeight: 14, textAlign: 'center' },
  typingLine: {
    alignSelf: 'flex-start',
    height: 24,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    marginBottom: 4,
  },
  typingDots: { flexDirection: 'row', gap: 3 },
  typingDot: { width: 4, height: 4, borderRadius: 2 },
  typingText: { ...type.caption, fontSize: 10, lineHeight: 13 },
  pressed: { opacity: opacity.pressed, transform: [{ scale: 0.98 }] },
  centerScreen: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: layout.gutter },
  errorMark: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: space.xl },
  stateTitle: { ...type.title, textAlign: 'center', marginBottom: space.sm },
  stateBody: { ...type.body, textAlign: 'center', maxWidth: 360 },
  retry: { minWidth: 140, height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: space.xl },
  retryLabel: { ...type.caption, fontWeight: '700' },
  signInScreen: { paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight + space.lg, justifyContent: 'center' },
  signInHero: { alignItems: 'flex-start', marginBottom: space['3xl'] },
  communityMark: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center', marginBottom: space.xl },
  signInEyebrow: { ...type.eyebrow, marginBottom: space.sm },
  signInTitle: { ...type.title, fontSize: 38, lineHeight: 42, maxWidth: 430, marginBottom: space.md },
  signInBody: { ...type.body, maxWidth: 430 },
  signInCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, padding: space.xl, gap: space.md },
  signInCardTitle: { ...type.bodyStrong },
  signInCardBody: { ...type.caption },
  loadingHeader: { padding: layout.gutter, gap: space.md },
  loadingTitle: { width: 190, height: 38, borderRadius: radius.sm },
  loadingChannel: { width: '100%', height: 72, borderRadius: radius.lg },
  skeleton: { flex: 1, paddingTop: space['2xl'], gap: space.xl },
  skeletonRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingHorizontal: layout.gutter },
  skeletonRowOwn: { justifyContent: 'flex-end' },
  skeletonAvatar: { width: 36, height: 36, borderRadius: 18 },
  skeletonBubble: { height: 62, borderRadius: radius.lg },
  emptyRoom: { alignItems: 'center', paddingHorizontal: space['2xl'] },
  emptyIcon: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', marginBottom: space.lg },
  emptyTitle: { ...type.title, fontSize: 28, lineHeight: 32, textAlign: 'center', marginBottom: space.sm },
  emptyBody: { ...type.body, textAlign: 'center', maxWidth: 340 },
  sheet: { paddingHorizontal: layout.gutter },
  sheetEyebrow: { ...type.eyebrow, marginBottom: space.md },
  sheetTitle: { ...type.title, fontSize: 30, lineHeight: 34, marginBottom: space.xs },
  sheetBody: { ...type.body, fontSize: 15, lineHeight: 21, marginBottom: space.lg },
  sheetAction: { minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: space.md },
  sheetActionLabel: { ...type.bodyStrong, fontSize: 16 },
  quickReactions: { flexDirection: 'row', justifyContent: 'space-between', gap: 5, marginBottom: space.sm },
  quickReaction: { flex: 1, height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  quickReactionEmoji: { fontSize: 21 },
  reportReasons: { gap: space.xs, paddingBottom: space.sm },
  reportReason: { minHeight: 48, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center', paddingHorizontal: space.md },
  reportReasonText: { ...type.caption, fontWeight: '700' },
  notificationScroll: { maxHeight: 420 },
  notificationList: { paddingBottom: space.lg },
  notificationRow: { minHeight: 78, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.md },
  notificationCopy: { flex: 1 },
  notificationTitle: { ...type.caption },
  notificationActor: { fontWeight: '800' },
  notificationBody: { ...type.caption, marginTop: 2 },
  notificationMeta: { ...type.eyebrow, fontSize: 9, marginTop: 5 },
  notificationEmpty: { alignItems: 'center', paddingVertical: space['4xl'] },
  notificationEmptyTitle: { ...type.bodyStrong, marginBottom: space.xs },
  notificationEmptyBody: { ...type.caption },
  channelStats: { minHeight: 76, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, flexDirection: 'row', marginBottom: space.xl },
  channelStat: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  channelStatValue: { ...type.bodyStrong },
  channelStatLabel: { ...type.caption, fontSize: 11 },
  preferenceLabel: { ...type.eyebrow, marginBottom: space.xs },
  preferenceRow: { minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center' },
  preferenceCopy: { flex: 1 },
  preferenceTitle: { ...type.bodyStrong, fontSize: 15 },
  preferenceDetail: { ...type.caption, fontSize: 12 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioCore: { width: 10, height: 10, borderRadius: 5 },
  memberProfile: { alignItems: 'center' },
  memberName: { ...type.title, fontSize: 30, lineHeight: 34, marginTop: space.md },
  memberUsername: { ...type.body, marginTop: -space.xs },
  memberRole: { ...type.eyebrow, marginTop: space.xs },
  memberBio: { ...type.body, textAlign: 'center', maxWidth: 360, marginTop: space.lg },
  memberStats: { width: '100%', minHeight: 78, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, flexDirection: 'row', marginTop: space.xl, marginBottom: space.lg },
  memberStat: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  memberStatDivider: { width: StyleSheet.hairlineWidth, marginVertical: space.md },
  memberStatValue: { ...type.bodyStrong, fontSize: 15 },
  memberStatLabel: { ...type.caption, fontSize: 11 },
  blockButton: { width: '100%', height: 48, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', marginTop: space.sm },
  blockButtonText: { ...type.caption, fontWeight: '700' },
});

