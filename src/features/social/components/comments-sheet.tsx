import * as Crypto from 'expo-crypto';
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ForefeltSpeech from '../../../../modules/forefelt-speech';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { ProfileAvatar } from '@/features/auth/components/profile-avatar';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useUserProfileState } from '@/features/auth/user-profile-provider';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import type { LocalPerceptionVoiceNote } from '@/features/perception/model';
import {
  compressWaveform,
  deleteLocalVoiceNote,
  formatVoiceDuration,
  requestVoiceNoteMicrophonePermission,
} from '@/features/perception/voice-note-service';
import { CommentRow } from '@/features/social/components/comment-row';
import type { SocialComment } from '@/features/social/model';
import {
  addAskComment,
  fetchAskComments,
  toggleCommentLike,
} from '@/features/social/social-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { confirmationHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';

const RECORDING_CRIMSON = '#C93B32';
const LIVE_BARS = 18;

export type CommentComposerBarHandle = {
  blur: () => void;
  focus: () => void;
  cancelActiveRecording: () => void;
};

type ComposerBarProps = {
  value: string;
  voiceNote: LocalPerceptionVoiceNote | null;
  replyTo?: SocialComment | null;
  disabled?: boolean;
  sending?: boolean;
  placeholder?: string;
  onChangeText: (text: string) => void;
  onChangeVoiceNote: (note: LocalPerceptionVoiceNote | null) => void;
  onCancelReply?: () => void;
  onFocusChange?: (focused: boolean) => void;
  onSubmit: () => void;
};

