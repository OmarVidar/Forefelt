import { router } from 'expo-router';
import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, opacity, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import { useCommunityUnread } from '@/features/community/community-provider';
import { selectionHaptic } from '@/lib/haptics';

type Props = {
  title?: string;
  wordmark?: boolean;
  rightSlot?: ReactNode;
  showAvatar?: boolean;
  showInbox?: boolean;
  showSettings?: boolean;
  showBottomHairline?: boolean;
  onPressAvatar?: () => void;
};

export const ForefeltHeader = memo(function ForefeltHeader({
  title,
  wordmark = false,
  rightSlot,
  showAvatar = true,
  showInbox = true,
  showSettings = false,
  showBottomHairline = false,
  onPressAvatar,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const { status } = useEntrySession();
  const { state: profileState } = useUserProfileState();
  const totalUnread = useCommunityUnread();
  const hasUnread = status === 'authenticated' && totalUnread > 0;
  const profile = profileState.status === 'ready' ? profileState.profile : null;
  const displayName = profile?.displayName ?? 'Forefelt';

  return (
    <View
      style={[
        styles.row,
        showBottomHairline && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.hairline,
        },
      ]}>
      <View style={styles.left}>
        {wordmark ? (
          <View accessibilityRole="header" style={styles.wordmarkRow}>
            <Text style={[styles.wordmark, { color: isDark ? '#FFFFFF' : '#1E1D1B' }]}>forefelt</Text>
            <Text style={[styles.wordmark, { color: isDark ? '#DFC9AA' : colors.accent }]}>.</Text>
          </View>
        ) : (
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
        )}
      </View>

      <View style={styles.right}>
        {rightSlot}
        {showInbox && status === 'authenticated' ? (
          <Pressable
            accessibilityLabel={hasUnread ? 'Inbox, unread messages' : 'Inbox'}
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => {
              selectionHaptic();
              router.push('/inbox' as never);
            }}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <ForefeltIcon color={colors.text} name={icons.inbox} size={22} />
            {hasUnread ? (
              <View
                style={[
                  styles.unreadDot,
                  { backgroundColor: colors.accent, borderColor: colors.canvas },
                ]}
              />
            ) : null}
          </Pressable>
        ) : null}

        {showSettings ? (
          <Pressable
            accessibilityLabel="Settings"
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => {
              selectionHaptic();
              router.push('/settings' as never);
            }}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <ForefeltIcon color={colors.text} name={icons.settings} size={21} />
          </Pressable>
        ) : null}

        {showAvatar ? (
          <Pressable
            accessibilityLabel="Your profile"
            accessibilityRole="button"
            hitSlop={4}
            onPress={() => {
              selectionHaptic();
              if (onPressAvatar) {
                onPressAvatar();
              } else {
                router.push('/(tabs)/you');
              }
            }}
            style={({ pressed }) => [
              styles.avatarButton,
              { borderColor: colors.border },
              pressed && styles.pressed,
            ]}>
            <ProfileAvatar
              avatarUrl={profile?.avatarUrl}
              displayName={displayName}
              size={32}
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    paddingHorizontal: layout.gutter,
    paddingTop: space.xs,
    paddingBottom: space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  left: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  wordmark: {
    ...type.wordmark,
  },
  title: {
    ...type.screenTitle,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 7,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  avatarButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.95 }],
  },
});
