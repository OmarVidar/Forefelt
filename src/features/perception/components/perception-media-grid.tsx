import { Image } from 'expo-image';
import { useEffect } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  FadeIn,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { motion, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { PerceptionMediaOption } from '@/features/perception/model';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

export type PerceptionMediaGridItem = {
  id: string;
  uri?: string;
  url?: string;
  width: number;
  height: number;
  option: PerceptionMediaOption;
};

type ComparisonMode = 'compose' | 'review' | 'judge' | 'result' | 'waiting';

type Props = {
  compact?: boolean;
  items: PerceptionMediaGridItem[];
  labelStyle?: 'letters' | 'thisThat';
  mode?: ComparisonMode;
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
  mode = 'compose',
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
  const { height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const comparing = items.length === 2 || showCompareSlot;
  const editable = Boolean(onRemove || onReplace || onRetake);
  const canSwap = Boolean(onSwap && items.length === 2);
  const hasResult = Boolean(resultByOption && Object.keys(resultByOption).length > 0);
  const topCount = hasResult
    ? Math.max(...Object.values(resultByOption ?? {}).map((result) => result.count))
    : 0;
  const surfaceHeight = compact
    ? Math.max(96, Math.min(118, windowHeight * 0.15))
    : mode === 'judge'
      ? Math.max(300, Math.min(390, windowHeight * 0.44))
      : mode === 'result' || mode === 'waiting'
        ? Math.max(260, Math.min(330, windowHeight * 0.36))
        : mode === 'review'
          ? Math.max(230, Math.min(290, windowHeight * 0.32))
          : comparing
            ? Math.max(250, Math.min(315, windowHeight * 0.35))
            : Math.max(280, Math.min(360, windowHeight * 0.4));

  if (items.length === 0) return null;

  return (
    <View
      accessibilityLabel={comparing ? 'THIS or THAT comparison' : 'Decision photo'}
      style={[
        comparing ? styles.compareGrid : styles.singleGrid,
        compact && styles.gridCompact,
      ]}>
      {items.map((item, index) => {
        const optionId = item.option?.toLowerCase() ?? null;
        const result = optionId ? resultByOption?.[optionId] : undefined;
        const selected = optionId !== null && selectedOption === optionId;
        const dimmed = Boolean(
          (selectedOption && optionId !== selectedOption) ||
          (result && topCount > 0 && result.count < topCount),
        );
        const source = item.uri ?? item.url;
        const presentationLabel = labelForOption(item.option, labelStyle)
          ?? (showCompareSlot && index === 0 && labelStyle === 'thisThat' ? 'THIS' : null);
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
          <ComparisonSurface
            accessibilityActions={accessibilityActions}
            accessibilityHint={editable ? 'Long press for editing actions.' : undefined}
            accessibilityLabel={presentationLabel ? `${presentationLabel} photo` : 'Photo'}
            comparing={comparing}
            dimmed={dimmed}
            editable={editable}
            key={item.id}
            onAccessibilityAction={(actionName) => {
              switch (actionName) {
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
            onPress={optionId && onPressOption ? () => onPressOption(optionId) : undefined}
            primaryComparison={showCompareSlot && items.length === 1}
            result={result}
            selected={selected}
            source={source}
            presentationLabel={presentationLabel}
            surfaceHeight={surfaceHeight}
          />
        );
      })}

      {showCompareSlot && onAddComparison ? (
        <Animated.View
          layout={reducedMotion
            ? undefined
            : LinearTransition.springify()
              .damping(motion.spring.soft.damping)
              .stiffness(motion.spring.soft.stiffness)}
          style={[styles.surfaceWrap, styles.ghostCompareWrap, { height: surfaceHeight }]}>
          <Pressable
            accessibilityHint="Adds a second photo beside this one."
            accessibilityLabel="Compare another"
            accessibilityRole="button"
            onPress={onAddComparison}
            style={({ pressed }) => [
              styles.surface,
              styles.compareSlot,
              {
                borderColor: colors.border,
                backgroundColor: colors.surface,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <View style={[styles.ghostPlane, { borderColor: colors.hairline }]} />
            <View style={styles.ghostLabel}>
              <Text style={[styles.ghostLabelText, { color: colors.textSecondary }]}>THAT</Text>
            </View>
            <View style={[styles.comparePlus, { backgroundColor: colors.inverse }]}>
              <Text style={[styles.comparePlusText, { color: colors.inverseText }]}>+</Text>
            </View>
            <Text style={[styles.compareSlotTitle, { color: colors.text }]}>Compare</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {comparing ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.hinge,
            showCompareSlot && items.length === 1 ? styles.hingeAsymmetric : styles.hingeCentered,
          ]}>
          {canSwap ? (
            <Pressable
              accessibilityHint="Swaps THIS and THAT."
              accessibilityLabel="Swap choices"
              accessibilityRole="button"
              onPress={onSwap}
              style={styles.hingePressable}>
              <ForefeltMaterial interactive materialStyle="regular" style={styles.hingeMaterial}>
                <Text style={[styles.orText, { color: colors.text }]}>OR</Text>
                <ForefeltIcon color={colors.textSecondary} name={icons.swap} size={11} />
              </ForefeltMaterial>
            </Pressable>
          ) : (
            <ForefeltMaterial
              accessibilityLabel="or"
              accessible
              materialStyle="regular"
              style={styles.hingeMaterialStatic}>
              <Text style={[styles.orText, { color: colors.text }]}>OR</Text>
            </ForefeltMaterial>
          )}
        </View>
      ) : null}
    </View>
  );
}

function ComparisonSurface({
  accessibilityActions,
  accessibilityHint,
  accessibilityLabel,
  comparing,
  dimmed,
  editable,
  onAccessibilityAction,
  onLongPress,
  onPress,
  presentationLabel,
  primaryComparison,
  result,
  selected,
  source,
  surfaceHeight,
}: {
  accessibilityActions: { name: string; label: string }[];
  accessibilityHint?: string;
  accessibilityLabel: string;
  comparing: boolean;
  dimmed: boolean;
  editable: boolean;
  onAccessibilityAction: (actionName: string) => void;
  onLongPress?: () => void;
  onPress?: () => void;
  presentationLabel: string | null;
  primaryComparison: boolean;
  result?: { count: number; percentage: number; label: string };
  selected: boolean;
  source?: string;
  surfaceHeight: number;
}) {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    const nextScale = selected ? 1.014 : dimmed ? 0.986 : 1;
    scale.set(reducedMotion ? nextScale : withSpring(nextScale, motion.spring.confident));
  }, [dimmed, reducedMotion, scale, selected]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: dimmed ? 0.72 : 1,
    transform: [{ scale: scale.value }],
  }));
  const resultDescription = result
    ? `${result.percentage} percent, ${result.count} ${result.count === 1 ? 'person' : 'people'}`
    : null;

  return (
    <Animated.View
      layout={reducedMotion
        ? undefined
        : LinearTransition.springify()
          .damping(motion.spring.confident.damping)
          .stiffness(motion.spring.confident.stiffness)}
      style={[
        styles.surfaceWrap,
        comparing ? styles.compareSurfaceWrap : styles.singleSurfaceWrap,
        primaryComparison && styles.primaryCompareWrap,
        { height: surfaceHeight },
        animatedStyle,
      ]}>
      <Pressable
        accessibilityActions={accessibilityActions}
        accessibilityHint={accessibilityHint}
        accessibilityLabel={resultDescription
          ? `${accessibilityLabel}, ${resultDescription}`
          : accessibilityLabel}
        accessibilityRole={onPress ? 'button' : 'image'}
        accessibilityState={onPress ? { selected } : undefined}
        disabled={!editable && !onPress}
        onAccessibilityAction={(event) => onAccessibilityAction(event.nativeEvent.actionName)}
        onLongPress={onLongPress}
        onPress={onPress}
        onPressIn={() => {
          if (!reducedMotion) scale.set(withSpring(0.975, motion.spring.press));
        }}
        onPressOut={() => {
          const nextScale = selected ? 1.014 : dimmed ? 0.986 : 1;
          scale.set(reducedMotion ? nextScale : withSpring(nextScale, motion.spring.confident));
        }}
        style={[
          styles.surface,
          {
            borderColor: selected ? colors.text : colors.border,
            backgroundColor: colors.surface,
          },
        ]}>
        {source ? (
          <Image
            accessibilityIgnoresInvertColors
            contentFit="cover"
            source={{ uri: source }}
            style={StyleSheet.absoluteFill}
            transition={reducedMotion ? 0 : motion.duration.fast}
          />
        ) : null}
        <View pointerEvents="none" style={styles.imageVeil} />
        {presentationLabel ? (
          <View style={styles.attachedLabel}>
            <Text style={styles.attachedLabelText}>{presentationLabel}</Text>
          </View>
        ) : null}
        {result ? (
          <Animated.View
            entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.standard)}
            style={styles.resultRead}>
            <View pointerEvents="none" style={styles.resultVeil} />
            <Text style={styles.resultPercentage}>{result.percentage}%</Text>
            <Text style={styles.resultCount}>
              {result.count} {result.count === 1 ? 'person' : 'people'}
            </Text>
          </Animated.View>
        ) : null}
      </Pressable>
    </Animated.View>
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
    position: 'relative',
  },
  compareGrid: {
    flexDirection: 'row',
    gap: 12,
    position: 'relative',
  },
  gridCompact: {
    gap: space.xs,
  },
  surfaceWrap: {
    minWidth: 0,
  },
  singleSurfaceWrap: {
    width: '100%',
  },
  compareSurfaceWrap: {
    flex: 1,
  },
  primaryCompareWrap: {
    flex: 1.48,
  },
  ghostCompareWrap: {
    flex: 0.62,
  },
  surface: {
    flex: 1,
    minHeight: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  imageVeil: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.045)',
  },
  attachedLabel: {
    position: 'absolute',
    left: 0,
    top: space.md,
    minWidth: 56,
    height: 30,
    borderTopRightRadius: radius.pill,
    borderBottomRightRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
    backgroundColor: 'rgba(5,5,5,0.72)',
  },
  attachedLabelText: {
    ...type.eyebrow,
    color: '#F5F3EE',
    fontSize: 10,
    lineHeight: 12,
  },
  compareSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    borderStyle: 'dashed',
    paddingHorizontal: space.sm,
  },
  ghostPlane: {
    position: 'absolute',
    top: space.md,
    right: -space.xs,
    bottom: space.md,
    width: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopRightRadius: radius.md,
    borderBottomRightRadius: radius.md,
  },
  comparePlus: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.md,
  },
  comparePlusText: {
    ...type.title,
    fontSize: 25,
    lineHeight: 28,
    marginTop: -2,
  },
  compareSlotTitle: {
    ...type.bodyStrong,
    textAlign: 'center',
  },
  ghostLabel: {
    position: 'absolute',
    top: space.md,
    left: space.sm,
  },
  ghostLabelText: {
    ...type.eyebrow,
    fontSize: 9,
    lineHeight: 11,
  },
  hinge: {
    position: 'absolute',
    top: '50%',
    width: 48,
    height: 44,
    marginLeft: -24,
    marginTop: -22,
    zIndex: 4,
  },
  hingeCentered: {
    left: '50%',
  },
  hingeAsymmetric: {
    left: '69%',
  },
  hingePressable: {
    width: 48,
    height: 44,
  },
  hingeMaterial: {
    width: 48,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  hingeMaterialStatic: {
    width: 44,
    height: 36,
    marginLeft: 2,
    marginTop: 4,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orText: {
    ...type.eyebrow,
    fontSize: 9,
    lineHeight: 11,
  },
  resultRead: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 104,
    justifyContent: 'flex-end',
    paddingHorizontal: space.md,
    paddingBottom: space.md,
    overflow: 'hidden',
  },
  resultVeil: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.46)',
  },
  resultPercentage: {
    ...type.title,
    color: '#FFFFFF',
    fontSize: 39,
    lineHeight: 42,
  },
  resultCount: {
    ...type.caption,
    color: 'rgba(255,255,255,0.82)',
  },
});
