import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/core/button';
import { ForefeltHeader } from '@/components/core/forefelt-header';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { AuthOptions } from '@/features/auth/components/auth-options';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import {
  AskActionSheet,
  type AskActionSheetTarget,
} from '@/features/perception/components/ask-action-sheet';
import type { MyAskItem, MyAskStatusAction } from '@/features/perception/model';
import {
  askLeadingDisplay,
  askStatusLabel,
  deleteMyAsk,
  setMyAskStatus,
} from '@/features/perception/my-asks-service';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { verbatimAskText } from '@/features/perception/presentation';
import {
  formatVoiceDuration,
  isVoiceNoteFallbackText,
} from '@/features/perception/voice-note-service';
import type { PublicProfileView } from '@/features/social/model';
import {
  fetchPublicProfileView,
  formatCompactCount,
  formatShortRelativeTime,
} from '@/features/social/social-service';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';

type ProfileTab = 'asks' | 'takes';

function displayAskHeadline(ask: MyAskItem): string {
  return (
    verbatimAskText({
      contentA: ask.contentA,
      question: ask.question,
      mediaCount: ask.media.length,
      hasVoiceNote: ask.hasVoiceNote,
      voiceOnlyLabel: 'Voice note',
    }) ?? 'Untitled ask'
  );
}

