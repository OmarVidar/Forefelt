import { usePathname } from 'expo-router';
import { useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeInUp,
  FadeOutUp,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { LiveAudioRoute } from '../../../../modules/forefelt-speech';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, motion, opacity, palette, radius, space, type } from '@/design/tokens';
import { useActiveVoiceCall } from '@/features/rehearsal/active-voice-call-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { rehearsalHaptic, selectionHaptic } from '@/lib/haptics';

const HANGUP_CRIMSON = '#C93B32';
const PILL_HEIGHT = 60;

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

function speakerIcon(route: LiveAudioRoute, speakerOn: boolean) {
  if (speakerOn || route === 'speaker') return icons.speaker;
  if (route === 'bluetooth') return icons.bluetooth;
  if (route === 'headphones') return icons.headphones;
  return icons.speakerOff;
}

export function FloatingVoiceCallBar() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const {
    active,
    actorAudioLevel,
    audioRoute,
    counterpartName,
    endCall,
    ending,
    muted,
    openCallScreen,
    sessionState,
    speakerOn,
    time,
    toggleMute,
    toggleSpeaker,
  } = useActiveVoiceCall();

  const visible = active && pathname !== '/rehearsal/live';
  const minY = insets.top + 8;
  const defaultY = insets.top + 56;
  const maxY = Math.max(defaultY, height - insets.bottom - PILL_HEIGHT - 92);

  const offsetY = useSharedValue(defaultY);
  const dragStartY = useSharedValue(defaultY);
  const ringScale = useSharedValue(1);
  const ringOpacity = useSharedValue(0.2);

  useEffect(() => {
    if (!visible) return;
    offsetY.set(Math.min(Math.max(offsetY.value, minY), maxY));
  }, [maxY, minY, offsetY, visible]);

  useEffect(() => {
    cancelAnimation(ringScale);
    cancelAnimation(ringOpacity);
    if (!visible || reducedMotion) {
      ringScale.set(1);
      ringOpacity.set(sessionState === 'speaking' ? 0.45 : 0.16);
      return;
    }

    if (sessionState === 'speaking') {
      const energy = Math.max(0.1, Math.min(1, actorAudioLevel));
      ringScale.set(withSpring(1.06 + energy * 0.18, motion.spring.soft));
      ringOpacity.set(withTiming(0.28 + energy * 0.42, { duration: 120 }));
      return;
    }

    ringScale.set(withSpring(1, motion.spring.soft));
    ringOpacity.set(
      withTiming(sessionState === 'hearing' && !muted ? 0.36 : 0.14, {
        duration: motion.duration.fast,
      }),
    );
  }, [actorAudioLevel, muted, reducedMotion, ringOpacity, ringScale, sessionState, visible]);

  useEffect(() => () => {
    cancelAnimation(offsetY);
    cancelAnimation(ringScale);
    cancelAnimation(ringOpacity);
  }, [offsetY, ringOpacity, ringScale]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-8, 8])
        .onStart(() => {
          dragStartY.set(offsetY.get());
        })
        .onUpdate((event) => {
          const next = dragStartY.get() + event.translationY;
          offsetY.set(Math.min(Math.max(next, minY), maxY));
        })
        .onEnd((event) => {
          const projected = offsetY.get() + event.velocityY * 0.08;
          const clamped = Math.min(Math.max(projected, minY), maxY);
          offsetY.set(withSpring(clamped, motion.spring.soft));
        }),
    [dragStartY, maxY, minY, offsetY],
  );

  const containerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offsetY.value }],
  }));

  const ringAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ringScale.value }],
    opacity: ringOpacity.value,
  }));

  if (!visible) return null;

  const isConnected = sessionState !== 'connecting' && sessionState !== 'ended';
  const controlsDisabled = sessionState === 'connecting' || ending;
  const initials = callerInitials(counterpartName);
  const statusText =
    sessionState === 'connecting'
      ? 'CALLING'
      : muted
        ? 'MUTED'
        : sessionState === 'speaking'
          ? 'SPEAKING'
          : sessionState === 'hearing'
            ? 'LISTENING'
            : sessionState === 'thinking'
              ? 'THINKING'
              : 'ON CALL';

  const statusDotColor = muted ? HANGUP_CRIMSON : palette.paper;

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        entering={FadeInUp.duration(reducedMotion ? motion.duration.response : motion.duration.fast)}
        exiting={FadeOutUp.duration(motion.duration.response)}
        pointerEvents="box-none"
        renderToHardwareTextureAndroid
        style={[styles.overlay, containerAnimatedStyle]}>
        <View style={styles.pill}>
          <Pressable
            accessibilityHint="Double tap to return to the full call screen"
            accessibilityLabel={`${counterpartName}, ${statusText}. Open voice call`}
            accessibilityRole="button"
            onPress={() => {
              selectionHaptic();
              openCallScreen();
            }}
            style={styles.identityTap}>
            <View style={styles.avatarWrap}>
              <Animated.View style={[styles.avatarRing, ringAnimatedStyle]} />
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
            </View>

            <View style={styles.meta}>
              <Text numberOfLines={1} style={styles.name}>
                {counterpartName}
              </Text>
              <View style={styles.statusRow}>
                <View style={[styles.statusDot, { backgroundColor: statusDotColor }]} />
                <Text numberOfLines={1} style={styles.status}>
                  {isConnected ? `${statusText} · ${time}` : statusText}
                </Text>
              </View>
            </View>
          </Pressable>

          <View style={styles.actions}>
            <Pressable
              accessibilityLabel={muted ? 'Unmute call' : 'Mute call'}
              accessibilityRole="button"
              accessibilityState={{ disabled: controlsDisabled, selected: muted }}
              disabled={controlsDisabled}
              hitSlop={6}
              onPress={() => {
                selectionHaptic();
                void toggleMute();
              }}
              style={({ pressed }) => [
                styles.actionButton,
                muted && styles.actionButtonActive,
                controlsDisabled && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <ForefeltIcon
                color={muted ? palette.ink : palette.paper}
                name={muted ? icons.microphoneOff : icons.microphone}
                size={16}
              />
            </Pressable>

            <Pressable
              accessibilityLabel={speakerOn ? 'Switch to earpiece' : 'Turn on speaker'}
              accessibilityRole="button"
              accessibilityState={{ disabled: controlsDisabled, selected: speakerOn }}
              disabled={controlsDisabled}
              hitSlop={6}
              onPress={() => {
                selectionHaptic();
                void toggleSpeaker();
              }}
              style={({ pressed }) => [
                styles.actionButton,
                speakerOn && styles.actionButtonActive,
                controlsDisabled && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <ForefeltIcon
                color={speakerOn ? palette.ink : palette.paper}
                name={speakerIcon(audioRoute, speakerOn)}
                size={16}
              />
            </Pressable>

            <Pressable
              accessibilityLabel="Hang up call"
              accessibilityRole="button"
              accessibilityState={{ busy: ending, disabled: ending }}
              disabled={ending}
              hitSlop={6}
              onPress={() => {
                rehearsalHaptic();
                void endCall({ navigateToResult: true });
              }}
              style={({ pressed }) => [
                styles.hangupButton,
                ending && styles.disabled,
                pressed && styles.pressed,
              ]}>
              {ending ? (
                <ActivityIndicator color={palette.paper} size="small" />
              ) : (
                <ForefeltIcon color={palette.paper} name={icons.phoneDown} size={16} />
              )}
            </Pressable>
          </View>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: layout.gutter,
    right: layout.gutter,
    zIndex: 100,
  },
  pill: {
    height: PILL_HEIGHT,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(11, 11, 13, 0.96)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.2)',
    paddingLeft: space.xs,
    paddingRight: space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
    shadowColor: '#000000',
    shadowOpacity: 0.38,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  identityTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingLeft: 4,
  },
  avatarWrap: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarRing: {
    position: 'absolute',
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.72)',
    backgroundColor: 'rgba(245, 243, 238, 0.08)',
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: palette.charcoal,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.paper,
    letterSpacing: -0.2,
  },
  meta: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...type.bodyStrong,
    fontSize: 14,
    lineHeight: 18,
    color: palette.paper,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  status: {
    ...type.eyebrow,
    fontSize: 10,
    lineHeight: 13,
    color: palette.mist,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  actionButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(245, 243, 238, 0.09)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonActive: {
    backgroundColor: palette.paper,
    borderColor: palette.paper,
  },
  hangupButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: HANGUP_CRIMSON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
  disabled: {
    opacity: opacity.disabled,
  },
});
