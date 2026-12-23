import { Image } from 'expo-image';
import { memo, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, motion, radius } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { PerceptionResultOption } from '@/features/perception/model';
import type { SocialMediaItem } from '@/features/social/model';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

type Props = {
  items: SocialMediaItem[];
  variant?: 'feed' | 'judge';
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
  const cardHeight = isPair
    ? Math.round(
        Math.max(
          variant === 'judge' ? 240 : 210,
          Math.min(variant === 'judge' ? 305 : 262, (windowWidth - 44) * (variant === 'judge' ? 0.78 : 0.68)),
        ),
      )
    : Math.round(
        Math.max(
          variant === 'judge' ? 270 : 230,
          Math.min(variant === 'judge' ? 360 : 320, (windowWidth - 36) * 0.92),
        ),
      );

  const resultMap = new Map<string, PerceptionResultOption>();
  for (const r of results) {
    resultMap.set(r.id.toLowerCase(), r);
  }

  return (
    <View style={isPair ? styles.pairRow : styles.singleWrap}>
      {items.slice(0, 2).map((item, idx) => {
        const optionId = (item.option ?? (idx === 0 ? 'A' : 'B')).toLowerCase();
        const result = resultsRevealed ? resultMap.get(optionId) : undefined;
        const selected = Boolean(selectedOptionId && selectedOptionId.toLowerCase() === optionId);
        const interactive = Boolean(isPair && onSelectOption && !disabled && !selectedOptionId);

        return (
          <PhotoTile
            key={item.id}
            height={cardHeight}
            interactive={interactive}
            isPair={isPair}
            onPress={interactive ? () => onSelectOption?.(optionId) : undefined}
            percentage={result ? result.percentage : null}
            selected={selected}
            uri={item.url}
          />
        );
      })}
    </View>
  );
});

const PhotoTile = memo(function PhotoTile({
  height,
  interactive,
  isPair,
  onPress,
  percentage,
  selected,
  uri,
}: {
  height: number;
  interactive: boolean;
  isPair: boolean;
  onPress?: () => void;
  percentage: number | null;
  selected: boolean;
  uri?: string;
}) {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    scale.set(
      reducedMotion
        ? 1
        : withSpring(selected ? 1.006 : 1, motion.spring.confident),
    );
  }, [reducedMotion, scale, selected]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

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
            scale.set(withSpring(selected ? 1.006 : 1, motion.spring.confident));
          }
        }}
        style={[
          styles.frame,
          {
            backgroundColor: colors.elevated,
            borderColor: selected ? colors.accent : 'rgba(255,255,255,0.08)',
            borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
          },
        ]}>
        {uri ? (
          <Image
            accessibilityIgnoresInvertColors
            cachePolicy="memory-disk"
            contentFit="cover"
            recyclingKey={uri}
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            transition={reducedMotion ? 0 : 140}
          />
        ) : null}

        {selected ? (
          <Animated.View
            entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
            pointerEvents="none"
            style={styles.checkWrap}>
            <ForefeltIcon color="#FFFFFF" name={icons.check} size={17} weight="semibold" />
          </Animated.View>
        ) : null}

        {percentage !== null ? (
          <Animated.View
            entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.standard)}
            pointerEvents="none"
            style={styles.percentOverlay}>
            <Text style={styles.percentText}>{percentage}%</Text>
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
  checkWrap: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(8, 8, 8, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  percentOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 52,
    backgroundColor: 'rgba(8, 8, 8, 0.66)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  percentText: {
    fontFamily: fonts.bold,
    fontSize: 21,
    lineHeight: 25,
    color: '#F3F1EB',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.4,
  },
});