export const CommentComposerBar = memo(
  forwardRef<CommentComposerBarHandle, ComposerBarProps>(function CommentComposerBar(
    {
      value,
      voiceNote,
      replyTo = null,
      disabled = false,
      sending = false,
      placeholder = 'Add a comment...',
      onChangeText,
      onChangeVoiceNote,
      onCancelReply,
      onFocusChange,
      onSubmit,
    },
    forwardedRef,
  ) {
    const { colors, isDark } = useForefeltTheme();
    const { state: profileState } = useUserProfileState();
    const profile = profileState.status === 'ready' ? profileState.profile : null;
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
        const scaled = Math.max(14, Math.min(100, Math.round(14 + event.level * 86)));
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
          'Allow microphone access to leave a voice comment.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Settings', onPress: () => void Linking.openSettings() },
          ],
        );
        return;
      }
      inputRef.current?.blur();
      onFocusChange?.(false);
      void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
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
          waveform: compressWaveform(collected, 32),
        });
        confirmationHaptic();
      } catch {
        // Short tap (<250ms) quietly discards.
      } finally {
        setRecordingMs(0);
      }
    }, [onChangeVoiceNote]);

    const hasContent = Boolean(value.trim() || voiceNote);

    return (
      <View style={styles.composerOuter}>
        {replyTo ? (
          <View style={styles.replyBanner}>
            <Text numberOfLines={1} style={[styles.replyBannerText, { color: colors.textSecondary }]}>
              Replying to {replyTo.author.displayName}
            </Text>
            <Pressable hitSlop={8} onPress={onCancelReply}>
              <ForefeltIcon color={colors.textTertiary} name={icons.close} size={14} />
            </Pressable>
          </View>
        ) : null}

        {voiceNote && !recording ? (
          <Animated.View
            entering={FadeIn.duration(motion.duration.fast)}
            exiting={FadeOut.duration(motion.duration.response)}
            style={styles.previewWrap}>
            <VoiceNotePlayer
              durationMs={voiceNote.durationMs}
              id={`comment-draft-${voiceNote.localId}`}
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

        <View style={styles.composerRow}>
          <ProfileAvatar
            avatarUrl={profile?.avatarUrl}
            displayName={profile?.displayName ?? 'You'}
            size={34}
          />

          <View
            style={[
              styles.inputPill,
              {
                backgroundColor: colors.elevated,
                borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
              },
            ]}>
            {recording ? (
              <View style={styles.recordingRow}>
                <Pressable
                  accessibilityLabel="Discard voice comment"
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() => {
                    selectionHaptic();
                    cancelRecording();
                  }}
                  style={styles.pillIconBtn}>
                  <ForefeltIcon color={colors.danger} name={icons.delete} size={18} />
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
                            height: Math.round(3 + (heightPct / 100) * 16),
                            backgroundColor: colors.text,
                          },
                        ]}
                      />
                    ))}
                  </View>
                </View>

                <Pressable
                  accessibilityLabel="Finish recording"
                  accessibilityRole="button"
                  onPress={() => void finishRecording()}
                  style={[styles.pillSendBtn, { backgroundColor: colors.inverse }]}>
                  <ForefeltIcon color={colors.inverseText} name={icons.check} size={16} />
                </Pressable>
              </View>
            ) : (
              <>
                <TextInput
                  ref={inputRef}
                  accessibilityLabel={placeholder}
                  autoCapitalize="sentences"
                  editable={!disabled && !sending}
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  maxLength={1000}
                  multiline
                  onBlur={() => onFocusChange?.(false)}
                  onChangeText={onChangeText}
                  onFocus={() => onFocusChange?.(true)}
                  placeholder={voiceNote ? 'Add text (optional)...' : placeholder}
                  placeholderTextColor={colors.textTertiary}
                  selectionColor={colors.text}
                  style={[styles.input, { color: colors.text }]}
                  textAlignVertical="center"
                  value={value}
                />

                {hasContent ? (
                  <View style={styles.rightActions}>
                    {!voiceNote ? (
                      <Pressable
                        accessibilityLabel="Record voice comment"
                        accessibilityRole="button"
                        disabled={disabled || sending}
                        hitSlop={6}
                        onPress={() => void startRecording()}
                        style={styles.pillIconBtn}>
                        <ForefeltIcon color={colors.textSecondary} name={icons.microphone} size={18} />
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityLabel="Post comment"
                      accessibilityRole="button"
                      disabled={disabled || sending}
                      onPress={onSubmit}
                      style={({ pressed }) => [
                        styles.pillSendBtn,
                        { backgroundColor: colors.inverse },
                        pressed && styles.pressed,
                      ]}>
                      {sending ? (
                        <ActivityIndicator color={colors.inverseText} size="small" />
                      ) : (
                        <ForefeltIcon color={colors.inverseText} name={icons.arrowUp} size={16} />
                      )}
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    accessibilityLabel="Record a voice comment"
                    accessibilityRole="button"
                    disabled={disabled || sending}
                    hitSlop={6}
                    onPress={() => void startRecording()}
                    style={({ pressed }) => [styles.pillIconBtn, pressed && styles.pressed]}>
                    <ForefeltIcon color={colors.textSecondary} name={icons.microphone} size={19} />
                  </Pressable>
                )}
              </>
            )}
          </View>
        </View>
      </View>
    );
  }),
);

type SheetProps = {
  testId: string | null;
  question?: string;
  onClose: () => void;
  onCommentsCountChange?: (testId: string, nextCount: number) => void;
};

function orderThreadedComments(list: SocialComment[]): SocialComment[] {
  if (list.length <= 1) return list;
  const byId = new Map<string, SocialComment>();
  for (const item of list) byId.set(item.id, item);

  const repliesByParent = new Map<string, SocialComment[]>();
  const roots: SocialComment[] = [];

  for (const item of list) {
    if (item.parentCommentId && byId.has(item.parentCommentId)) {
      const bucket = repliesByParent.get(item.parentCommentId);
      if (bucket) bucket.push(item);
      else repliesByParent.set(item.parentCommentId, [item]);
    } else {
      roots.push(item);
    }
  }

  const ordered: SocialComment[] = [];
  for (const root of roots) {
    ordered.push(root);
    const replies = repliesByParent.get(root.id);
    if (replies) {
      for (const reply of replies) ordered.push(reply);
    }
  }
  return ordered;
}

