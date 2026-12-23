import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { BottomSheetOverlay } from '@/components/core/bottom-sheet-overlay';
import { Button } from '@/components/core/button';
import { ForefeltHeader } from '@/components/core/forefelt-header';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, opacity, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import { verbatimAskText } from '@/features/perception/presentation';
import { CommentsSheet } from '@/features/social/components/comments-sheet';
import { FeedPostCard } from '@/features/social/components/feed-post-card';
import { TopicCardsRow } from '@/features/social/components/topic-cards-row';
import {
  ASK_TOPICS,
  type AskTopicSlug,
  type SocialFeedItem,
  type TopicSummary,
} from '@/features/social/model';
import {
  castSocialTake,
  evictAskMediaAssets,
  fetchSocialFeed,
  fetchTopicSummaries,
  getCachedSocialFeed,
  getCachedTopicSummaries,
  getMemoryCachedSocialFeed,
  getMemoryCachedTopicSummaries,
  purgeAskFromClientCache,
  setCachedSocialFeed,
  setPendingJudgeFeedItem,
  subscribeAskPurged,
  toggleAskLike,
  toggleFollowUser,
} from '@/features/social/social-service';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import { forefeltApi } from '@/services/forefelt-api';

type FeedMode = 'for_you' | 'following';
const PAGE_SIZE = 18;
const FEED_FOCUS_STALE_MS = 25_000;

