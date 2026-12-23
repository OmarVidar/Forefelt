import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { verbatimAskText } from '@/features/perception/presentation';
import { formatVoiceDuration } from '@/features/perception/voice-note-service';
import type { PublicProfileView } from '@/features/social/model';
import {
  fetchPublicProfileView,
  formatCompactCount,
  formatShortRelativeTime,
  toggleFollowUser,
} from '@/features/social/social-service';
import { confirmationHaptic, selectionHaptic } from '@/lib/haptics';

export default function PublicProfileScreen() {
  const { colors } = useForefeltTheme();
  const params = useLocalSearchParams<{ userId?: string | string[] }>();
  const userId = Array.isArray(params.userId) ? params.userId[0] : params.userId;
  const [data, setData] = useState<PublicProfileView | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingFollow, setTogglingFollow] = useState(false);
  const followLockRef = useRef(false);
  const dataRef = useRef<PublicProfileView | null>(null);
  const hasLoadedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const lastTargetIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    if (lastTargetIdRef.current !== userId) {
      lastTargetIdRef.current = userId;
      hasLoadedRef.current = false;
      requestSeqRef.current += 1;
      setData(null);
      setLoading(Boolean(userId));
    }
  }, [userId]);

  const load = useCallback(
    async (kind: 'initial' | 'refresh' | 'quiet' = 'initial') => {
      if (!userId) {
        setLoading(false);
        return;
      }
      const seq = ++requestSeqRef.current;
      if (kind === 'refresh') setRefreshing(true);
      else if (kind === 'initial' && !hasLoadedRef.current) setLoading(true);
      try {
        const res = await fetchPublicProfileView(userId);
        if (seq !== requestSeqRef.current) return;
        hasLoadedRef.current = true;
        setData(res);
      } catch {
        // Handled cleanly below.
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [userId],
  );

  useFocusEffect(
    useCallback(() => {
      void load(hasLoadedRef.current ? 'quiet' : 'initial');
    }, [load]),
  );

  const handleToggleFollow = useCallback(async () => {
    const current = dataRef.current;
    if (!userId || !current || current.isMe || followLockRef.current) return;
    followLockRef.current = true;
    setTogglingFollow(true);
    const prevFollowing = current.profile.isFollowing;
    const prevFollowers = current.followersCount;

    setData((prev) =>
      prev
        ? {
            ...prev,
            followersCount: Math.max(0, prevFollowers + (prevFollowing ? -1 : 1)),
            profile: { ...prev.profile, isFollowing: !prevFollowing },
          }
        : prev,
    );

    try {
      const updated = await toggleFollowUser(userId);
      confirmationHaptic();
      setData((prev) =>
        prev
          ? {
              ...prev,
              followersCount: updated.followersCount,
              profile: { ...prev.profile, isFollowing: updated.following },
            }
          : prev,
      );
    } catch (caught) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              followersCount: prevFollowers,
              profile: { ...prev.profile, isFollowing: prevFollowing },
            }
          : prev,
      );
      Alert.alert(
        'Couldn’t update follow',
        caught instanceof Error ? caught.message : 'Try again in a moment.',
      );
    } finally {
      followLockRef.current = false;
      setTogglingFollow(false);
    }
  }, [userId]);

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text numberOfLines={1} style={[styles.topTitle, { color: colors.text }]}>
          {data?.profile.username ? `@${data.profile.username}` : 'Profile'}
        </Text>
        <View style={styles.topSpacer} />
      </View>

      {loading && !data ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : !data ? (
        <View style={styles.center}>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Profile unavailable</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              onRefresh={() => void load('refresh')}
              refreshing={refreshing}
              tintColor={colors.text}
            />
          }
          showsVerticalScrollIndicator={false}>
          <View style={styles.identityBlock}>
            <ProfileAvatar
              avatarUrl={data.profile.avatarUrl}
              displayName={data.profile.displayName}
              size={78}
            />
            <Text style={[styles.displayName, { color: colors.text }]}>
              {data.profile.displayName}
            </Text>
            {data.profile.username ? (
              <Text style={[styles.username, { color: colors.textSecondary }]}>
                @{data.profile.username}
              </Text>
            ) : null}

            {!data.isMe ? (
              <Pressable
                accessibilityLabel={data.profile.isFollowing ? 'Unfollow' : 'Follow'}
                accessibilityRole="button"
                disabled={togglingFollow}
                onPress={() => {
                  selectionHaptic();
                  void handleToggleFollow();
                }}
                style={({ pressed }) => [
                  styles.followBtn,
                  data.profile.isFollowing
                    ? { backgroundColor: colors.elevated, borderColor: colors.border }
                    : { backgroundColor: colors.inverse, borderColor: colors.inverse },
                  pressed && styles.pressed,
                ]}>
                {togglingFollow ? (
                  <ActivityIndicator
                    color={data.profile.isFollowing ? colors.text : colors.inverseText}
                    size="small"
                  />
                ) : (
                  <Text
                    style={[
                      styles.followBtnText,
                      { color: data.profile.isFollowing ? colors.text : colors.inverseText },
                    ]}>
                    {data.profile.isFollowing ? 'Following' : 'Follow'}
                  </Text>
                )}
              </Pressable>
            ) : null}
          </View>

          <View style={[styles.statsRow, { borderColor: colors.hairline }]}>
            <View style={styles.statCell}>
              <Text style={[styles.statValue, { color: colors.text }]}>
                {formatCompactCount(data.asksCount)}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Asks</Text>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                router.push({
                  pathname: '/follows' as never,
                  params: { targetUserId: userId ?? '', kind: 'followers' },
                });
              }}
              style={({ pressed }) => [styles.statCell, pressed && styles.pressed]}>
              <Text style={[styles.statValue, { color: colors.text }]}>
                {formatCompactCount(data.followersCount)}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Followers</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                router.push({
                  pathname: '/follows' as never,
                  params: { targetUserId: userId ?? '', kind: 'following' },
                });
              }}
              style={({ pressed }) => [styles.statCell, pressed && styles.pressed]}>
              <Text style={[styles.statValue, { color: colors.text }]}>
                {formatCompactCount(data.followingCount)}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Following</Text>
            </Pressable>
          </View>

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionEyebrow, { color: colors.textTertiary }]}>PUBLIC ASKS</Text>
          </View>

          {data.asks.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                No public asks yet.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {data.asks.map((ask) => {
                const headline =
                  verbatimAskText({
                    contentA: ask.contentA,
                    question: ask.question,
                    mediaCount: ask.media.length,
                    hasVoiceNote: ask.hasVoiceNote,
                    voiceOnlyLabel: 'Voice note',
                  }) ?? 'Untitled ask';
                return (
                  <View
                    key={ask.id}
                    style={[styles.askRow, { borderBottomColor: colors.hairline }]}>
                    {ask.media[0]?.url ? (
                      <Image
                        cachePolicy="memory-disk"
                        contentFit="cover"
                        source={{ uri: ask.media[0].url }}
                        style={[styles.rowThumb, { backgroundColor: colors.elevated }]}
                      />
                    ) : ask.hasVoiceNote ? (
                      <View
                        style={[
                          styles.rowThumb,
                          styles.thumbIcon,
                          { backgroundColor: colors.elevated, borderColor: colors.border },
                        ]}>
                        <ForefeltIcon color={colors.text} name={icons.waveform} size={18} />
                      </View>
                    ) : null}

                    <View style={styles.rowCopy}>
                      <Text numberOfLines={2} style={[styles.rowHeadline, { color: colors.text }]}>
                        {headline}
                      </Text>
                      <Text style={[styles.rowFooter, { color: colors.textSecondary }]}>
                        {ask.sampleSize} {ask.sampleSize === 1 ? 'take' : 'takes'} ·{' '}
                        {formatShortRelativeTime(ask.createdAt)}
                        {ask.hasVoiceNote && ask.voiceNoteDurationMs
                          ? ` · ${formatVoiceDuration(ask.voiceNoteDurationMs)}`
                          : ''}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: layout.gutter,
    paddingTop: space.xs,
  },
  topTitle: {
    ...type.bodyStrong,
    fontSize: 16,
  },
  topSpacer: {
    width: layout.minimumTouchTarget,
  },
  scrollContent: {
    paddingBottom: space['4xl'],
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityBlock: {
    alignItems: 'center',
    paddingHorizontal: layout.gutter,
    paddingTop: space.lg,
    paddingBottom: space.lg,
    gap: 8,
  },
  displayName: {
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.45,
    marginTop: 4,
  },
  username: {
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  followBtn: {
    marginTop: 6,
    height: 38,
    minWidth: 120,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followBtnText: {
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  statsRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 14,
    marginHorizontal: layout.gutter,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontFamily: fonts.bold,
    fontSize: 17,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  sectionHeader: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.lg,
    paddingBottom: space.xs,
  },
  sectionEyebrow: {
    ...type.eyebrow,
  },
  list: {
    paddingHorizontal: layout.gutter,
  },
  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowThumb: {
    width: 52,
    height: 52,
    borderRadius: radius.sm,
  },
  thumbIcon: {
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: {
    flex: 1,
    gap: 4,
  },
  rowHeadline: {
    fontFamily: fonts.semibold,
    fontSize: 15.5,
    lineHeight: 20,
  },
  rowFooter: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
  },
  emptyBox: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  emptyTitle: {
    ...type.bodyStrong,
  },
  emptySub: {
    ...type.caption,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
