import { Image } from 'expo-image';
import { memo, useEffect } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, motion, palette, radius } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { PerceptionResultOption } from '@/features/perception/model';
import type { SocialMediaItem } from '@/features/social/model';
import { formatCompactCount } from '@/features/social/social-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { buildCachedImageSource, stableImageCacheKey } from '@/lib/media-cache';

type Variant = 'feed' | 'judge' | 'results';

type Props = {
  items: SocialMediaItem[];
  variant?: Variant;
  selectedOptionId?: string | null;
  resultsRevealed?: boolean;
  results?: PerceptionResultOption[];
  disabled?: boolean;
  onSelectOption?: (optionId: string) => void;
};

export const SocialPhotoPair = memo(function SocialPhotoPair({
  items,
  variant = 'feed',
  selectedOptionId = null,
  resultsRevealed = false,
  results = [],
  disabled = false,
  onSelectOption,
}: Props) {
  const { width: windowWidth } = useWindowDimensions();

  if (items.length === 0) return null;

  const isPair = items.length >= 2;
  const tall = variant === 'judge' || variant === 'results';
  const cardHeight = isPair
    ? Math.round(
        Math.max(
          tall ? 256 : 210,
          Math.min(tall ? 316 : 262, (windowWidth - 44) * (tall ? 0.82 : 0.68)),
        ),
      )
    : Math.round(
        Math.max(
          tall ? 276 : 230,
          Math.min(tall ? 360 : 320, (windowWidth - 36) * 0.92),
        ),
      );

  const resultMap = new Map<string, PerceptionResultOption>();
  let maxCount = 0;
  let totalCount = 0;
  for (const r of results) {
    resultMap.set(r.id.toLowerCase(), r);
    totalCount += r.count;
    if (r.count > maxCount) maxCount = r.count;
  }

  return (
    <View style={[isPair ? styles.pairRow : styles.singleWrap, tall && isPair && styles.pairRowTall]}>
      {items.slice(0, 2).map((item, idx) => {
        const optionId = (item.option ?? (idx === 0 ? 'A' : 'B')).toLowerCase();
        const result = resultsRevealed ? resultMap.get(optionId) : undefined;
        const selected = Boolean(selectedOptionId && selectedOptionId.toLowerCase() === optionId);
        const isLeading =
          Boolean(result) && totalCount > 0 && (result?.count ?? 0) === maxCount;
        const interactive = Boolean(isPair && onSelectOption && !disabled && !selectedOptionId);

        return (
          <PhotoTile
            key={item.id}
            cacheKey={stableImageCacheKey({
              id: item.id,
              objectPath: item.objectPath,
              uri: item.url,
              prefix: 'ask-photo',
            })}
            count={result ? result.count : null}
            height={cardHeight}
            interactive={interactive}
            isLeading={isLeading}
            isPair={isPair}
            onPress={
              interactive
                ? (event) => {
                    event.stopPropagation();
                    onSelectOption?.(optionId);
                  }
                : undefined
            }
            percentage={result ? result.percentage : null}
            selected={selected}
            uri={item.url}
            variant={variant}
          />
        );
      })}
    </View>
  );
});

