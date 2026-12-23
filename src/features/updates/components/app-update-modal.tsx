import { memo, useEffect } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ZoomIn,
  ZoomOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { ForefeltMark } from '@/components/core/forefelt-mark';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type {
  AppUpdatePhase,
  AppUpdateServerConfig,
  ResolvedGitHubRelease,
  UpdateDownloadProgress,
} from '@/features/updates/model';
import { formatMegabytes, formatSpeed } from '@/features/updates/update-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { selectionHaptic } from '@/lib/haptics';

type Props = {
  phase: AppUpdatePhase;
  config: AppUpdateServerConfig | null;
  resolvedRelease: ResolvedGitHubRelease | null;
  isMandatory: boolean;
  progress: UpdateDownloadProgress;
  downloadedBytes: number | null;
  statusHint: string | null;
  errorMessage: string | null;
  onStartUpdate: () => void;
  onInstall: () => void;
  onCancelDownload: () => void;
  onLater: () => void;
  onOpenGitHub: () => void;
};

export const AppUpdateModal = memo(function AppUpdateModal({
  phase,
  config,
  resolvedRelease,
  isMandatory,
  progress,
  downloadedBytes,
  statusHint,
  errorMessage,
  onStartUpdate,
  onInstall,
  onCancelDownload,
  onLater,
  onOpenGitHub,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const barProgress = useSharedValue(0);

  useEffect(() => {
    const target =
      phase === 'ready' || phase === 'permission_required'
        ? 1
        : phase === 'downloading'
          ? Math.max(0.02, Math.min(1, progress.fraction))
          : 0;

    if (reducedMotion) {
      barProgress.value = target;
    } else {
      barProgress.value = withTiming(target, {
        duration: 180,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [barProgress, phase, progress.fraction, reducedMotion]);

  const progressBarStyle = useAnimatedStyle(() => ({
    width: `${Math.round(barProgress.value * 1000) / 10}%`,
  }));

  if (phase === 'hidden' || !config) return null;

  const canDismissWithBack =
    !isMandatory && (phase === 'available' || phase === 'ready' || phase === 'error');
  const displayVersion = config.latestVersion.startsWith('v')
    ? config.latestVersion
    : `v${config.latestVersion}`;
  const notesText = (resolvedRelease?.releaseNotes || config.releaseNotes).trim();
  const speedText = formatSpeed(progress.bytesPerSecond);

  const handleRequestClose = () => {
    if (phase === 'downloading' || phase === 'resolving') {
      onCancelDownload();
      return;
    }
    if (canDismissWithBack) {
      onLater();
    }
  };

  return (
    <Modal
      animationType="none"
      hardwareAccelerated
      navigationBarTranslucent
      onRequestClose={handleRequestClose}
      statusBarTranslucent
      transparent
      visible>
      <View style={styles.root}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
          exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
          style={styles.backdrop}>
          <Pressable
            accessibilityLabel="Dismiss update prompt"
            accessibilityRole="button"
            disabled={!canDismissWithBack}
            onPress={() => {
              if (!canDismissWithBack) return;
              selectionHaptic();
              onLater();
            }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          entering={
            reducedMotion
              ? undefined
              : ZoomIn.duration(230).easing(Easing.out(Easing.cubic))
          }
          exiting={reducedMotion ? undefined : ZoomOut.duration(150)}
          renderToHardwareTextureAndroid
          style={[
            styles.card,
            {
              backgroundColor: colors.elevated,
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
            },
          ]}>
          <View style={styles.headerRow}>
            <View
              style={[
                styles.markBadge,
                {
                  backgroundColor: colors.canvas,
                  borderColor: colors.border,
                },
              ]}>
              <ForefeltMark size={24} />
            </View>

            <View style={styles.badgeRow}>
              <View
                style={[
                  styles.versionPill,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}>
                <Text style={[styles.versionPillText, { color: colors.accent }]}>
                  {displayVersion}
                </Text>
              </View>
              {isMandatory ? (
                <View
                  style={[
                    styles.requiredPill,
                    {
                      backgroundColor: isDark
                        ? 'rgba(208,185,154,0.14)'
                        : 'rgba(181,148,104,0.14)',
                      borderColor: isDark
                        ? 'rgba(208,185,154,0.34)'
                        : 'rgba(181,148,104,0.34)',
                    },
                  ]}>
                  <Text style={[styles.requiredPillText, { color: colors.accent }]}>
                    REQUIRED
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.copyBlock}>
            <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>
              {phase === 'ready'
                ? 'Ready to install'
                : phase === 'permission_required'
                  ? 'Allow installs from Forefelt'
                  : phase === 'downloading'
                    ? 'Downloading update'
                    : phase === 'verifying'
                      ? 'Verifying package'
                      : phase === 'resolving'
                        ? 'Finding release'
                        : config.title}
            </Text>

            <Text
              maxFontSizeMultiplier={1.3}
              style={[styles.subtitle, { color: colors.textSecondary }]}>
              {phase === 'ready'
                ? statusHint
                  || `Forefelt ${config.latestVersion}${downloadedBytes ? ` · ${formatMegabytes(downloadedBytes)}` : ''} is verified and waiting for your tap.`
                : phase === 'permission_required'
                  ? statusHint
                    || 'Enable "Allow from this source" in Android Settings, then return here and tap Install update.'
                  : phase === 'downloading'
                    ? 'Pulling the release straight from GitHub. Keep Forefelt open until it finishes.'
                    : phase === 'verifying'
                      ? 'Checking package signature and integrity before installing.'
                      : phase === 'resolving'
                        ? `Resolving ${config.githubReleaseTag === 'latest' ? 'latest release' : config.githubReleaseTag} from GitHub...`
                        : phase === 'error'
                          ? errorMessage || 'Something interrupted the update.'
                          : config.message}
            </Text>
          </View>

          {phase === 'available' && notesText.length > 0 ? (
            <View
              style={[
                styles.notesBox,
                {
                  backgroundColor: colors.canvas,
                  borderColor: colors.hairline,
                },
              ]}>
              <Text style={[styles.notesEyebrow, { color: colors.textTertiary }]}>
                WHAT&apos;S NEW
              </Text>
              <ScrollView
                bounces={false}
                showsVerticalScrollIndicator={false}
                style={styles.notesScroll}>
                <Text style={[styles.notesBody, { color: colors.textSecondary }]}>
                  {notesText}
                </Text>
              </ScrollView>
            </View>
          ) : null}

          {phase === 'resolving' || phase === 'verifying' ? (
            <View
              style={[
                styles.progressPanel,
                {
                  backgroundColor: colors.canvas,
                  borderColor: colors.hairline,
                },
              ]}>
              <ActivityIndicator color={colors.text} size="small" />
              <Text style={[styles.progressMeta, { color: colors.textSecondary }]}>
                {phase === 'resolving'
                  ? 'Fetching GitHub release asset...'
                  : 'Verifying APK checksum and package...'}
              </Text>
            </View>
          ) : null}

          {phase === 'downloading' ? (
            <View
              style={[
                styles.downloadPanel,
                {
                  backgroundColor: colors.canvas,
                  borderColor: colors.hairline,
                },
              ]}>
              <View style={styles.downloadStatsRow}>
                <Text style={[styles.percentText, { color: colors.text }]}>
                  {progress.totalBytes ? `${progress.percent}%` : formatMegabytes(progress.bytesWritten)}
                </Text>
                <Text style={[styles.downloadBytesText, { color: colors.textSecondary }]}>
                  {progress.totalBytes
                    ? `${formatMegabytes(progress.bytesWritten)} / ${formatMegabytes(progress.totalBytes)}`
                    : 'Downloading...'}
                  {speedText ? ` · ${speedText}` : ''}
                </Text>
              </View>
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: isDark ? '#20201E' : colors.surface },
                ]}>
                <Animated.View
                  style={[
                    styles.progressFill,
                    { backgroundColor: colors.inverse },
                    progressBarStyle,
                  ]}
                />
              </View>
            </View>
          ) : null}

          {phase === 'ready' ? (
            <View
              style={[
                styles.readyPanel,
                {
                  backgroundColor: colors.canvas,
                  borderColor: isDark ? 'rgba(208,185,154,0.28)' : colors.border,
                },
              ]}>
              <View
                style={[
                  styles.readyCheckCircle,
                  { backgroundColor: colors.inverse },
                ]}>
                <ForefeltIcon color={colors.inverseText} name={icons.check} size={15} weight="bold" />
              </View>
              <View style={styles.readyCopy}>
                <Text numberOfLines={1} style={[styles.readyTitle, { color: colors.text }]}>
                  {resolvedRelease?.assetName ?? `Forefelt ${config.latestVersion}`}
                </Text>
                <Text numberOfLines={1} style={[styles.readyMeta, { color: colors.textSecondary }]}>
                  Verified package
                  {downloadedBytes ? ` · ${formatMegabytes(downloadedBytes)}` : ''}
                </Text>
              </View>
            </View>
          ) : null}

          <View style={styles.actions}>
            {phase === 'available' ? (
              <>
                <Pressable
                  accessibilityLabel="Update now"
                  accessibilityRole="button"
                  onPress={() => {
                    selectionHaptic();
                    onStartUpdate();
                  }}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <ForefeltIcon
                    color={colors.inverseText}
                    name={icons.download}
                    size={18}
                    weight="semibold"
                  />
                  <Text style={[styles.primaryLabel, { color: colors.inverseText }]}>
                    {Platform.OS === 'ios' ? 'Get update' : 'Update'}
                  </Text>
                </Pressable>

                {!isMandatory ? (
                  <Pressable
                    accessibilityLabel="Later"
                    accessibilityRole="button"
                    onPress={() => {
                      selectionHaptic();
                      onLater();
                    }}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.secondaryLabel, { color: colors.textSecondary }]}>
                      Later
                    </Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}

            {phase === 'resolving' || phase === 'downloading' ? (
              <Pressable
                accessibilityLabel="Cancel download"
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  onCancelDownload();
                }}
                style={({ pressed }) => [
                  styles.ghostOutlineButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.ghostOutlineLabel, { color: colors.text }]}>
                  Cancel download
                </Text>
              </Pressable>
            ) : null}

            {phase === 'ready' ? (
              <>
                <Pressable
                  accessibilityLabel="Install update"
                  accessibilityRole="button"
                  onPress={() => {
                    selectionHaptic();
                    onInstall();
                  }}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.primaryLabel, { color: colors.inverseText }]}>
                    Install update
                  </Text>
                </Pressable>

                {!isMandatory ? (
                  <Pressable
                    accessibilityLabel="Later"
                    accessibilityRole="button"
                    onPress={() => {
                      selectionHaptic();
                      onLater();
                    }}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.secondaryLabel, { color: colors.textSecondary }]}>
                      Later
                    </Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}

            {phase === 'permission_required' ? (
              <>
                <Pressable
                  accessibilityLabel="Open install permission settings"
                  accessibilityRole="button"
                  onPress={() => {
                    selectionHaptic();
                    onInstall();
                  }}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.primaryLabel, { color: colors.inverseText }]}>
                    Open Settings
                  </Text>
                </Pressable>

                {!isMandatory ? (
                  <Pressable
                    accessibilityLabel="Later"
                    accessibilityRole="button"
                    onPress={() => {
                      selectionHaptic();
                      onLater();
                    }}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.secondaryLabel, { color: colors.textSecondary }]}>
                      Later
                    </Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}

            {phase === 'error' ? (
              <>
                <Pressable
                  accessibilityLabel="Try again"
                  accessibilityRole="button"
                  onPress={() => {
                    selectionHaptic();
                    onStartUpdate();
                  }}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.primaryLabel, { color: colors.inverseText }]}>
                    Try again
                  </Text>
                </Pressable>

                <View style={styles.errorSecondaryRow}>
                  <Pressable
                    accessibilityLabel="Open release on GitHub"
                    accessibilityRole="button"
                    onPress={() => {
                      selectionHaptic();
                      onOpenGitHub();
                    }}
                    style={({ pressed }) => [
                      styles.secondaryInlineButton,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.secondaryLabel, { color: colors.accent }]}>
                      Open on GitHub
                    </Text>
                  </Pressable>

                  {!isMandatory ? (
                    <Pressable
                      accessibilityLabel="Later"
                      accessibilityRole="button"
                      onPress={() => {
                        selectionHaptic();
                        onLater();
                      }}
                      style={({ pressed }) => [
                        styles.secondaryInlineButton,
                        pressed && styles.pressed,
                      ]}>
                      <Text style={[styles.secondaryLabel, { color: colors.textSecondary }]}>
                        Later
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </>
            ) : null}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.64)',
  },
  card: {
    width: '100%',
    maxWidth: 364,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.lg,
    gap: space.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  markBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  versionPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  versionPillText: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 14,
    letterSpacing: -0.1,
  },
  requiredPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  requiredPillText: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    lineHeight: 13,
    letterSpacing: 0.9,
  },
  copyBlock: {
    gap: 6,
  },
  title: {
    fontFamily: fonts.semibold,
    fontSize: 23,
    lineHeight: 28,
    letterSpacing: -0.55,
  },
  subtitle: {
    ...type.body,
    fontSize: 14.5,
    lineHeight: 20.5,
  },
  notesBox: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: 6,
  },
  notesEyebrow: {
    ...type.eyebrow,
    fontSize: 10,
  },
  notesScroll: {
    maxHeight: 108,
  },
  notesBody: {
    ...type.caption,
    fontSize: 13,
    lineHeight: 18.5,
  },
  progressPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
  },
  progressMeta: {
    ...type.caption,
    flex: 1,
  },
  downloadPanel: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    gap: space.sm,
  },
  downloadStatsRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  percentText: {
    fontFamily: fonts.semibold,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  downloadBytesText: {
    ...type.caption,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  readyPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
  },
  readyCheckCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyCopy: {
    flex: 1,
    gap: 2,
  },
  readyTitle: {
    ...type.bodyStrong,
    fontSize: 14,
    lineHeight: 18,
  },
  readyMeta: {
    ...type.caption,
    fontSize: 12,
    lineHeight: 16,
  },
  actions: {
    gap: space.xs,
    marginTop: 2,
  },
  primaryButton: {
    height: 50,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  primaryLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.15,
  },
  secondaryButton: {
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryLabel: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    lineHeight: 19,
  },
  ghostOutlineButton: {
    height: 48,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostOutlineLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 19,
  },
  errorSecondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
  },
  secondaryInlineButton: {
    minHeight: 42,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
