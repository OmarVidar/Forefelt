import { Image } from 'expo-image';
import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { CommunityAvatar } from '@/features/community/components/community-avatar';
import { motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type {
  CommunityEmoji,
  CommunityMessage,
  CommunityProfile,
} from '@/features/community/model';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { stableImageCacheKey } from '@/lib/media-cache';

const shortTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
});

function shortTime(value: string) {
  return shortTimeFormatter.format(new Date(value));
}

const MessageText = memo(function MessageText({
  body,
  own,
}: {
  body: string;
  own: boolean;
}) {
  const { colors } = useForefeltTheme();
  const hasMention = body.includes('@');
  const fragments = useMemo(
    () => (hasMention ? body.split(/(@[\p{L}\p{N}_-]+(?:\s[\p{L}\p{N}_-]+)?)/gu) : null),
    [body, hasMention],
  );

  if (!fragments) {
    return (
      <Text style={[styles.body, { color: own ? colors.inverseText : colors.text }]}>
        {body}
      </Text>
    );
  }

  return (
    <Text style={[styles.body, { color: own ? colors.inverseText : colors.text }]}>
      {fragments.map((fragment, index) => (
        fragment.startsWith('@') ? (
          <Text
            key={`${fragment}-${index}`}
            style={[
              styles.mention,
              { color: own ? colors.inverseText : colors.text },
            ]}>
            {fragment}
          </Text>
        ) : fragment
      ))}
    </Text>
  );
});

