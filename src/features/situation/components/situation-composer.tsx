import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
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
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useSpeechTranscription } from '@/features/situation/hooks/use-speech-transcription';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { transitionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';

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
          style={[styles.presenceBar, { backgroundColor: colors.inverse }, animatedStyle]}
        />
      ))}
    </View>
  );
}

export const SituationComposer = forwardRef<SituationComposerHandle, SituationComposerProps>(
  function SituationComposer({ value, onChangeText, onSubmit, onFocusChange }, forwardedRef) {
  const { colors, isDark } = useForefeltTheme();
  const transcriptionPrefix = useRef('');
  const inputRef = useRef<TextInput>(null);
  useImperativeHandle(forwardedRef, () => ({
    blur: () => inputRef.current?.blur(),
    focus: () => inputRef.current?.focus(),
  }), []);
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
    <View>
      <ForefeltMaterial
        accessibilityLabel="Situation composer"
        materialStyle="regular"
        style={[styles.editor, { borderColor: colors.border }]}>
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]}
        />
        <TextInput
          ref={inputRef}
          accessibilityLabel="Describe what you are walking into"
          allowFontScaling
          autoCapitalize="sentences"
          editable={!recording}
          keyboardAppearance={isDark ? 'dark' : 'light'}
          enablesReturnKeyAutomatically
          maxLength={1200}
          multiline
          onChangeText={onChangeText}
          onBlur={() => onFocusChange?.(false)}
          onFocus={() => onFocusChange?.(true)}
          onSubmitEditing={submitSituation}
          placeholder="Describe what’s about to happen…"
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.text}
          style={[styles.input, { color: colors.text }]}
          submitBehavior="submit"
          testID="situation-input"
          textAlignVertical="top"
          returnKeyType="send"
          value={value}
        />

        <View style={styles.toolbar}>
          <View style={styles.recordingStatus}>
            {recording ? (
              <>
                <ListeningPresence />
                <Text style={[styles.listeningLabel, { color: colors.textSecondary }]}>
                  {listening ? 'Listening' : 'Finishing'}
                </Text>
              </>
            ) : (
              <Text style={[styles.privateText, { color: colors.textTertiary }]}>Private by default</Text>
            )}
          </View>

          <View style={styles.actions}>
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
                <ForefeltIcon color={colors.textSecondary} name={icons.close} size={16} />
              </Pressable>
            ) : null}

            {transcriptionAvailable ? (
              <Pressable
                accessibilityLabel={recording ? 'Stop transcription' : 'Transcribe with microphone'}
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
                  color={recording ? colors.inverseText : colors.text}
                  name={recording ? icons.stop : icons.microphone}
                  size={17}
                />
              </Pressable>
            ) : null}

            {canSubmit ? (
              <Reveal distance={6}>
                <Pressable
                  accessibilityLabel="Practice this situation"
                  accessibilityRole="button"
                  onPress={submitSituation}
                  style={({ pressed }) => [
                    styles.submit,
                    { backgroundColor: colors.inverse },
                    pressed && styles.submitPressed,
                  ]}>
                  <ForefeltIcon color={colors.inverseText} name={icons.arrowUp} size={18} />
                </Pressable>
              </Reveal>
            ) : null}
          </View>
        </View>
      </ForefeltMaterial>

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
  editor: {
    minHeight: 126,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.sm,
  },
  input: {
    ...type.body,
    minHeight: 54,
    maxHeight: 150,
    padding: 0,
    paddingBottom: space.sm,
  },
  toolbar: {
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  recordingStatus: {
    minWidth: 90,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  iconAction: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submit: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitPressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.94 }],
  },
  presence: {
    width: 18,
    height: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  presenceBar: {
    width: 2,
    height: 14,
    borderRadius: radius.pill,
  },
  listeningLabel: {
    ...type.caption,
  },
  privateText: {
    ...type.caption,
    fontSize: 11.5,
  },
  errorRow: {
    minHeight: layout.minimumTouchTarget,
    paddingHorizontal: space.sm,
    paddingTop: space.xs,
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
    fontWeight: '600',
  },
  pressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.95 }],
  },
});
