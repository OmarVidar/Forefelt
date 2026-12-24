import { BlurTargetView } from 'expo-blur';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { FocusBlurBackdrop } from '@/components/core/focus-blur-backdrop';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  AskActionSheet,
  type AskActionSheetTarget,
} from '@/features/perception/components/ask-action-sheet';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import type {
  LocalPerceptionVoiceNote,
  MyAskStatusAction,
  PerceptionResponseNote,
  PerceptionResult,
  PerceptionVoiceNote,
} from '@/features/perception/model';
import {
  deleteMyAsk,
  setMyAskStatus,
} from '@/features/perception/my-asks-service';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import {
  resultOptionDisplayName,
  verbatimAskText,
} from '@/features/perception/presentation';
import {
  deleteLocalVoiceNote,
  fetchAskVoiceNote,
  fetchPerceptionResultNotes,
  isVoiceNoteFallbackText,
} from '@/features/perception/voice-note-service';
import { CommentRow } from '@/features/social/components/comment-row';
import {
  CommentComposerBar,
  orderThreadedComments,
  type CommentComposerBarHandle,
} from '@/features/social/components/comments-sheet';
import { SocialPhotoPair } from '@/features/social/components/social-photo-pair';
import { TakersAvatarStack } from '@/features/social/components/takers-avatar-stack';
import type { SocialAskDetail, SocialComment } from '@/features/social/model';
import {
  addAskComment,
  evictVoiceNoteAsset,
  fetchAskComments,
  fetchAskSocialDetail,
  formatCompactCount,
  purgeAskFromClientCache,
  toggleCommentLike,
} from '@/features/social/social-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import {
  getCachedJson,
  getMemoryCachedJson,
  setCachedJson,
} from '@/lib/persistent-cache';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

const MY_ASK_CACHE_TTL_MS = 20 * 60 * 1_000;
const STABLE_MEDIA_URL_TTL_MS = 22 * 60 * 1_000;

function isDeletedAskError(caught: unknown): boolean {
  if (!(caught instanceof ForefeltApiError)) return false;
  return (
    caught.status === 404
    || caught.status === 410
    || caught.status === 403
    || caught.code === 'not_found'
    || caught.code === 'test_unavailable'
  );
}

type CachedMyAskSnapshot = {
  result: PerceptionResult;
  socialDetail: SocialAskDetail | null;
  askVoiceNote: PerceptionVoiceNote | null;
  comments: SocialComment[];
  legacyNotes: PerceptionResponseNote[];
};

function mergeStableMediaUrls(
  previous: PerceptionResult | null,
  next: PerceptionResult,
  mediaPinnedAt: number,
): PerceptionResult {
  if (!previous || Date.now() - mediaPinnedAt > STABLE_MEDIA_URL_TTL_MS) {
    return next;
  }
  const prevById = new Map(previous.media.map((m) => [m.id, m]));
  let reusedAny = false;
  const mergedMedia = next.media.map((item) => {
    const existing = prevById.get(item.id);
    if (existing?.url) {
      reusedAny = true;
      return { ...item, url: existing.url };
    }
    return item;
  });
  return reusedAny ? { ...next, media: mergedMedia } : next;
}