export const CommunityMessageRow = memo(function CommunityMessageRow({
  message,
  own,
  online,
  grouped,
  animateEnter = false,
  onLongPress,
  onOpenImage,
  onRetry,
  onOpenProfile,
  onReaction,
}: {
  message: CommunityMessage;
  own: boolean;
  online: boolean;
  grouped: boolean;
  animateEnter?: boolean;
  onLongPress: (message: CommunityMessage) => void;
  onOpenImage: (message: CommunityMessage) => void;
  onRetry: (message: CommunityMessage) => void;
  onOpenProfile: (author: CommunityProfile) => void;
  onReaction: (message: CommunityMessage, emoji: CommunityEmoji) => void;
}) {
  const { colors, isDark } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const deleted = Boolean(message.deletedAt);
  const hasAttachment = Boolean(message.attachment?.url && !deleted);
  const attachmentCacheKey = hasAttachment
    ? stableImageCacheKey({
        id: message.attachment?.id,
        objectPath: message.attachment?.objectPath,
        uri: message.attachment?.url,
        prefix: 'chat-img',
      })
    : undefined;
  const formattedTime = useMemo(() => shortTime(message.createdAt), [message.createdAt]);

  return (
    <Animated.View
      entering={
        animateEnter && !reducedMotion
          ? FadeInDown.duration(motion.duration.fast).springify()
          : undefined
      }
      style={[styles.row, own && styles.rowOwn, grouped && styles.rowGrouped]}>
      {!own ? (
        <Pressable
          accessibilityLabel={`Open ${message.author.displayName} profile`}
          accessibilityRole="button"
          onPress={() => onOpenProfile(message.author)}
          style={styles.avatarSlot}>
          {!grouped ? (
            <CommunityAvatar
              avatarUrl={message.author.avatarUrl}
              displayName={message.author.displayName}
              online={online}
              size={36}
            />
          ) : null}
        </Pressable>
      ) : null}

      <View style={[styles.messageColumn, own && styles.messageColumnOwn]}>
        {!own && !grouped ? (
          <View style={styles.authorLine}>
            <Text style={[styles.author, { color: colors.text }]}>{message.author.displayName}</Text>
            {message.author.username ? (
              <Text style={[styles.username, { color: colors.textTertiary }]}>@{message.author.username}</Text>
            ) : null}
            {message.author.role !== 'member' ? (
              <Text style={[styles.role, { color: colors.textTertiary }]}>{message.author.role}</Text>
            ) : null}
            <Text style={[styles.time, { color: colors.textTertiary }]}>{formattedTime}</Text>
          </View>
        ) : null}

        <Pressable
          accessibilityHint="Long press for message actions"
          accessibilityLabel={deleted ? 'Message removed' : `${message.author.displayName}: ${message.body || 'Photo'}`}
          delayLongPress={260}
          onLongPress={() => onLongPress(message)}
          onPress={message.delivery === 'failed' ? () => onRetry(message) : undefined}
          style={({ pressed }) => [
            styles.bubble,
            own ? styles.bubbleOwn : styles.bubbleOther,
            {
              backgroundColor: own ? colors.inverse : colors.surface,
              borderColor: own
                ? colors.inverse
                : isDark ? 'rgba(255,255,255,0.10)' : 'rgba(5,5,5,0.08)',
              opacity: pressed ? opacity.pressed : message.delivery === 'sending' ? 0.72 : 1,
            },
            hasAttachment && styles.bubbleWithImage,
          ]}>
          {message.replyTo ? (
            <View
              style={[
                styles.replyPreview,
                { borderLeftColor: own ? 'rgba(5,5,5,0.28)' : colors.textTertiary },
              ]}>
              <Text
                numberOfLines={1}
                style={[styles.replyAuthor, { color: own ? colors.inverseText : colors.textSecondary }]}>
                {message.replyTo.authorName}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.replyBody, { color: own ? colors.inverseText : colors.textTertiary }]}>
                {message.replyTo.deleted ? 'Message removed' : message.replyTo.body || 'Photo'}
              </Text>
            </View>
          ) : null}

          {hasAttachment ? (
            <Pressable
              accessibilityHint="Tap to preview photo full screen or hold for message actions"
              accessibilityLabel="Open shared photo"
              accessibilityRole="imagebutton"
              delayLongPress={260}
              onLongPress={() => onLongPress(message)}
              onPress={() => {
                if (message.delivery === 'failed') onRetry(message);
                else onOpenImage(message);
              }}
              style={({ pressed }) => [pressed && styles.attachmentPressed]}>
              <Image
                accessibilityLabel="Shared photo"
                cachePolicy="memory-disk"
                contentFit="cover"
                recyclingKey={attachmentCacheKey ?? message.attachment?.id ?? message.attachment?.url}
                source={
                  message.attachment?.url
                    ? attachmentCacheKey
                      ? { uri: message.attachment.url, cacheKey: attachmentCacheKey }
                      : { uri: message.attachment.url }
                    : undefined
                }
                style={[
                  styles.attachment,
                  {
                    aspectRatio: Math.max(
                      0.72,
                      Math.min(1.45, (message.attachment?.width ?? 1) / (message.attachment?.height ?? 1)),
                    ),
                  },
                ]}
                transition={0}
              />
            </Pressable>
          ) : null}

          {deleted ? (
            <Text style={[styles.deleted, { color: own ? colors.inverseText : colors.textTertiary }]}>Message removed</Text>
          ) : message.body ? (
            <MessageText body={message.body} own={own} />
          ) : null}

          <View style={styles.metaLine}>
            {message.editedAt && !deleted ? (
              <Text style={[styles.edited, { color: own ? colors.inverseText : colors.textTertiary }]}>edited</Text>
            ) : null}
            {own ? (
              <Text style={[styles.ownTime, { color: colors.inverseText }]}>{formattedTime}</Text>
            ) : null}
            {message.delivery === 'sending' ? (
              <Text style={[styles.delivery, { color: colors.inverseText }]}>sending</Text>
            ) : message.delivery === 'failed' ? (
              <Text style={[styles.delivery, { color: colors.danger }]}>tap to retry</Text>
            ) : null}
          </View>
        </Pressable>

        {message.reactions.length > 0 && !deleted ? (
          <View style={[styles.reactions, own && styles.reactionsOwn]}>
            {message.reactions.map((reaction) => (
              <Pressable
                accessibilityLabel={`${reaction.emoji}, ${reaction.count} reactions`}
                accessibilityRole="button"
                accessibilityState={{ selected: reaction.reactedByMe }}
                key={reaction.emoji}
                onPress={() => onReaction(message, reaction.emoji)}
                style={({ pressed }) => [
                  styles.reaction,
                  {
                    backgroundColor: reaction.reactedByMe ? colors.surfaceStrong : colors.surface,
                    borderColor: reaction.reactedByMe ? colors.textSecondary : colors.border,
                    opacity: pressed ? opacity.pressed : 1,
                  },
                ]}>
                <Text style={styles.reactionEmoji}>{reaction.emoji}</Text>
                <Text style={[styles.reactionCount, { color: colors.textSecondary }]}>{reaction.count}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: space.lg,
    marginTop: space.md,
  },
  rowOwn: { justifyContent: 'flex-end' },
  rowGrouped: { marginTop: space.xxs },
  avatarSlot: { width: 44, minHeight: 36, justifyContent: 'flex-end' },
  messageColumn: { maxWidth: '79%', alignItems: 'flex-start' },
  messageColumnOwn: { alignItems: 'flex-end' },
  authorLine: { flexDirection: 'row', alignItems: 'baseline', gap: 7, marginLeft: space.xs, marginBottom: 5 },
  author: { ...type.caption, fontWeight: '700' },
  username: { ...type.caption, fontSize: 11, lineHeight: 14 },
  role: { ...type.eyebrow, fontSize: 9, lineHeight: 12, textTransform: 'uppercase' },
  time: { ...type.caption, fontSize: 11, lineHeight: 14 },
  bubble: {
    minWidth: 74,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    overflow: 'hidden',
  },
  bubbleOther: { borderRadius: 21, borderBottomLeftRadius: 7 },
  bubbleOwn: { borderRadius: 21, borderBottomRightRadius: 7 },
  bubbleWithImage: { paddingTop: 5, paddingHorizontal: 5 },
  body: { ...type.body, fontSize: 16, lineHeight: 22 },
  mention: { fontWeight: '700', textDecorationLine: 'underline' },
  deleted: { ...type.caption, fontStyle: 'italic', paddingHorizontal: space.xs },
  attachment: { width: 226, maxHeight: 280, borderRadius: radius.md, marginBottom: space.xs },
  attachmentPressed: { opacity: opacity.pressed },
  replyPreview: { borderLeftWidth: 2, paddingLeft: space.sm, marginBottom: space.xs, opacity: 0.82 },
  replyAuthor: { ...type.caption, fontSize: 12, lineHeight: 15, fontWeight: '700' },
  replyBody: { ...type.caption, fontSize: 12, lineHeight: 15, maxWidth: 210 },
  metaLine: { flexDirection: 'row', alignSelf: 'flex-end', gap: 5, marginTop: 3 },
  edited: { ...type.caption, fontSize: 10, lineHeight: 12, opacity: 0.72 },
  ownTime: { ...type.caption, fontSize: 10, lineHeight: 12, opacity: 0.58 },
  delivery: { ...type.caption, fontSize: 10, lineHeight: 12, opacity: 0.72 },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 5, marginLeft: space.xs },
  reactionsOwn: { justifyContent: 'flex-end', marginLeft: 0, marginRight: space.xs },
  reaction: {
    minWidth: 44,
    height: 30,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  reactionEmoji: { fontSize: 14, lineHeight: 18 },
  reactionCount: { ...type.caption, fontSize: 11, lineHeight: 14 },
});
