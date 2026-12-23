import { BlurTargetView } from 'expo-blur';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { Button } from '@/components/core/button';
import { FocusBlurBackdrop } from '@/components/core/focus-blur-backdrop';
import { ForefeltHeader } from '@/components/core/forefelt-header';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { HumanSignalState } from '@/features/perception/components/human-signal-state';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import type {
  JudgeTest,
  LocalPerceptionVoiceNote,
  PerceptionResultOption,
  PerceptionVoiceNote,
} from '@/features/perception/model';
import { judgeQuestion } from '@/features/perception/presentation';
import {
  deleteLocalVoiceNote,
  fetchAskVoiceNote,
  isVoiceNoteFallbackText,
} from '@/features/perception/voice-note-service';
import { CommentRow } from '@/features/social/components/comment-row';
import {
  CommentComposerBar,
  CommentsSheet,
  type CommentComposerBarHandle,
} from '@/features/social/components/comments-sheet';
import { SocialPhotoPair } from '@/features/social/components/social-photo-pair';
import type {
  SocialAskDetail,
  SocialComment,
  SocialMediaItem,
} from '@/features/social/model';
import {
  addAskComment,
  castSocialTake,
  fetchAskComments,
  fetchAskSocialDetail,
  formatCompactCount,
  formatShortRelativeTime,
  toggleAskLike,
  toggleCommentLike,
  toggleFollowUser,
} from '@/features/social/social-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

type LoadState = 'loading' | 'ready' | 'empty' | 'profile' | 'error';
type LoadMode = 'initial' | 'background' | 'refresh' | 'advance';

