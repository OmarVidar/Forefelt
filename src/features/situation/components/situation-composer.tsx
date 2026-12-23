import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { fonts, layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useSpeechTranscription } from '@/features/situation/hooks/use-speech-transcription';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { transitionHaptic } from '@/lib/haptics';

type SituationComposerProps = {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  onFocusChange?: (focused: boolean) => void;
};

export type SituationComposerHandle = {
  blur: () => void;
  focus: () => void;
};

function ListeningPresence() {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const phase = useSharedValue(0);

  useEffect(() => {
    if (!reducedMotion) {
      phase.set(withRepeat(withTiming(1, { duration: 680 }), -1, true));
    }
    return () => cancelAnimation(phase);
  }, [phase, reducedMotion]);

  const first = useAnimatedStyle(() => ({
    transform: [{ scaleY: reducedMotion ? 0.62 : interpolate(phase.value, [0, 1], [0.38, 1]) }],
  }));
  const second = useAnimatedStyle(() => ({
    transform: [{ scaleY: reducedMotion ? 1 : interpolate(phase.value, [0, 1], [1, 0.44]) }],
  }));
  const third = useAnimatedStyle(() => ({
    transform: [{ scaleY: reducedMotion ? 0.74 : interpolate(phase.value, [0, 1], [0.56, 0.9]) }],
  }));

  return (
    <View accessibilityElementsHidden style={styles.presence}>
      {[first, second, third].map((animatedStyle, index) => (
        <Animated.View
          key={index}
          style={[styles.presenceBar, { backgroundColor: colors.accent }, animatedStyle]}
        />
      ))}
    </View>
  );
}

