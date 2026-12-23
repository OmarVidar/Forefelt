import * as Crypto from 'expo-crypto';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import ForefeltSpeech from '../../../../modules/forefelt-speech';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { fonts, layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import type { LocalPerceptionVoiceNote } from '@/features/perception/model';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import {
  compressWaveform,
  deleteLocalVoiceNote,
  formatVoiceDuration,
  requestVoiceNoteMicrophonePermission,
} from '@/features/perception/voice-note-service';

const RECORDING_CRIMSON = '#C93B32';
const ASK_LIVE_BARS = 16;

type Props = {
  compactEmpty?: boolean;
  contentA: string;
  focused?: boolean;
  isScreenActive?: boolean;
  mediaCount: number;
  onChangeA: (value: string) => void;
  onFocusChange?: (focused: boolean) => void;
  onSubmit: () => void;
  onChangeVoiceNote?: (next: LocalPerceptionVoiceNote | null) => void;
  submitting?: boolean;
  voiceNote?: LocalPerceptionVoiceNote | null;
};

export type PerceptionComposerHandle = {
  blur: () => void;
  focus: () => void;
  cancelActiveRecording: () => void;
};

export const PerceptionComposer = forwardRef<PerceptionComposerHandle, Props>(
  function PerceptionComposer(
    {
      compactEmpty = false,
      contentA,
      focused = false,
      isScreenActive = true,
      mediaCount,
      onChangeA,
      onFocusChange,
      onSubmit,
      onChangeVoiceNote,
      submitting = false,
      voiceNote = null,
    },
    forwardedRef,
  ) {
    const { colors, isDark } = useForefeltTheme();
    const reducedMotion = useReducedMotion();
    const firstInput = useRef<TextInput>(null);
    const mediaComparison = mediaCount === 2;
    const hasMedia = mediaCount > 0;
    const effectiveContentA = mediaComparison && !contentA.trim() ? 'Which one?' : contentA.trim();
    const canSubmit = Boolean(effectiveContentA || voiceNote);
    const [placeholderIndex, setPlaceholderIndex] = useState(0);
    const [recording, setRecording] = useState(false);
    const [recordingMs, setRecordingMs] = useState(0);
    const [liveBars, setLiveBars] = useState<number[]>(() => Array(ASK_LIVE_BARS).fill(18));
    const samplesRef = useRef<number[]>([]);
    const recordingRef = useRef(false);
    const pulse = useSharedValue(1);
    const placeholderOptions = mediaComparison
      ? ['Which one should I pick?', 'Which one works better?']
      : mediaCount === 1
        ? ['Does this look good?', 'Should I go with this?', 'Would you pick this?']
        : ['Which one should I wear?', 'Should I send this?', 'New kicks or the old ones?'];
    const placeholder = voiceNote
      ? 'Add context (optional)…'
      : placeholderOptions[placeholderIndex % placeholderOptions.length] ?? 'What do you want to ask?';

    const cancelRecording = useCallback(() => {
      if (!recordingRef.current) return;
      recordingRef.current = false;
      setRecording(false);
      setRecordingMs(0);
      samplesRef.current = [];
      void ForefeltSpeech.cancelVoiceNoteRecordingAsync().catch(() => undefined);
    }, []);

    useEffect(() => {
      if (!isScreenActive || focused || reducedMotion || contentA.trim() || placeholderOptions.length < 2) return;
      const timer = setInterval(() => {
        setPlaceholderIndex((value) => value + 1);
      }, 8_500);
      return () => clearInterval(timer);
    }, [contentA, focused, isScreenActive, placeholderOptions.length, reducedMotion]);

    useEffect(() => {
      if (!recording) {
        cancelAnimation(pulse);
        pulse.set(1);
        return undefined;
      }
      pulse.set(withRepeat(withTiming(0.28, { duration: 640 }), -1, true));
      return () => cancelAnimation(pulse);
    }, [pulse, recording]);

    useEffect(() => {
      if (!recording) return undefined;
      const sub = ForefeltSpeech.addListener('onVoiceNoteMeter', (event) => {
        if (!recordingRef.current) return;
        samplesRef.current.push(event.level);
        setRecordingMs(event.durationMs);
        const scaled = Math.max(16, Math.min(100, Math.round(16 + event.level * 84)));
        setLiveBars((prev) => [...prev.slice(1), scaled]);
      });
      return () => sub.remove();
    }, [recording]);

    useEffect(() => () => {
      if (recordingRef.current) {
        recordingRef.current = false;
        void ForefeltSpeech.cancelVoiceNoteRecordingAsync().catch(() => undefined);
      }
    }, []);

    const pulseStyle = useAnimatedStyle(() => ({
      opacity: pulse.value,
    }));

    useImperativeHandle(forwardedRef, () => ({
      blur: () => {
        firstInput.current?.blur();
      },
      focus: () => firstInput.current?.focus(),
      cancelActiveRecording: cancelRecording,
    }), [cancelRecording]);

    const startRecording = useCallback(async () => {
      if (!onChangeVoiceNote || recordingRef.current) return;
      const granted = await requestVoiceNoteMicrophonePermission().catch(() => false);
      if (!granted) {
        Alert.alert(
          'Microphone access is off',
          'Allow microphone access to record a voice note for your ask.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Settings', onPress: () => void Linking.openSettings() },
          ],
        );
        return;
      }
      Keyboard.dismiss();
      firstInput.current?.blur();
      onFocusChange?.(false);
      void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
      if (voiceNote) {
        deleteLocalVoiceNote(voiceNote.uri);
        onChangeVoiceNote(null);
      }
      samplesRef.current = [];
      setLiveBars(Array(ASK_LIVE_BARS).fill(18));
      setRecordingMs(0);
      try {
        await ForefeltSpeech.startVoiceNoteRecordingAsync();
        recordingRef.current = true;
        setRecording(true);
        transitionHaptic();
      } catch {
        Alert.alert('Couldn’t start recording', 'Try again in a moment.');
      }
    }, [onChangeVoiceNote, onFocusChange, voiceNote]);

    const finishRecording = useCallback(async () => {
      if (!recordingRef.current || !onChangeVoiceNote) return;
      recordingRef.current = false;
      setRecording(false);
      const collected = [...samplesRef.current];
      samplesRef.current = [];
      try {
        const result = await ForefeltSpeech.stopVoiceNoteRecordingAsync();
        onChangeVoiceNote({
          localId: Crypto.randomUUID(),
          uri: result.uri,
          mimeType: result.mimeType,
          byteSize: result.byteSize,
          durationMs: result.durationMs,
          waveform: compressWaveform(collected, 32),
        });
        confirmationHaptic();
      } catch {
        // Short tap (<250ms) quietly discards.
      } finally {
        setRecordingMs(0);
      }
    }, [onChangeVoiceNote]);

    const discardRecording = useCallback(() => {
      selectionHaptic();
      cancelRecording();
    }, [cancelRecording]);

    const submit = () => {
      if (!canSubmit || recording || submitting) return;
      Keyboard.dismiss();
      firstInput.current?.blur();
      transitionHaptic();
      onSubmit();
    };

    // Keep native wrapper hierarchy and box geometry strictly stable across focus
    // transitions so Android Fabric never re-layouts or drops TextInput focus.
    return (
      <View collapsable={false}>
        <ForefeltMaterial
          accessibilityLabel="Ask people question composer"
          materialStyle="regular"
          style={[
            styles.questionPanel,
            !hasMedia && compactEmpty && styles.questionPanelCompact,
            {
              borderColor: focused ? colors.accent : colors.border,
              borderWidth: StyleSheet.hairlineWidth,
            },
          ]}>
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.elevated }]}
          />
          <TextInput
            ref={firstInput}
            accessibilityHint={
              mediaComparison && !contentA.trim()
                ? 'If left blank, Forefelt will ask Which one?'
                : undefined
            }
            accessibilityLabel="What you want to ask people"
            autoCapitalize="sentences"
            editable={!recording && !submitting}
            enablesReturnKeyAutomatically
            keyboardAppearance={isDark ? 'dark' : 'light'}
            maxLength={2000}
            multiline
            onBlur={() => onFocusChange?.(false)}
            onChangeText={onChangeA}
            onFocus={() => onFocusChange?.(true)}
            onSubmitEditing={submit}
            placeholder={placeholder}
            placeholderTextColor={colors.textTertiary}
            returnKeyType="send"
            selectionColor={colors.text}
            style={[
              styles.input,
              !hasMedia && compactEmpty && styles.inputCompact,
              { color: colors.text },
            ]}
            submitBehavior="submit"
            testID="perception-input-a"
            textAlignVertical="top"
            value={contentA}
          />

          {voiceNote && !recording ? (
            <Animated.View
              entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
              exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
              style={styles.voicePreview}>
              <VoiceNotePlayer
                durationMs={voiceNote.durationMs}
                id={`ask-draft-${voiceNote.localId}`}
                onRemove={() => {
                  deleteLocalVoiceNote(voiceNote.uri);
                  onChangeVoiceNote?.(null);
                }}
                uri={voiceNote.uri}
                variant="compact"
                waveform={voiceNote.waveform}
              />
            </Animated.View>
          ) : null}

          <View style={styles.toolbar}>
            {recording ? (
              <Animated.View
                entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.response)}
                style={styles.recordingRow}>
                <Pressable
                  accessibilityLabel="Discard voice note"
                  accessibilityRole="button"
                  onPress={discardRecording}
                  style={({ pressed }) => [
                    styles.voiceCircleAction,
                    { backgroundColor: colors.canvas, borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}>
                  <ForefeltIcon color={colors.danger} name={icons.delete} size={17} />
                </Pressable>

                <View style={styles.recordingCenter}>
                  <Animated.View style={[styles.recordDot, pulseStyle]} />
                  <Text style={[styles.recordTimer, { color: colors.text }]}>
                    {formatVoiceDuration(recordingMs)}
                  </Text>
                  <View style={styles.liveWaveRow}>
                    {liveBars.map((heightPct, idx) => (
                      <View
                        key={idx}
                        style={[
                          styles.liveBar,
                          {
                            height: Math.round(4 + (heightPct / 100) * 16),
                            backgroundColor: colors.text,
                          },
                        ]}
                      />
                    ))}
                  </View>
                </View>

                <Pressable
                  accessibilityLabel="Finish voice note"
                  accessibilityRole="button"
                  onPress={() => void finishRecording()}
                  style={({ pressed }) => [
                    styles.finishRecordButton,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <ForefeltIcon color={colors.inverseText} name={icons.check} size={17} />
                </Pressable>
              </Animated.View>
            ) : (
              <>
                {onChangeVoiceNote ? (
                  voiceNote ? (
                    <Pressable
                      accessibilityLabel="Re-record voice note"
                      accessibilityRole="button"
                      onPress={() => void startRecording()}
                      style={({ pressed }) => [
                        styles.voiceCircleAction,
                        { backgroundColor: colors.canvas, borderColor: colors.border },
                        pressed && styles.pressed,
                      ]}>
                      <ForefeltIcon color={colors.textSecondary} name={icons.microphone} size={17} />
                    </Pressable>
                  ) : (
                    <Pressable
                      accessibilityLabel="Record a voice note"
                      accessibilityRole="button"
                      onPress={() => void startRecording()}
                      style={({ pressed }) => [
                        styles.voiceAction,
                        { backgroundColor: colors.canvas, borderColor: colors.border },
                        pressed && styles.pressed,
                      ]}>
                      <ForefeltIcon color={colors.text} name={icons.microphone} size={16} />
                      <Text style={[styles.voiceActionLabel, { color: colors.text }]}>Voice</Text>
                    </Pressable>
                  )
                ) : (
                  <View />
                )}

                {canSubmit ? (
                  <Pressable
                    accessibilityLabel="Ask real people"
                    accessibilityRole="button"
                    disabled={submitting}
                    onPress={submit}
                    style={({ pressed }) => [
                      styles.submit,
                      { backgroundColor: colors.inverse },
                      (pressed || submitting) && styles.pressed,
                    ]}>
                    {submitting ? (
                      <ActivityIndicator color={colors.inverseText} size="small" />
                    ) : (
                      <>
                        <Text style={[styles.submitLabel, { color: colors.inverseText }]}>
                          Ask people
                        </Text>
                        <ForefeltIcon color={colors.inverseText} name={icons.arrowUp} size={15} />
                      </>
                    )}
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        </ForefeltMaterial>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  questionPanel: {
    minHeight: 118,
    borderRadius: radius.xl,
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.xs,
    overflow: 'hidden',
  },
  questionPanelCompact: {
    minHeight: 108,
    paddingTop: space.sm,
  },
  input: {
    ...type.body,
    minHeight: 48,
    maxHeight: 120,
    padding: 0,
    paddingBottom: space.xs,
  },
  inputCompact: {
    minHeight: 42,
  },
  toolbar: {
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  voicePreview: {
    marginBottom: space.xs,
  },
  voiceAction: {
    height: 38,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  voiceActionLabel: {
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 17,
  },
  voiceCircleAction: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  recordingCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  recordDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: RECORDING_CRIMSON,
  },
  recordTimer: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    minWidth: 34,
  },
  liveWaveRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2.5,
  },
  liveBar: {
    flex: 1,
    maxWidth: 3,
    borderRadius: 2,
    opacity: 0.85,
  },
  finishRecordButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submit: {
    minWidth: 124,
    height: 38,
    borderRadius: radius.pill,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
  },
  submitLabel: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
    lineHeight: 17,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