export default function CommunityScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { status, providers, user } = useEntrySession();
  const { state: profileState } = useUserProfileState();
  const myProfile = profileState.status === 'ready' ? profileState.profile : null;
  const currentUserId = user?.id ?? null;
  const myDisplayName = myProfile?.displayName ?? 'You';
  const myAvatarUrl = myProfile?.avatarUrl ?? null;
  const [mode, setMode] = useState<FeedMode>('for_you');
  const [selectedTopic, setSelectedTopic] = useState<AskTopicSlug | null>(null);
  const [topics, setTopics] = useState<TopicSummary[]>(
    () => getMemoryCachedTopicSummaries() ?? [],
  );
  const [items, setItems] = useState<SocialFeedItem[]>(
    () => getMemoryCachedSocialFeed('for_you', null) ?? [],
  );
  const [loading, setLoading] = useState(
    () => !getMemoryCachedSocialFeed('for_you', null),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCommentPost, setActiveCommentPost] = useState<SocialFeedItem | null>(null);
  const [menuPost, setMenuPost] = useState<SocialFeedItem | null>(null);
  const [votingIds, setVotingIds] = useState<Set<string>>(() => new Set());
  const likingIdsRef = useRef(new Set<string>());
  const votingIdsRef = useRef(new Set<string>());
  const requestGenRef = useRef(0);
  const itemsRef = useRef<SocialFeedItem[]>(items);
  const lastFetchedAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Drop locally or server-deleted asks immediately across all feed views.
  useEffect(() => {
    return subscribeAskPurged((purgedId) => {
      setItems((prev) => {
        if (!prev.some((item) => item.id === purgedId)) return prev;
        const next = prev.filter((item) => item.id !== purgedId);
        itemsRef.current = next;
        return next;
      });
      setActiveCommentPost((current) => (current?.id === purgedId ? null : current));
      setMenuPost((current) => (current?.id === purgedId ? null : current));
    });
  }, []);

  // Hydrate cached feed + topics from disk on mount or mode/topic switch so
  // Community opens immediately with zero blank flash while fresh data syncs.
  useEffect(() => {
    if (status !== 'authenticated') return undefined;
    let active = true;
    const memFeed = getMemoryCachedSocialFeed(mode, selectedTopic);
    const memTopics = getMemoryCachedTopicSummaries();
    void Promise.all([
      memFeed ? Promise.resolve(memFeed) : getCachedSocialFeed(mode, selectedTopic),
      memTopics ? Promise.resolve(memTopics) : getCachedTopicSummaries(),
    ]).then(([diskFeed, diskTopics]) => {
      if (!active) return;
      if (diskTopics && diskTopics.length > 0) {
        setTopics((prev) => (prev.length > 0 ? prev : diskTopics));
      }
      if (diskFeed && diskFeed.length > 0 && itemsRef.current.length === 0) {
        itemsRef.current = diskFeed;
        setItems(diskFeed);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [mode, selectedTopic, status]);

  const loadFeed = useCallback(
    async (kind: 'initial' | 'refresh' | 'quiet' = 'initial') => {
      if (status !== 'authenticated') return;
      const gen = ++requestGenRef.current;
      const fetchKey = `${mode}:${selectedTopic ?? 'all'}`;
      if (kind === 'initial' && itemsRef.current.length === 0) setLoading(true);
      else if (kind === 'refresh') setRefreshing(true);
      setError(null);
      try {
        const [nextItems, nextTopics] = await Promise.all([
          fetchSocialFeed({ mode, topic: selectedTopic, limit: PAGE_SIZE }),
          fetchTopicSummaries(),
        ]);
        if (gen !== requestGenRef.current) return;
        // Evict cached media & voice notes for any previously cached asks inside
        // the refreshed top window that were deleted server-side.
        const previousItems = itemsRef.current;
        if (previousItems.length > 0) {
          const nextIds = new Set(nextItems.map((it) => it.id));
          const hasMoreWindow = nextItems.length >= PAGE_SIZE;
          const oldestReturnedTs = hasMoreWindow
            ? Math.min(...nextItems.map((it) => Date.parse(it.createdAt) || 0))
            : Number.NEGATIVE_INFINITY;
          const vanishedMediaPaths: string[] = [];
          const vanishedVoicePaths: string[] = [];
          const vanishedVoiceUrls: string[] = [];
          const vanishedIds = new Set<string>();
          for (const prev of previousItems) {
            if (nextIds.has(prev.id)) continue;
            const prevTs = Date.parse(prev.createdAt) || 0;
            if (!hasMoreWindow || prevTs >= oldestReturnedTs) {
              vanishedIds.add(prev.id);
              for (const m of prev.media) {
                if (m.objectPath) vanishedMediaPaths.push(m.objectPath);
              }
              if (prev.voiceNote?.objectPath) vanishedVoicePaths.push(prev.voiceNote.objectPath);
              if (prev.voiceNote?.url) vanishedVoiceUrls.push(prev.voiceNote.url);
            }
          }
          if (
            vanishedMediaPaths.length > 0
            || vanishedVoicePaths.length > 0
            || vanishedVoiceUrls.length > 0
          ) {
            evictAskMediaAssets({
              mediaPaths: vanishedMediaPaths,
              voicePaths: vanishedVoicePaths,
              voiceUrls: vanishedVoiceUrls,
              clearImages: vanishedMediaPaths.length > 0,
            });
          }
          if (vanishedIds.size > 0) {
            setActiveCommentPost((cur) => (cur && vanishedIds.has(cur.id) ? null : cur));
            setMenuPost((cur) => (cur && vanishedIds.has(cur.id) ? null : cur));
          }
        }
        lastFetchedAtRef.current[fetchKey] = Date.now();
        setItems(nextItems);
        setTopics(nextTopics);
        setHasMore(nextItems.length >= PAGE_SIZE);
      } catch (caught) {
        if (gen !== requestGenRef.current) return;
        if (itemsRef.current.length === 0) {
          setError(caught instanceof Error ? caught.message : 'Couldn’t load the feed.');
        }
      } finally {
        if (gen === requestGenRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [mode, selectedTopic, status],
  );

  const loadMore = useCallback(async () => {
    if (status !== 'authenticated' || loading || refreshing || loadingMore || !hasMore) return;
    const last = itemsRef.current[itemsRef.current.length - 1];
    if (!last) return;
    const gen = requestGenRef.current;
    setLoadingMore(true);
    try {
      const page = await fetchSocialFeed({
        mode,
        topic: selectedTopic,
        limit: PAGE_SIZE,
        cursorCreatedAt: last.createdAt,
        cursorId: last.id,
      });
      if (gen !== requestGenRef.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...page.filter((x) => !seen.has(x.id))];
      });
      setHasMore(page.length >= PAGE_SIZE);
    } catch {
      // Quietly preserve loaded items on pagination hiccup.
    } finally {
      if (gen === requestGenRef.current) setLoadingMore(false);
    }
  }, [hasMore, loading, loadingMore, mode, refreshing, selectedTopic, status]);

  useFocusEffect(
    useCallback(() => {
      if (status !== 'authenticated') return undefined;
      const fetchKey = `${mode}:${selectedTopic ?? 'all'}`;
      const lastFetched = lastFetchedAtRef.current[fetchKey] ?? 0;
      const isStale = Date.now() - lastFetched >= FEED_FOCUS_STALE_MS;
      if (itemsRef.current.length === 0) {
        void loadFeed('initial');
      } else if (isStale) {
        void loadFeed('quiet');
      }
      return () => {
        void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
      };
    }, [loadFeed, mode, selectedTopic, status]),
  );

  const handleVote = useCallback(async (post: SocialFeedItem, optionId: string) => {
    if (votingIdsRef.current.has(post.id) || post.myOptionId || post.author.isMe) return;
    votingIdsRef.current.add(post.id);
    setVotingIds(new Set(votingIdsRef.current));
    selectionHaptic();
    try {
      const outcome = await castSocialTake({ testId: post.id, optionId });
      confirmationHaptic();
      setItems((prev) => {
        const next = prev.map((item) => {
          if (item.id !== post.id) return item;
          const nextTakers =
            currentUserId && !item.recentTakers.some((t) => t.userId === currentUserId)
              ? [
                  {
                    userId: currentUserId,
                    displayName: myDisplayName,
                    avatarUrl: myAvatarUrl,
                  },
                  ...item.recentTakers,
                ].slice(0, 3)
              : item.recentTakers;
          return {
            ...item,
            myOptionId: outcome.myOptionId ?? optionId,
            takesCount: outcome.takesCount,
            recentTakers: nextTakers,
            resultsRevealed: true,
            results: outcome.results,
          };
        });
        setCachedSocialFeed(mode, selectedTopic, next);
        return next;
      });
      if (outcome.accepted) {
        setTopics((prev) =>
          prev.map((t) =>
            t.slug === post.topic ? { ...t, takesCount: t.takesCount + 1 } : t,
          ),
        );
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '';
      if (message.toLowerCase().includes('adult profile required')) {
        router.push('/auth/profile');
      } else {
        Alert.alert('Couldn’t save your take', message || 'Try again in a moment.');
      }
    } finally {
      votingIdsRef.current.delete(post.id);
      setVotingIds(new Set(votingIdsRef.current));
    }
  }, [currentUserId, mode, myAvatarUrl, myDisplayName, selectedTopic]);

  const handleToggleLike = useCallback(async (post: SocialFeedItem) => {
    if (likingIdsRef.current.has(post.id)) return;
    likingIdsRef.current.add(post.id);
    const prevLiked = post.likedByMe;
    const prevCount = post.likesCount;

    setItems((prev) =>
      prev.map((item) =>
        item.id === post.id
          ? {
              ...item,
              likedByMe: !prevLiked,
              likesCount: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
            }
          : item,
      ),
    );

    try {
      const updated = await toggleAskLike(post.id);
      setItems((prev) =>
        prev.map((item) =>
          item.id === post.id
            ? { ...item, likedByMe: updated.liked, likesCount: updated.likesCount }
            : item,
        ),
      );
    } catch {
      setItems((prev) =>
        prev.map((item) =>
          item.id === post.id
            ? { ...item, likedByMe: prevLiked, likesCount: prevCount }
            : item,
        ),
      );
    } finally {
      likingIdsRef.current.delete(post.id);
    }
  }, []);

  const handleFollowFromMenu = useCallback(async (post: SocialFeedItem) => {
    const targetId = post.author.userId;
    if (!targetId || post.author.isMe || post.author.isAnonymous) return;
    setMenuPost(null);
    try {
      const result = await toggleFollowUser(targetId);
      confirmationHaptic();
      setItems((prev) => {
        const updated = prev.map((item) =>
          item.author.userId === targetId
            ? { ...item, author: { ...item.author, isFollowing: result.following } }
            : item,
        );
        return mode === 'following' && !result.following
          ? updated.filter((item) => item.author.userId !== targetId)
          : updated;
      });
    } catch {
      Alert.alert('Couldn’t update follow', 'Try again in a moment.');
    }
  }, [mode]);

  const handleReportFromMenu = useCallback(async (post: SocialFeedItem) => {
    setMenuPost(null);
    try {
      await forefeltApi.reportPerceptionTest(post.id, 'other');
      void purgeAskFromClientCache(post.id, {
        mediaPaths: post.media.map((m) => m.objectPath),
        voicePaths: post.voiceNote ? [post.voiceNote.objectPath] : [],
        voiceUrls: post.voiceNote ? [post.voiceNote.url] : [],
      });
      setItems((prev) => prev.filter((item) => item.id !== post.id));
      confirmationHaptic();
    } catch {
      Alert.alert('Couldn’t submit report', 'Try again in a moment.');
    }
  }, []);

  const handleSelectMode = useCallback((nextMode: FeedMode) => {
    const cached = getMemoryCachedSocialFeed(nextMode, selectedTopic) ?? [];
    itemsRef.current = cached;
    setItems(cached);
    setHasMore(true);
    setLoading(cached.length === 0);
    setMode(nextMode);
  }, [selectedTopic]);

  const handleSelectTopic = useCallback((nextTopic: AskTopicSlug | null) => {
    const cached = getMemoryCachedSocialFeed(mode, nextTopic) ?? [];
    itemsRef.current = cached;
    setItems(cached);
    setHasMore(true);
    setLoading(cached.length === 0);
    setSelectedTopic(nextTopic);
  }, [mode]);

  const handleVotePress = useCallback(
    (post: SocialFeedItem, optionId: string) => {
      void handleVote(post, optionId);
    },
    [handleVote],
  );

  const handleToggleLikePress = useCallback(
    (post: SocialFeedItem) => {
      void handleToggleLike(post);
    },
    [handleToggleLike],
  );

  const handleOpenPost = useCallback((post: SocialFeedItem) => {
    void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    setPendingJudgeFeedItem(post);
    router.push({
      pathname: '/(tabs)/judge',
      params: { testId: post.id, openTs: String(Date.now()) },
    });
  }, []);

  const handleCloseComments = useCallback(() => {
    setActiveCommentPost(null);
  }, []);

  const handleCommentsCountChange = useCallback((testId: string, nextCount: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === testId ? { ...item, commentsCount: nextCount } : item,
      ),
    );
  }, []);

  const keyExtractor = useCallback((item: SocialFeedItem) => item.id, []);

  const renderFeedItem = useCallback(
    ({ item }: { item: SocialFeedItem }) => (
      <FeedPostCard
        item={item}
        onOpenComments={setActiveCommentPost}
        onOpenMenu={setMenuPost}
        onOpenPost={handleOpenPost}
        onToggleLike={handleToggleLikePress}
        onVote={handleVotePress}
        voting={votingIds.has(item.id)}
      />
    ),
    [handleOpenPost, handleToggleLikePress, handleVotePress, votingIds],
  );

  const selectedTopicTitle = useMemo(() => {
    if (!selectedTopic) return null;
    return ASK_TOPICS.find((t) => t.slug === selectedTopic)?.title ?? null;
  }, [selectedTopic]);

  const listHeader = useMemo(
    () => (
      <View>
        <TopicCardsRow
          onSelectTopic={handleSelectTopic}
          selectedTopic={selectedTopic}
          topics={topics}
        />
        {selectedTopicTitle ? (
          <View style={[styles.topicFilterBar, { borderBottomColor: colors.hairline }]}>
            <Text style={[styles.topicFilterText, { color: colors.textSecondary }]}>
              Topic · <Text style={{ color: colors.text }}>{selectedTopicTitle}</Text>
            </Text>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                selectionHaptic();
                handleSelectTopic(null);
              }}>
              <Text style={[styles.topicClearText, { color: colors.accent }]}>Show all</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.sectionHairline, { backgroundColor: colors.hairline }]} />
        )}
      </View>
    ),
    [colors.accent, colors.hairline, colors.text, colors.textSecondary, handleSelectTopic, selectedTopic, selectedTopicTitle, topics],
  );

  if (status !== 'authenticated') {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <ForefeltHeader showAvatar={false} showInbox={false} wordmark />
        <View style={styles.authGate}>
          <Text style={[styles.authTitle, { color: colors.text }]}>Real takes from real people.</Text>
          <Text style={[styles.authBody, { color: colors.textSecondary }]}>
            Sign in to explore asks, weigh in on photos and voice notes, and follow people you trust.
          </Text>
          {providers.apple || providers.google || providers.email ? (
            <AuthOptions includeGuest={false} />
          ) : null}
        </View>
      </Screen>
    );
  }

  const headerSurface = isDark ? '#121211' : '#EFECE5';

  return (
    <Screen edges={['left', 'right']}>
      <View style={[styles.headerSurface, { backgroundColor: headerSurface, paddingTop: insets.top }]}>
        <ForefeltHeader wordmark />

        <View style={[styles.tabRow, { borderBottomColor: colors.hairline }]}>
          {(['for_you', 'following'] as const).map((tabKey) => {
            const active = mode === tabKey;
            const label = tabKey === 'for_you' ? 'For you' : 'Following';
            return (
              <Pressable
                key={tabKey}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  selectionHaptic();
                  if (active) {
                    void loadFeed('refresh');
                    return;
                  }
                  handleSelectMode(tabKey);
                }}
                style={styles.tabBtn}>
                <Text
                  style={[
                    styles.tabLabel,
                    {
                      color: active ? colors.text : colors.textTertiary,
                      fontFamily: active ? fonts.semibold : fonts.medium,
                    },
                  ]}>
                  {label}
                </Text>
                <View
                  style={[
                    styles.tabIndicator,
                    { backgroundColor: active ? colors.accent : 'transparent' },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

      <FlatList
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: (layout.tabBarHeight ?? 80) + insets.bottom + space.xl },
        ]}
        data={items}
        extraData={votingIds}
        initialNumToRender={6}
        keyExtractor={keyExtractor}
        keyboardShouldPersistTaps="handled"
        maxToRenderPerBatch={6}
        removeClippedSubviews={Platform.OS === 'android'}
        updateCellsBatchingPeriod={40}
        windowSize={7}
        ListEmptyComponent={
          loading ? (
            <View style={styles.stateBox}>
              <ActivityIndicator color={colors.textSecondary} />
            </View>
          ) : error ? (
            <View style={styles.stateBox}>
              <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t load the feed.</Text>
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>{error}</Text>
              <Button
                label="Try again"
                onPress={() => void loadFeed('initial')}
                showArrow={false}
                variant="secondary"
              />
            </View>
          ) : mode === 'following' ? (
            <View style={styles.stateBox}>
              <Text style={[styles.stateTitle, { color: colors.text }]}>Nothing from people you follow yet.</Text>
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                Follow people whose taste you trust in For you and their asks will show up here.
              </Text>
              <Button
                label="Explore For you"
                onPress={() => {
                  transitionHaptic();
                  handleSelectMode('for_you');
                }}
                showArrow={false}
                variant="secondary"
              />
            </View>
          ) : (
            <View style={styles.stateBox}>
              <Text style={[styles.stateTitle, { color: colors.text }]}>
                {selectedTopicTitle ? `No asks in ${selectedTopicTitle} yet.` : 'Be the first to ask.'}
              </Text>
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                Share a photo, a voice note, or a question and get honest human takes.
              </Text>
              <Button
                label="Ask people"
                onPress={() => {
                  transitionHaptic();
                  router.push('/(tabs)');
                }}
              />
            </View>
          )
        }
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator color={colors.textTertiary} size="small" />
            </View>
          ) : null
        }
        ListHeaderComponent={listHeader}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.45}
        refreshControl={
          <RefreshControl
            onRefresh={() => void loadFeed('refresh')}
            refreshing={refreshing}
            tintColor={colors.text}
          />
        }
        renderItem={renderFeedItem}
        showsVerticalScrollIndicator={false}
      />

      <CommentsSheet
        onClose={handleCloseComments}
        onCommentsCountChange={handleCommentsCountChange}
        question={
          activeCommentPost
            ? verbatimAskText({
                contentA: activeCommentPost.contentA,
                question: activeCommentPost.question,
                mediaCount: activeCommentPost.media.length,
                hasVoiceNote: Boolean(activeCommentPost.voiceNote?.url),
                voiceOnlyLabel: 'Voice note',
              }) ?? undefined
            : undefined
        }
        testId={activeCommentPost?.id ?? null}
      />

      <BottomSheetOverlay
        backdropOpacity={0.52}
        backgroundColor={colors.elevated}
        onClose={() => setMenuPost(null)}
        portalName="community-post-menu"
        sheetStyle={styles.menuSheet}
        visible={Boolean(menuPost)}>
        {menuPost?.author.isMe ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              const id = menuPost.id;
              setMenuPost(null);
              router.push({ pathname: '/perception/results', params: { testId: id } });
            }}
            style={({ pressed }) => [
              styles.menuRow,
              { borderBottomColor: colors.hairline },
              pressed && styles.pressed,
            ]}>
            <ForefeltIcon color={colors.text} name={icons.history} size={18} />
            <Text style={[styles.menuRowText, { color: colors.text }]}>View full results & controls</Text>
          </Pressable>
        ) : null}

        {menuPost && !menuPost.author.isMe && !menuPost.author.isAnonymous && menuPost.author.userId ? (
          <>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleFollowFromMenu(menuPost)}
              style={({ pressed }) => [
                styles.menuRow,
                { borderBottomColor: colors.hairline },
                pressed && styles.pressed,
              ]}>
              <ForefeltIcon color={colors.text} name={icons.person} size={18} />
              <Text style={[styles.menuRowText, { color: colors.text }]}>
                {menuPost.author.isFollowing
                  ? `Unfollow ${menuPost.author.displayName}`
                  : `Follow ${menuPost.author.displayName}`}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const targetId = menuPost.author.userId;
                setMenuPost(null);
                if (targetId) {
                  router.push({
                    pathname: '/profile/[userId]' as never,
                    params: { userId: targetId },
                  });
                }
              }}
              style={({ pressed }) => [
                styles.menuRow,
                { borderBottomColor: colors.hairline },
                pressed && styles.pressed,
              ]}>
              <ForefeltIcon color={colors.text} name={icons.chevronRight} size={16} />
              <Text style={[styles.menuRowText, { color: colors.text }]}>View profile</Text>
            </Pressable>
          </>
        ) : null}

        {menuPost && !menuPost.author.isMe ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleReportFromMenu(menuPost)}
            style={({ pressed }) => [styles.menuRow, styles.menuRowLast, pressed && styles.pressed]}>
            <ForefeltIcon color={colors.danger} name={icons.privacy} size={18} />
            <Text style={[styles.menuRowText, { color: colors.danger }]}>Report ask</Text>
          </Pressable>
        ) : null}
      </BottomSheetOverlay>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerSurface: {
    width: '100%',
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: layout.gutter,
    gap: 24,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    paddingTop: 6,
    paddingBottom: 10,
    alignItems: 'center',
  },
  tabLabel: {
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: -0.15,
  },
  tabIndicator: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },
  sectionHairline: {
    height: StyleSheet.hairlineWidth,
  },
  topicFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: layout.gutter,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topicFilterText: {
    ...type.caption,
  },
  topicClearText: {
    ...type.caption,
    fontFamily: fonts.semibold,
  },
  listContent: {
    flexGrow: 1,
  },
  footerLoader: {
    paddingVertical: space.lg,
    alignItems: 'center',
  },
  stateBox: {
    paddingHorizontal: layout.gutter,
    paddingVertical: 64,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
  },
  stateTitle: {
    ...type.title,
    fontSize: 22,
    lineHeight: 27,
    textAlign: 'center',
  },
  stateBody: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 320,
  },
  authGate: {
    flex: 1,
    paddingHorizontal: layout.gutter,
    justifyContent: 'center',
    alignItems: 'center',
    gap: space.lg,
    paddingBottom: layout.tabBarHeight,
  },
  authTitle: {
    ...type.title,
    textAlign: 'center',
  },
  authBody: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 340,
  },
  menuSheet: {
    paddingHorizontal: layout.gutter,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuRowLast: {
    borderBottomWidth: 0,
  },
  menuRowText: {
    ...type.bodyStrong,
    fontSize: 15.5,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
