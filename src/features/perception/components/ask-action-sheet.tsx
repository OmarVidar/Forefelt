import { Image } from 'expo-image';
import { memo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { MyAskStatusAction } from '@/features/perception/model';
import { askStatusLabel } from '@/features/perception/my-asks-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { selectionHaptic } from '@/lib/haptics';

export type AskActionSheetTarget = {
  id: string;
  question: string;
  displayContext: string;
  status: string;
  moderationState?: string;
  sampleSize: number;
  targetResponseCount: number;
  notesCount?: number;
  hasVoiceNote?: boolean;
  thumbnailUrl?: string;
};

type BusyAction = MyAskStatusAction | 'delete' | null;

type Props = {
  ask: AskActionSheetTarget | null;
  busyAction: BusyAction;
  showOpenResults?: boolean;
  onClose: () => void;
  onOpenResults?: () => void;
  onChangeStatus: (action: MyAskStatusAction) => void;
  onRevise?: () => void;
  onDelete: () => void;
};

export const AskActionSheet = memo(function AskActionSheet({
  ask,
  busyAction,
  showOpenResults = false,
  onClose,
  onOpenResults,
  onChangeStatus,
  onRevise,
  onDelete,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [confirmDeleteAskId, setConfirmDeleteAskId] = useState<string | null>(null);

  if (!ask) return null;

  const isConfirmingDelete = confirmDeleteAskId === ask.id;
  const busy = busyAction !== null;
  const isLive = ask.status === 'collecting';
  const isPaused = ask.status === 'cancelled';
  const hasAnySignal = ask.sampleSize > 0 || (ask.notesCount ?? 0) > 0;
  const canResume =
    isPaused
    && ask.sampleSize < ask.targetResponseCount
    && (ask.moderationState ?? 'approved') === 'approved';
  const canFinishEarly = (isLive || isPaused) && hasAnySignal;

  const dismiss = () => {
    if (busy) return;
    setConfirmDeleteAskId(null);
    onClose();
  };

  return (
    <Modal
      animationType="none"
      hardwareAccelerated
      navigationBarTranslucent
      onRequestClose={dismiss}
      statusBarTranslucent
      transparent
      visible>
      <View style={styles.modalRoot}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
          exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
          style={styles.backdrop}>
          <Pressable
            accessibilityLabel="Close ask actions"
            accessibilityRole="button"
            disabled={busy}
            onPress={dismiss}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          entering={
            reducedMotion
              ? undefined
              : SlideInDown.springify().damping(24).stiffness(280).mass(0.82)
          }
          exiting={reducedMotion ? undefined : SlideOutDown.duration(motion.duration.fast)}
          renderToHardwareTextureAndroid
          style={[
            styles.sheet,
            {
              backgroundColor: colors.elevated,
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
              paddingBottom: Math.max(insets.bottom, space.md) + space.sm,
            },
          ]}>
          <View style={styles.grabberWrap}>
            <View
              style={[
                styles.grabber,
                {
                  backgroundColor: isDark
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(0,0,0,0.16)',
                },
              ]}
            />
          </View>

          <View style={[styles.previewRow, { borderBottomColor: colors.hairline }]}>
            {ask.thumbnailUrl ? (
              <Image
                contentFit="cover"
                source={{ uri: ask.thumbnailUrl }}
                style={[styles.previewThumb, { backgroundColor: colors.surface }]}
              />
            ) : ask.hasVoiceNote ? (
              <View
                style={[
                  styles.previewThumb,
                  styles.previewBadgeIcon,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}>
                <ForefeltIcon color={colors.text} name={icons.waveform} size={20} />
              </View>
            ) : null}
            <View style={styles.previewCopy}>
              <Text numberOfLines={2} style={[styles.previewQuestion, { color: colors.text }]}>
                {ask.question}
              </Text>
              <Text numberOfLines={1} style={[styles.previewMeta, { color: colors.textSecondary }]}>
                {askStatusLabel(ask.status)} · {ask.sampleSize} / {ask.targetResponseCount}
                {ask.displayContext ? ` · ${ask.displayContext}` : ''}
              </Text>
            </View>
          </View>

          {isConfirmingDelete ? (
            <Animated.View
              entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
              style={styles.confirmBox}>
              <Text style={[styles.confirmTitle, { color: colors.text }]}>
                Delete this ask?
              </Text>
              <Text style={[styles.confirmBody, { color: colors.textSecondary }]}>
                {hasAnySignal
                  ? 'This removes the ask and every response and voice note collected on it. This cannot be undone.'
                  : 'Nobody has responded yet. Deleting this removes it immediately and refunds the credits you spent.'}
              </Text>
              <View style={styles.confirmActions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    selectionHaptic();
                    setConfirmDeleteAskId(null);
                  }}
                  style={({ pressed }) => [
                    styles.confirmSecondary,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.confirmSecondaryLabel, { color: colors.text }]}>
                    Keep it
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    selectionHaptic();
                    onDelete();
                  }}
                  style={({ pressed }) => [
                    styles.confirmDanger,
                    { backgroundColor: colors.danger },
                    pressed && styles.pressed,
                  ]}>
                  {busyAction === 'delete' ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.confirmDangerLabel}>Delete ask</Text>
                  )}
                </Pressable>
              </View>
            </Animated.View>
          ) : (
            <View style={styles.actionGroup}>
              {showOpenResults && onOpenResults ? (
                <SheetRow
                  disabled={busy}
                  icon={icons.chevronRight}
                  label="Open results"
                  onPress={() => {
                    selectionHaptic();
                    onOpenResults();
                  }}
                  subtitle="See vote breakdown and voice takes"
                />
              ) : null}

              {isLive ? (
                <SheetRow
                  busy={busyAction === 'pause'}
                  disabled={busy}
                  icon={icons.pause}
                  label="Pause collecting"
                  onPress={() => {
                    selectionHaptic();
                    onChangeStatus('pause');
                  }}
                  subtitle="Takes it out of the queue · Resume anytime"
                />
              ) : null}

              {canResume ? (
                <SheetRow
                  busy={busyAction === 'resume'}
                  disabled={busy}
                  icon={icons.play}
                  label="Resume collecting"
                  onPress={() => {
                    selectionHaptic();
                    onChangeStatus('resume');
                  }}
                  subtitle="Put this ask back in front of people"
                />
              ) : null}

              {canFinishEarly ? (
                <SheetRow
                  busy={busyAction === 'complete'}
                  disabled={busy}
                  icon={icons.check}
                  label="Finish now"
                  onPress={() => {
                    selectionHaptic();
                    onChangeStatus('complete');
                  }}
                  subtitle="Close collecting and keep the signal you have"
                />
              ) : null}

              {onRevise ? (
                <SheetRow
                  disabled={busy}
                  icon={icons.edit}
                  label="Try another version"
                  onPress={() => {
                    selectionHaptic();
                    onRevise();
                  }}
                  subtitle="Test a tweak while keeping this read"
                />
              ) : null}

              <SheetRow
                danger
                disabled={busy}
                icon={icons.delete}
                label="Delete ask"
                onPress={() => {
                  selectionHaptic();
                  setConfirmDeleteAskId(ask.id);
                }}
                subtitle={hasAnySignal ? 'Removes this ask and its takes' : 'Removes ask & refunds credits'}
              />
            </View>
          )}

          {!isConfirmingDelete ? (
            <Pressable
              accessibilityLabel="Cancel"
              accessibilityRole="button"
              disabled={busy}
              onPress={dismiss}
              style={({ pressed }) => [
                styles.cancelButton,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.cancelLabel, { color: colors.text }]}>Cancel</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
});

function SheetRow({
  busy = false,
  danger = false,
  disabled = false,
  icon,
  label,
  onPress,
  subtitle,
}: {
  busy?: boolean;
  danger?: boolean;
  disabled?: boolean;
  icon: (typeof icons)[keyof typeof icons];
  label: string;
  onPress: () => void;
  subtitle?: string;
}) {
  const { colors } = useForefeltTheme();
  const tone = danger ? colors.danger : colors.text;

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.surface, borderColor: colors.border },
        disabled && !busy && styles.disabled,
        pressed && styles.pressed,
      ]}>
      <View
        style={[
          styles.rowIcon,
          { backgroundColor: colors.canvas, borderColor: colors.border },
        ]}>
        {busy ? (
          <ActivityIndicator color={tone} size="small" />
        ) : (
          <ForefeltIcon color={tone} name={icon} size={18} />
        )}
      </View>
      <View style={styles.rowCopy}>
        <Text style={[styles.rowLabel, { color: tone }]}>{label}</Text>
        {subtitle ? (
          <Text numberOfLines={1} style={[styles.rowSubtitle, { color: colors.textSecondary }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.44)',
  },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.xs,
    gap: space.md,
  },
  grabberWrap: {
    alignItems: 'center',
    paddingVertical: space.xs,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingBottom: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  previewThumb: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
  },
  previewBadgeIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  previewCopy: {
    flex: 1,
    gap: 3,
  },
  previewQuestion: {
    ...type.bodyStrong,
    fontSize: 16,
    lineHeight: 21,
  },
  previewMeta: {
    ...type.caption,
  },
  actionGroup: {
    gap: space.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 58,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowLabel: {
    ...type.bodyStrong,
    fontSize: 16,
    lineHeight: 20,
  },
  rowSubtitle: {
    ...type.caption,
    fontSize: 12.5,
    lineHeight: 16,
  },
  cancelButton: {
    height: 52,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelLabel: {
    ...type.bodyStrong,
    fontSize: 16,
  },
  confirmBox: {
    gap: space.md,
    paddingTop: space.xs,
  },
  confirmTitle: {
    ...type.title,
    fontSize: 24,
    lineHeight: 28,
  },
  confirmBody: {
    ...type.body,
    fontSize: 15.5,
    lineHeight: 22,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: space.sm,
    marginTop: space.xs,
  },
  confirmSecondary: {
    flex: 1,
    height: 52,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmSecondaryLabel: {
    ...type.bodyStrong,
    fontSize: 16,
  },
  confirmDanger: {
    flex: 1,
    height: 52,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDangerLabel: {
    ...type.bodyStrong,
    fontSize: 16,
    color: '#FFFFFF',
  },
  pressed: {
    opacity: opacity.pressed,
  },
  disabled: {
    opacity: opacity.disabled,
  },
});
