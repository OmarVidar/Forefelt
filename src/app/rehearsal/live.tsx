import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { LiveAudioRoute } from '../../../modules/forefelt-speech';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, motion, opacity, palette, radius, space, type } from '@/design/tokens';
import { useActiveVoiceCall } from '@/features/rehearsal/active-voice-call-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { rehearsalHaptic, selectionHaptic } from '@/lib/haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const HANGUP_CRIMSON = '#C93B32';

function callerInitials(name: string) {
  const parts = name
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  const first = parts.at(0);
  const last = parts.at(-1);
  if (!first) return 'F';
  if (parts.length === 1 || !last) return first.slice(0, 1).toUpperCase();
  return `${first.slice(0, 1)}${last.slice(0, 1)}`.toUpperCase();
}

function hexAlpha(hex: string, alphaValue: number) {
  const normalized = hex.replace('#', '');
  if (normalized.length !== 6) return `rgba(245, 243, 238, ${alphaValue})`;
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) {
    return `rgba(245, 243, 238, ${alphaValue})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alphaValue})`;
}

function routeLabel(route: LiveAudioRoute, speakerOn: boolean) {
  if (speakerOn || route === 'speaker') return 'SPEAKER';
  if (route === 'bluetooth') return 'BLUETOOTH';
  if (route === 'headphones') return 'HEADPHONES';
  return 'EARPIECE';
}

function speakerIcon(route: LiveAudioRoute, speakerOn: boolean) {
  if (speakerOn || route === 'speaker') return icons.speaker;
  if (route === 'bluetooth') return icons.bluetooth;
  if (route === 'headphones') return icons.headphones;
  return icons.speakerOff;
}

function speakerControlLabel(route: LiveAudioRoute, speakerOn: boolean) {
  if (speakerOn || route === 'speaker') return 'Speaker';
  if (route === 'bluetooth') return 'Bluetooth';
  if (route === 'headphones') return 'Headphones';
  return 'Speaker';
}