export const CommentsSheet = memo(function CommentsSheet({
  testId,
  question,
  onClose,
  onCommentsCountChange,
}: SheetProps) {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useReanimatedKeyboardAnimation();
  const restingBottom = Math.max(insets.bottom, 10);
  // Drive modal bottom padding directly from the IME inset instead of KeyboardAvoidingView:
  // inside a translucent full-screen Modal on Android, KeyboardAvoidingView subtracts the
  // non-edge-to-edge window height and adds ~70-90dp of phantom gap above the keyboard.
  const modalKeyboardStyle = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, -keyboard.height.value),
  }));
  const sheetInsetStyle = useAnimatedStyle(() => {
    const progress = Math.max(0, Math.min(1, keyboard.progress.value));
    return {
      paddingBottom: restingBottom * (1 - progress),
    };
  }, [restingBottom]);
  const reducedMotion = useReducedMotion();
  const { user } = useEntrySession();
  const [comments, setComments] = useState<SocialComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [voiceNote, setVoiceNote] = useState<LocalPerceptionVoiceNote | null>(null);
  const [replyTo, setReplyTo] = useState<SocialComment | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const composerRef = useRef<CommentComposerBarHandle>(null);
  const likingIdsRef = useRef(new Set<string>());

  useEffect(() => {
    if (!testId) return undefined;
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setLoading(true);
        setError(null);
      }
    });
    void fetchAskComments(testId, 60)
      .then((list) => {
        if (active) setComments(list);
      })
      .catch(() => {
        if (active) setError('Couldn’t load comments.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    };
  }, [testId]);

  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    composerRef.current?.cancelActiveRecording();
    void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    if (voiceNote) deleteLocalVoiceNote(voiceNote.uri);
    setText('');
    setVoiceNote(null);
    setReplyTo(null);
    setError(null);
    onClose();
  }, [onClose, voiceNote]);

  const handleToggleLike = useCallback(async (target: SocialComment) => {
    if (!target.canLike || likingIdsRef.current.has(target.id)) return;
    likingIdsRef.current.add(target.id);
    const prevLiked = target.likedByMe;
    const prevCount = target.likesCount;

    setComments((current) =>
      current.map((item) =>
        item.id === target.id
          ? {
              ...item,
              likedByMe: !prevLiked,
              likesCount: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
            }
          : item,
      ),
    );

    try {
      const updated = await toggleCommentLike(target.id);
      setComments((current) =>
        current.map((item) =>
          item.id === target.id
            ? { ...item, likedByMe: updated.liked, likesCount: updated.likesCount }
            : item,
        ),
      );
    } catch {
      setComments((current) =>
        current.map((item) =>
          item.id === target.id
            ? { ...item, likedByMe: prevLiked, likesCount: prevCount }
            : item,
        ),
      );
    } finally {
      likingIdsRef.current.delete(target.id);
    }
  }, []);

  const handleSend = useCallback(async () => {
    if (!testId || !user?.id || sending) return;
    const cleanText = text.trim();
    const attachedVoice = voiceNote;
    if (!cleanText && !attachedVoice) return;
    setSending(true);
    setError(null);
    Keyboard.dismiss();
    try {
      const result = await addAskComment({
        userId: user.id,
        testId,
        body: cleanText || null,
        parentCommentId: replyTo?.id ?? null,
        voiceNote: attachedVoice,
      });
      if (attachedVoice) deleteLocalVoiceNote(attachedVoice.uri);
      setText('');
      setVoiceNote(null);
      setReplyTo(null);
      setComments((current) => [...current, result.comment]);
      onCommentsCountChange?.(testId, result.commentsCount);
      confirmationHaptic();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Comment couldn’t post.');
    } finally {
      setSending(false);
    }
  }, [onCommentsCountChange, replyTo, sending, testId, text, user?.id, voiceNote]);

  const orderedComments = useMemo(() => orderThreadedComments(comments), [comments]);

  const handleReply = useCallback((target: SocialComment) => {
    // Keep reply chains one level deep under the root parent so threading stays clear.
    const rootTarget = target.parentCommentId
      ? comments.find((item) => item.id === target.parentCommentId) ?? target
      : target;
    setReplyTo({ ...rootTarget, author: target.author });
    composerRef.current?.focus();
  }, [comments]);

  const handleToggleLikePress = useCallback(
    (target: SocialComment) => {
      void handleToggleLike(target);
    },
    [handleToggleLike],
  );

  const renderComment = useCallback(
    ({ item }: { item: SocialComment }) => (
      <CommentRow
        comment={item}
        isReply={Boolean(item.parentCommentId)}
        onReply={handleReply}
        onToggleLike={handleToggleLikePress}
      />
    ),
    [handleReply, handleToggleLikePress],
  );

  if (!testId) return null;

  return (
    <Modal
      animationType="none"
      hardwareAccelerated
      navigationBarTranslucent
      onRequestClose={handleClose}
      statusBarTranslucent
      transparent
      visible>
      <Animated.View style={[styles.modalRoot, modalKeyboardStyle]}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.fast)}
          exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.response)}
          style={styles.backdrop}>
          <Pressable onPress={handleClose} style={StyleSheet.absoluteFill} />
        </Animated.View>

        <Animated.View
          entering={
            reducedMotion
              ? undefined
              : SlideInDown.springify().damping(24).stiffness(280).mass(0.84)
          }
          exiting={reducedMotion ? undefined : SlideOutDown.duration(motion.duration.fast)}
          style={[
            styles.sheet,
            {
              backgroundColor: colors.canvas,
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.border,
            },
            sheetInsetStyle,
          ]}>
          <View style={styles.grabberWrap}>
            <View
              style={[
                styles.grabber,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)' },
              ]}
            />
          </View>

          <View style={[styles.sheetHeader, { borderBottomColor: colors.hairline }]}>
            <View style={styles.sheetHeaderCopy}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Comments</Text>
              {question ? (
                <Text numberOfLines={1} style={[styles.sheetSub, { color: colors.textSecondary }]}>
                  {question}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityLabel="Close comments"
              accessibilityRole="button"
              hitSlop={8}
              onPress={handleClose}
              style={styles.closeBtn}>
              <ForefeltIcon color={colors.textSecondary} name={icons.close} size={18} />
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.emptyState}>
              <ActivityIndicator color={colors.textSecondary} />
            </View>
          ) : orderedComments.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No comments yet</Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                Leave a written take or a quick voice reply.
              </Text>
            </View>
          ) : (
            <FlatList
              contentContainerStyle={styles.listContent}
              data={orderedComments}
              initialNumToRender={12}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              maxToRenderPerBatch={8}
              renderItem={renderComment}
              showsVerticalScrollIndicator={false}
              windowSize={7}
            />
          )}

          {error ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
          ) : null}

          <View style={[styles.composerDock, { borderTopColor: colors.hairline }]}>
            <CommentComposerBar
              ref={composerRef}
              onCancelReply={() => setReplyTo(null)}
              onChangeText={setText}
              onChangeVoiceNote={setVoiceNote}
              onSubmit={() => void handleSend()}
              replyTo={replyTo}
              sending={sending}
              value={text}
              voiceNote={voiceNote}
            />
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  composerOuter: {
    gap: 6,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  replyBannerText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  previewWrap: {
    paddingLeft: 44,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputPill: {
    flex: 1,
    minHeight: 42,
    maxHeight: 108,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 4,
    gap: 4,
  },
  input: {
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 19,
    flex: 1,
    maxHeight: 92,
    paddingVertical: 6,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pillIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillSendBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: -6,
  },
  recordingCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  recordDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: RECORDING_CRIMSON,
  },
  recordTimer: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    minWidth: 32,
  },
  liveWaveRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
  },
  liveBar: {
    width: 2,
    borderRadius: 1,
    opacity: 0.85,
  },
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
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
  },
  sheet: {
    maxHeight: '86%',
    minHeight: '46%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  grabberWrap: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: layout.gutter,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: space.sm,
  },
  sheetHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  sheetTitle: {
    ...type.bodyStrong,
    fontSize: 17,
  },
  sheetSub: {
    ...type.caption,
    fontSize: 12.5,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: layout.gutter,
    paddingBottom: space.md,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: layout.gutter,
    gap: 6,
  },
  emptyTitle: {
    ...type.bodyStrong,
  },
  emptySub: {
    ...type.caption,
    textAlign: 'center',
  },
  errorText: {
    ...type.caption,
    textAlign: 'center',
    paddingHorizontal: layout.gutter,
    paddingBottom: 6,
  },
  composerDock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: layout.gutter,
    paddingTop: 10,
    paddingBottom: 8,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
