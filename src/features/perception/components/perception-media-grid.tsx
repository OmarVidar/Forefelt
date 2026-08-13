import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { PerceptionMediaOption } from '@/features/perception/model';

export type PerceptionMediaGridItem = {
  id: string;
  uri?: string;
  url?: string;
  width: number;
  height: number;
  option: PerceptionMediaOption;
};

type Props = {
  compact?: boolean;
  items: PerceptionMediaGridItem[];
  selectedOption?: string | null;
  resultByOption?: Record<string, { count: number; percentage: number; label: string }>;
  onPressOption?: (optionId: string) => void;
  onRemove?: (index: number) => void;
  onReplace?: (index: number) => void;
  onRetake?: (index: number) => void;
  onSwap?: () => void;
};

export function PerceptionMediaGrid({
  compact = false,
  items,
  selectedOption,
  resultByOption,
  onPressOption,
  onRemove,
  onReplace,
  onRetake,
  onSwap,
}: Props) {
  const { colors } = useForefeltTheme();
  const comparing = items.length === 2;

  if (items.length === 0) return null;

  return (
    <View style={comparing ? styles.compareGrid : styles.singleGrid}>
      {items.map((item, index) => {
        const optionId = item.option?.toLowerCase() ?? null;
        const result = optionId ? resultByOption?.[optionId] : null;
        const selected = optionId !== null && selectedOption === optionId;
        const source = item.uri ?? item.url;

        return (
          <Pressable
            accessibilityLabel={item.option ? `Photo ${item.option}` : 'Photo'}
            accessibilityRole={onPressOption && optionId ? 'button' : 'image'}
            accessibilityState={selected ? { selected: true } : undefined}
            disabled={!onPressOption || !optionId}
            key={item.id}
            onPress={() => {
              if (optionId) onPressOption?.(optionId);
            }}
            style={({ pressed }) => [
              comparing ? styles.compareItem : styles.singleItem,
              compact && (comparing ? styles.compareItemCompact : styles.singleItemCompact),
              {
                borderColor: selected ? colors.text : colors.border,
                backgroundColor: colors.surface,
                opacity: pressed ? 0.78 : 1,
              },
            ]}>
            {source ? (
              <Image
                accessibilityIgnoresInvertColors
                contentFit="cover"
                source={{ uri: source }}
                style={StyleSheet.absoluteFill}
                transition={160}
              />
            ) : null}
            <View pointerEvents="none" style={styles.scrim} />
            {item.option ? (
              <View style={[styles.badge, { backgroundColor: colors.canvas }]}>
                <Text style={[styles.badgeText, { color: colors.text }]}>{item.option}</Text>
              </View>
            ) : null}
            {result ? (
              <View style={styles.result}>
                <Text style={styles.resultPercentage}>{result.percentage}%</Text>
                <Text style={styles.resultCount}>{result.count} chose {result.label}</Text>
              </View>
            ) : null}
            {(onRemove || onReplace || onRetake) ? (
              <View style={styles.controls}>
                {onRetake ? <MediaAction label="Retake" onPress={() => onRetake(index)} /> : null}
                {onReplace ? <MediaAction label="Photos" onPress={() => onReplace(index)} /> : null}
                {onRemove ? <MediaAction label="Remove" onPress={() => onRemove(index)} /> : null}
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {comparing && onSwap ? (
        <Pressable accessibilityRole="button" onPress={onSwap} style={[styles.swap, { backgroundColor: colors.inverse }]}>
          <Text style={[styles.swapLabel, { color: colors.inverseText }]}>Swap A/B</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function MediaAction({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useForefeltTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.control, { backgroundColor: colors.canvas }]}>
      <Text style={[styles.controlLabel, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  singleGrid: {
    gap: space.sm,
  },
  compareGrid: {
    flexDirection: 'row',
    gap: space.sm,
    position: 'relative',
  },
  singleItem: {
    minHeight: 330,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  compareItem: {
    flex: 1,
    minHeight: 245,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  singleItemCompact: {
    minHeight: 190,
  },
  compareItemCompact: {
    minHeight: 150,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  badge: {
    position: 'absolute',
    left: space.md,
    top: space.md,
    minWidth: 32,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    ...type.bodyStrong,
    fontSize: 14,
    lineHeight: 18,
  },
  controls: {
    position: 'absolute',
    left: space.sm,
    right: space.sm,
    bottom: space.sm,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: space.xs,
    flexWrap: 'wrap',
  },
  control: {
    minHeight: 34,
    borderRadius: radius.pill,
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  controlLabel: {
    ...type.caption,
    fontSize: 11,
    lineHeight: 13,
  },
  swap: {
    position: 'absolute',
    alignSelf: 'center',
    left: '50%',
    top: '50%',
    minHeight: 36,
    borderRadius: radius.pill,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    transform: [{ translateX: -38 }, { translateY: -18 }],
  },
  swapLabel: {
    ...type.caption,
    fontSize: 11,
    lineHeight: 13,
  },
  result: {
    position: 'absolute',
    left: space.md,
    right: space.md,
    bottom: space.md,
  },
  resultPercentage: {
    ...type.title,
    color: '#FFFFFF',
  },
  resultCount: {
    ...type.caption,
    color: 'rgba(255,255,255,0.82)',
  },
});
