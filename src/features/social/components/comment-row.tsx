import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, opacity } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import type { SocialComment } from '@/features/social/model';
import {
  formatCompactRelativeTime,
  formatShortRelativeTime,
} from '@/features/social/social-service';
import { selectionHaptic } from '@/lib/haptics';

type Props = {
  comment: SocialComment;
  isReply?: boolean;
  variant?: 'default' | 'preview' | 'results';
  onToggleLike?: (comment: SocialComment) => void;
  onReply?: (comment: SocialComment) => void;
  onMore?: (comment: SocialComment) => void;
};

export const CommentRow = memo(function CommentRow({
  comment,
  isReply = false,
  variant = 'default',
  onToggleLike,
  onReply,
  onMore,
}: Props) {
  const { colors } = useForefeltTheme();
  const canOpenProfile = Boolean(comment.author.userId && !comment.author.isAnonymous);
  const isPreview = variant === 'preview';
  const isResults = variant === 'results';

  const openProfile = () => {
    if (!canOpenProfile || !comment.author.userId) return;
    selectionHaptic();
    if (comment.author.isMe) {
      router.push('/(tabs)/you');
    } else {
      router.push({
        pathname: '/profile/[userId]' as never,
        params: { userId: comment.author.userId },
      });
    }
  };

  return (
    <View
      style={[
        styles.row,
        isReply && styles.replyRow,
        isPreview && styles.previewRow,
        { borderBottomColor: isPreview ? 'transparent' : colors.hairline },
      ]}>
      <Pressable
        accessibilityLabel={`View ${comment.author.displayName}'s profile`}
        disabled={!canOpenProfile}
        onPress={openProfile}
        style={styles.avatarWrap}>
        <ProfileAvatar
          avatarUrl={comment.author.avatarUrl}
          displayName={comment.author.displayName}
          size={isReply ? 28 : isResults ? 38 : isPreview ? 34 : 34}
        />
      </Pressable>

      <View style={styles.content}>
        <View style={styles.metaLine}>
          <Pressable disabled={!canOpenProfile} onPress={openProfile}>
            <Text numberOfLines={1} style={[styles.authorName, { color: colors.text }]}>
              {comment.author.displayName}
            </Text>
          </Pressable>
          {!isPreview ? (
            <>
              <Text style={[styles.dot, { color: colors.textTertiary }]}>·</Text>
              <Text style={[styles.time, { color: colors.textSecondary }]}>
                {isResults
                  ? formatCompactRelativeTime(comment.createdAt)
                  : formatShortRelativeTime(comment.createdAt)}
              </Text>
            </>
          ) : null}
        </View>

        {comment.body ? (
          <Text
            selectable
            style={[
              styles.body,
              { color: isPreview ? colors.textSecondary : colors.text },
            ]}>
            {comment.body}
          </Text>
        ) : null}

        {comment.url ? (
          <View style={styles.voiceWrap}>
            <VoiceNotePlayer
              durationMs={comment.durationMs ?? 0}
              id={`social-comment-${comment.id}`}
              uri={comment.url}
              variant="compact"
              waveform={comment.waveform}
            />
          </View>
        ) : null}

        {!isPreview && !isResults && onReply ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => {
              selectionHaptic();
              onReply(comment);
            }}
            style={styles.replyAction}>
            <Text style={[styles.replyActionLabel, { color: colors.textTertiary }]}>Reply</Text>
          </Pressable>
        ) : null}
      </View>

      {isResults && onMore ? (
        <Pressable
          accessibilityLabel="Comment options"
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => {
            selectionHaptic();
            onMore(comment);
          }}
          style={({ pressed }) => [styles.likeCol, pressed && styles.pressed]}>
          <ForefeltIcon color={colors.textSecondary} name={icons.more} size={17} />
        </Pressable>
      ) : !isPreview && comment.canLike && onToggleLike ? (
        <Pressable
          accessibilityLabel={comment.likedByMe ? 'Unlike comment' : 'Like comment'}
          accessibilityRole="button"
          accessibilityState={{ selected: comment.likedByMe }}
          hitSlop={10}
          onPress={() => {
            selectionHaptic();
            onToggleLike(comment);
          }}
          style={({ pressed }) => [styles.likeCol, pressed && styles.pressed]}>
          <ForefeltIcon
            color={comment.likedByMe ? colors.accent : colors.textSecondary}
            name={comment.likedByMe ? icons.heartFilled : icons.heart}
            size={16}
          />
          {comment.likesCount > 0 ? (
            <Text
              style={[
                styles.likeCount,
                { color: comment.likedByMe ? colors.accent : colors.textSecondary },
              ]}>
              {comment.likesCount}
            </Text>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 11,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  replyRow: {
    paddingLeft: 36,
    paddingVertical: 9,
  },
  previewRow: {
    borderBottomWidth: 0,
    paddingVertical: 6,
  },
  avatarWrap: {
    paddingTop: 2,
  },
  content: {
    flex: 1,
    gap: 4,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  authorName: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: -0.15,
  },
  dot: {
    fontSize: 12,
    lineHeight: 16,
  },
  time: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 16,
  },
  body: {
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  voiceWrap: {
    marginTop: 2,
  },
  replyAction: {
    alignSelf: 'flex-start',
    paddingTop: 2,
  },
  replyActionLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
  },
  likeCol: {
    minWidth: 28,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 3,
    gap: 2,
  },
  likeCount: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.92 }],
  },
});
