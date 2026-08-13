import { Image } from 'expo-image';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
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
  labelStyle?: 'letters' | 'thisThat';
  selectedOption?: string | null;
  resultByOption?: Record<string, { count: number; percentage: number; label: string }>;
  showCompareSlot?: boolean;
  onAddComparison?: () => void;
  onPressOption?: (optionId: string) => void;
  onRemove?: (index: number) => void;
  onReplace?: (index: number) => void;
  onRetake?: (index: number) => void;
  onSwap?: () => void;
};

export function PerceptionMediaGrid({
  compact = false,
  items,
  labelStyle = 'thisThat',
  selectedOption,
  resultByOption,
  showCompareSlot = false,
  onAddComparison,
  onPressOption,
  onRemove,
  onReplace,
  onRetake,
  onSwap,
}: Props) {
  const { colors } = useForefeltTheme();
  const comparing = items.length === 2 || showCompareSlot;
  const editable = Boolean(onRemove || onReplace || onRetake);

  if (items.length === 0) return null;

  return (
    <View style={comparing ? styles.compareGrid : styles.singleGrid}>
      {items.map((item, index) => {
        const optionId = item.option?.toLowerCase() ?? null;
        const result = optionId ? resultByOption?.[optionId] : null;
        const selected = optionId !== null && selectedOption === optionId;
        const source = item.uri ?? item.url;
        const presentationLabel = labelForOption(item.option, labelStyle);

        return (
          <Pressable
            accessibilityLabel={presentationLabel ? `${presentationLabel} photo` : 'Photo'}
            accessibilityRole={onPressOption && optionId ? 'button' : 'image'}
            accessibilityState={selected ? { selected: true } : undefined}
            disabled={!editable && (!onPressOption || !optionId)}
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
            {presentationLabel ? (
              <View style={[styles.badge, { backgroundColor: colors.canvas }]}>
                <Text style={[styles.badgeText, { color: colors.text }]}>{presentationLabel}</Text>
              </View>
            ) : null}
            {result ? (
              <View style={styles.result}>
                <Text style={styles.resultPercentage}>{result.percentage}%</Text>
                <Text style={styles.resultCount}>{result.count} chose {result.label}</Text>
              </View>
            ) : null}
            {editable ? (
              <Pressable
                accessibilityLabel={`Edit ${presentationLabel ? presentationLabel.toLowerCase() : 'photo'}`}
                accessibilityRole="button"
                onPress={() => openPhotoActions({
                  index,
                  label: presentationLabel,
                  onRemove,
                  onReplace,
                  onRetake,
                })}
                style={[styles.editAction, { backgroundColor: colors.canvas }]}>
                <ForefeltIcon color={colors.text} name={icons.more} size={17} />
              </Pressable>
            ) : null}
          </Pressable>
        );
      })}
      {showCompareSlot && onAddComparison ? (
        <Pressable
          accessibilityLabel="Compare another"
          accessibilityRole="button"
          onPress={onAddComparison}
          style={({ pressed }) => [
            styles.compareItem,
            compact && styles.compareItemCompact,
            styles.compareSlot,
            {
              borderColor: colors.border,
              backgroundColor: colors.surface,
              opacity: pressed ? 0.78 : 1,
            },
          ]}>
          <View style={[styles.comparePlus, { borderColor: colors.border }]}>
            <Text style={[styles.comparePlusText, { color: colors.text }]}>+</Text>
          </View>
          <Text style={[styles.compareSlotTitle, { color: colors.text }]}>Compare</Text>
          <Text style={[styles.compareSlotHint, { color: colors.textSecondary }]}>another</Text>
        </Pressable>
      ) : null}
      {comparing && onSwap ? (
        <Pressable
          accessibilityLabel="Swap choices"
          accessibilityRole="button"
          onPress={onSwap}
          style={[styles.swap, { backgroundColor: colors.inverse }]}>
          <ForefeltIcon color={colors.inverseText} name={icons.swap} size={15} />
        </Pressable>
      ) : null}
    </View>
  );
}

function labelForOption(option: PerceptionMediaOption, labelStyle: 'letters' | 'thisThat') {
  if (!option) return null;
  if (labelStyle === 'letters') return option;
  return option === 'A' ? 'THIS' : 'THAT';
}

function openPhotoActions({
  index,
  label,
  onRemove,
  onReplace,
  onRetake,
}: {
  index: number;
  label: string | null;
  onRemove?: (index: number) => void;
  onReplace?: (index: number) => void;
  onRetake?: (index: number) => void;
}) {
  Alert.alert(label ? `Edit ${label.toLowerCase()}` : 'Edit photo', undefined, [
    ...(onRetake ? [{ text: 'Retake', onPress: () => onRetake(index) }] : []),
    ...(onReplace ? [{ text: 'Replace', onPress: () => onReplace(index) }] : []),
    ...(onRemove ? [{ text: 'Remove', style: 'destructive' as const, onPress: () => onRemove(index) }] : []),
    { text: 'Cancel', style: 'cancel' },
  ]);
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
    fontSize: 12,
    lineHeight: 15,
  },
  editAction: {
    position: 'absolute',
    right: space.sm,
    top: space.sm,
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swap: {
    position: 'absolute',
    alignSelf: 'center',
    left: '50%',
    top: '50%',
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateX: -38 }, { translateY: -18 }],
  },
  compareSlot: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed' },
  comparePlus: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  comparePlusText: { ...type.title, fontSize: 26, lineHeight: 30 },
  compareSlotTitle: { ...type.bodyStrong },
  compareSlotHint: { ...type.caption },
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
