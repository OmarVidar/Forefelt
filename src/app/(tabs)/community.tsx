import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { Button } from '@/components/core/button';
import { ForefeltHeader } from '@/components/core/forefelt-header';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { useEntrySession } from '@/features/auth/entry-session-provider';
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
  fetchSocialFeed,
  fetchTopicSummaries,
  toggleAskLike,
  toggleFollowUser,
} from '@/features/social/social-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import { forefeltApi } from '@/services/forefelt-api';

type FeedMode = 'for_you' | 'following';
const PAGE_SIZE = 18;

export default function CommunityScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { status, providers } = useEntrySession();
  const [mode, setMode] = useState<FeedMode>('for_you');
  const [selectedTopic, setSelectedTopic] = useState<AskTopicSlug | null>(null);
  const [topics, setTopics] = useState<TopicSummary[]>([]);
  const [items, setItems] = useState<SocialFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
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
  const itemsRef = useRef<SocialFeedItem[]>([]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const loadFeed = useCallback(
    async (kind: 'initial' | 'refresh' = 'initial') => {
      if (status !== 'authenticated') return;
      const gen = ++requestGenRef.current;
      if (kind === 'initial') setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const [nextItems, nextTopics] = await Promise.all([
          fetchSocialFeed({ mode, topic: selectedTopic, limit: PAGE_SIZE }),
          fetchTopicSummaries(),
        ]);
        if (gen !== requestGenRef.current) return;
        setItems(nextItems);
        setTopics(nextTopics);
        setHasMore(nextItems.length >= PAGE_SIZE);
      } catch (caught) {
        if (gen !== requestGenRef.current) return;
        setError(caught instanceof Error ? caught.message : 'Couldn’t load the feed.');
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
      void loadFeed(itemsRef.current.length > 0 ? 'refresh' : 'initial');
      return () => {
        void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
      };
    }, [loadFeed, status]),
  );

  const handleVote = useCallback(async (post: SocialFeedItem, optionId: string) => {
    if (votingIdsRef.current.has(post.id) || post.myOptionId || post.author.isMe) return;
    votingIdsRef.current.add(post.id);
    setVotingIds(new Set(votingIdsRef.current));
    selectionHaptic();
    try {
      const outcome = await castSocialTake({ testId: post.id, optionId });
      confirmationHaptic();
      setItems((prev) =>
        prev.map((item) =>
          item.id === post.id
            ? {
                ...item,
                myOptionId: outcome.myOptionId ?? optionId,
                takesCount: outcome.takesCount,
                resultsRevealed: true,
                results: outcome.results,
              }
            : item,
        ),
      );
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
  }, []);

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
      setItems((prev) => prev.filter((item) => item.id !== post.id));
      confirmationHaptic();
    } catch {
      Alert.alert('Couldn’t submit report', 'Try again in a moment.');
    }
  }, []);

  const handleSelectMode = useCallback((nextMode: FeedMode) => {
    itemsRef.current = [];
    setItems([]);
    setHasMore(true);
    setLoading(true);
    setMode(nextMode);
  }, []);

  const handleSelectTopic = useCallback((nextTopic: AskTopicSlug | null) => {
    itemsRef.current = [];
    setItems([]);
    setHasMore(true);
    setLoading(true);
    setSelectedTopic(nextTopic);
  }, []);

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
        onToggleLike={handleToggleLikePress}
        onVote={handleVotePress}
        voting={votingIds.has(item.id)}
      />
    ),
    [handleToggleLikePress, handleVotePress, votingIds],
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

  return (
    <Screen edges={['top', 'left', 'right']}>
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

      <FlatList
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: (layout.tabBarHeight ?? 80) + insets.bottom + space.xl },
        ]}
        data={items}
        extraData={votingIds}
        initialNumToRender={6}
        keyExtractor={keyExtractor}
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
        question={activeCommentPost?.question}
        testId={activeCommentPost?.id ?? null}
      />

      {menuPost ? (
        <Modal
          animationType="none"
          hardwareAccelerated
          navigationBarTranslucent
          onRequestClose={() => setMenuPost(null)}
          statusBarTranslucent
          transparent
          visible>
          <View style={styles.menuModalRoot}>
            <Animated.View
              entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
              exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
              style={styles.menuBackdrop}>
              <Pressable onPress={() => setMenuPost(null)} style={StyleSheet.absoluteFill} />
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

              {menuPost.author.isMe ? (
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

              {!menuPost.author.isMe && !menuPost.author.isAnonymous && menuPost.author.userId ? (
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

              {!menuPost.author.isMe ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleReportFromMenu(menuPost)}
                  style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}>
                  <ForefeltIcon color={colors.danger} name={icons.privacy} size={18} />
                  <Text style={[styles.menuRowText, { color: colors.danger }]}>Report ask</Text>
                </Pressable>
              ) : null}
            </Animated.View>
          </View>
        </Modal>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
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
