import { Image } from 'expo-image';
import { memo, type RefObject } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { CommunityAvatar } from '@/features/community/components/community-avatar';
import { motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { CommunityMessage, CommunityProfile } from '@/features/community/model';
import { communityEmojis } from '@/features/community/model';
import { useReduceTransparency } from '@/hooks/use-reduce-transparency';

export type PendingCommunityImage = {
  uri: string;
  mimeType: string | null;
  width: number;
  height: number;
};

export const communityMessageInputNativeId = 'forefelt-community-message-input';

export const CommunityComposer = memo(function CommunityComposer({
  value,
  channelName,
  sending,
  replyTo,
  editing,
  pendingImage,
  mentionSuggestions,
  emojiOpen,
  onChange,
  onFocus,
  onBlur,
  onSubmit,
  onPhoto,
  onToggleEmoji,
  onEmoji,
  onRemoveImage,
  onCancelMode,
  onChooseMention,
}: {
  blurTarget?: RefObject<View | null>;
  value: string;
  channelName: string;
  sending: boolean;
  replyTo: CommunityMessage | null;
  editing: CommunityMessage | null;
  pendingImage: PendingCommunityImage | null;
  mentionSuggestions: CommunityProfile[];
  emojiOpen: boolean;
  onChange: (value: string) => void;
  onFocus?: () => void;
  onBlur: () => void;
  onSubmit: () => void;
  onPhoto: () => void;
  onToggleEmoji: () => void;
  onEmoji: (emoji: string) => void;
  onRemoveImage: () => void;
  onCancelMode: () => void;
  onChooseMention: (profile: CommunityProfile) => void;
}) {
  const { colors, isDark } = useForefeltTheme();
  const reduceTransparency = useReduceTransparency();
  const canSend = !sending && (Boolean(value.trim()) || Boolean(pendingImage));
  const modeMessage = editing ?? replyTo;

  return (
    <View pointerEvents="box-none" style={styles.root}>
      {mentionSuggestions.length > 0 ? (
        <Animated.View
          entering={FadeIn.duration(motion.duration.fast)}
          exiting={FadeOut.duration(motion.duration.fast)}
          style={[styles.suggestions, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
          {mentionSuggestions.map((profile) => (
            <Pressable
              accessibilityLabel={`Mention ${profile.displayName}`}
              accessibilityRole="button"
              key={profile.id}
              onPress={() => onChooseMention(profile)}
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
              <CommunityAvatar
                avatarUrl={profile.avatarUrl}
                displayName={profile.displayName}
                size={28}
              />
              <View style={styles.suggestionIdentity}>
                <Text style={[styles.suggestionName, { color: colors.text }]}>{profile.displayName}</Text>
                {profile.username ? (
                  <Text style={[styles.suggestionUsername, { color: colors.textTertiary }]}>@{profile.username}</Text>
                ) : null}
              </View>
              {profile.role !== 'member' ? (
                <Text style={[styles.suggestionRole, { color: colors.textTertiary }]}>{profile.role}</Text>
              ) : null}
            </Pressable>
          ))}
        </Animated.View>
      ) : null}

      {emojiOpen ? (
        <Animated.View entering={FadeIn.duration(motion.duration.fast)} exiting={FadeOut.duration(motion.duration.fast)}>
          <ScrollView
            contentContainerStyle={styles.emojiTray}
            horizontal
            keyboardShouldPersistTaps="always"
            showsHorizontalScrollIndicator={false}>
            {communityEmojis.map((emoji) => (
              <Pressable
                accessibilityLabel={`Add ${emoji}`}
                accessibilityRole="button"
                key={emoji}
                onPress={() => onEmoji(emoji)}
                style={({ pressed }) => [
                  styles.emojiButton,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}>
                <Text style={styles.emoji}>{emoji}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Animated.View>
      ) : null}

      {modeMessage ? (
        <View
          style={[
            styles.modeBar,
            {
              backgroundColor: isDark ? 'rgba(20, 20, 19, 0.92)' : 'rgba(248, 246, 241, 0.94)',
              borderColor: colors.border,
              borderLeftColor: colors.accent,
            },
          ]}>
          <View style={styles.modeCopy}>
            <Text style={[styles.modeLabel, { color: colors.textSecondary }]}>
              {editing ? 'Editing your message' : `Replying to ${modeMessage.author.displayName}`}
            </Text>
            <Text numberOfLines={1} style={[styles.modeBody, { color: colors.textTertiary }]}>
              {modeMessage.body || 'Photo'}
            </Text>
          </View>
          <Pressable
            accessibilityLabel={editing ? 'Cancel editing' : 'Cancel reply'}
            accessibilityRole="button"
            hitSlop={8}
            onPress={onCancelMode}
            style={({ pressed }) => [styles.modeClose, pressed && styles.pressed]}>
            <ForefeltIcon color={colors.textSecondary} name={icons.close} size={17} />
          </Pressable>
        </View>
      ) : null}

      {pendingImage ? (
        <View style={styles.imagePreviewWrap}>
          <Image contentFit="cover" source={{ uri: pendingImage.uri }} style={styles.imagePreview} />
          <Pressable
            accessibilityLabel="Remove selected photo"
            accessibilityRole="button"
            onPress={onRemoveImage}
            style={({ pressed }) => [
              styles.removeImage,
              { backgroundColor: colors.inverse },
              pressed && styles.pressed,
            ]}>
            <ForefeltIcon color={colors.inverseText} name={icons.close} size={14} />
          </Pressable>
        </View>
      ) : null}

      <ForefeltMaterial
        materialStyle="regular"
        style={[
          styles.composer,
          {
            backgroundColor:
              Platform.OS === 'ios' && !reduceTransparency
                ? 'transparent'
                : isDark
                  ? 'rgba(22, 22, 21, 0.88)'
                  : 'rgba(248, 246, 241, 0.92)',
            borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(8,8,8,0.10)',
            borderWidth: StyleSheet.hairlineWidth,
          },
        ]}>
        {Platform.OS === 'ios' && !reduceTransparency ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: isDark
                  ? 'rgba(14,14,14,0.34)'
                  : 'rgba(255,255,255,0.30)',
              },
            ]}
          />
        ) : null}
        <Pressable
          accessibilityLabel="Choose a photo"
          accessibilityRole="button"
          disabled={Boolean(editing)}
          onPress={onPhoto}
          style={({ pressed }) => [
            styles.iconAction,
            { opacity: editing ? opacity.disabled : pressed ? opacity.pressed : 1 },
          ]}>
          <ForefeltIcon color={colors.textSecondary} name={icons.attachment} size={21} />
        </Pressable>

        <TextInput
          accessibilityLabel={`Message ${channelName}`}
          autoCapitalize="sentences"
          keyboardAppearance={isDark ? 'dark' : 'light'}
          maxLength={2000}
          multiline
          nativeID={communityMessageInputNativeId}
          onBlur={onBlur}
          onChangeText={onChange}
          onFocus={onFocus}
          placeholder={`Message ${channelName}`}
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.text}
          style={[styles.input, { color: colors.text }]}
          textAlignVertical="center"
          value={value}
        />

        <Pressable
          accessibilityLabel="Open emoji picker"
          accessibilityRole="button"
          accessibilityState={{ expanded: emojiOpen }}
          onPress={onToggleEmoji}
          style={({ pressed }) => [styles.iconAction, pressed && styles.pressed]}>
          <ForefeltIcon color={colors.textSecondary} name={icons.smile} size={21} />
        </Pressable>

        <Pressable
          accessibilityLabel={editing ? 'Save message' : 'Send message'}
          accessibilityRole="button"
          disabled={!canSend}
          onPress={onSubmit}
          style={({ pressed }) => [
            styles.send,
            { backgroundColor: colors.inverse },
            !canSend && styles.sendDisabled,
            pressed && canSend && styles.pressed,
          ]}>
          <ForefeltIcon color={colors.inverseText} name={editing ? icons.check : icons.send} size={22} />
        </Pressable>
      </ForefeltMaterial>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { gap: space.xs, backgroundColor: 'transparent' },
  composer: {
    minHeight: 56,
    maxHeight: 132,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 6,
    paddingVertical: 5,
  },
  input: {
    ...type.body,
    flex: 1,
    minHeight: 44,
    maxHeight: 112,
    paddingHorizontal: space.xs,
    paddingTop: 9,
    paddingBottom: 8,
  },
  iconAction: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: opacity.disabled },
  pressed: { opacity: opacity.pressed, transform: [{ scale: 0.97 }] },
  modeBar: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 2.5,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.sm,
    paddingRight: space.xs,
    paddingVertical: 4,
  },
  modeCopy: { flex: 1 },
  modeLabel: { ...type.caption, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  modeBody: { ...type.caption, fontSize: 12, lineHeight: 16 },
  modeClose: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  imagePreviewWrap: { alignSelf: 'flex-start', marginLeft: space.xs },
  imagePreview: { width: 86, height: 86, borderRadius: radius.md },
  removeImage: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiTray: { gap: space.xs, paddingHorizontal: space.xs },
  emojiButton: {
    width: 44,
    height: 40,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: { fontSize: 21, lineHeight: 26 },
  suggestions: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingVertical: 5,
    overflow: 'hidden',
  },
  suggestion: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.sm,
  },
  suggestionIdentity: { flex: 1 },
  suggestionName: { ...type.caption, fontWeight: '700' },
  suggestionUsername: { ...type.caption, marginTop: 1 },
  suggestionRole: { ...type.eyebrow, fontSize: 9, textTransform: 'uppercase' },
});

