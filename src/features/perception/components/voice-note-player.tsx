import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import ForefeltSpeech from '../../../../modules/forefelt-speech';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, opacity, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import {
  getCachedVoiceNoteUri,
  prefetchVoiceNote,
  resolveCachedVoiceNoteUri,
} from '@/features/perception/voice-note-cache';
import {
  compressWaveform,
  formatVoiceDuration,
} from '@/features/perception/voice-note-service';
import { selectionHaptic } from '@/lib/haptics';

type Props = {
  id: string;
  uri: string;
  durationMs: number;
  waveform?: number[];
  eyebrow?: string;
  variant?: 'card' | 'compact';
  onRemove?: () => void;
};

export const VoiceNotePlayer = memo(function VoiceNotePlayer({
  id,
  uri,
  durationMs,
  waveform,
  eyebrow,
  variant = 'card',
  onRemove,
}: Props) {
  const { colors, isDark } = useForefeltTheme();
  const [playback, setPlayback] = useState<{
    id: string;
    playing: boolean;
    loading: boolean;
    positionMs: number;
    measuredDurationMs: number | null;
  }>({
    id,
    playing: false,
    loading: false,
    positionMs: 0,
    measuredDurationMs: null,
  });
  const waveWidthRef = useRef(0);
  const playRequestGenRef = useRef(0);

  const playing = playback.id === id ? playback.playing : false;
  const loading = playback.id === id ? playback.loading : false;
  const positionMs = playback.id === id ? playback.positionMs : 0;
  const resolvedDurationMs =
    playback.id === id && playback.measuredDurationMs && playback.measuredDurationMs > 0
      ? playback.measuredDurationMs
      : durationMs;

  const compact = variant === 'compact';

  // Warm the local disk cache as soon as a remote voice note mounts so the very
  // first Play tap starts immediately without waiting for HTTPS probing.
  useEffect(() => {
    prefetchVoiceNote(uri, id);
  }, [id, uri]);

  const bars = useMemo(() => {
    const count = compact ? 30 : 38;
    const raw =
      waveform && waveform.length > 0
        ? compressWaveform(
            waveform.map((v) => Math.max(0, Math.min(1, v / 100))),
            count,
          )
        : compressWaveform([], count);
    return raw.map((val, idx) => {
      const edge = Math.sin(((idx + 0.5) / count) * Math.PI);
      const shaped = Math.round(val * (0.45 + 0.55 * edge));
      return Math.max(10, Math.min(100, shaped));
    });
  }, [compact, waveform]);

  useEffect(() => {
    const sub = ForefeltSpeech.addListener('onVoiceNotePlayback', (event) => {
      if (event.id !== id) {
        if (event.playing) {
          playRequestGenRef.current += 1;
          setPlayback((prev) =>
            prev.id === id && (prev.playing || prev.loading)
              ? { ...prev, playing: false, loading: false }
              : prev,
          );
        }
        return;
      }
      setPlayback((prev) => ({
        id,
        playing: event.playing,
        loading: false,
        positionMs: event.finished ? 0 : event.positionMs,
        measuredDurationMs:
          event.durationMs > 0
            ? event.durationMs
            : prev.id === id
              ? prev.measuredDurationMs
              : null,
      }));
    });
    return () => {
      sub.remove();
    };
  }, [id]);

  const startPlayback = useCallback(
    async (seekTargetMs?: number) => {
      const gen = ++playRequestGenRef.current;
      const alreadyCached = getCachedVoiceNoteUri(uri, id);
      setPlayback((prev) => ({
        id,
        playing: false,
        loading: true,
        positionMs: seekTargetMs ?? (prev.id === id ? prev.positionMs : 0),
        measuredDurationMs: prev.id === id ? prev.measuredDurationMs : null,
      }));
      try {
        const resolvedUri = alreadyCached ?? (await resolveCachedVoiceNoteUri(uri, id));
        if (gen !== playRequestGenRef.current) return;
        await ForefeltSpeech.playVoiceNoteAsync(id, resolvedUri);
        if (seekTargetMs !== undefined && gen === playRequestGenRef.current) {
          await ForefeltSpeech.seekVoiceNoteAsync(seekTargetMs).catch(() => undefined);
        }
      } catch {
        if (gen === playRequestGenRef.current) {
          setPlayback((prev) =>
            prev.id === id ? { ...prev, playing: false, loading: false } : prev,
          );
        }
      }
    },
    [id, uri],
  );

  const togglePlayback = useCallback(
    (event: GestureResponderEvent) => {
      event.stopPropagation();
      selectionHaptic();
      if (playing) {
        playRequestGenRef.current += 1;
        setPlayback((prev) =>
          prev.id === id ? { ...prev, playing: false, loading: false } : prev,
        );
        void ForefeltSpeech.pauseVoiceNoteAsync().catch(() => undefined);
        return;
      }
      if (loading) {
        // Ignore rapid double-taps while the first tap is already loading/preparing.
        return;
      }
      void startPlayback();
    },
    [id, loading, playing, startPlayback],
  );

  const handleWaveLayout = useCallback((event: LayoutChangeEvent) => {
    waveWidthRef.current = event.nativeEvent.layout.width;
  }, []);

  const handleWaveSeek = useCallback(
    (event: GestureResponderEvent) => {
      event.stopPropagation();
      const width = waveWidthRef.current;
      if (width <= 0 || resolvedDurationMs <= 0) return;
      const ratio = Math.max(0, Math.min(1, event.nativeEvent.locationX / width));
      const targetMs = Math.round(ratio * resolvedDurationMs);
      if (playing) {
        setPlayback((prev) => ({
          id,
          playing: true,
          loading: false,
          positionMs: targetMs,
          measuredDurationMs: prev.id === id ? prev.measuredDurationMs : null,
        }));
        void ForefeltSpeech.seekVoiceNoteAsync(targetMs).catch(() => undefined);
      } else if (!loading) {
        void startPlayback(targetMs);
      }
    },
    [id, loading, playing, resolvedDurationMs, startPlayback],
  );

  const totalMs = Math.max(resolvedDurationMs, durationMs, 1);
  const progress = Math.max(0, Math.min(1, positionMs / totalMs));
  const displayedMs = playing || positionMs > 0 ? positionMs : totalMs;

  return (
    <View
      style={[
        styles.container,
        compact ? styles.containerCompact : styles.containerPill,
        {
          backgroundColor: colors.elevated,
          borderColor: isDark ? 'rgba(255,255,255,0.10)' : colors.border,
        },
      ]}>
      {eyebrow && !compact ? (
        <View style={styles.headerRow}>
          <View
            style={[
              styles.signalDot,
              { backgroundColor: playing || loading ? colors.accent : colors.textTertiary },
            ]}
          />
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>{eyebrow}</Text>
        </View>
      ) : null}

      <View style={styles.playerRow}>
        <Pressable
          accessibilityLabel={
            loading ? 'Loading voice note' : playing ? 'Pause voice note' : 'Play voice note'
          }
          accessibilityRole="button"
          hitSlop={8}
          onPress={togglePlayback}
          style={({ pressed }) => [
            styles.playButton,
            compact && styles.playButtonCompact,
            {
              backgroundColor: playing || loading
                ? colors.inverse
                : isDark
                  ? '#353431'
                  : colors.surfaceStrong,
            },
            pressed && styles.pressed,
          ]}>
          {loading ? (
            <ActivityIndicator color={colors.inverseText} size="small" />
          ) : (
            <ForefeltIcon
              color={playing ? colors.inverseText : colors.text}
              name={playing ? icons.pause : icons.play}
              size={compact ? 13 : 15}
            />
          )}
        </Pressable>

        <Pressable
          accessibilityLabel="Seek voice note"
          onLayout={handleWaveLayout}
          onPress={handleWaveSeek}
          style={styles.waveTouch}>
          <View style={styles.waveRow}>
            {bars.map((heightPct, idx) => {
              const barRatio = (idx + 0.5) / bars.length;
              const filled = barRatio <= progress;
              const minBar = 3;
              const maxBar = compact ? 18 : 22;
              const barHeight = Math.round(minBar + (heightPct / 100) * (maxBar - minBar));
              return (
                <View
                  key={idx}
                  style={[
                    styles.bar,
                    {
                      height: barHeight,
                      backgroundColor: filled
                        ? colors.text
                        : isDark
                          ? 'rgba(243, 241, 235, 0.38)'
                          : 'rgba(8, 8, 8, 0.24)',
                    },
                  ]}
                />
              );
            })}
          </View>
        </Pressable>

        <Text style={[styles.duration, { color: colors.textSecondary }]}>
          {formatVoiceDuration(displayedMs)}
        </Text>

        {onRemove ? (
          <Pressable
            accessibilityLabel="Remove voice note"
            accessibilityRole="button"
            hitSlop={8}
            onPress={(event) => {
              event.stopPropagation();
              selectionHaptic();
              void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
              onRemove();
            }}
            style={({ pressed }) => [
              styles.removeButton,
              { backgroundColor: colors.canvas, borderColor: colors.border },
              pressed && styles.pressed,
            ]}>
            <ForefeltIcon color={colors.textSecondary} name={icons.close} size={13} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  containerPill: {
    borderRadius: 23,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  containerCompact: {
    borderRadius: 19,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 4,
  },
  signalDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  eyebrow: {
    ...type.eyebrow,
    fontSize: 9.5,
    lineHeight: 12,
  },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  playButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButtonCompact: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  waveTouch: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
  },
  bar: {
    width: 1.8,
    borderRadius: 1,
  },
  duration: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
    minWidth: 32,
    textAlign: 'right',
    paddingRight: 4,
  },
  removeButton: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