export default function LiveRehearsalScreen() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const {
    active,
    actorAudioLevel,
    ambientTint,
    audioRoute,
    counterpartName,
    counterpartRole,
    endCall,
    ending,
    error,
    muted,
    popOut,
    sessionState,
    speakerOn,
    time,
    toggleMute,
    toggleSpeaker,
  } = useActiveVoiceCall();

  const compact = height < 740;
  const initials = useMemo(() => callerInitials(counterpartName), [counterpartName]);

  const innerRingScale = useSharedValue(1);
  const innerRingOpacity = useSharedValue(0.14);
  const outerRingScale = useSharedValue(1);
  const outerRingOpacity = useSharedValue(0.08);
  const haloOpacity = useSharedValue(0.12);
  const hangupScale = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(innerRingScale);
    cancelAnimation(innerRingOpacity);
    cancelAnimation(outerRingScale);
    cancelAnimation(outerRingOpacity);
    cancelAnimation(haloOpacity);

    if (reducedMotion) {
      innerRingScale.set(1);
      outerRingScale.set(1);
      innerRingOpacity.set(
        withTiming(
          sessionState === 'speaking' ? 0.34 : sessionState === 'hearing' ? 0.24 : 0.14,
          { duration: motion.duration.fast },
        ),
      );
      outerRingOpacity.set(
        withTiming(sessionState === 'ended' ? 0.04 : 0.1, {
          duration: motion.duration.fast,
        }),
      );
      haloOpacity.set(
        withTiming(sessionState === 'speaking' ? 0.22 : 0.12, {
          duration: motion.duration.fast,
        }),
      );
      return;
    }

    if (sessionState === 'connecting') {
      innerRingScale.set(
        withRepeat(
          withSequence(
            withTiming(1.16, { duration: 1050, easing: Easing.out(Easing.cubic) }),
            withTiming(1.0, { duration: 1050, easing: Easing.inOut(Easing.cubic) }),
          ),
          -1,
        ),
      );
      innerRingOpacity.set(
        withRepeat(
          withSequence(
            withTiming(0.28, { duration: 1050 }),
            withTiming(0.08, { duration: 1050 }),
          ),
          -1,
        ),
      );
      outerRingScale.set(
        withRepeat(
          withSequence(
            withTiming(1.34, { duration: 1350, easing: Easing.out(Easing.cubic) }),
            withTiming(1.02, { duration: 750, easing: Easing.inOut(Easing.cubic) }),
          ),
          -1,
        ),
      );
      outerRingOpacity.set(
        withRepeat(
          withSequence(
            withTiming(0.16, { duration: 1050 }),
            withTiming(0.03, { duration: 1050 }),
          ),
          -1,
        ),
      );
      haloOpacity.set(withTiming(0.14, { duration: motion.duration.standard }));
      return;
    }

    if (sessionState === 'thinking') {
      innerRingScale.set(
        withRepeat(
          withSequence(
            withTiming(1.07, { duration: 720, easing: Easing.inOut(Easing.sin) }),
            withTiming(1.0, { duration: 720, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
        ),
      );
      innerRingOpacity.set(withTiming(0.24, { duration: motion.duration.standard }));
      outerRingScale.set(withTiming(1.12, { duration: motion.duration.standard }));
      outerRingOpacity.set(withTiming(0.1, { duration: motion.duration.standard }));
      haloOpacity.set(withTiming(0.16, { duration: motion.duration.standard }));
      return;
    }

    if (sessionState === 'hearing' && !muted) {
      innerRingScale.set(withSpring(1.07, motion.spring.soft));
      innerRingOpacity.set(withTiming(0.26, { duration: motion.duration.fast }));
      outerRingScale.set(withSpring(1.18, motion.spring.soft));
      outerRingOpacity.set(withTiming(0.12, { duration: motion.duration.standard }));
      haloOpacity.set(withTiming(0.18, { duration: motion.duration.standard }));
      return;
    }

    if (sessionState === 'speaking') {
      return;
    }

    innerRingScale.set(withSpring(1.0, motion.spring.soft));
    innerRingOpacity.set(
      withTiming(sessionState === 'ended' ? 0.05 : 0.14, {
        duration: motion.duration.standard,
      }),
    );
    outerRingScale.set(withSpring(1.0, motion.spring.soft));
    outerRingOpacity.set(
      withTiming(sessionState === 'ended' ? 0.03 : 0.07, {
        duration: motion.duration.standard,
      }),
    );
    haloOpacity.set(
      withTiming(sessionState === 'ended' ? 0.04 : 0.11, {
        duration: motion.duration.standard,
      }),
    );

    return () => {
      cancelAnimation(innerRingScale);
      cancelAnimation(innerRingOpacity);
      cancelAnimation(outerRingScale);
      cancelAnimation(outerRingOpacity);
      cancelAnimation(haloOpacity);
    };
  }, [
    haloOpacity,
    innerRingOpacity,
    innerRingScale,
    muted,
    outerRingOpacity,
    outerRingScale,
    reducedMotion,
    sessionState,
  ]);

  useEffect(() => {
    if (sessionState !== 'speaking' || reducedMotion) return;
    const energy = Math.max(0.08, Math.min(1, actorAudioLevel));
    innerRingScale.set(withSpring(1.04 + energy * 0.2, motion.spring.soft));
    innerRingOpacity.set(withTiming(0.2 + energy * 0.3, { duration: 120 }));
    outerRingScale.set(withSpring(1.12 + energy * 0.32, motion.spring.soft));
    outerRingOpacity.set(withTiming(0.09 + energy * 0.18, { duration: 160 }));
    haloOpacity.set(withTiming(0.16 + energy * 0.18, { duration: 160 }));
  }, [
    actorAudioLevel,
    haloOpacity,
    innerRingOpacity,
    innerRingScale,
    outerRingOpacity,
    outerRingScale,
    reducedMotion,
    sessionState,
  ]);

  const innerRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: innerRingScale.value }],
    opacity: innerRingOpacity.value,
  }));

  const outerRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: outerRingScale.value }],
    opacity: outerRingOpacity.value,
  }));

  const haloStyle = useAnimatedStyle(() => ({
    opacity: haloOpacity.value,
  }));

  const hangupAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reducedMotion ? 1 : hangupScale.value }],
  }));

  const end = async () => {
    if (ending) return;
    rehearsalHaptic();
    await endCall({ navigateToResult: true });
  };

  const handlePopOut = () => {
    selectionHaptic();
    popOut();
  };

  const handleMutePress = () => {
    selectionHaptic();
    void toggleMute();
  };

  const handleSpeakerPress = () => {
    selectionHaptic();
    void toggleSpeaker();
  };

  const isConnected = sessionState !== 'connecting' && sessionState !== 'ended';
  const controlsDisabled = sessionState === 'connecting' || sessionState === 'ended' || ending;

  const statusText =
    sessionState === 'connecting'
      ? 'CALLING'
      : sessionState === 'ended'
        ? 'CALL ENDED'
        : muted
          ? 'MUTED'
          : sessionState === 'speaking'
            ? 'SPEAKING'
            : sessionState === 'hearing'
              ? 'LISTENING'
              : sessionState === 'thinking'
                ? 'THINKING'
                : 'ON CALL';

  const statusDotColor =
    sessionState === 'ended'
      ? palette.ash
      : muted
        ? HANGUP_CRIMSON
        : sessionState === 'connecting'
          ? palette.mist
          : palette.paper;

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      <Animated.View
        entering={FadeIn.duration(reducedMotion ? motion.duration.response : motion.duration.standard)}
        style={[
          styles.container,
          {
            paddingTop: insets.top + space.md,
            paddingBottom: insets.bottom + (compact ? space.lg : space.xl),
          },
        ]}>
        {/* Minimal architectural call header */}
        <View style={styles.topBar}>
          <View style={styles.topLeft}>
            {active ? (
              <Pressable
                accessibilityHint="Minimizes the call into a floating bar while keeping audio running"
                accessibilityLabel="Pop out call"
                accessibilityRole="button"
                hitSlop={8}
                onPress={handlePopOut}
                style={({ pressed }) => [styles.popoutButton, pressed && styles.popoutPressed]}>
                <ForefeltIcon color={palette.paper} name={icons.popout} size={17} />
              </Pressable>
            ) : null}
            <View style={styles.timerCluster}>
              <View style={[styles.statusDot, { backgroundColor: statusDotColor }]} />
              <Text style={styles.timerText}>
                {isConnected ? time : sessionState === 'connecting' ? 'VOICE CALL' : 'ENDED'}
              </Text>
            </View>
          </View>

          <View style={styles.topRight}>
            <ForefeltIcon
              color={palette.mist}
              name={speakerIcon(audioRoute, speakerOn)}
              size={13}
            />
            <Text style={styles.routeText}>{routeLabel(audioRoute, speakerOn)}</Text>
          </View>
        </View>

        {/* Centered caller identity */}
        <View style={[styles.callerStage, compact && styles.callerStageCompact]}>
          <View style={[styles.apertureStage, compact && styles.apertureStageCompact]}>
            {/* Multi-layer feathered scenario-tinted aura centered on the medallion */}
            <Animated.View
              pointerEvents="none"
              renderToHardwareTextureAndroid
              style={[styles.haloGroup, haloStyle]}>
              <View style={[styles.haloOuter, { backgroundColor: hexAlpha(ambientTint, 0.24) }]} />
              <View style={[styles.haloMid, { backgroundColor: hexAlpha(ambientTint, 0.34) }]} />
              <View style={[styles.haloCore, { backgroundColor: hexAlpha(ambientTint, 0.44) }]} />
            </Animated.View>
            <Animated.View renderToHardwareTextureAndroid style={[styles.apertureRingOuter, outerRingStyle]} />
            <Animated.View renderToHardwareTextureAndroid style={[styles.apertureRingInner, innerRingStyle]} />
            <View
              style={[
                styles.medallion,
                sessionState === 'speaking' && styles.medallionSpeaking,
              ]}>
              <Text style={styles.medallionInitials}>{initials}</Text>
            </View>
          </View>

          <View style={styles.thresholdRule} />

          <Text maxFontSizeMultiplier={1.2} numberOfLines={2} style={styles.callerName}>
            {counterpartName}
          </Text>
          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} style={styles.callerRole}>
            {counterpartRole}
          </Text>

          <View style={styles.statusSlot}>
            <Animated.Text
              accessibilityLiveRegion="polite"
              entering={FadeIn.duration(motion.duration.fast)}
              exiting={FadeOut.duration(motion.duration.response)}
              key={statusText}
              style={styles.statusText}>
              {statusText}
            </Animated.Text>
          </View>

          {error ? (
            <Animated.View
              entering={FadeIn.duration(motion.duration.fast)}
              style={styles.errorCard}>
              <Text accessibilityLiveRegion="assertive" style={styles.errorText}>
                {error}
              </Text>
            </Animated.View>
          ) : null}
        </View>

        {/* Real phone-call control deck */}
        <View style={[styles.controlDeck, compact && styles.controlDeckCompact]}>
          <View style={styles.hintSlot}>
            {isConnected && !speakerOn && audioRoute === 'earpiece' ? (
              <Animated.Text
                entering={FadeIn.duration(motion.duration.standard)}
                exiting={FadeOut.duration(motion.duration.fast)}
                style={styles.earpieceHint}>
                Hold phone to your ear
              </Animated.Text>
            ) : null}
          </View>

          <View style={styles.actionRow}>
            <CallCircleControl
              active={muted}
              disabled={controlsDisabled}
              icon={muted ? icons.microphoneOff : icons.microphone}
              label={muted ? 'Unmute' : 'Mute'}
              onPress={handleMutePress}
              reducedMotion={reducedMotion}
            />
            <CallCircleControl
              active={speakerOn}
              disabled={controlsDisabled}
              icon={speakerIcon(audioRoute, speakerOn)}
              label={speakerControlLabel(audioRoute, speakerOn)}
              onPress={handleSpeakerPress}
              reducedMotion={reducedMotion}
            />
          </View>

          <View style={styles.hangupRow}>
            <AnimatedPressable
              accessibilityLabel={sessionState === 'ended' ? 'Continue to results' : 'Hang up'}
              accessibilityRole="button"
              accessibilityState={{ busy: ending, disabled: ending }}
              disabled={ending}
              onPress={() => void end()}
              onPressIn={() => {
                hangupScale.set(withSpring(0.93, motion.spring.press));
              }}
              onPressOut={() => {
                hangupScale.set(withSpring(1, motion.spring.press));
              }}
              style={[
                styles.hangupWrap,
                ending && styles.disabled,
                hangupAnimatedStyle,
              ]}>
              <View style={styles.hangupCircle}>
                {ending ? (
                  <ActivityIndicator color={palette.paper} size="small" />
                ) : (
                  <ForefeltIcon color={palette.paper} name={icons.phoneDown} size={28} />
                )}
              </View>
              <Text style={styles.controlLabel}>
                {sessionState === 'ended' ? 'Continue' : 'End'}
              </Text>
            </AnimatedPressable>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

