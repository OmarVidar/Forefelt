import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import { verbatimAskText } from '@/features/perception/presentation';
import { isVoiceNoteFallbackText } from '@/features/perception/voice-note-service';
import { SocialPhotoPair } from '@/features/social/components/social-photo-pair';
import { TakersAvatarStack } from '@/features/social/components/takers-avatar-stack';
import type { SocialFeedItem } from '@/features/social/model';
import {
  formatCompactCount,
  formatShortRelativeTime,
} from '@/features/social/social-service';
import { selectionHaptic } from '@/lib/haptics';

type Props = {
  item: SocialFeedItem;
  voting?: boolean;
  onOpenPost: (item: SocialFeedItem) => void;
  onVote: (item: SocialFeedItem, optionId: string) => void;
  onToggleLike: (item: SocialFeedItem) => void;
  onOpenComments: (item: SocialFeedItem) => void;
  onOpenMenu: (item: SocialFeedItem) => void;
};

function feedQuestion(item: SocialFeedItem): string | null {
  return verbatimAskText({
    contentA: item.contentA,
    question: item.question,
    mediaCount: item.media.length,
    hasVoiceNote: Boolean(item.voiceNote?.url),
    voiceOnlyLabel: null,
  });
}

export const FeedPostCard = memo(function FeedPostCard({
  item,
  voting = false,
  onOpenPost,
  onVote,
  onToggleLike,
  onOpenComments,
  onOpenMenu,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const canOpenProfile = Boolean(item.author.userId && !item.author.isAnonymous);
  const question = feedQuestion(item);
  const hideFallbackText = Boolean(
    item.voiceNote?.url
    && item.media.length === 0
    && !item.contentB
    && isVoiceNoteFallbackText(item.contentA),
  );
  const canVoteOptions =
    item.media.length < 2
    && !item.myOptionId
    && !item.author.isMe
    && item.status === 'collecting'
    && !voting;

  const openProfile = () => {
    if (!canOpenProfile || !item.author.userId) return;
    selectionHaptic();
    if (item.author.isMe) {
      router.push('/(tabs)/you');
    } else {
      router.push({
        pathname: '/profile/[userId]' as never,
        params: { userId: item.author.userId },
      });
    }
  };

  return (
    <Pressable
      accessibilityHint="Opens this ask in Judge"
      onPress={() => {
        selectionHaptic();
        onOpenPost(item);
      }}
      style={[styles.post, { borderBottomColor: colors.hairline }]}>
      <View style={styles.authorRow}>
        <Pressable
          accessibilityLabel={`View ${item.author.displayName}'s profile`}
          disabled={!canOpenProfile}
          onPress={(event) => {
            event.stopPropagation();
            openProfile();
          }}
          style={styles.authorIdentity}>
          <ProfileAvatar
            avatarUrl={item.author.avatarUrl}
            displayName={item.author.displayName}
            size={34}
          />
          <View style={styles.authorMeta}>
            <Text numberOfLines={1} style={[styles.authorName, { color: colors.text }]}>
              {item.author.displayName}
            </Text>
            <Text style={[styles.dot, { color: colors.textTertiary }]}>·</Text>
            <Text style={[styles.time, { color: colors.textSecondary }]}>
              {formatShortRelativeTime(item.createdAt)}
            </Text>
          </View>
        </Pressable>

        <Pressable
          accessibilityLabel="More options"
          accessibilityRole="button"
          hitSlop={10}
          onPress={(event) => {
            event.stopPropagation();
            selectionHaptic();
            onOpenMenu(item);
          }}
          style={({ pressed }) => [styles.moreBtn, pressed && styles.pressed]}>
          <ForefeltIcon color={colors.textSecondary} name={icons.more} size={18} />
        </Pressable>
      </View>

      {question && !(item.media.length === 0 && item.contentB) ? (
        <Text style={[styles.question, { color: colors.text }]}>{question}</Text>
      ) : null}

      {item.media.length > 0 ? (
        <View style={styles.mediaWrap}>
          <SocialPhotoPair
            disabled={voting || item.author.isMe}
            items={item.media}
            onSelectOption={(optionId) => onVote(item, optionId)}
            results={item.results}
            resultsRevealed={item.resultsRevealed}
            selectedOptionId={item.myOptionId}
            variant="feed"
          />
        </View>
      ) : !hideFallbackText && item.contentB ? (
        <View
          style={[
            styles.textCard,
            {
              backgroundColor: colors.elevated,
              borderColor: isDark ? 'rgba(255,255,255,0.09)' : colors.border,
            },
          ]}>
          <Text style={[styles.textCardBody, { color: colors.text }]}>
            {item.contentA}
          </Text>
          <View style={[styles.textDivider, { backgroundColor: colors.hairline }]} />
          <Text style={[styles.textCardBody, { color: colors.text }]}>
            {item.contentB}
          </Text>
        </View>
      ) : null}

      {item.voiceNote?.url ? (
        <View style={styles.voiceWrap}>
          <VoiceNotePlayer
            durationMs={item.voiceNote.durationMs}
            id={`feed-vn-${item.voiceNote.id}`}
            uri={item.voiceNote.url}
            variant="card"
            waveform={item.voiceNote.waveform}
          />
        </View>
      ) : null}

      {item.media.length < 2 && item.responseOptions.length > 0 ? (
        <View style={styles.singlePhotoOptions}>
          {item.responseOptions.map((opt) => {
            const matchedResult = item.resultsRevealed
              ? item.results.find((r) => r.id.toLowerCase() === opt.id.toLowerCase())
              : undefined;
            const selected = item.myOptionId?.toLowerCase() === opt.id.toLowerCase();
            return (
              <Pressable
                key={opt.id}
                accessibilityRole="button"
                disabled={!canVoteOptions}
                onPress={(event) => {
                  event.stopPropagation();
                  onVote(item, opt.id);
                }}
                style={({ pressed }) => [
                  styles.textOptionPill,
                  {
                    backgroundColor: selected ? colors.accentSoft : colors.surface,
                    borderColor: selected ? colors.accent : colors.border,
                  },
                  pressed && canVoteOptions && styles.pressed,
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.textOptionLabel,
                    { color: selected ? colors.text : colors.textSecondary },
                  ]}>
                  {opt.label}
                </Text>
                {matchedResult ? (
                  <Text style={[styles.textOptionPct, { color: colors.text }]}>
                    {matchedResult.percentage}%
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.engagementRow}>
        <TakersAvatarStack
          avatarSize={22}
          takers={item.recentTakers}
          takesCount={item.takesCount}
        />

        <View style={styles.engagementRight}>
          <Pressable
            accessibilityLabel={`${item.commentsCount} comments`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={(event) => {
              event.stopPropagation();
              selectionHaptic();
              onOpenComments(item);
            }}
            style={({ pressed }) => [styles.metricCluster, pressed && styles.pressed]}>
            <ForefeltIcon color={colors.textSecondary} name={icons.comment} size={17} />
            <Text style={[styles.metricText, { color: colors.textSecondary }]}>
              {formatCompactCount(item.commentsCount)}
            </Text>
          </Pressable>

          <Pressable
            accessibilityLabel={item.likedByMe ? 'Unlike ask' : 'Like ask'}
            accessibilityRole="button"
            accessibilityState={{ selected: item.likedByMe }}
            hitSlop={8}
            onPress={(event) => {
              event.stopPropagation();
              selectionHaptic();
              onToggleLike(item);
            }}
            style={({ pressed }) => [styles.metricCluster, pressed && styles.pressed]}>
            <ForefeltIcon
              color={item.likedByMe ? colors.accent : colors.textSecondary}
              name={item.likedByMe ? icons.heartFilled : icons.heart}
              size={17}
            />
            <Text
              style={[
                styles.metricText,
                { color: item.likedByMe ? colors.accent : colors.textSecondary },
              ]}>
              {formatCompactCount(item.likesCount)}
            </Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  post: {
    paddingHorizontal: layout.gutter,
    paddingTop: 14,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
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
    fontSize: 14.5,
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
  mediaWrap: {
    marginTop: 2,
    gap: 10,
  },
  singlePhotoOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  textCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
    gap: space.sm,
  },
  textCardBody: {
    ...type.body,
  },
  textDivider: {
    height: StyleSheet.hairlineWidth,
  },
  textOptionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textOptionLabel: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 17,
  },
  textOptionPct: {
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  voiceWrap: {
    marginTop: 2,
  },
  engagementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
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
    paddingVertical: 2,
  },
  metricText: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
