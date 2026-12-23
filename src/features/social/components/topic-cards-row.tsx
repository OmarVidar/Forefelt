import { Image } from 'expo-image';
import { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, layout, opacity, radius } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { AskTopicSlug, TopicSummary } from '@/features/social/model';
import { formatCompactCount } from '@/features/social/social-service';
import { selectionHaptic } from '@/lib/haptics';
import { stableImageCacheKey } from '@/lib/media-cache';

const FALLBACK_COVERS: Record<AskTopicSlug, number> = {
  tonight: require('../../../../assets/environments/party.png'),
  first_dates: require('../../../../assets/environments/cozy-cafe.png'),
  real_talk: require('../../../../assets/environments/quiet-room.png'),
  style: require('../../../../assets/environments/gym.png'),
  texts: require('../../../../assets/environments/cozy-cafe.png'),
  career: require('../../../../assets/environments/interview-room.png'),
};

type Props = {
  topics: TopicSummary[];
  selectedTopic: AskTopicSlug | null;
  onSelectTopic: (slug: AskTopicSlug | null) => void;
};

export const TopicCardsRow = memo(function TopicCardsRow({
  topics,
  selectedTopic,
  onSelectTopic,
}: Props) {
  const { colors } = useForefeltTheme();

  if (topics.length === 0) return null;

  return (
    <ScrollView
      contentContainerStyle={styles.row}
      horizontal
      showsHorizontalScrollIndicator={false}>
      {topics.map((topic) => {
        const active = selectedTopic === topic.slug;
        const coverCacheKey = topic.coverUrl
          ? stableImageCacheKey({
              objectPath: topic.coverPath,
              uri: topic.coverUrl,
              prefix: 'topic-cover',
            })
          : undefined;
        const source = topic.coverUrl
          ? coverCacheKey
            ? { uri: topic.coverUrl, cacheKey: coverCacheKey }
            : { uri: topic.coverUrl }
          : FALLBACK_COVERS[topic.slug];

        return (
          <Pressable
            key={topic.slug}
            accessibilityLabel={`${topic.title}, ${topic.takesCount} takes`}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => {
              selectionHaptic();
              onSelectTopic(active ? null : topic.slug);
            }}
            style={({ pressed }) => [
              styles.card,
              {
                backgroundColor: colors.elevated,
                borderColor: active ? colors.accent : 'rgba(255,255,255,0.10)',
                borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
              },
              pressed && styles.pressed,
            ]}>
            <Image
              accessibilityIgnoresInvertColors
              cachePolicy="memory-disk"
              contentFit="cover"
              recyclingKey={coverCacheKey ?? topic.slug}
              source={source}
              style={StyleSheet.absoluteFill}
              transition={0}
            />
            <View pointerEvents="none" style={styles.smoothVeil} />

            <View style={styles.footer}>
              <View style={styles.copy}>
                <Text numberOfLines={1} style={styles.title}>
                  {topic.title}
                </Text>
                <Text numberOfLines={1} style={styles.count}>
                  {formatCompactCount(topic.takesCount)}{' '}
                  {topic.takesCount === 1 ? 'take' : 'takes'}
                </Text>
              </View>
              <View style={styles.glassChevron}>
                <ForefeltIcon color="#F3F1EB" name={icons.chevronRight} size={11} weight="semibold" />
              </View>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: layout.gutter,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
  },
  card: {
    width: 114,
    height: 122,
    borderRadius: radius.md,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  smoothVeil: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    experimental_backgroundImage: [
      {
        type: 'linear-gradient',
        direction: '180deg',
        colorStops: [
          { color: 'rgba(8, 8, 8, 0.08)', positions: ['0%'] },
          { color: 'rgba(8, 8, 8, 0.22)', positions: ['42%'] },
          { color: 'rgba(8, 8, 8, 0.62)', positions: ['76%'] },
          { color: 'rgba(8, 8, 8, 0.86)', positions: ['100%'] },
        ],
      },
    ],
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 9,
    paddingBottom: 9,
    gap: 4,
  },
  copy: {
    flex: 1,
    gap: 1,
  },
  title: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
    lineHeight: 16,
    color: '#F3F1EB',
    letterSpacing: -0.2,
  },
  count: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 14,
    color: 'rgba(243, 241, 235, 0.78)',
    fontVariant: ['tabular-nums'],
  },
  glassChevron: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.30)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.97 }],
  },
});
