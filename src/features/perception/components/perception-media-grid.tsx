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
  const twoChoices = items.length === 2;
  const editable = Boolean(onRemove || onReplace || onRetake);
  const canSwap = Boolean(onSwap && items.length === 2);

  if (items.length === 0) return null;

  return (
    <View style={[comparing ? styles.compareGrid : styles.singleGrid, compact && styles.gridCompact]}>
      {items.map((item, index) => {
        const optionId = item.option?.toLowerCase() ?? null;
        const result = optionId ? resultByOption?.[optionId] : null;
        const selected = optionId !== null && selectedOption === optionId;
        const source = item.uri ?? item.url;
        const presentationLabel = twoChoices ? labelForOption(item.option, labelStyle) : null;
        const openActions = () =>
          openPhotoActions({
            index,
            label: presentationLabel,
            onRemove,
            onReplace,
            onRetake,
            onSwap: canSwap ? onSwap : undefined,
          });
        const accessibilityActions = [
          ...(onRetake ? [{ name: 'retake', label: 'Retake' }] : []),
          ...(onReplace ? [{ name: 'replace', label: 'Replace' }] : []),
          ...(onRemove ? [{ name: 'remove', label: 'Remove' }] : []),
          ...(canSwap ? [{ name: 'swap', label: 'Swap choices' }] : []),
        ];

        return (
          <Pressable
            accessibilityLabel={presentationLabel ? `${presentationLabel} photo` : 'Photo'}
            accessibilityRole={onPressOption && optionId ? 'button' : editable ? 'button' : 'image'}
            accessibilityHint={editable ? 'Tap or long press for editing actions.' : undefined}
            accessibilityState={selected ? { selected: true } : undefined}
            accessibilityActions={accessibilityActions}
            disabled={!editable && (!onPressOption || !optionId)}
            key={item.id}
            onAccessibilityAction={(event) => {
              switch (event.nativeEvent.actionName) {
                case 'retake':
                  onRetake?.(index);
                  break;
                case 'replace':
                  onReplace?.(index);
                  break;
                case 'remove':
                  onRemove?.(index);
                  break;
                case 'swap':
                  onSwap?.();
                  break;
                default:
                  break;
              }
            }}
            onLongPress={editable ? openActions : undefined}
            onPress={() => {
              if (onPressOption && optionId) {
                onPressOption(optionId);
                return;
              }
              if (editable) openActions();
            }}
            style={({ pressed }) => [
              comparing ? styles.compareItem : styles.singleItem,
              showCompareSlot && items.length === 1 && styles.primaryCompareItem,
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
            styles.ghostCompareItem,
            compact && styles.compareItemCompact,
            styles.compareSlot,
            {
              borderColor: colors.hairline,
              backgroundColor: 'transparent',
              opacity: pressed ? 0.78 : 1,
            },
          ]}>
          <View style={[styles.comparePlus, { borderColor: colors.border }]}>
            <Text style={[styles.comparePlusText, { color: colors.text }]}>+</Text>
          </View>
          <Text style={[styles.compareSlotTitle, { color: colors.text }]}>Compare</Text>
        </Pressable>
      ) : null}
      {twoChoices && canSwap ? (
        <Pressable
          accessibilityHint="Swaps THIS and THAT."
          accessibilityLabel="Swap choices"
          accessibilityRole="button"
          onPress={onSwap}
          style={[
            styles.orBadge,
            { backgroundColor: colors.canvas, borderColor: colors.border },
          ]}>
          <Text style={[styles.orText, { color: colors.text }]}>OR</Text>
          <ForefeltIcon color={colors.text} name={icons.swap} size={12} />
        </Pressable>
      ) : twoChoices ? (
        <View
          accessibilityLabel="or"
          accessible
          style={[
            styles.orBadge,
            styles.orBadgeStatic,
            { backgroundColor: colors.canvas, borderColor: colors.border },
          ]}>
          <Text style={[styles.orText, { color: colors.text }]}>OR</Text>
        </View>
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
  onSwap,
}: {
  index: number;
  label: string | null;
  onRemove?: (index: number) => void;
  onReplace?: (index: number) => void;
  onRetake?: (index: number) => void;
  onSwap?: () => void;
}) {
  Alert.alert(label ? `Edit ${label.toLowerCase()}` : 'Edit photo', undefined, [
    ...(onRetake ? [{ text: 'Retake', onPress: () => onRetake(index) }] : []),
    ...(onReplace ? [{ text: 'Replace', onPress: () => onReplace(index) }] : []),
    ...(onSwap ? [{ text: 'Swap choices', onPress: onSwap }] : []),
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
    gap: 10,
    position: 'relative',
  },
  gridCompact: {
    gap: space.xs,
  },
  singleItem: {
    minHeight: 348,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  compareItem: {
    flex: 1,
    minHeight: 272,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  primaryCompareItem: {
    flex: 2.7,
  },
  ghostCompareItem: {
    flex: 1,
  },
  singleItemCompact: {
    minHeight: 112,
  },
  compareItemCompact: {
    minHeight: 112,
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
    left: space.sm,
    top: space.sm,
    minWidth: 44,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  badgeText: {
    ...type.bodyStrong,
    fontSize: 12,
    lineHeight: 15,
  },
  orBadge: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    minWidth: 42,
    height: 32,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 3,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
    transform: [{ translateX: -21 }, { translateY: -16 }],
    zIndex: 2,
  },
  orBadgeStatic: {
    opacity: 0.88,
  },
  orText: {
    ...type.eyebrow,
    fontSize: 9,
    lineHeight: 11,
  },
  compareSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  comparePlus: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  comparePlusText: { ...type.title, fontSize: 25, lineHeight: 28 },
  compareSlotTitle: { ...type.caption },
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