export default function JudgeScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { status, providers, user } = useEntrySession();
  const [test, setTest] = useState<JudgeTest | null>(null);
  const [socialDetail, setSocialDetail] = useState<SocialAskDetail | null>(null);
  const [askVoiceNote, setAskVoiceNote] = useState<PerceptionVoiceNote | null>(null);
  const [comments, setComments] = useState<SocialComment[]>([]);
  const [votedOptionId, setVotedOptionId] = useState<string | null>(null);
  const [earnedCredit, setEarnedCredit] = useState(false);
  const [revealedResults, setRevealedResults] = useState<PerceptionResultOption[]>([]);
  const [attentionBalance, setAttentionBalance] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [submittingVote, setSubmittingVote] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentVoice, setCommentVoice] = useState<LocalPerceptionVoiceNote | null>(null);
  const [replyTo, setReplyTo] = useState<SocialComment | null>(null);
  const [sendingComment, setSendingComment] = useState(false);
  const [commentsSheetOpen, setCommentsSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSequence = useRef(0);
  const exposedAt = useRef(0);
  const hasResolvedQueue = useRef(false);
  const loadStateRef = useRef<LoadState>('loading');
  const votingLockRef = useRef(false);
  const likingPostRef = useRef(false);
  const likingCommentIdsRef = useRef(new Set<string>());
  const composerRef = useRef<CommentComposerBarHandle>(null);
  const focusBlurTargetRef = useRef<View>(null);
  const focusedRef = useRef(false);
  const focusedAtRef = useRef(0);
  const commentVoiceRef = useRef<LocalPerceptionVoiceNote | null>(null);
  const keyboard = useReanimatedKeyboardAnimation();
  const screenFocused = useSharedValue(true);
  const focusProgress = useSharedValue(0);

  const tabBarClearance = (layout.tabBarHeight ?? 80) + Math.max(insets.bottom, 6);
  const composerRestingBottom = tabBarClearance + 4;

  useEffect(() => {
    commentVoiceRef.current = commentVoice;
  }, [commentVoice]);

  useEffect(() => {
    loadStateRef.current = loadState;
  }, [loadState]);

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

  const resetDraft = useCallback(() => {
    composerRef.current?.cancelActiveRecording();
    void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    if (commentVoiceRef.current) {
      deleteLocalVoiceNote(commentVoiceRef.current.uri);
    }
    commentVoiceRef.current = null;
    setCommentText('');
    setCommentVoice(null);
    setReplyTo(null);
    dismissComposerFocus();
  }, [dismissComposerFocus]);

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

  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));
  const dockChromeStyle = useAnimatedStyle(() => ({ opacity: 1 - focusProgress.value }));

  const composerDockStyle = useAnimatedStyle(() => {
    if (!screenFocused.value && focusProgress.value === 0) {
      return { transform: [{ translateY: 0 }] };
    }
    const keyboardHeight = Math.max(0, -keyboard.height.value);
    const keyboardLift = Math.max(0, keyboardHeight + 12 - composerRestingBottom);
    const focusLift = 8 * focusProgress.value;
    return {
      transform: [{ translateY: -Math.max(keyboardLift, focusLift) }],
    };
  }, [composerRestingBottom]);

  const hydrateTestSocial = useCallback(async (targetTestId: string, seq: number) => {
    const [detail, voice, list] = await Promise.all([
      fetchAskSocialDetail(targetTestId),
      fetchAskVoiceNote(targetTestId),
      fetchAskComments(targetTestId, 20),
    ]);
    if (seq !== requestSequence.current) return;
    setSocialDetail(detail);
    setAskVoiceNote(voice);
    setComments(list);
    if (detail?.myOptionId) {
      setVotedOptionId(detail.myOptionId);
      setRevealedResults(detail.results);
    }
  }, []);

  const loadNext = useCallback(
    async (mode: LoadMode = 'initial') => {
      if (status !== 'authenticated') return;
      const seq = ++requestSequence.current;
      if (mode === 'refresh') setRefreshing(true);
      else if (mode === 'advance' || !hasResolvedQueue.current) setLoadState('loading');
      setError(null);
      try {
        const value = await forefeltApi.nextPerceptionTest();
        if (seq !== requestSequence.current) return;
        hasResolvedQueue.current = true;
        setTest(value.test);
        setAttentionBalance(value.attentionBalance);
        setVotedOptionId(null);
        setEarnedCredit(false);
        setRevealedResults([]);
        setSocialDetail(null);
        setAskVoiceNote(null);
        setComments([]);
        exposedAt.current = Date.now();
        setLoadState(value.test ? 'ready' : 'empty');
        if (value.test) {
          void hydrateTestSocial(value.test.id, seq);
        }
      } catch (caught) {
        if (seq !== requestSequence.current) return;
        if (caught instanceof ForefeltApiError && caught.code === 'adult_profile_required') {
          setLoadState('profile');
          setError(null);
          return;
        }
        if (!hasResolvedQueue.current || mode === 'advance') {
          setLoadState('error');
          setError('Couldn’t find the next decision. Try again.');
        } else {
          setError('Couldn’t refresh right now.');
        }
      } finally {
        if (seq === requestSequence.current) setRefreshing(false);
      }
    },
    [hydrateTestSocial, status],
  );

  useFocusEffect(
    useCallback(() => {
      screenFocused.set(true);
      analytics.track('judge_opened');
      if (status === 'authenticated') {
        // Don't clobber an ask the user is actively viewing, but re-check when
        // empty or errored so newly posted asks appear upon returning to Judge.
        if (!hasResolvedQueue.current) {
          void loadNext('initial');
        } else if (loadStateRef.current === 'empty' || loadStateRef.current === 'error') {
          void loadNext('background');
        }
      }
      return () => {
        screenFocused.set(false);
        composerRef.current?.cancelActiveRecording();
        dismissComposerFocus();
        void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
      };
    }, [dismissComposerFocus, loadNext, screenFocused, status]),
  );

  const castVote = useCallback(
    async (optionId: string) => {
      if (!test || votingLockRef.current || votedOptionId) return;
      votingLockRef.current = true;
      setSubmittingVote(true);
      setError(null);
      dismissComposerFocus();
      selectionHaptic();
      try {
        const exposureMs = Math.min(600_000, Math.max(0, Date.now() - exposedAt.current));
        const outcome = await castSocialTake({
          testId: test.id,
          optionId,
          exposureDurationMs: exposureMs,
        });
        setVotedOptionId(outcome.myOptionId ?? optionId);
        setEarnedCredit(Boolean(outcome.accepted && !outcome.duplicate));
        setRevealedResults(outcome.results);
        setAttentionBalance(outcome.attentionBalance);
        setSocialDetail((prev) =>
          prev
            ? {
                ...prev,
                takesCount: outcome.takesCount,
                myOptionId: outcome.myOptionId ?? optionId,
                resultsRevealed: true,
                results: outcome.results,
              }
            : prev,
        );
        confirmationHaptic();
        analytics.track('response_submitted', { test_type: test.testType });
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : '';
        if (message.toLowerCase().includes('adult profile required')) {
          router.push('/auth/profile');
        } else {
          setError(message || 'That take didn’t save. Try again.');
        }
      } finally {
        votingLockRef.current = false;
        setSubmittingVote(false);
      }
    },
    [dismissComposerFocus, test, votedOptionId],
  );

  const advanceNext = useCallback(() => {
    transitionHaptic();
    resetDraft();
    void loadNext('advance');
  }, [loadNext, resetDraft]);

  const handleTogglePostLike = useCallback(async () => {
    if (!test || likingPostRef.current) return;
    likingPostRef.current = true;
    const prevLiked = socialDetail?.likedByMe ?? false;
    const prevCount = socialDetail?.likesCount ?? 0;

    setSocialDetail((prev) =>
      prev
        ? {
            ...prev,
            likedByMe: !prevLiked,
            likesCount: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
          }
        : prev,
    );

    try {
      const updated = await toggleAskLike(test.id);
      setSocialDetail((prev) =>
        prev ? { ...prev, likedByMe: updated.liked, likesCount: updated.likesCount } : prev,
      );
    } catch {
      setSocialDetail((prev) =>
        prev ? { ...prev, likedByMe: prevLiked, likesCount: prevCount } : prev,
      );
    } finally {
      likingPostRef.current = false;
    }
  }, [socialDetail, test]);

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

  const currentUserId = user?.id ?? null;

  const handleSubmitComment = useCallback(async () => {
    if (!test || !currentUserId || sendingComment) return;
    const cleanText = commentText.trim();
    const attachedVoice = commentVoice;
    if (!cleanText && !attachedVoice) return;
    dismissComposerFocus();
    setSendingComment(true);
    setError(null);
    try {
      const result = await addAskComment({
        userId: currentUserId,
        testId: test.id,
        body: cleanText || null,
        parentCommentId: replyTo?.id ?? null,
        voiceNote: attachedVoice,
      });
      if (attachedVoice) deleteLocalVoiceNote(attachedVoice.uri);
      commentVoiceRef.current = null;
      setCommentText('');
      setCommentVoice(null);
      setReplyTo(null);
      setComments((prev) => [...prev, result.comment]);
      setSocialDetail((prev) =>
        prev ? { ...prev, commentsCount: result.commentsCount } : prev,
      );
      confirmationHaptic();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Comment couldn’t post.');
    } finally {
      setSendingComment(false);
    }
  }, [commentText, commentVoice, currentUserId, dismissComposerFocus, replyTo, sendingComment, test]);

  const handleSkip = useCallback(async () => {
    if (!test) return;
    setMenuOpen(false);
    resetDraft();
    try {
      await forefeltApi.skipPerceptionTest(test.id);
      await loadNext('advance');
    } catch {
      setError('Couldn’t skip this one.');
    }
  }, [loadNext, resetDraft, test]);

  const handleReport = useCallback(async () => {
    if (!test) return;
    setMenuOpen(false);
    resetDraft();
    try {
      await forefeltApi.reportPerceptionTest(test.id, 'other');
      await loadNext('advance');
    } catch {
      setError('Couldn’t submit report.');
    }
  }, [loadNext, resetDraft, test]);

  const handleToggleFollowAuthor = useCallback(async () => {
    const authorId = socialDetail?.author.userId;
    if (!authorId || socialDetail?.author.isAnonymous || socialDetail?.author.isMe) return;
    setMenuOpen(false);
    try {
      const res = await toggleFollowUser(authorId);
      setSocialDetail((prev) =>
        prev ? { ...prev, author: { ...prev.author, isFollowing: res.following } } : prev,
      );
      confirmationHaptic();
    } catch {
      Alert.alert('Couldn’t update follow', 'Try again in a moment.');
    }
  }, [socialDetail]);

  const handleReplyComment = useCallback((target: SocialComment) => {
    setReplyTo(target);
    composerRef.current?.focus();
  }, []);

  const handleToggleCommentLikePress = useCallback(
    (target: SocialComment) => {
      void handleToggleCommentLike(target);
    },
    [handleToggleCommentLike],
  );

  const visibleQuestion = test ? judgeQuestion(test) : '';
  const showComposer = loadState === 'ready' && Boolean(test);
  const author = socialDetail?.author ?? null;
  const canOpenAuthor = Boolean(author?.userId && !author.isAnonymous);
  const hideFallbackText = Boolean(
    askVoiceNote?.url
    && test
    && test.media.length === 0
    && !test.contentB
    && isVoiceNoteFallbackText(test.contentA),
  );
  const photoItems: SocialMediaItem[] = test
    ? test.media.map((m) => ({
        id: m.id,
        objectPath: '',
        option: m.option,
        width: m.width,
        height: m.height,
        url: m.url,
      }))
    : [];
  const previewComments = comments.slice(-3);
  const takesCount = socialDetail?.takesCount ?? 0;
  const commentsCount = socialDetail?.commentsCount ?? comments.length;
  const likesCount = socialDetail?.likesCount ?? 0;
  const likedByMe = socialDetail?.likedByMe ?? false;
  const scrollBottomPadding = showComposer
    ? composerRestingBottom + (commentVoice ? 128 : 82)
    : tabBarClearance + space.xl;

  if (status !== 'authenticated') {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <ForefeltHeader showAvatar={false} showInbox={false} title="Judge" />
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Your take matters.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Sign in to weigh in on real photos and voice notes and earn credits.
          </Text>
          {providers.apple || providers.google || providers.email ? (
            <AuthOptions includeGuest={false} />
          ) : null}
        </View>
      </Screen>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <BlurTargetView ref={focusBlurTargetRef} style={styles.background}>
        <View
          pointerEvents={composerFocused ? 'none' : 'auto'}
          style={styles.background}>
          <Screen edges={['top', 'left', 'right']}>
            <ForefeltHeader title="Judge" />

            <ScrollView
              alwaysBounceVertical
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: scrollBottomPadding },
              ]}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  onRefresh={() => void loadNext('refresh')}
                  refreshing={refreshing}
                  tintColor={colors.text}
                />
              }
              showsVerticalScrollIndicator={false}>
              {loadState === 'loading' ? (
                <View style={styles.center}>
                  <HumanSignalState variant="waiting" />
                  <Text style={[styles.stateTitle, { color: colors.text }]}>
                    Finding the next decision
                  </Text>
                </View>
              ) : loadState === 'profile' ? (
                <View style={styles.center}>
                  <Text style={[styles.stateTitle, { color: colors.text }]}>
                    One thing before your take.
                  </Text>
                  <Text style={[styles.body, { color: colors.textSecondary }]}>
                    Add your name, age, and gender once to start weighing in.
                  </Text>
                  <Button
                    label="Finish profile"
                    onPress={() => router.push('/auth/profile')}
                    showArrow={false}
                    variant="secondary"
                  />
                </View>
              ) : loadState === 'empty' ? (
                <View style={styles.center}>
                  <HumanSignalState variant="caughtUp" />
                  <Text style={[styles.stateTitle, { color: colors.text }]}>
                    You’re caught up.
                  </Text>
                  <Text style={[styles.body, { color: colors.textSecondary }]}>
                    No new asks waiting for your take right now. You have{' '}
                    {formatCompactCount(attentionBalance)} credits.
                  </Text>
                  <View style={styles.emptyActions}>
                    <Button
                      label="Browse Community"
                      onPress={() => {
                        transitionHaptic();
                        router.push('/(tabs)/community');
                      }}
                    />
                    <Button
                      label="Ask people"
                      onPress={() => {
                        transitionHaptic();
                        router.push('/(tabs)');
                      }}
                      showArrow={false}
                      variant="secondary"
                    />
                  </View>
                </View>
              ) : loadState === 'error' ? (
                <View style={styles.center}>
                  <Text style={[styles.stateTitle, { color: colors.text }]}>
                    Couldn’t load an ask.
                  </Text>
                  <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
                  <Button
                    label="Try again"
                    onPress={() => void loadNext('initial')}
                    showArrow={false}
                    variant="secondary"
                  />
                </View>
              ) : test ? (
                <View key={test.id} style={styles.stage}>
                  <View style={styles.authorRow}>
                    <Pressable
                      disabled={!canOpenAuthor}
                      onPress={() => {
                        if (!canOpenAuthor || !author?.userId) return;
                        selectionHaptic();
                        router.push({
                          pathname: '/profile/[userId]' as never,
                          params: { userId: author.userId },
                        });
                      }}
                      style={styles.authorIdentity}>
                      <ProfileAvatar
                        avatarUrl={author?.avatarUrl}
                        displayName={author?.displayName ?? 'Someone'}
                        size={36}
                      />
                      <View style={styles.authorMeta}>
                        <Text numberOfLines={1} style={[styles.authorName, { color: colors.text }]}>
                          {author?.displayName ?? 'Someone'}
                        </Text>
                        {socialDetail?.createdAt ? (
                          <>
                            <Text style={[styles.dot, { color: colors.textTertiary }]}>·</Text>
                            <Text style={[styles.time, { color: colors.textSecondary }]}>
                              {formatShortRelativeTime(socialDetail.createdAt)}
                            </Text>
                          </>
                        ) : null}
                      </View>
                    </Pressable>

                    <Pressable
                      accessibilityLabel="More options"
                      accessibilityRole="button"
                      hitSlop={10}
                      onPress={() => {
                        selectionHaptic();
                        setMenuOpen(true);
                      }}
                      style={({ pressed }) => [styles.moreBtn, pressed && styles.pressed]}>
                      <ForefeltIcon color={colors.textSecondary} name={icons.more} size={18} />
                    </Pressable>
                  </View>

                  <Text style={[styles.question, { color: colors.text }]}>{visibleQuestion}</Text>

                  {askVoiceNote?.url ? (
                    <VoiceNotePlayer
                      durationMs={askVoiceNote.durationMs}
                      id={`judge-ask-${askVoiceNote.id}`}
                      uri={askVoiceNote.url}
                      variant="card"
                      waveform={askVoiceNote.waveform}
                    />
                  ) : null}

                  {photoItems.length > 0 ? (
                    <SocialPhotoPair
                      disabled={submittingVote}
                      items={photoItems}
                      onSelectOption={(optionId) => void castVote(optionId)}
                      results={revealedResults}
                      resultsRevealed={Boolean(votedOptionId)}
                      selectedOptionId={votedOptionId}
                      variant="judge"
                    />
                  ) : !hideFallbackText ? (
                    <View
                      style={[
                        styles.textCard,
                        { backgroundColor: colors.elevated, borderColor: colors.border },
                      ]}>
                      <Text selectable style={[styles.textCardBody, { color: colors.text }]}>
                        {test.contentA}
                      </Text>
                      {test.contentB ? (
                        <>
                          <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
                          <Text selectable style={[styles.textCardBody, { color: colors.text }]}>
                            {test.contentB}
                          </Text>
                        </>
                      ) : null}
                    </View>
                  ) : null}

                  {photoItems.length < 2 ? (
                    <View style={styles.textOptions}>
                      {test.responseOptions.map((option) => {
                        const selected = votedOptionId?.toLowerCase() === option.id.toLowerCase();
                        const matched = revealedResults.find(
                          (r) => r.id.toLowerCase() === option.id.toLowerCase(),
                        );
                        return (
                          <Pressable
                            key={option.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            disabled={submittingVote || Boolean(votedOptionId)}
                            onPress={() => void castVote(option.id)}
                            style={({ pressed }) => [
                              styles.optionRow,
                              {
                                backgroundColor: selected ? colors.accentSoft : colors.elevated,
                                borderColor: selected ? colors.accent : colors.border,
                              },
                              pressed && !votedOptionId && styles.pressed,
                            ]}>
                            <Text style={[styles.optionLabel, { color: colors.text }]}>
                              {option.label}
                            </Text>
                            {matched ? (
                              <Text style={[styles.optionPct, { color: colors.text }]}>
                                {matched.percentage}%
                              </Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  <View style={[styles.engagementRow, { borderBottomColor: colors.hairline }]}>
                    <View style={styles.metricCluster}>
                      <ForefeltIcon color={colors.textSecondary} name={icons.people} size={17} />
                      <Text style={[styles.metricText, { color: colors.textSecondary }]}>
                        {formatCompactCount(takesCount)} {takesCount === 1 ? 'take' : 'takes'}
                      </Text>
                    </View>

                    <View style={styles.engagementRight}>
                      <Pressable
                        accessibilityLabel={`${commentsCount} comments`}
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => {
                          selectionHaptic();
                          setCommentsSheetOpen(true);
                        }}
                        style={({ pressed }) => [styles.metricCluster, pressed && styles.pressed]}>
                        <ForefeltIcon color={colors.textSecondary} name={icons.comment} size={17} />
                        <Text style={[styles.metricText, { color: colors.textSecondary }]}>
                          {formatCompactCount(commentsCount)}
                        </Text>
                      </Pressable>

                      <Pressable
                        accessibilityLabel={likedByMe ? 'Unlike ask' : 'Like ask'}
                        accessibilityRole="button"
                        accessibilityState={{ selected: likedByMe }}
                        hitSlop={8}
                        onPress={() => {
                          selectionHaptic();
                          void handleTogglePostLike();
                        }}
                        style={({ pressed }) => [styles.metricCluster, pressed && styles.pressed]}>
                        <ForefeltIcon
                          color={likedByMe ? colors.accent : colors.textSecondary}
                          name={likedByMe ? icons.heartFilled : icons.heart}
                          size={17}
                        />
                        <Text
                          style={[
                            styles.metricText,
                            { color: likedByMe ? colors.accent : colors.textSecondary },
                          ]}>
                          {formatCompactCount(likesCount)}
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {votedOptionId ? (
                    <Animated.View
                      entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
                      style={styles.nextBar}>
                      <Text style={[styles.earnedHint, { color: colors.textSecondary }]}>
                        {earnedCredit ? 'Take saved · +1 credit' : 'Take saved'}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={advanceNext}
                        style={({ pressed }) => [
                          styles.nextPill,
                          { backgroundColor: colors.inverse },
                          pressed && styles.pressed,
                        ]}>
                        <Text style={[styles.nextPillLabel, { color: colors.inverseText }]}>
                          Next ask
                        </Text>
                        <ForefeltIcon color={colors.inverseText} name={icons.arrowRight} size={14} />
                      </Pressable>
                    </Animated.View>
                  ) : null}

                  {error ? (
                    <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
                  ) : null}

                  <View style={styles.commentsBlock}>
                    {previewComments.map((comment) => (
                      <CommentRow
                        key={comment.id}
                        comment={comment}
                        isReply={Boolean(comment.parentCommentId)}
                        onReply={handleReplyComment}
                        onToggleLike={handleToggleCommentLikePress}
                      />
                    ))}

                    {comments.length > 3 ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          selectionHaptic();
                          setCommentsSheetOpen(true);
                        }}
                        style={styles.viewAllComments}>
                        <Text style={[styles.viewAllLabel, { color: colors.textSecondary }]}>
                          View all {commentsCount} comments
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ) : null}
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

      {showComposer ? (
        <Animated.View
          style={[
            styles.composerDock,
            { bottom: composerRestingBottom },
            composerDockStyle,
          ]}>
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
      ) : null}

      <CommentsSheet
        onClose={() => {
          setCommentsSheetOpen(false);
          if (test) {
            void fetchAskComments(test.id, 20).then(setComments).catch(() => undefined);
          }
        }}
        onCommentsCountChange={(_, nextCount) => {
          setSocialDetail((prev) => (prev ? { ...prev, commentsCount: nextCount } : prev));
        }}
        question={visibleQuestion}
        testId={commentsSheetOpen && test ? test.id : null}
      />

      {menuOpen && test ? (
        <Modal
          animationType="none"
          hardwareAccelerated
          navigationBarTranslucent
          onRequestClose={() => setMenuOpen(false)}
          statusBarTranslucent
          transparent
          visible>
          <View style={styles.menuModalRoot}>
            <Animated.View
              entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
              exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
              style={styles.menuBackdrop}>
              <Pressable onPress={() => setMenuOpen(false)} style={StyleSheet.absoluteFill} />
            </Animated.View>

            <Animated.View
              entering={
                reducedMotion
                  ? undefined
                  : SlideInDown.springify().damping(24).stiffness(280).mass(0.84)
              }
              exiting={reducedMotion ? undefined : SlideOutDown.duration(motion.duration.fast)}
              style={[
                styles.menuSheet,
                {
                  backgroundColor: colors.elevated,
                  borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
                  paddingBottom: Math.max(insets.bottom, 12) + 8,
                },
              ]}>
              <View style={styles.grabberWrap}>
                <View
                  style={[
                    styles.grabber,
                    { backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)' },
                  ]}
                />
              </View>

              {canOpenAuthor && author?.userId ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleToggleFollowAuthor()}
                  style={({ pressed }) => [
                    styles.menuRow,
                    { borderBottomColor: colors.hairline },
                    pressed && styles.pressed,
                  ]}>
                  <ForefeltIcon color={colors.text} name={icons.person} size={18} />
                  <Text style={[styles.menuRowText, { color: colors.text }]}>
                    {author.isFollowing
                      ? `Unfollow ${author.displayName}`
                      : `Follow ${author.displayName}`}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                onPress={() => void handleSkip()}
                style={({ pressed }) => [
                  styles.menuRow,
                  { borderBottomColor: colors.hairline },
                  pressed && styles.pressed,
                ]}>
                <ForefeltIcon color={colors.text} name={icons.arrowRight} size={18} />
                <Text style={[styles.menuRowText, { color: colors.text }]}>Skip this ask</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => void handleReport()}
                style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}>
                <ForefeltIcon color={colors.danger} name={icons.privacy} size={18} />
                <Text style={[styles.menuRowText, { color: colors.danger }]}>Report ask</Text>
              </Pressable>
            </Animated.View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  background: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: layout.gutter,
  },
  stage: {
    paddingTop: 6,
    gap: 12,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  authorIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  authorMeta: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  authorName: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: -0.15,
    flexShrink: 1,
  },
  dot: {
    fontSize: 13,
  },
  time: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 17,
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  question: {
    ...type.question,
  },
  textCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.sm,
  },
  textCardBody: {
    ...type.body,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  textOptions: {
    gap: 8,
  },
  optionRow: {
    minHeight: 48,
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
    fontSize: 15,
    lineHeight: 20,
    flex: 1,
  },
  optionPct: {
    fontFamily: fonts.bold,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  engagementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  engagementRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  metricCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metricText: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  nextBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  earnedHint: {
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  nextPill: {
    height: 36,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nextPillLabel: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
  },
  errorText: {
    ...type.caption,
    textAlign: 'center',
  },
  commentsBlock: {
    marginTop: -4,
  },
  viewAllComments: {
    paddingVertical: 12,
  },
  viewAllLabel: {
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  backdrop: {
    zIndex: 1,
    elevation: 0,
  },
  composerDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: layout.gutter,
    paddingTop: 8,
    paddingBottom: 6,
    zIndex: 2,
    backgroundColor: 'transparent',
  },
  composerDockChrome: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  center: {
    flex: 1,
    minHeight: 460,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
  },
  stateTitle: {
    ...type.title,
    fontSize: 24,
    lineHeight: 29,
    textAlign: 'center',
  },
  body: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 340,
  },
  emptyActions: {
    width: '100%',
    maxWidth: 320,
    gap: space.sm,
    marginTop: space.sm,
  },
  menuModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  menuBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  menuSheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: layout.gutter,
  },
  grabberWrap: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuRowText: {
    ...type.bodyStrong,
    fontSize: 15.5,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
