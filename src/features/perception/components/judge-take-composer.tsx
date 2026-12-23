import { BlurView } from 'expo-blur';
import * as Crypto from 'expo-crypto';
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { motion, opacity, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import type { LocalPerceptionVoiceNote } from '@/features/perception/model';
import {
  compressWaveform,
  deleteLocalVoiceNote,
  formatVoiceDuration,
  requestVoiceNoteMicrophonePermission,
} from '@/features/perception/voice-note-service';
import { useReduceTransparency } from '@/hooks/use-reduce-transparency';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';

const RECORDING_CRIMSON = '#C93B32';
const LIVE_BARS = 18;

export type JudgeTakeComposerHandle = {
  blur: () => void;
  focus: () => void;
  cancelActiveRecording: () => void;
};

type Props = {
  blurTarget: RefObject<View | null>;
  disabled?: boolean;
  focused?: boolean;
  isScreenActive?: boolean;
  sending?: boolean;
  value: string;
  voiceNote: LocalPerceptionVoiceNote | null;
  onChangeText: (next: string) => void;
  onChangeVoiceNote: (next: LocalPerceptionVoiceNote | null) => void;
  onFocusChange: (focused: boolean) => void;
  onSubmit: () => void;
};

export const JudgeTakeComposer = memo(
  forwardRef<JudgeTakeComposerHandle, Props>(function JudgeTakeComposer(
    {
      blurTarget,
      disabled = false,
      focused = false,
      isScreenActive = true,
      sending = false,
      value,
      voiceNote,
      onChangeText,
      onChangeVoiceNote,
      onFocusChange,
      onSubmit,
    },
    forwardedRef,
  ) {
    const { colors, isDark } = useForefeltTheme();
    const reduceTransparency = useReduceTransparency();
    const inputRef = useRef<TextInput>(null);
    const [recording, setRecording] = useState(false);
    const [recordingMs, setRecordingMs] = useState(0);
    const [liveBars, setLiveBars] = useState<number[]>(() => Array(LIVE_BARS).fill(18));
    const samplesRef = useRef<number[]>([]);
    const recordingRef = useRef(false);
    const pulse = useSharedValue(1);

    const cancelRecording = useCallback(() => {
      if (!recordingRef.current) return;
      recordingRef.current = false;
      setRecording(false);
      setRecordingMs(0);
      samplesRef.current = [];
      void ForefeltSpeech.cancelVoiceNoteRecordingAsync().catch(() => undefined);
    }, []);

    useImperativeHandle(
      forwardedRef,
      () => ({
        blur: () => inputRef.current?.blur(),
        focus: () => inputRef.current?.focus(),
        cancelActiveRecording: cancelRecording,
      }),
      [cancelRecording],
    );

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

    const startRecording = useCallback(async () => {
      if (disabled || sending || recordingRef.current) return;
      const granted = await requestVoiceNoteMicrophonePermission().catch(() => false);
      if (!granted) {
        Alert.alert(
          'Microphone access is off',
          'Allow microphone access to leave a voice note on asks.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Settings', onPress: () => void Linking.openSettings() },
          ],
        );
        return;
      }
      inputRef.current?.blur();
      onFocusChange(false);
      if (voiceNote) {
        deleteLocalVoiceNote(voiceNote.uri);
        onChangeVoiceNote(null);
      }
      samplesRef.current = [];
      setLiveBars(Array(LIVE_BARS).fill(18));
      setRecordingMs(0);
      try {
        await ForefeltSpeech.startVoiceNoteRecordingAsync();
        recordingRef.current = true;
        setRecording(true);
        transitionHaptic();
      } catch {
        Alert.alert('Couldn’t start recording', 'Try again in a moment.');
      }
    }, [disabled, onChangeVoiceNote, onFocusChange, sending, voiceNote]);

    const finishRecording = useCallback(async () => {
      if (!recordingRef.current) return;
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
          waveform: compressWaveform(collected, 28),
        });
        confirmationHaptic();
      } catch {
        // Short tap (<250ms) quietly discards without jarring error.
      } finally {
        setRecordingMs(0);
      }
    }, [onChangeVoiceNote]);

    const discardRecording = useCallback(() => {
      selectionHaptic();
      cancelRecording();
    }, [cancelRecording]);

    const hasContent = Boolean(value.trim() || voiceNote);

    return (
      <View style={styles.root}>
        {voiceNote && !recording ? (
          <Animated.View
            entering={FadeIn.duration(motion.duration.fast)}
            exiting={FadeOut.duration(motion.duration.response)}>
            <VoiceNotePlayer
              durationMs={voiceNote.durationMs}
              id={`judge-draft-${voiceNote.localId}`}
              onRemove={() => {
                deleteLocalVoiceNote(voiceNote.uri);
                onChangeVoiceNote(null);
              }}
              uri={voiceNote.uri}
              variant="compact"
              waveform={voiceNote.waveform}
            />
          </Animated.View>
        ) : null}

        <ForefeltMaterial
          materialStyle="regular"
          style={[
            styles.bar,
            focused && styles.barFocused,
            {
              backgroundColor: reduceTransparency || !isScreenActive ? colors.surface : 'transparent',
              borderColor: focused
                ? colors.textSecondary
                : isDark
                  ? 'rgba(255,255,255,0.16)'
                  : 'rgba(255,255,255,0.82)',
              borderWidth: StyleSheet.hairlineWidth,
            },
          ]}>
          {!reduceTransparency && isScreenActive ? (
            <BlurView
              blurMethod="dimezisBlurViewSdk31Plus"
              blurReductionFactor={2.5}
              blurTarget={blurTarget}
              intensity={72}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
            />
          ) : null}
          {!reduceTransparency && isScreenActive ? (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: isDark
                    ? 'rgba(12,12,12,0.34)'
                    : 'rgba(255,255,255,0.30)',
                },
              ]}
            />
          ) : null}

          {recording ? (
            <Animated.View
              entering={FadeIn.duration(motion.duration.response)}
              style={styles.recordingRow}>
              <Pressable
                accessibilityLabel="Discard voice note"
                accessibilityRole="button"
                onPress={discardRecording}
                style={({ pressed }) => [styles.iconAction, pressed && styles.pressed]}>
                <ForefeltIcon color={colors.danger} name={icons.delete} size={20} />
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
                          height: Math.round(4 + (heightPct / 100) * 18),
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
                  styles.sendButton,
                  { backgroundColor: colors.inverse },
                  pressed && styles.pressed,
                ]}>
                <ForefeltIcon color={colors.inverseText} name={icons.check} size={20} />
              </Pressable>
            </Animated.View>
          ) : (
            <>
              <TextInput
                ref={inputRef}
                accessibilityLabel="Write your take or record a voice note"
                autoCapitalize="sentences"
                editable={!disabled && !sending}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                maxLength={1000}
                multiline
                onBlur={() => onFocusChange(false)}
                onChangeText={onChangeText}
                onFocus={() => onFocusChange(true)}
                placeholder={voiceNote ? 'Add a quick note (optional)…' : 'Say what you’d do…'}
                placeholderTextColor={colors.textTertiary}
                selectionColor={colors.text}
                style={[styles.input, { color: colors.text }]}
                textAlignVertical="center"
                value={value}
              />

              {hasContent ? (
                <>
                  {!voiceNote ? (
                    <Pressable
                      accessibilityLabel="Record voice note"
                      accessibilityRole="button"
                      disabled={disabled || sending}
                      onPress={() => void startRecording()}
                      style={({ pressed }) => [styles.iconAction, pressed && styles.pressed]}>
                      <ForefeltIcon color={colors.textSecondary} name={icons.microphone} size={20} />
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityLabel="Send your take"
                    accessibilityRole="button"
                    accessibilityState={{ busy: sending, disabled: disabled || sending }}
                    disabled={disabled || sending}
                    onPress={onSubmit}
                    style={({ pressed }) => [
                      styles.sendButton,
                      { backgroundColor: colors.inverse },
                      (disabled || sending) && styles.disabled,
                      pressed && styles.pressed,
                    ]}>
                    {sending ? (
                      <ActivityIndicator color={colors.inverseText} size="small" />
                    ) : (
                      <ForefeltIcon color={colors.inverseText} name={icons.arrowUp} size={20} />
                    )}
                  </Pressable>
                </>
              ) : (
                <Pressable
                  accessibilityLabel="Record a voice note"
                  accessibilityRole="button"
                  disabled={disabled || sending}
                  onPress={() => void startRecording()}
                  style={({ pressed }) => [
                    styles.sendButton,
                    { backgroundColor: colors.inverse },
                    (disabled || sending) && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  <ForefeltIcon color={colors.inverseText} name={icons.microphone} size={20} />
                </Pressable>
              )}
            </>
          )}
        </ForefeltMaterial>
      </View>
    );
  }),
);

const styles = StyleSheet.create({
  root: {
    gap: space.xs,
  },
  bar: {
    minHeight: 54,
    maxHeight: 124,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: space.md,
    paddingRight: 6,
    paddingVertical: 5,
    overflow: 'hidden',
  },
  barFocused: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 8,
  },
  input: {
    ...type.body,
    flex: 1,
    minHeight: 42,
    maxHeight: 102,
    paddingRight: space.xs,
    paddingTop: 8,
    paddingBottom: 8,
  },
  iconAction: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginLeft: -space.sm,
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
    ...type.caption,
    fontWeight: '700',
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
  pressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.96 }],
  },
  disabled: {
    opacity: opacity.disabled,
  },
});