export default function YouScreen() {
  const { colors } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { status, providers, user } = useEntrySession();
  const { state: profileState } = useUserProfileState();
  const { begin } = usePerceptionDraft();
  const [activeTab, setActiveTab] = useState<ProfileTab>('asks');
  const [profileView, setProfileView] = useState<PublicProfileView | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedAsk, setSelectedAsk] = useState<MyAskItem | null>(null);
  const [busyAction, setBusyAction] = useState<MyAskStatusAction | 'delete' | null>(null);
  const hasLoadedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const lastUserIdRef = useRef<string | null>(null);

  const guest = status === 'guest';
  const hasAccountProvider = providers.apple || providers.google || providers.email;
  const cachedProfile = profileState.status === 'ready' ? profileState.profile : null;

  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (lastUserIdRef.current !== currentUserId) {
      lastUserIdRef.current = currentUserId;
      hasLoadedRef.current = false;
      requestSeqRef.current += 1;
      setProfileView(null);
      setLoading(status === 'authenticated');
    }
  }, [status, user?.id]);

  const loadProfile = useCallback(
    async (kind: 'initial' | 'refresh' | 'quiet' = 'initial') => {
      if (status !== 'authenticated') {
        setLoading(false);
        return;
      }
      const seq = ++requestSeqRef.current;
      if (kind === 'initial' && !hasLoadedRef.current) setLoading(true);
      if (kind === 'refresh') setRefreshing(true);
      try {
        const data = await fetchPublicProfileView(null);
        if (seq !== requestSeqRef.current) return;
        hasLoadedRef.current = true;
        setProfileView(data);
      } catch {
        // Keep cached display gracefully.
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [status],
  );

  useFocusEffect(
    useCallback(() => {
      void loadProfile(hasLoadedRef.current ? 'quiet' : 'initial');
    }, [loadProfile]),
  );

  const handleStatusChange = useCallback(
    async (action: MyAskStatusAction) => {
      if (!selectedAsk || busyAction) return;
      setBusyAction(action);
      try {
        const updated = await setMyAskStatus(selectedAsk.id, action);
        setProfileView((prev) =>
          prev
            ? {
                ...prev,
                asks: prev.asks.map((a) =>
                  a.id === selectedAsk.id
                    ? { ...a, status: updated.status, completedAt: updated.completedAt }
                    : a,
                ),
              }
            : prev,
        );
        confirmationHaptic();
        setSelectedAsk(null);
      } catch {
        setSelectedAsk(null);
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, selectedAsk],
  );

  const handleDelete = useCallback(async () => {
    if (!selectedAsk || busyAction) return;
    setBusyAction('delete');
    try {
      const removed = await deleteMyAsk(selectedAsk.id);
      setProfileView((prev) =>
        prev
          ? {
              ...prev,
              asksCount: Math.max(0, prev.asksCount - 1),
              attentionBalance: removed.attentionBalance,
              asks: prev.asks.filter((a) => a.id !== selectedAsk.id),
            }
          : prev,
      );
      confirmationHaptic();
      setSelectedAsk(null);
    } catch {
      setSelectedAsk(null);
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, selectedAsk]);

  const handleRevise = useCallback(() => {
    if (!selectedAsk) return;
    const target = selectedAsk;
    setSelectedAsk(null);
    begin({
      contentA: isVoiceNoteFallbackText(target.contentA) ? target.question : target.contentA,
      contentB: target.contentB,
      contextOverride: target.displayContext,
      parentTestId: target.id,
      media: [],
      voiceNote: null,
    });
    router.push('/perception/revise');
  }, [begin, selectedAsk]);

  const sheetTarget = useMemo<AskActionSheetTarget | null>(() => {
    if (!selectedAsk) return null;
    return {
      id: selectedAsk.id,
      question: displayAskHeadline(selectedAsk),
      displayContext: selectedAsk.displayContext,
      status: selectedAsk.status,
      moderationState: selectedAsk.moderationState,
      sampleSize: selectedAsk.sampleSize,
      targetResponseCount: selectedAsk.targetResponseCount,
      notesCount: selectedAsk.notesCount,
      hasVoiceNote: selectedAsk.hasVoiceNote,
      thumbnailUrl: selectedAsk.media[0]?.url,
    };
  }, [selectedAsk]);

  if (guest) {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <ForefeltHeader showAvatar={false} showInbox={false} showSettings title="You" />
        <ScrollView
          contentContainerStyle={[
            styles.guestScroll,
            { paddingBottom: (layout.tabBarHeight ?? 80) + insets.bottom + space.xl },
          ]}
          showsVerticalScrollIndicator={false}>
          <Text style={[styles.guestTitle, { color: colors.text }]}>Build your Forefelt.</Text>
          <Text style={[styles.guestBody, { color: colors.textSecondary }]}>
            Sign in to save your asks, earn credits, follow people you trust, and keep your profile across devices.
          </Text>
          {hasAccountProvider ? <AuthOptions includeGuest={false} /> : null}
        </ScrollView>
      </Screen>
    );
  }

  const displayName =
    profileView?.profile.displayName
    ?? cachedProfile?.displayName
    ?? 'Your profile';
  const username = profileView?.profile.username ?? cachedProfile?.username ?? null;
  const avatarUrl = profileView?.profile.avatarUrl ?? cachedProfile?.avatarUrl ?? null;
  const asks = profileView?.asks ?? [];
  const takes = profileView?.takes ?? [];

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ForefeltHeader showAvatar={false} showInbox showSettings title="You" />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: (layout.tabBarHeight ?? 80) + insets.bottom + space['2xl'] },
        ]}
        refreshControl={
          <RefreshControl
            onRefresh={() => void loadProfile('refresh')}
            refreshing={refreshing}
            tintColor={colors.text}
          />
        }
        showsVerticalScrollIndicator={false}>
        <View style={styles.identityBlock}>
          <ProfileAvatar avatarUrl={avatarUrl} displayName={displayName} size={76} />
          <View style={styles.identityCopy}>
            <Text numberOfLines={1} style={[styles.displayName, { color: colors.text }]}>
              {displayName}
            </Text>
            <Text numberOfLines={1} style={[styles.username, { color: colors.textSecondary }]}>
              {username ? `@${username}` : 'Choose a username'}
            </Text>
          </View>
          <View style={styles.identityActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                router.push('/settings/profile' as never);
              }}
              style={({ pressed }) => [
                styles.editPill,
                { backgroundColor: colors.elevated, borderColor: colors.border },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.editPillLabel, { color: colors.text }]}>Edit profile</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                router.push('/perception/history');
              }}
              style={({ pressed }) => [
                styles.editPill,
                { backgroundColor: colors.elevated, borderColor: colors.border },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.editPillLabel, { color: colors.textSecondary }]}>
                Manage asks
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={[styles.statsRow, { borderColor: colors.hairline }]}>
          <View style={styles.statCell}>
            <Text style={[styles.statValue, { color: colors.text }]}>
              {formatCompactCount(profileView?.asksCount ?? 0)}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Asks</Text>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              selectionHaptic();
              router.push({
                pathname: '/follows' as never,
                params: { targetUserId: user?.id ?? '', kind: 'followers' },
              });
            }}
            style={({ pressed }) => [styles.statCell, pressed && styles.pressed]}>
            <Text style={[styles.statValue, { color: colors.text }]}>
              {formatCompactCount(profileView?.followersCount ?? 0)}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Followers</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              selectionHaptic();
              router.push({
                pathname: '/follows' as never,
                params: { targetUserId: user?.id ?? '', kind: 'following' },
              });
            }}
            style={({ pressed }) => [styles.statCell, pressed && styles.pressed]}>
            <Text style={[styles.statValue, { color: colors.text }]}>
              {formatCompactCount(profileView?.followingCount ?? 0)}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Following</Text>
          </Pressable>

          <View style={styles.statCell}>
            <Text style={[styles.statValue, { color: colors.accent }]}>
              {formatCompactCount(profileView?.attentionBalance ?? 0)}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Credits</Text>
          </View>
        </View>

        <View style={[styles.tabRow, { borderBottomColor: colors.hairline }]}>
          {(['asks', 'takes'] as const).map((key) => {
            const active = activeTab === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (active) return;
                  selectionHaptic();
                  setActiveTab(key);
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
                  {key === 'asks' ? 'Your asks' : 'Your takes'}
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

        {loading && !profileView ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator color={colors.textSecondary} />
          </View>
        ) : activeTab === 'asks' ? (
          asks.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No asks yet</Text>
              <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                Ask people about an outfit, a text, or a moment you’re deciding on.
              </Text>
              <Button
                label="Ask people"
                onPress={() => {
                  transitionHaptic();
                  router.push('/(tabs)');
                }}
              />
            </View>
          ) : (
            <View style={styles.list}>
              {asks.map((ask) => {
                const leading = askLeadingDisplay(ask);
                const isLive = ask.status === 'collecting';
                return (
                  <Pressable
                    key={ask.id}
                    accessibilityRole="button"
                    onLongPress={() => {
                      selectionHaptic();
                      setSelectedAsk(ask);
                    }}
                    onPress={() => {
                      transitionHaptic();
                      router.push({ pathname: '/perception/results', params: { testId: ask.id } });
                    }}
                    style={({ pressed }) => [
                      styles.askRow,
                      { borderBottomColor: colors.hairline },
                      pressed && styles.pressed,
                    ]}>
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
                      <View style={styles.rowMetaTop}>
                        <Text
                          style={[
                            styles.statusLabel,
                            { color: isLive ? colors.accent : colors.textTertiary },
                          ]}>
                          {askStatusLabel(ask.status)}
                        </Text>
                        <Text style={[styles.metaDot, { color: colors.textTertiary }]}>·</Text>
                        <Text style={[styles.metaMuted, { color: colors.textTertiary }]}>
                          {formatShortRelativeTime(ask.createdAt)}
                        </Text>
                        {ask.hasVoiceNote && ask.voiceNoteDurationMs ? (
                          <>
                            <Text style={[styles.metaDot, { color: colors.textTertiary }]}>·</Text>
                            <Text style={[styles.metaMuted, { color: colors.textSecondary }]}>
                              {formatVoiceDuration(ask.voiceNoteDurationMs)}
                            </Text>
                          </>
                        ) : null}
                      </View>

                      <Text numberOfLines={2} style={[styles.rowHeadline, { color: colors.text }]}>
                        {displayAskHeadline(ask)}
                      </Text>

                      <Text numberOfLines={1} style={[styles.rowFooter, { color: colors.textSecondary }]}>
                        {leading
                          ? `${leading} · ${ask.sampleSize} ${ask.sampleSize === 1 ? 'take' : 'takes'}`
                          : `${ask.sampleSize} ${ask.sampleSize === 1 ? 'take' : 'takes'}`}
                        {ask.notesCount > 0 ? ` · ${ask.notesCount} comments` : ''}
                      </Text>
                    </View>

                    <Pressable
                      accessibilityLabel="Manage ask"
                      accessibilityRole="button"
                      hitSlop={10}
                      onPress={(e) => {
                        e.stopPropagation();
                        selectionHaptic();
                        setSelectedAsk(ask);
                      }}
                      style={styles.moreBtn}>
                      <ForefeltIcon color={colors.textTertiary} name={icons.more} size={17} />
                    </Pressable>
                  </Pressable>
                );
              })}
            </View>
          )
        ) : takes.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No takes yet</Text>
            <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
              Weigh in on other people’s asks in Community or Judge to earn credits.
            </Text>
            <Button
              label="Open Judge"
              onPress={() => {
                transitionHaptic();
                router.push('/(tabs)/judge');
              }}
              showArrow={false}
              variant="secondary"
            />
          </View>
        ) : (
          <View style={styles.list}>
            {takes.map((take) => (
              <View
                key={take.id}
                style={[styles.askRow, { borderBottomColor: colors.hairline }]}>
                {take.thumbnailUrl ? (
                  <Image
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    source={{ uri: take.thumbnailUrl }}
                    style={[styles.rowThumb, { backgroundColor: colors.elevated }]}
                  />
                ) : null}
                <View style={styles.rowCopy}>
                  <Text numberOfLines={2} style={[styles.rowHeadline, { color: colors.text }]}>
                    {take.question}
                  </Text>
                  <Text numberOfLines={1} style={[styles.rowFooter, { color: colors.textSecondary }]}>
                    Picked {take.optionLabel} · {formatShortRelativeTime(take.createdAt)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <AskActionSheet
        ask={sheetTarget}
        busyAction={busyAction}
        onChangeStatus={(action) => void handleStatusChange(action)}
        onClose={() => {
          if (!busyAction) setSelectedAsk(null);
        }}
        onDelete={() => void handleDelete()}
        onOpenResults={() => {
          if (!selectedAsk) return;
          const id = selectedAsk.id;
          setSelectedAsk(null);
          router.push({ pathname: '/perception/results', params: { testId: id } });
        }}
        onRevise={handleRevise}
        showOpenResults
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  guestScroll: {
    flexGrow: 1,
    paddingHorizontal: layout.gutter,
    justifyContent: 'center',
    gap: space.lg,
  },
  guestTitle: {
    ...type.display,
    fontSize: 34,
    lineHeight: 38,
  },
  guestBody: {
    ...type.body,
    maxWidth: 340,
  },
  identityBlock: {
    alignItems: 'center',
    paddingHorizontal: layout.gutter,
    paddingTop: space.md,
    paddingBottom: space.lg,
    gap: 10,
  },
  identityCopy: {
    alignItems: 'center',
    gap: 2,
  },
  displayName: {
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.45,
  },
  username: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 18,
  },
  identityActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  editPill: {
    height: 34,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editPillLabel: {
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 16,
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
    lineHeight: 21,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 15,
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: layout.gutter,
    marginTop: space.sm,
    gap: 24,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    paddingTop: 10,
    paddingBottom: 10,
  },
  tabLabel: {
    fontSize: 14.5,
    lineHeight: 18,
  },
  tabIndicator: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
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
    gap: 3,
  },
  rowMetaTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
  },
  metaDot: {
    fontSize: 11,
  },
  metaMuted: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 15,
  },
  rowHeadline: {
    fontFamily: fonts.semibold,
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  rowFooter: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 16,
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingHorizontal: layout.gutter,
    paddingVertical: 56,
    alignItems: 'center',
    gap: space.md,
  },
  emptyTitle: {
    ...type.bodyStrong,
    fontSize: 17,
  },
  emptyBody: {
    ...type.caption,
    textAlign: 'center',
    maxWidth: 300,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