export default function PerceptionResultsScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const keyboard = useReanimatedKeyboardAnimation();
  const { user } = useEntrySession();
  const currentUserId = user?.id ?? null;
  const { testId } = useLocalSearchParams<{ testId?: string }>();
  const { begin } = usePerceptionDraft();

  const cacheKey = testId ? `my_ask:${testId}` : null;
  const initialCached = cacheKey
    ? getMemoryCachedJson<CachedMyAskSnapshot>(cacheKey, MY_ASK_CACHE_TTL_MS)
    : null;

  const [result, setResult] = useState<PerceptionResult | null>(initialCached?.result ?? null);
  const [socialDetail, setSocialDetail] = useState<SocialAskDetail | null>(
    initialCached?.socialDetail ?? null,
  );
  const [askVoiceNote, setAskVoiceNote] = useState<PerceptionVoiceNote | null>(
    initialCached?.askVoiceNote ?? null,
  );
  const [comments, setComments] = useState<SocialComment[]>(initialCached?.comments ?? []);
  const [legacyNotes, setLegacyNotes] = useState<PerceptionResponseNote[]>(
    initialCached?.legacyNotes ?? [],
  );
  const [loading, setLoading] = useState(!initialCached);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<MyAskStatusAction | 'delete' | null>(null);
  const [screenFocused, setScreenFocused] = useState(true);
  const [composerFocused, setComposerFocused] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentVoice, setCommentVoice] = useState<LocalPerceptionVoiceNote | null>(null);
  const [replyTo, setReplyTo] = useState<SocialComment | null>(null);
  const [sendingComment, setSendingComment] = useState(false);

  const previousSampleSize = useRef<number | null>(null);
  const resultRef = useRef<PerceptionResult | null>(initialCached?.result ?? null);
  const socialDetailRef = useRef<SocialAskDetail | null>(initialCached?.socialDetail ?? null);
  const askVoiceNoteRef = useRef<PerceptionVoiceNote | null>(initialCached?.askVoiceNote ?? null);
  const commentsRef = useRef<SocialComment[]>(initialCached?.comments ?? []);
  const legacyNotesRef = useRef<PerceptionResponseNote[]>(initialCached?.legacyNotes ?? []);
  const mediaPinnedAtRef = useRef<number>(0);
  const likingCommentIdsRef = useRef(new Set<string>());
  const composerRef = useRef<CommentComposerBarHandle>(null);
  const focusBlurTargetRef = useRef<View>(null);
  const focusedRef = useRef(false);
  const focusedAtRef = useRef(0);
  const screenFocusedSV = useSharedValue(true);
  const focusProgress = useSharedValue(0);
  const baseRootHeight = useSharedValue(0);
  const currentRootHeight = useSharedValue(0);

  const handleComposerFocusChange = useCallback((focused: boolean) => {
    if (focused) {
      focusedAtRef.current = Date.now();
    }
    focusedRef.current = focused;
    setComposerFocused(focused);
  }, []);

  const dismissComposerFocus = useCallback(() => {
    Keyboard.dismiss();
    composerRef.current?.blur();
    handleComposerFocusChange(false);
  }, [handleComposerFocusChange]);

  useEffect(() => {
    focusProgress.set(
      withTiming(composerFocused ? 1 : 0, {
        duration: reducedMotion ? 130 : 280,
        easing: Easing.bezier(0.22, 0.72, 0.2, 1),
      }),
    );
    return () => cancelAnimation(focusProgress);
  }, [composerFocused, focusProgress, reducedMotion]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const sub = Keyboard.addListener(eventName, () => {
      if (!focusedRef.current) return;
      if (Date.now() - focusedAtRef.current < 300) return;
      composerRef.current?.blur();
      handleComposerFocusChange(false);
    });
    return () => sub.remove();
  }, [handleComposerFocusChange]);

  useEffect(() => {
    let wasActive = AppState.currentState === 'active';
    const sub = AppState.addEventListener('change', (nextState) => {
      const isActive = nextState === 'active';
      if (isActive === wasActive) return;
      wasActive = isActive;
      const latestHeight = currentRootHeight.get();
      if (isActive && !Keyboard.isVisible() && latestHeight > 0) {
        baseRootHeight.set(latestHeight);
      }
    });
    return () => sub.remove();
  }, [baseRootHeight, currentRootHeight]);

  const handleRootLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = Math.round(event.nativeEvent.layout.height);
      if (nextHeight <= 0) return;
      currentRootHeight.set(nextHeight);
      if (Math.abs(keyboard.height.get()) < 8 && !Keyboard.isVisible()) {
        baseRootHeight.set(nextHeight);
      }
    },
    [baseRootHeight, currentRootHeight, keyboard.height],
  );

  useEffect(() => {
    resultRef.current = result;
    if (result && result.media.length > 0 && mediaPinnedAtRef.current === 0) {
      mediaPinnedAtRef.current = Date.now();
    }
  }, [result]);

  useEffect(() => {
    socialDetailRef.current = socialDetail;
  }, [socialDetail]);

  useEffect(() => {
    askVoiceNoteRef.current = askVoiceNote;
  }, [askVoiceNote]);

  useEffect(() => {
    commentsRef.current = comments;
  }, [comments]);

  useEffect(() => {
    legacyNotesRef.current = legacyNotes;
  }, [legacyNotes]);

  useEffect(() => {
    if (!cacheKey || resultRef.current) return undefined;
    let active = true;
    void getCachedJson<CachedMyAskSnapshot>(cacheKey, MY_ASK_CACHE_TTL_MS).then((cached) => {
      if (!active || !cached || resultRef.current) return;
      resultRef.current = cached.result;
      mediaPinnedAtRef.current = Date.now();
      setResult(cached.result);
      setSocialDetail(cached.socialDetail);
      setAskVoiceNote(cached.askVoiceNote);
      setComments(cached.comments);
      setLegacyNotes(cached.legacyNotes);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [cacheKey]);

  const restingBottom = Math.max(insets.bottom, 12);
  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));
  const dockChromeStyle = useAnimatedStyle(() => ({ opacity: 1 - focusProgress.value }));
  const composerDockStyle = useAnimatedStyle(() => {
    const progress = Math.max(0, Math.min(1, keyboard.progress.value));
    const padBottom = 10 + Math.max(0, restingBottom - 10) * (1 - progress);
    if (!screenFocusedSV.value && focusProgress.value === 0) {
      return {
        paddingBottom: padBottom,
        transform: [{ translateY: 0 }],
      };
    }
    const kbHeight = Math.max(0, -keyboard.height.value);
    const nativeShrink =
      baseRootHeight.value > 0 && currentRootHeight.value > 0
        ? Math.max(0, baseRootHeight.value - currentRootHeight.value)
        : 0;
    const effectiveLift = Math.max(0, kbHeight - nativeShrink);
    return {
      paddingBottom: padBottom,
      transform: [{ translateY: -effectiveLift }],
    };
  }, [restingBottom]);

  const load = useCallback(
    async (quiet = false, showRefresh = false) => {
      if (!testId) {
        setError('That ask could not be found.');
        setLoading(false);
        return;
      }
      const hasCachedResult = Boolean(resultRef.current);
      if (!quiet && !hasCachedResult) {
        setLoading(true);
        setError(null);
      } else if (!quiet) {
        setError(null);
      }
      if (showRefresh) setRefreshing(true);
      try {
        // On quiet 8s background polls, skip re-calling Worker /perception/tests/results
        // media signing when socialDetail already has live counts and media is pinned.
        const [value, fetchedSocial, fetchedAskVoice, fetchedComments, fetchedNotes] =
          await Promise.all([
            forefeltApi.perceptionResults(testId),
            fetchAskSocialDetail(testId),
            fetchAskVoiceNote(testId),
            fetchAskComments(testId, 60),
            fetchPerceptionResultNotes(testId),
          ]);
        const stableResult = mergeStableMediaUrls(
          resultRef.current,
          value,
          mediaPinnedAtRef.current,
        );
        if (!mediaPinnedAtRef.current || Date.now() - mediaPinnedAtRef.current > STABLE_MEDIA_URL_TTL_MS) {
          mediaPinnedAtRef.current = Date.now();
        }
        // Evict any voice note or comment audio removed server-side since last sync.
        const prevVoice = askVoiceNoteRef.current;
        if (prevVoice && (!fetchedAskVoice || fetchedAskVoice.objectPath !== prevVoice.objectPath)) {
          evictVoiceNoteAsset({ objectPath: prevVoice.objectPath, url: prevVoice.url });
        }
        const nextCommentIds = new Set(fetchedComments.map((c) => c.id));
        for (const prevComment of commentsRef.current) {
          if (!nextCommentIds.has(prevComment.id)) {
            evictVoiceNoteAsset({ objectPath: prevComment.objectPath, url: prevComment.url });
          }
        }
        const nextNoteIds = new Set(fetchedNotes.map((n) => n.id));
        for (const prevNote of legacyNotesRef.current) {
          if (!nextNoteIds.has(prevNote.id)) {
            evictVoiceNoteAsset({ objectPath: prevNote.objectPath, url: prevNote.url });
          }
        }
        resultRef.current = stableResult;
        setResult(stableResult);
        if (fetchedSocial) setSocialDetail(fetchedSocial);
        setAskVoiceNote(fetchedAskVoice);
        setComments(fetchedComments);
        setLegacyNotes(fetchedNotes);
        if (cacheKey) {
          setCachedJson<CachedMyAskSnapshot>(cacheKey, {
            result: stableResult,
            socialDetail: fetchedSocial,
            askVoiceNote: fetchedAskVoice,
            comments: fetchedComments,
            legacyNotes: fetchedNotes,
          });
        }
        if (!quiet) {
          analytics.track('result_viewed', {
            sample_size: stableResult.sampleSize,
            status: stableResult.status,
          });
        }
      } catch (caught) {
        if (isDeletedAskError(caught)) {
          void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
          const mediaPaths = (socialDetailRef.current?.media ?? []).map((m) => m.objectPath);
          const voicePaths = [
            askVoiceNoteRef.current?.objectPath,
            ...commentsRef.current.map((c) => c.objectPath),
            ...legacyNotesRef.current.map((n) => n.objectPath),
          ];
          const voiceUrls = [
            askVoiceNoteRef.current?.url,
            ...commentsRef.current.map((c) => c.url),
            ...legacyNotesRef.current.map((n) => n.url),
          ];
          void purgeAskFromClientCache(testId, { mediaPaths, voicePaths, voiceUrls });
          resultRef.current = null;
          setResult(null);
          setSocialDetail(null);
          setAskVoiceNote(null);
          setComments([]);
          setLegacyNotes([]);
          setError('This ask is no longer available.');
          setLoading(false);
          return;
        }
        if (!quiet && !resultRef.current) setError('Couldn’t load this ask. Try again.');
      } finally {
        if (!quiet) setLoading(false);
        if (showRefresh) setRefreshing(false);
      }
    },
    [cacheKey, testId],
  );

  useFocusEffect(
    useCallback(() => {
      screenFocusedSV.set(true);
      setScreenFocused(true);
      void load();
      return () => {
        screenFocusedSV.set(false);
        setScreenFocused(false);
        composerRef.current?.cancelActiveRecording();
        dismissComposerFocus();
        void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
      };
    }, [dismissComposerFocus, load, screenFocusedSV]),
  );

  const isCollecting = result?.status === 'collecting';
  useEffect(() => {
    if (!isCollecting || !screenFocused) return undefined;
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void load(true);
    }, 8_000);
    return () => clearInterval(interval);
  }, [isCollecting, load, screenFocused]);

  useEffect(() => {
    if (!result) return;
    const previous = previousSampleSize.current;
    if (previous === 0 && result.sampleSize > 0) confirmationHaptic();
    else if (previous !== null && previous < 3 && result.sampleSize >= 3) transitionHaptic();
    previousSampleSize.current = result.sampleSize;
  }, [result]);

  const revise = () => {
    if (!result) return;
    begin({
      contentA: isVoiceNoteFallbackText(result.contentA) ? result.question : result.contentA,
      contentB: result.contentB,
      contextOverride: result.displayContext,
      parentTestId: result.id,
      media: [],
      voiceNote: null,
    });
    analytics.track('test_revised', { test_type: result.testType });
    router.push('/perception/revise');
  };

  const handleChangeStatus = async (action: MyAskStatusAction) => {
    if (!result || busyAction) return;
    setBusyAction(action);
    setError(null);
    try {
      const updated = await setMyAskStatus(result.id, action);
      const nextResult: PerceptionResult = {
        ...result,
        status: updated.status,
        completedAt: updated.completedAt,
      };
      resultRef.current = nextResult;
      setResult(nextResult);
      if (cacheKey) {
        setCachedJson<CachedMyAskSnapshot>(cacheKey, {
          result: nextResult,
          socialDetail: socialDetailRef.current,
          askVoiceNote: askVoiceNoteRef.current,
          comments: commentsRef.current,
          legacyNotes: legacyNotesRef.current,
        });
      }
      confirmationHaptic();
      setActionsOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Couldn’t update this ask.');
      setActionsOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAsk = async () => {
    if (!result || busyAction) return;
    setBusyAction('delete');
    setError(null);
    try {
      await deleteMyAsk(result.id);
      confirmationHaptic();
      setActionsOpen(false);
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/perception/history');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Couldn’t delete this ask.');
      setActionsOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleCommentLike = useCallback(async (target: SocialComment) => {
    if (!target.canLike || likingCommentIdsRef.current.has(target.id)) return;
    likingCommentIdsRef.current.add(target.id);
    const prevLiked = target.likedByMe;
    const prevCount = target.likesCount;

    setComments((prev) =>
      prev.map((item) =>
        item.id === target.id
          ? {
              ...item,
              likedByMe: !prevLiked,
              likesCount: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
            }
          : item,
      ),
    );

    try {
      const updated = await toggleCommentLike(target.id);
      setComments((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, likedByMe: updated.liked, likesCount: updated.likesCount }
            : item,
        ),
      );
    } catch {
      setComments((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, likedByMe: prevLiked, likesCount: prevCount }
            : item,
        ),
      );
    } finally {
      likingCommentIdsRef.current.delete(target.id);
    }
  }, []);

  const handleCommentMore = useCallback(
    (comment: SocialComment) => {
      const rootTarget = comment.parentCommentId
        ? commentsRef.current.find((item) => item.id === comment.parentCommentId) ?? comment
        : comment;
      const actions: Parameters<typeof Alert.alert>[2] = [
        {
          text: `Reply to ${comment.author.displayName}`,
          onPress: () => {
            setReplyTo({ ...rootTarget, author: comment.author });
            composerRef.current?.focus();
          },
        },
      ];
      if (comment.canLike) {
        actions.push({
          text: comment.likedByMe ? 'Unlike comment' : 'Like comment',
          onPress: () => void handleToggleCommentLike(comment),
        });
      }
      actions.push({ text: 'Cancel', style: 'cancel' });
      Alert.alert(comment.author.displayName, comment.body ?? 'Voice comment', actions);
    },
    [handleToggleCommentLike],
  );

  const handleSubmitComment = useCallback(async () => {
    if (!result || !currentUserId || sendingComment) return;
    const cleanText = commentText.trim();
    const attachedVoice = commentVoice;
    if (!cleanText && !attachedVoice) return;
    dismissComposerFocus();
    setSendingComment(true);
    setError(null);
    try {
      const added = await addAskComment({
        userId: currentUserId,
        testId: result.id,
        body: cleanText || null,
        parentCommentId: replyTo?.id ?? null,
        voiceNote: attachedVoice,
      });
      if (attachedVoice) deleteLocalVoiceNote(attachedVoice.uri);
      setCommentText('');
      setCommentVoice(null);
      setReplyTo(null);
      const nextComments = [...commentsRef.current, added.comment];
      const nextSocial = socialDetailRef.current
        ? { ...socialDetailRef.current, commentsCount: added.commentsCount }
        : socialDetailRef.current;
      setComments(nextComments);
      setSocialDetail(nextSocial);
      if (cacheKey) {
        setCachedJson<CachedMyAskSnapshot>(cacheKey, {
          result,
          socialDetail: nextSocial,
          askVoiceNote: askVoiceNoteRef.current,
          comments: nextComments,
          legacyNotes: legacyNotesRef.current,
        });
      }
      confirmationHaptic();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Comment couldn’t post.');
    } finally {
      setSendingComment(false);
    }
  }, [cacheKey, commentText, commentVoice, currentUserId, dismissComposerFocus, replyTo, result, sendingComment]);

  const askHeadline = useMemo(() => {
    if (!result) return '';
    return (
      verbatimAskText({
        contentA: result.contentA,
        question: result.question,
        mediaCount: result.media.length,
        hasVoiceNote: Boolean(askVoiceNote?.url),
        voiceOnlyLabel: 'Voice note',
      }) ?? 'My ask'
    );
  }, [askVoiceNote?.url, result]);

  const handleShare = useCallback(async () => {
    selectionHaptic();
    try {
      await Share.share({
        message: askHeadline ? `Help me decide on Forefelt: ${askHeadline}` : 'Help me decide on Forefelt.',
      });
    } catch {
      // Ignore user-cancelled share sheet.
    }
  }, [askHeadline]);

  const mergedComments = useMemo<SocialComment[]>(() => {
    const existingIds = new Set(comments.map((c) => c.id));
    const convertedNotes: SocialComment[] = legacyNotes
      .filter((note) => !existingIds.has(note.id) && (note.noteText || note.url))
      .map((note) => ({
        id: note.id,
        testId: result?.id ?? '',
        parentCommentId: null,
        body: note.noteText,
        objectPath: note.objectPath,
        mimeType: note.mimeType,
        byteSize: note.byteSize,
        durationMs: note.durationMs,
        waveform: note.waveform,
        likesCount: 0,
        likedByMe: false,
        canLike: false,
        createdAt: note.createdAt,
        author: {
          userId: null,
          displayName: 'Member',
          username: null,
          avatarUrl: null,
          isAnonymous: true,
          isMe: false,
          isFollowing: false,
        },
        url: note.url,
      }));
    return [...orderThreadedComments(comments), ...convertedNotes];
  }, [comments, legacyNotes, result?.id]);

  const sheetTarget = useMemo<AskActionSheetTarget | null>(() => {
    if (!result || !actionsOpen) return null;
    return {
      id: result.id,
      question: askHeadline || 'My ask',
      displayContext: result.displayContext,
      status: result.status,
      sampleSize: result.sampleSize,
      targetResponseCount: result.targetResponseCount,
      notesCount: mergedComments.length,
      hasVoiceNote: Boolean(askVoiceNote?.url),
      thumbnailUrl: result.media[0]?.url,
    };
  }, [actionsOpen, askHeadline, askVoiceNote, mergedComments.length, result]);

  if (loading && !result) {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.topTitle, { color: colors.text }]}>My ask</Text>
          <View style={styles.topRightSpacer} />
        </View>
        <View style={styles.center}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      </Screen>
    );
  }

  if (!result) {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.topTitle, { color: colors.text }]}>My ask</Text>
          <View style={styles.topRightSpacer} />
        </View>
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t load this ask.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
          <Button label="Try again" onPress={() => void load()} showArrow={false} variant="secondary" />
        </View>
      </Screen>
    );
  }

  const takesCount = socialDetail?.takesCount ?? result.sampleSize;
  const commentsCount = Math.max(socialDetail?.commentsCount ?? 0, mergedComments.length);
  const likesCount = socialDetail?.likesCount ?? 0;
  const scrollBottomPadding = restingBottom + (commentVoice ? 136 : 86);
  const hideFallbackAskedCard = Boolean(
    askVoiceNote?.url
    && result.media.length === 0
    && !result.contentB
    && isVoiceNoteFallbackText(result.contentA),
  );

  return (
    <View
      onLayout={handleRootLayout}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <BlurTargetView ref={focusBlurTargetRef} style={styles.background}>
        <View
          pointerEvents={composerFocused ? 'none' : 'auto'}
          style={styles.background}>
          <Screen edges={['top', 'left', 'right']}>
            <View style={styles.topBar}>
              <BackButton onPress={() => router.back()} />
              <Text style={[styles.topTitle, { color: colors.text }]}>My ask</Text>
              <Pressable
                accessibilityLabel="Manage this ask"
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setActionsOpen(true);
                }}
                style={({ pressed }) => [
                  styles.moreButton,
                  {
                    backgroundColor: isDark ? '#181817' : colors.surface,
                    borderColor: isDark ? 'rgba(255,255,255,0.10)' : colors.border,
                  },
                  pressed && styles.pressed,
                ]}>
                <ForefeltIcon color={colors.text} name={icons.more} size={18} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: scrollBottomPadding },
              ]}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  onRefresh={() => void load(true, true)}
                  refreshing={refreshing}
                  tintColor={colors.text}
                />
              }
              showsVerticalScrollIndicator={false}>
          {result.status === 'cancelled' ? (
            <View
              style={[
                styles.pausedBanner,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}>
              <View style={styles.pausedBannerCopy}>
                <Text style={[styles.pausedBannerTitle, { color: colors.text }]}>
                  Collecting is paused
                </Text>
                <Text style={[styles.pausedBannerBody, { color: colors.textSecondary }]}>
                  Hidden from people until you resume.
                </Text>
              </View>
              {result.sampleSize < result.targetResponseCount ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busyAction !== null}
                  onPress={() => {
                    selectionHaptic();
                    void handleChangeStatus('resume');
                  }}
                  style={({ pressed }) => [
                    styles.resumePill,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.resumePillLabel, { color: colors.inverseText }]}>Resume</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {askHeadline && !(result.media.length === 0 && result.contentB) ? (
            <Text selectable style={[styles.question, { color: colors.text }]}>
              {askHeadline}
            </Text>
          ) : null}

          {result.media.length > 0 ? (
            <View style={styles.mediaWrap}>
              <SocialPhotoPair
                disabled
                items={result.media.map((item) => {
                  const socialMediaMatch = socialDetail?.media?.find((m) => m.id === item.id);
                  return {
                    id: item.id,
                    objectPath: socialMediaMatch?.objectPath ?? '',
                    option: item.option,
                    width: item.width,
                    height: item.height,
                    url: item.url,
                  };
                })}
                results={result.options}
                resultsRevealed={result.media.length === 2}
                variant="results"
              />
            </View>
          ) : null}

          {askVoiceNote?.url ? (
            <View style={styles.voiceWrap}>
              <VoiceNotePlayer
                durationMs={askVoiceNote.durationMs}
                id={`result-ask-${askVoiceNote.id}`}
                uri={askVoiceNote.url}
                variant="card"
                waveform={askVoiceNote.waveform}
              />
            </View>
          ) : null}

          {result.media.length === 0 && !hideFallbackAskedCard && result.contentB ? (
            <View
              style={[
                styles.contentCard,
                { borderColor: colors.border, backgroundColor: colors.elevated },
              ]}>
              <Text style={[styles.content, { color: colors.text }]}>{result.contentA}</Text>
              <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
              <Text style={[styles.content, { color: colors.text }]}>{result.contentB}</Text>
            </View>
          ) : null}

          {result.media.length < 2 && result.options.length > 0 ? (
            <View style={styles.optionBreakdown}>
              {result.options.map((option) => (
                <View
                  key={option.id}
                  style={[
                    styles.optionBarRow,
                    {
                      backgroundColor: colors.elevated,
                      borderColor: colors.border,
                    },
                  ]}>
                  <Text style={[styles.optionLabel, { color: colors.text }]}>
                    {resultOptionDisplayName(result, option)}
                  </Text>
                  <Text style={[styles.optionValue, { color: colors.textSecondary }]}>
                    {option.percentage}% · {option.count} {option.count === 1 ? 'take' : 'takes'}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={[styles.engagementRow, { borderBottomColor: colors.hairline }]}>
            <TakersAvatarStack
              avatarSize={30}
              takers={socialDetail?.recentTakers ?? []}
              takesCount={takesCount}
            />

            <View style={styles.engagementActions}>
              <View
                accessible
                accessibilityLabel={`${commentsCount} ${commentsCount === 1 ? 'comment' : 'comments'}`}
                style={styles.metricCluster}>
                <ForefeltIcon color={colors.textSecondary} name={icons.comment} size={19} />
                <Text style={[styles.metricText, { color: colors.textSecondary }]}>
                  {formatCompactCount(commentsCount)}
                </Text>
              </View>

              <View style={[styles.metricDivider, { backgroundColor: colors.hairline }]} />

              <View
                accessible
                accessibilityLabel={`${likesCount} ${likesCount === 1 ? 'like' : 'likes'}`}
                style={styles.metricCluster}>
                <ForefeltIcon color={colors.textSecondary} name={icons.heart} size={19} />
                <Text style={[styles.metricText, { color: colors.textSecondary }]}>
                  {formatCompactCount(likesCount)}
                </Text>
              </View>

              <View style={[styles.metricDivider, { backgroundColor: colors.hairline }]} />

              <Pressable
                accessibilityLabel="Share ask"
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => void handleShare()}
                style={({ pressed }) => [styles.actionIconBtn, pressed && styles.pressed]}>
                <ForefeltIcon color={colors.text} name={icons.share} size={20} />
              </Pressable>
            </View>
          </View>

          {error ? (
            <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>
              {error}
            </Text>
          ) : null}

          <View style={styles.commentsSection}>
            <Text style={[styles.commentsHeading, { color: colors.textSecondary }]}>Comments</Text>

            {mergedComments.length > 0 ? (
              mergedComments.map((comment) => (
                <CommentRow
                  key={comment.id}
                  comment={comment}
                  isReply={Boolean(comment.parentCommentId)}
                  onMore={handleCommentMore}
                  variant="results"
                />
              ))
            ) : (
              <Text style={[styles.emptyComments, { color: colors.textTertiary }]}>
                {result.status === 'collecting' && takesCount === 0
                  ? 'Finding the right people. Takes and comments will appear here as they come in.'
                  : 'No comments yet. Leave a note below if you want to add context.'}
              </Text>
            )}
          </View>
            </ScrollView>
          </Screen>
        </View>
      </BlurTargetView>

      <FocusBlurBackdrop
        accessibilityLabel="Close comment input"
        active={composerFocused}
        animatedStyle={backdropStyle}
        blurTarget={focusBlurTargetRef}
        isDark={isDark}
        onDismiss={dismissComposerFocus}
        style={styles.backdrop}
      />

      <Animated.View style={[styles.composerDock, composerDockStyle]}>
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.composerDockChrome,
            {
              backgroundColor: colors.canvas,
              borderTopColor: colors.hairline,
            },
            dockChromeStyle,
          ]}
        />
        <CommentComposerBar
          ref={composerRef}
          disabled={sendingComment}
          onCancelReply={() => setReplyTo(null)}
          onChangeText={setCommentText}
          onChangeVoiceNote={setCommentVoice}
          onFocusChange={handleComposerFocusChange}
          onSubmit={() => void handleSubmitComment()}
          replyTo={replyTo}
          sending={sendingComment}
          value={commentText}
          voiceNote={commentVoice}
        />
      </Animated.View>

      <AskActionSheet
        ask={sheetTarget}
        busyAction={busyAction}
        onChangeStatus={(action) => void handleChangeStatus(action)}
        onClose={() => {
          if (!busyAction) setActionsOpen(false);
        }}
        onDelete={() => void handleDeleteAsk()}
        onRevise={() => {
          setActionsOpen(false);
          revise();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  background: { flex: 1 },
  topBar: {
    minHeight: 52,
    paddingHorizontal: layout.gutter,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topTitle: {
    fontFamily: fonts.semibold,
    fontSize: 17.5,
    lineHeight: 22,
    letterSpacing: -0.25,
  },
  topRightSpacer: {
    width: 38,
  },
  moreButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: layout.gutter,
    paddingTop: 10,
    paddingBottom: space['2xl'],
    gap: 14,
  },
  pausedBanner: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  pausedBannerCopy: {
    flex: 1,
    gap: 2,
  },
  pausedBannerTitle: {
    ...type.bodyStrong,
    fontSize: 15,
    lineHeight: 19,
  },
  pausedBannerBody: {
    ...type.caption,
    fontSize: 12.5,
    lineHeight: 17,
  },
  resumePill: {
    height: 34,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumePillLabel: {
    ...type.caption,
    fontFamily: fonts.semibold,
  },
  question: {
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.45,
  },
  mediaWrap: {
    marginTop: 2,
  },
  voiceWrap: {
    marginTop: 2,
  },
  contentCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
  },
  content: {
    ...type.body,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  optionBreakdown: {
    gap: 8,
  },
  optionBarRow: {
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  optionLabel: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    flex: 1,
  },
  optionValue: {
    fontFamily: fonts.medium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  engagementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  engagementActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  metricCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 14,
  },
  metricText: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  actionIconBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentsSection: {
    paddingTop: 2,
  },
  commentsHeading: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 20,
    marginBottom: 4,
  },
  emptyComments: {
    ...type.caption,
    fontSize: 13.5,
    lineHeight: 20,
    paddingVertical: 14,
  },
  backdrop: {
    zIndex: 1,
    elevation: 0,
  },
  composerDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: layout.gutter,
    paddingTop: 10,
    zIndex: 2,
    backgroundColor: 'transparent',
  },
  composerDockChrome: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  error: {
    ...type.caption,
    textAlign: 'center',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    paddingHorizontal: layout.gutter,
  },
  stateTitle: {
    ...type.title,
    fontSize: 22,
    textAlign: 'center',
  },
  body: {
    ...type.body,
    textAlign: 'center',
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
