import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Screen } from '@/components/core/screen';
import { fonts, layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import type { SocialAuthor } from '@/features/social/model';
import { fetchFollowList, toggleFollowUser } from '@/features/social/social-service';
import { confirmationHaptic, selectionHaptic } from '@/lib/haptics';

type FollowKind = 'followers' | 'following';

export default function FollowsListScreen() {
  const { colors } = useForefeltTheme();
  const params = useLocalSearchParams<{ targetUserId?: string; kind?: string }>();
  const rawTarget = Array.isArray(params.targetUserId)
    ? params.targetUserId[0]
    : params.targetUserId;
  const targetUserId = rawTarget || null;
  const initialKind: FollowKind = params.kind === 'following' ? 'following' : 'followers';
  const [kind, setKind] = useState<FollowKind>(initialKind);
  const [users, setUsers] = useState<SocialAuthor[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const togglingRef = useRef(new Set<string>());
  const requestSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    try {
      const list = await fetchFollowList(targetUserId, kind);
      if (seq !== requestSeqRef.current) return;
      setUsers(list);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setUsers([]);
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [kind, targetUserId]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const handleToggleFollow = useCallback(async (author: SocialAuthor) => {
    const id = author.userId;
    if (!id || author.isMe || togglingRef.current.has(id)) return;
    togglingRef.current.add(id);
    setTogglingIds(new Set(togglingRef.current));
    const prevFollowing = author.isFollowing;

    setUsers((prev) =>
      prev.map((u) => (u.userId === id ? { ...u, isFollowing: !prevFollowing } : u)),
    );

    try {
      const res = await toggleFollowUser(id);
      confirmationHaptic();
      setUsers((prev) =>
        prev.map((u) => (u.userId === id ? { ...u, isFollowing: res.following } : u)),
      );
    } catch (caught) {
      setUsers((prev) =>
        prev.map((u) => (u.userId === id ? { ...u, isFollowing: prevFollowing } : u)),
      );
      Alert.alert(
        'Couldn’t update follow',
        caught instanceof Error ? caught.message : 'Try again in a moment.',
      );
    } finally {
      togglingRef.current.delete(id);
      setTogglingIds(new Set(togglingRef.current));
    }
  }, []);

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topTitle, { color: colors.text }]}>
          {kind === 'followers' ? 'Followers' : 'Following'}
        </Text>
        <View style={styles.topSpacer} />
      </View>

      <View style={[styles.tabRow, { borderBottomColor: colors.hairline }]}>
        {(['followers', 'following'] as const).map((tabKey) => {
          const active = kind === tabKey;
          return (
            <Pressable
              key={tabKey}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (active) return;
                selectionHaptic();
                setUsers([]);
                setKind(tabKey);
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
                {tabKey === 'followers' ? 'Followers' : 'Following'}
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

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : (
        <FlatList
          contentContainerStyle={styles.listContent}
          data={users}
          keyExtractor={(item, idx) => item.userId ?? String(idx)}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {kind === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isToggling = Boolean(item.userId && togglingIds.has(item.userId));
            return (
              <View style={[styles.userRow, { borderBottomColor: colors.hairline }]}>
                <Pressable
                  onPress={() => {
                    if (!item.userId) return;
                    selectionHaptic();
                    if (item.isMe) {
                      router.push('/(tabs)/you');
                    } else {
                      router.push({
                        pathname: '/profile/[userId]' as never,
                        params: { userId: item.userId },
                      });
                    }
                  }}
                  style={styles.userIdentity}>
                  <ProfileAvatar
                    avatarUrl={item.avatarUrl}
                    displayName={item.displayName}
                    size={42}
                  />
                  <View style={styles.userCopy}>
                    <Text numberOfLines={1} style={[styles.userName, { color: colors.text }]}>
                      {item.displayName}
                    </Text>
                    {item.username ? (
                      <Text numberOfLines={1} style={[styles.userHandle, { color: colors.textSecondary }]}>
                        @{item.username}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>

                {!item.isMe && item.userId ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={isToggling}
                    onPress={() => {
                      selectionHaptic();
                      void handleToggleFollow(item);
                    }}
                    style={({ pressed }) => [
                      styles.followPill,
                      item.isFollowing
                        ? { backgroundColor: colors.elevated, borderColor: colors.border }
                        : { backgroundColor: colors.inverse, borderColor: colors.inverse },
                      pressed && styles.pressed,
                    ]}>
                    {isToggling ? (
                      <ActivityIndicator
                        color={item.isFollowing ? colors.text : colors.inverseText}
                        size="small"
                      />
                    ) : (
                      <Text
                        style={[
                          styles.followPillLabel,
                          { color: item.isFollowing ? colors.text : colors.inverseText },
                        ]}>
                        {item.isFollowing ? 'Following' : 'Follow'}
                      </Text>
                    )}
                  </Pressable>
                ) : null}
              </View>
            );
          }}
          showsVerticalScrollIndicator={false}
        />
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
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: layout.gutter,
    gap: 24,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    paddingVertical: 12,
  },
  tabLabel: {
    fontSize: 14.5,
  },
  tabIndicator: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },
  listContent: {
    flexGrow: 1,
    paddingHorizontal: layout.gutter,
  },
  center: {
    flex: 1,
    minHeight: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    ...type.body,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    gap: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  userIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  userCopy: {
    flex: 1,
    gap: 2,
  },
  userName: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 19,
  },
  userHandle: {
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  followPill: {
    height: 34,
    minWidth: 88,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followPillLabel: {
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