function CallCircleControl({
  icon,
  label,
  onPress,
  active = false,
  disabled = false,
  reducedMotion = false,
}: {
  icon: (typeof icons)[keyof typeof icons];
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  reducedMotion?: boolean;
}) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reducedMotion ? 1 : scale.value }],
  }));

  return (
    <AnimatedPressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => {
        if (!disabled) scale.set(withSpring(0.93, motion.spring.press));
      }}
      onPressOut={() => {
        scale.set(withSpring(1, motion.spring.press));
      }}
      style={[
        styles.controlWrap,
        disabled && styles.disabled,
        animatedStyle,
      ]}>
      <View style={[styles.controlCircle, active && styles.controlCircleActive]}>
        <ForefeltIcon
          color={active ? palette.ink : palette.paper}
          name={icon}
          size={24}
        />
      </View>
      <Text style={[styles.controlLabel, active && styles.controlLabelActive]}>
        {label}
      </Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: palette.ink,
    overflow: 'hidden',
  },
  haloGroup: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloOuter: {
    position: 'absolute',
    width: 340,
    height: 340,
    borderRadius: 170,
  },
  haloMid: {
    position: 'absolute',
    width: 248,
    height: 248,
    borderRadius: 124,
  },
  haloCore: {
    position: 'absolute',
    width: 176,
    height: 176,
    borderRadius: 88,
  },
  container: {
    flex: 1,
    paddingHorizontal: layout.gutter,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.xxs,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  popoutButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(245, 243, 238, 0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  popoutPressed: {
    opacity: 0.72,
  },
  timerCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  timerText: {
    ...type.eyebrow,
    color: palette.paper,
    fontVariant: ['tabular-nums'],
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  routeText: {
    ...type.eyebrow,
    fontSize: 10,
    color: palette.mist,
  },
  callerStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: space.lg,
  },
  callerStageCompact: {
    paddingBottom: space.sm,
  },
  apertureStage: {
    width: 176,
    height: 176,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.lg,
  },
  apertureStageCompact: {
    width: 148,
    height: 148,
    marginBottom: space.md,
  },
  apertureRingOuter: {
    position: 'absolute',
    width: 152,
    height: 152,
    borderRadius: 76,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.55)',
    backgroundColor: 'rgba(245, 243, 238, 0.04)',
  },
  apertureRingInner: {
    position: 'absolute',
    width: 126,
    height: 126,
    borderRadius: 63,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.72)',
    backgroundColor: 'rgba(245, 243, 238, 0.07)',
  },
  medallion: {
    width: 106,
    height: 106,
    borderRadius: 53,
    backgroundColor: palette.charcoal,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallionSpeaking: {
    backgroundColor: palette.graphite,
    borderColor: 'rgba(245, 243, 238, 0.44)',
  },
  medallionInitials: {
    fontSize: 36,
    lineHeight: 40,
    fontWeight: '500',
    letterSpacing: -1,
    color: palette.paper,
  },
  thresholdRule: {
    width: 26,
    height: 1,
    backgroundColor: 'rgba(245, 243, 238, 0.22)',
    marginBottom: space.md,
  },
  callerName: {
    ...type.title,
    color: palette.paper,
    textAlign: 'center',
    paddingHorizontal: space.md,
  },
  callerRole: {
    ...type.caption,
    color: palette.ash,
    textAlign: 'center',
    marginTop: 5,
  },
  statusSlot: {
    height: 22,
    marginTop: space.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    ...type.eyebrow,
    color: palette.mist,
    textAlign: 'center',
  },
  errorCard: {
    marginTop: space.lg,
    maxWidth: 320,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(201, 59, 50, 0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233, 185, 177, 0.28)',
  },
  errorText: {
    ...type.caption,
    color: '#E9B9B1',
    textAlign: 'center',
  },
  controlDeck: {
    alignItems: 'center',
    gap: space.xl,
  },
  controlDeckCompact: {
    gap: space.lg,
  },
  hintSlot: {
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  earpieceHint: {
    ...type.caption,
    fontSize: 12,
    color: palette.ash,
    textAlign: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 52,
  },
  controlWrap: {
    minWidth: 76,
    alignItems: 'center',
    gap: 9,
  },
  controlCircle: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: 'rgba(245, 243, 238, 0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlCircleActive: {
    backgroundColor: palette.paper,
    borderColor: palette.paper,
  },
  controlLabel: {
    ...type.caption,
    fontSize: 12,
    color: palette.mist,
    fontWeight: '500',
  },
  controlLabelActive: {
    color: palette.paper,
  },
  hangupRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.xxs,
  },
  hangupWrap: {
    alignItems: 'center',
    gap: 9,
  },
  hangupCircle: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: HANGUP_CRIMSON,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: HANGUP_CRIMSON,
    shadowOpacity: 0.34,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  disabled: {
    opacity: opacity.disabled,
  },
});
