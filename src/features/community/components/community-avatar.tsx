import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';

const avatarColors = [
  '#6F6558',
  '#5A6D68',
  '#675D73',
  '#765F64',
  '#53677A',
  '#746B4F',
] as const;

function colorFor(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return avatarColors[Math.abs(hash) % avatarColors.length];
}

function initials(value: string) {
  const words = value.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return 'F';
  if (words.length === 1) return words[0]?.slice(0, 1).toLocaleUpperCase() ?? 'F';
  return `${words[0]?.[0] ?? ''}${words.at(-1)?.[0] ?? ''}`.toLocaleUpperCase();
}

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
      <View
        style={[
          styles.avatar,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: colorFor(displayName),
          },
        ]}>
        {avatarUrl ? (
          <Image
            accessibilityLabel={`${displayName} profile photo`}
            contentFit="cover"
            source={{ uri: avatarUrl }}
            style={StyleSheet.absoluteFill}
            transition={160}
          />
        ) : (
          <Text
            maxFontSizeMultiplier={1}
            style={[styles.initials, { fontSize: Math.max(11, size * 0.34) }]}>
            {initials(displayName)}
          </Text>
        )}
      </View>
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
  avatar: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    ...type.caption,
    color: '#FFFFFF',
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  online: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    backgroundColor: '#71C497',
    borderWidth: 2,
  },
});