export const SituationComposer = forwardRef<SituationComposerHandle, SituationComposerProps>(
  function SituationComposer({ value, onChangeText, onSubmit, onFocusChange }, forwardedRef) {
    const { colors, isDark } = useForefeltTheme();
    const [focused, setFocused] = useState(false);
    const transcriptionPrefix = useRef('');
    const inputRef = useRef<TextInput>(null);
    useImperativeHandle(
      forwardedRef,
      () => ({
        blur: () => inputRef.current?.blur(),
        focus: () => inputRef.current?.focus(),
      }),
      [],
    );

    const {
      state,
      error,
      permissionDenied,
      start,
      stop,
      cancel,
      openSettings,
    } = useSpeechTranscription({
      onTranscript: (transcript) => {
        const prefix = transcriptionPrefix.current;
        onChangeText(`${prefix}${prefix && transcript ? ' ' : ''}${transcript}`);
      },
    });
    const canSubmit = Boolean(value.trim()) && state === 'idle';
    const listening = state === 'listening';
    const recording = state !== 'idle';
    const transcriptionAvailable = Platform.OS === 'ios';

    const toggleRecording = async () => {
      Keyboard.dismiss();
      if (recording) {
        await stop();
        return;
      }
      transcriptionPrefix.current = value.trim();
      await start();
    };

    const cancelRecording = async () => {
      await cancel();
      onChangeText(transcriptionPrefix.current);
    };

    const submitSituation = () => {
      if (!canSubmit) return;
      Keyboard.dismiss();
      inputRef.current?.blur();
      transitionHaptic();
      onSubmit();
    };

    return (
      <View style={styles.root}>
        <ForefeltMaterial
          accessibilityLabel="Practice writing area"
          materialStyle="regular"
          style={[
            styles.writingSurface,
            {
              borderColor: focused
                ? colors.accent
                : isDark
                  ? 'rgba(255, 255, 255, 0.14)'
                  : colors.border,
            },
          ]}>
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: isDark
                  ? 'rgba(28, 28, 28, 0.72)'
                  : 'rgba(255, 255, 255, 0.74)',
              },
            ]}
          />
          <View
            pointerEvents="none"
            style={[
              styles.glassSheen,
              {
                backgroundColor: isDark
                  ? 'rgba(255, 255, 255, 0.045)'
                  : 'rgba(255, 255, 255, 0.42)',
              },
            ]}
          />
          <TextInput
            ref={inputRef}
            accessibilityLabel="Describe what you are walking into"
            allowFontScaling
            autoCapitalize="sentences"
            editable={!recording}
            enablesReturnKeyAutomatically
            keyboardAppearance={isDark ? 'dark' : 'light'}
            maxLength={1200}
            multiline
            onBlur={() => {
              setFocused(false);
              onFocusChange?.(false);
            }}
            onChangeText={onChangeText}
            onFocus={() => {
              setFocused(true);
              onFocusChange?.(true);
            }}
            onSubmitEditing={submitSituation}
            placeholder="Describe what’s about to happen…"
            placeholderTextColor={colors.textTertiary}
            returnKeyType="send"
            selectionColor={colors.text}
            style={[styles.input, { color: colors.text }]}
            submitBehavior="submit"
            testID="situation-input"
            textAlignVertical="top"
            value={value}
          />

          <View style={styles.metaRow}>
            <View style={styles.privateRow}>
              {recording ? (
                <>
                  <ListeningPresence />
                  <Text style={[styles.listeningLabel, { color: colors.textSecondary }]}>
                    {listening ? 'Listening' : 'Finishing'}
                  </Text>
                </>
              ) : (
                <>
                  <ForefeltIcon color={colors.textTertiary} name={icons.lock} size={12} />
                  <Text style={[styles.privateText, { color: colors.textTertiary }]}>
                    Private by default
                  </Text>
                </>
              )}
            </View>

            <View style={styles.micCluster}>
              {recording ? (
                <Pressable
                  accessibilityLabel="Cancel transcription"
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => void cancelRecording()}
                  style={({ pressed }) => [
                    styles.iconAction,
                    { borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}>
                  <ForefeltIcon color={colors.textSecondary} name={icons.close} size={15} />
                </Pressable>
              ) : null}

              {transcriptionAvailable ? (
                <Pressable
                  accessibilityLabel={recording ? 'Stop transcription' : 'Speak your situation'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: recording }}
                  hitSlop={8}
                  onPress={() => void toggleRecording()}
                  style={({ pressed }) => [
                    styles.iconAction,
                    recording
                      ? { backgroundColor: colors.inverse, borderColor: colors.inverse }
                      : { borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}>
                  <ForefeltIcon
                    color={recording ? colors.inverseText : colors.textSecondary}
                    name={recording ? icons.stop : icons.microphone}
                    size={16}
                  />
                </Pressable>
              ) : null}
            </View>
          </View>
        </ForefeltMaterial>

        <Pressable
          accessibilityLabel="Start practice"
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSubmit }}
          disabled={!canSubmit}
          onPress={submitSituation}
          style={({ pressed }) => [
            styles.startButton,
            {
              backgroundColor: colors.inverse,
              opacity: canSubmit ? (pressed ? opacity.pressed : 1) : 0.32,
            },
          ]}>
          <Text style={[styles.startButtonLabel, { color: colors.inverseText }]}>
            Start practice
          </Text>
        </Pressable>

        {error ? (
          <View style={styles.errorRow}>
            <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.textSecondary }]}>
              {error}
            </Text>
            {permissionDenied ? (
              <Pressable accessibilityRole="button" onPress={() => void openSettings()}>
                <Text style={[styles.settingsAction, { color: colors.text }]}>Settings</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  root: {
    gap: space.md,
  },
  writingSurface: {
    minHeight: 132,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.sm,
    gap: space.sm,
    overflow: 'hidden',
  },
  glassSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '44%',
  },
  input: {
    fontFamily: fonts.regular,
    fontSize: 16.5,
    lineHeight: 24,
    letterSpacing: -0.15,
    minHeight: 74,
    maxHeight: 156,
    padding: 0,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 34,
  },
  privateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  privateText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 16,
  },
  listeningLabel: {
    ...type.caption,
  },
  micCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  iconAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startButton: {
    height: 50,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startButtonLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.15,
  },
  presence: {
    width: 16,
    height: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  presenceBar: {
    width: 2,
    height: 12,
    borderRadius: radius.pill,
  },
  errorRow: {
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  error: {
    ...type.caption,
    flex: 1,
  },
  settingsAction: {
    ...type.caption,
    fontFamily: fonts.semibold,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
