import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fonts } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import type { SocialTakerAvatar } from '@/features/social/model';
import { formatCompactCount } from '@/features/social/social-service';

type Props = {
  takers?: SocialTakerAvatar[];
  takesCount: number;
  avatarSize?: number;
  label?: string;
};

export const TakersAvatarStack = memo(function TakersAvatarStack({
  takers = [],
  takesCount,
  avatarSize = 24,
  label,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const visibleTakers = takers.slice(0, 3);
  const overlap = Math.round(avatarSize * 0.3);
  const resolvedLabel =
    label ?? `${formatCompactCount(takesCount)} ${takesCount === 1 ? 'take' : 'takes'}`;

  return (
    <View style={styles.row}>
      {visibleTakers.length > 0 ? (
        <View style={styles.stack}>
          {visibleTakers.map((taker, index) => (
            <View
              key={taker.userId}
              style={[
                styles.avatarRing,
                {
                  width: avatarSize + 3,
                  height: avatarSize + 3,
                  borderRadius: (avatarSize + 3) / 2,
                  borderColor: colors.canvas,
                  backgroundColor: isDark ? '#1A1A1A' : colors.surface,
                  marginLeft: index === 0 ? 0 : -overlap,
                  zIndex: visibleTakers.length - index,
                },
              ]}>
              <ProfileAvatar
                avatarUrl={taker.avatarUrl}
                displayName={taker.displayName}
                size={avatarSize}
              />
            </View>
          ))}
        </View>
      ) : null}
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {resolvedLabel}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarRing: {
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
});
