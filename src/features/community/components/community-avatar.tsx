import { StyleSheet, View } from 'react-native';

import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';

export function CommunityAvatar({
  displayName,
  avatarUrl,
  online = false,
  size = 38,
}: {
  displayName: string;
  avatarUrl?: string | null;
  online?: boolean;
  size?: number;
}) {
  const { colors } = useForefeltTheme();
  const dotSize = Math.max(9, Math.round(size * 0.27));

  return (
    <View style={{ width: size, height: size }}>
      <ProfileAvatar avatarUrl={avatarUrl} displayName={displayName} size={size} />
      {online ? (
        <View
          accessibilityLabel="Online"
          style={[
            styles.online,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              borderColor: colors.canvas,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  online: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    backgroundColor: '#71C497',
    borderWidth: 2,
  },
});