const PhotoTile = memo(function PhotoTile({
  cacheKey,
  count,
  height,
  interactive,
  isLeading,
  isPair,
  onPress,
  percentage,
  selected,
  uri,
  variant,
}: {
  cacheKey?: string;
  count: number | null;
  height: number;
  interactive: boolean;
  isLeading: boolean;
  isPair: boolean;
  onPress?: (event: GestureResponderEvent) => void;
  percentage: number | null;
  selected: boolean;
  uri?: string;
  variant: Variant;
}) {
  const { colors, isDark } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const barWidth = useSharedValue(0);

  useEffect(() => {
    scale.set(
      reducedMotion
        ? 1
        : withSpring(selected ? 1.004 : 1, motion.spring.confident),
    );
  }, [reducedMotion, scale, selected]);

  useEffect(() => {
    const target = percentage !== null ? Math.max(0, Math.min(100, percentage)) : 0;
    barWidth.set(
      reducedMotion ? target : withTiming(target, { duration: 420 }),
    );
  }, [barWidth, percentage, reducedMotion]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const progressFillStyle = useAnimatedStyle(() => ({
    width: `${barWidth.value}%`,
  }));

  const isResultsVariant = variant === 'results';
  const showWarmBorder = isResultsVariant ? isLeading : selected;
  const showProgressBar = !isResultsVariant && percentage !== null;
  const showInlineCheck = !isResultsVariant && selected;
  const imageSource = buildCachedImageSource({ uri, prefix: 'ask-photo', id: cacheKey });

  return (
    <Animated.View style={[isPair ? styles.pairTile : styles.singleTile, { height }, animStyle]}>
      <Pressable
        accessibilityHint={interactive ? 'Tap this photo to choose it' : undefined}
        accessibilityLabel={
          percentage !== null
            ? `Photo, ${percentage} percent${selected ? ', selected' : ''}`
            : 'Ask photo'
        }
        accessibilityRole={interactive ? 'button' : 'image'}
        accessibilityState={interactive ? { selected } : undefined}
        disabled={!interactive}
        onPress={onPress}
        onPressIn={() => {
          if (interactive && !reducedMotion) {
            scale.set(withSpring(0.978, motion.spring.press));
          }
        }}
        onPressOut={() => {
          if (interactive && !reducedMotion) {
            scale.set(withSpring(selected ? 1.004 : 1, motion.spring.confident));
          }
        }}
        style={[
          styles.frame,
          (variant === 'judge' || variant === 'results') && styles.frameRounded,
          {
            backgroundColor: colors.elevated,
            borderColor: showWarmBorder
              ? colors.accent
              : isDark
                ? 'rgba(255, 255, 255, 0.09)'
                : colors.border,
            borderWidth: showWarmBorder ? 1.5 : StyleSheet.hairlineWidth,
          },
        ]}>
        {imageSource ? (
          <Image
            accessibilityIgnoresInvertColors
            cachePolicy="memory-disk"
            contentFit="cover"
            recyclingKey={cacheKey ?? imageSource.uri}
            source={cacheKey ? { uri: imageSource.uri, cacheKey } : imageSource}
            style={StyleSheet.absoluteFill}
            transition={0}
          />
        ) : null}

        {percentage !== null ? (
          <Animated.View
            entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.standard)}
            pointerEvents="none"
            style={styles.scrimContainer}>
            {/* True native GPU linear-gradient shader — completely seamless fade with zero banding or cuts */}
            <View pointerEvents="none" style={styles.smoothFadeGradient} />

            {isResultsVariant ? (
              <View style={styles.resultsOverlayContent}>
                <Text style={styles.resultsPercentText}>{percentage}%</Text>
                {count !== null ? (
                  <Text style={styles.resultsCountText}>
                    {formatCompactCount(count)} {count === 1 ? 'take' : 'takes'}
                  </Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.judgeOverlayContent}>
                <View style={styles.judgePercentRow}>
                  <Text
                    style={[
                      styles.judgePercentText,
                      variant === 'feed' && styles.feedPercentText,
                    ]}>
                    {percentage}%
                  </Text>
                  {showInlineCheck ? (
                    <View style={[styles.inlineCheckBadge, { backgroundColor: colors.accent }]}>
                      <ForefeltIcon color={palette.ink} name={icons.check} size={12} weight="semibold" />
                    </View>
                  ) : null}
                </View>

                {showProgressBar ? (
                  <View style={styles.progressTrack}>
                    <Animated.View
                      style={[
                        styles.progressFill,
                        {
                          backgroundColor:
                            selected || isLeading
                              ? colors.accent
                              : 'rgba(243, 241, 235, 0.36)',
                        },
                        progressFillStyle,
                      ]}
                    />
                  </View>
                ) : null}
              </View>
            )}
          </Animated.View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  pairRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pairRowTall: {
    gap: 10,
  },
  singleWrap: {
    width: '100%',
  },
  pairTile: {
    flex: 1,
    minWidth: 0,
  },
  singleTile: {
    width: '100%',
  },
  frame: {
    flex: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  frameRounded: {
    borderRadius: 16,
  },
  scrimContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '62%',
    justifyContent: 'flex-end',
  },
  smoothFadeGradient: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    experimental_backgroundImage: [
      {
        type: 'linear-gradient',
        direction: '180deg',
        colorStops: [
          { color: 'rgba(6, 6, 6, 0)', positions: ['0%'] },
          { color: 'rgba(6, 6, 6, 0.05)', positions: ['24%'] },
          { color: 'rgba(6, 6, 6, 0.26)', positions: ['54%'] },
          { color: 'rgba(6, 6, 6, 0.62)', positions: ['80%'] },
          { color: 'rgba(6, 6, 6, 0.88)', positions: ['100%'] },
        ],
      },
    ],
  },
  resultsOverlayContent: {
    paddingHorizontal: 14,
    paddingBottom: 13,
    gap: 2,
  },
  resultsPercentText: {
    fontFamily: fonts.bold,
    fontSize: 32,
    lineHeight: 35,
    color: '#F6F4EE',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.9,
  },
  resultsCountText: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 17,
    color: 'rgba(243, 241, 235, 0.80)',
    fontVariant: ['tabular-nums'],
  },
  judgeOverlayContent: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 8,
  },
  judgePercentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  judgePercentText: {
    fontFamily: fonts.bold,
    fontSize: 28,
    lineHeight: 32,
    color: '#F6F4EE',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.7,
  },
  feedPercentText: {
    fontSize: 23,
    lineHeight: 27,
  },
  inlineCheckBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
});
