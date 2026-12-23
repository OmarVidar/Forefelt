import { router, useFocusEffect } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { Camera } from 'expo-camera';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { FocusBlurBackdrop } from '@/components/core/focus-blur-backdrop';
import { ForefeltMark } from '@/components/core/forefelt-mark';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, motion, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { AskCameraCapture } from '@/features/perception/components/ask-camera-capture';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';
import { VoiceNotePlayer } from '@/features/perception/components/voice-note-player';
import {
  applyStableMediaOptions,
  cleanupRegisteredPerceptionMedia,
  createLocalPerceptionMedia,
  uploadAndRegisterPerceptionMedia,
} from '@/features/perception/media';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { audienceDisplayName } from '@/features/perception/presentation';
import {
  attachAskVoiceNote,
  deleteLocalVoiceNote,
  isVoiceNoteFallbackText,
} from '@/features/perception/voice-note-service';
import { setAskMeta } from '@/features/social/social-service';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { goLiveHaptic } from '@/lib/haptics';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

export default function PerceptionConfirmScreen() {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const { status, user } = useEntrySession();
  const reducedMotion = useReducedMotion();
  const {
    submission,
    interpretation,
    registeredMedia,
    begin,
    setInterpretation,
    setRegisteredMedia,
  } = usePerceptionDraft();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(!interpretation);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileRequired, setProfileRequired] = useState(false);
  const [editingContext, setEditingContext] = useState(false);
  const [contextFocused, setContextFocused] = useState(false);
  const [contextText, setContextText] = useState('');
  const [retakeMediaIndex, setRetakeMediaIndex] = useState<number | null>(null);
  const contextInputRef = useRef<TextInput>(null);
  const focusBlurTargetRef = useRef<View>(null);
  const contextFocusedRef = useRef(false);
  const retakeOpeningRef = useRef(false);
  const requestSequence = useRef(0);
  const profileCompletionPendingRef = useRef(false);
  const sendProgress = useSharedValue(0);
  const keyboard = useAnimatedKeyboard();
  const focusProgress = useSharedValue(0);
  const containerHeight = useSharedValue(0);
  const contextComposerY = useSharedValue(0);
  const contextComposerHeight = useSharedValue(62);

  useEffect(() => {
    sendProgress.set(withTiming(launching ? 1 : 0, {
      duration: reducedMotion ? 120 : 520,
      easing: Easing.out(Easing.cubic),
    }));
  }, [launching, reducedMotion, sendProgress]);

  const sendingStyle = useAnimatedStyle(() => ({
    opacity: interpolate(sendProgress.value, [0, 1], [1, 0.68]),
    transform: [
      { translateY: interpolate(sendProgress.value, [0, 1], [0, -10]) },
      { scale: reducedMotion ? 1 : interpolate(sendProgress.value, [0, 1], [1, 0.982]) },
    ],
  }));

  useEffect(() => {
    contextFocusedRef.current = contextFocused;
    focusProgress.set(withTiming(contextFocused ? 1 : 0, {
      duration: reducedMotion ? motion.duration.response : motion.duration.standard,
      easing: Easing.bezier(0.22, 0.72, 0.2, 1),
    }));
    return () => cancelAnimation(focusProgress);
  }, [contextFocused, focusProgress, reducedMotion]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subscription = Keyboard.addListener(eventName, () => {
      if (!contextFocusedRef.current) return;
      contextInputRef.current?.blur();
      setContextFocused(false);
    });
    return () => subscription.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (profileCompletionPendingRef.current) {
        profileCompletionPendingRef.current = false;
        setProfileRequired(false);
        setError(null);
        setLoading(true);
        setAttempt((value) => value + 1);
      }
      return () => {
        void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
      };
    }, []),
  );

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 1], [1, 0.62]),
    transform: [{
      scale: reducedMotion ? 1 : interpolate(focusProgress.value, [0, 1], [1, 0.988]),
    }],
  }), [reducedMotion]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));

  const contextComposerStyle = useAnimatedStyle(() => {
    const availableHeight = Math.max(0, containerHeight.value - keyboard.height.value);
    const centeredTop = (availableHeight - contextComposerHeight.value) / 2;
    const targetTop = Math.max(
      insets.top + space.lg,
      Math.min(
        centeredTop,
        availableHeight - contextComposerHeight.value - space.lg,
      ),
    );
    return {
      transform: [
        { translateY: (targetTop - contextComposerY.value) * focusProgress.value },
        {
          scale: reducedMotion
            ? 1
            : interpolate(focusProgress.value, [0, 1], [1, 1.012]),
        },
      ],
    };
  }, [insets.top, reducedMotion]);

  useEffect(() => {
    if (!submission || interpretation || status !== 'authenticated') return;
    const currentSubmission = submission;
    const sequence = ++requestSequence.current;
    async function prepare() {
      const media =
        registeredMedia ??
        await uploadAndRegisterPerceptionMedia({
          media: currentSubmission.media,
          draftId: currentSubmission.idempotencyKey,
        });
      if (sequence !== requestSequence.current) return;

      const value = await forefeltApi.interpretPerception({
        idempotencyKey: currentSubmission.idempotencyKey,
        contentA: currentSubmission.contentA,
        contentB: currentSubmission.contentB,
        contextOverride: currentSubmission.contextOverride,
        media,
      });
      if (sequence !== requestSequence.current) return;
      setRegisteredMedia(media);
      setInterpretation(value);
      analytics.track('interpretation_completed', {
        test_type: value.interpretation.testType,
        clarification: value.interpretation.requiresClarification,
      });
    }

    void prepare()
      .then((value) => {
        void value;
      })
      .catch((caught) => {
        if (sequence !== requestSequence.current) return;

        if (
          caught instanceof ForefeltApiError
          && caught.code === 'adult_profile_required'
        ) {
          setProfileRequired(true);
          setError(null);
          return;
        }

        setError(currentSubmission.media.length > 0
          ? 'Couldn’t prepare this. Your photo is still here.'
          : 'Couldn’t prepare this. Your words are still here.');
      })
      .finally(() => {
        if (sequence === requestSequence.current) setLoading(false);
      });
    return () => {
      requestSequence.current += 1;
    };
  }, [
    attempt,
    interpretation,
    registeredMedia,
    setInterpretation,
    setRegisteredMedia,
    status,
    submission,
  ]);

  if (!submission) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.replace('/(tabs)')} />
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Nothing to ask yet.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Start with what you’re deciding.</Text>
        </View>
        <PrimaryButton label="Ask people" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  if (status !== 'authenticated') {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.back()} />
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Real people need a real account.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Your ask stays private and your identity stays hidden.</Text>
        </View>
        <PrimaryButton label="Add an account" onPress={() => router.replace('/(tabs)/you')} />
      </Screen>
    );
  }

  const chooseClarification = (answer: string) => {
    analytics.track('clarification_requested', { answered: true });
    void cleanupRegisteredPerceptionMedia(registeredMedia);
    setLoading(true);
    setError(null);
    begin({
      contentA: submission.contentA,
      contentB: submission.contentB,
      contextOverride: answer,
      parentTestId: submission.parentTestId,
      media: submission.media,
      voiceNote: submission.voiceNote ?? null,
      topic: submission.topic ?? null,
      isAnonymous: Boolean(submission.isAnonymous),
    });
  };

  const changeContext = () => {
    const next = contextText.trim();
    if (!next) return;
    Keyboard.dismiss();
    setEditingContext(false);
    void cleanupRegisteredPerceptionMedia(registeredMedia);
    setLoading(true);
    setError(null);
    begin({
      contentA: submission.contentA,
      contentB: submission.contentB,
      contextOverride: next,
      parentTestId: submission.parentTestId,
      media: submission.media,
      voiceNote: submission.voiceNote ?? null,
      topic: submission.topic ?? null,
      isAnonymous: Boolean(submission.isAnonymous),
    });
  };

  const restartWithMedia = (media: typeof submission.media) => {
    Keyboard.dismiss();
    contextInputRef.current?.blur();
    setContextFocused(false);
    setEditingContext(false);
    void cleanupRegisteredPerceptionMedia(registeredMedia);
    setLoading(true);
    setError(null);
    begin({
      contentA: submission.contentA,
      contentB: submission.contentB,
      contextOverride: submission.contextOverride,
      parentTestId: submission.parentTestId,
      media: applyStableMediaOptions(media),
      voiceNote: submission.voiceNote ?? null,
      topic: submission.topic ?? null,
      isAnonymous: Boolean(submission.isAnonymous),
    });
  };

  const removeMedia = (index: number) => {
    restartWithMedia(submission.media.filter((_, itemIndex) => itemIndex !== index));
  };

  const openRetakeCamera = async (index: number) => {
    if (retakeOpeningRef.current) return;
    retakeOpeningRef.current = true;
    try {
      const permission = await Camera.requestCameraPermissionsAsync();
      if (!permission.granted) {
        const actions: Parameters<typeof Alert.alert>[2] = [
          { text: 'Not now', style: 'cancel' },
        ];
        if (!permission.canAskAgain) {
          actions.push({ text: 'Settings', onPress: () => void Linking.openSettings() });
        }
        Alert.alert(
          'Camera needs access.',
          'Allow camera access to retake this photo.',
          actions,
        );
        return;
      }
      setRetakeMediaIndex(index);
    } catch {
      setError('Couldn’t open the camera. Your original is still here.');
    } finally {
      retakeOpeningRef.current = false;
    }
  };

  const captureReplacement = async (photo: {
    uri: string;
    width: number;
    height: number;
  }) => {
    const index = retakeMediaIndex;
    if (index === null) return;
    try {
      const replacement = await createLocalPerceptionMedia(photo);
      const media = submission.media.map((item, itemIndex) => (
        itemIndex === index ? replacement : item
      ));
      setRetakeMediaIndex(null);
      restartWithMedia(media);
    } catch {
      setRetakeMediaIndex(null);
      setError('Couldn’t use that photo. Your original is still here.');
    }
  };

  const launch = async () => {
    if (!interpretation || launching) return;
    setLaunching(true);
    setError(null);
    goLiveHaptic();
    void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    try {
      const result = await forefeltApi.launchPerceptionTest({
        idempotencyKey: submission.idempotencyKey,
        interpretationToken: interpretation.interpretationToken,
        parentTestId: submission.parentTestId,
      });
      await setAskMeta({
        testId: result.testId,
        topic: submission.topic ?? null,
        isAnonymous: Boolean(submission.isAnonymous),
      }).catch(() => undefined);
      if (submission.voiceNote && user?.id) {
        let attached = false;
        for (let tryIndex = 0; tryIndex < 2 && !attached; tryIndex += 1) {
          try {
            await attachAskVoiceNote({
              userId: user.id,
              testId: result.testId,
              note: submission.voiceNote,
            });
            attached = true;
          } catch {
            // Retry once before continuing so the launched ask isn't stranded.
          }
        }
        if (attached) {
          deleteLocalVoiceNote(submission.voiceNote.uri);
        }
      }
      analytics.track('test_launched', { test_type: interpretation.interpretation.testType });
      router.replace({ pathname: '/perception/results', params: { testId: result.testId } });
    } catch (caught) {
      if (caught instanceof ForefeltApiError && caught.code === 'invalid_interpretation') {
        setLoading(true);
        setInterpretation(null);
        setAttempt((value) => value + 1);
        return;
      }
      const message = caught instanceof Error ? caught.message : '';
      setError(message || 'Couldn’t launch this. Nothing was spent.');
    } finally {
      setLaunching(false);
    }
  };

  const voiceNote = submission.voiceNote ?? null;
  const hideFallbackContentCard = Boolean(
    voiceNote
    && interpretation
    && isVoiceNoteFallbackText(interpretation.sanitizedContentA)
    && !interpretation.sanitizedContentB,
  );
  const humanQuestion = interpretation
    ? submission.media.length > 0
      ? submission.contentA.trim() || interpretation.interpretation.question
      : interpretation.interpretation.question.length > 90
        ? interpretation.interpretation.testType === 'ab_choice'
          ? 'Which one works better?'
          : 'How does this land?'
        : interpretation.interpretation.question
    : '';

  return (
    <View
      onLayout={(event) => containerHeight.set(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <BlurTargetView ref={focusBlurTargetRef} style={styles.background}>
        <Animated.View
          pointerEvents={contextFocused ? 'none' : 'auto'}
          renderToHardwareTextureAndroid
          style={[styles.background, backgroundStyle]}>
          <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => {
          void cleanupRegisteredPerceptionMedia(registeredMedia);
          setRegisteredMedia(null);
          router.back();
        }} />
        <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>ASK PEOPLE</Text>
      </View>

      {loading ? (
        <View accessibilityLiveRegion="polite" style={styles.center}>
          <ForefeltMark size={54} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Finding what matters</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Shaping the clearest question.</Text>
        </View>
      ) : profileRequired && !interpretation ? (
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>
            One thing before you ask people.
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Human Exchange is for adults. Add your name, age, and gender once, then your ask can continue.
          </Text>
          <Button
            label="Finish profile"
            onPress={() => {
              profileCompletionPendingRef.current = true;
              router.push('/auth/profile');
            }}
            variant="secondary"
            showArrow={false}
          />
        </View>
      ) : error && !interpretation ? (
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn’t prepare this one.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
          <Button
            label="Try again"
            onPress={() => {
              setError(null);
              setLoading(true);
              setAttempt((value) => value + 1);
            }}
          />
        </View>
      ) : interpretation?.interpretation.requiresClarification && interpretation.interpretation.clarification ? (
        <View style={styles.center}>
          <Text style={[styles.stateTitle, { color: colors.text }]}>{interpretation.interpretation.clarification.question}</Text>
          <View style={styles.optionStack}>
            {interpretation.interpretation.clarification.options.map((option) => (
              <Button key={option} label={option} onPress={() => chooseClarification(option)} variant="secondary" showArrow={false} />
            ))}
          </View>
        </View>
      ) : interpretation ? (
        <Animated.View style={[styles.ready, sendingStyle]}>
          <ScrollView
            contentContainerStyle={styles.confirmation}
            contentInsetAdjustmentBehavior="never"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text style={[styles.title, { color: colors.text }]}>Here’s the read.</Text>
            {submission.media.length > 0 ? (
              <PerceptionMediaGrid
                items={submission.media.map((item) => ({
                  id: item.localId,
                  uri: item.uri,
                  width: item.width,
                  height: item.height,
                  option: item.option,
                }))}
                mode="review"
                onRemove={removeMedia}
                onRetake={(index) => void openRetakeCamera(index)}
              />
            ) : !hideFallbackContentCard ? (
              <View style={[styles.contentCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.content, { color: colors.text }]}>{interpretation.sanitizedContentA}</Text>
                {interpretation.sanitizedContentB ? (
                  <>
                    <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
                    <Text style={[styles.content, { color: colors.text }]}>{interpretation.sanitizedContentB}</Text>
                  </>
                ) : null}
              </View>
            ) : null}
            {voiceNote ? (
              <View style={submission.media.length > 0 || !hideFallbackContentCard ? styles.voiceCardWrap : undefined}>
                <VoiceNotePlayer
                  durationMs={voiceNote.durationMs}
                  eyebrow="VOICE NOTE"
                  id={`confirm-vn-${voiceNote.localId}`}
                  uri={voiceNote.uri}
                  variant="card"
                  waveform={voiceNote.waveform}
                />
              </View>
            ) : null}
            <View style={styles.readBlock}>
              <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>ASKING</Text>
              <Text style={[styles.question, { color: colors.text }]}>{humanQuestion}</Text>
            </View>
            <View style={styles.audienceRow}>
              <View style={styles.audienceCopy}>
                <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>HEARING FROM</Text>
                <Text style={[styles.audience, { color: colors.text }]}>
                  {audienceDisplayName(interpretation.interpretation.recommendedAudience)}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Change the real context"
                accessibilityRole="button"
                onPress={() => {
                  if (editingContext) {
                    Keyboard.dismiss();
                    contextInputRef.current?.blur();
                    setContextFocused(false);
                    setEditingContext(false);
                    return;
                  }
                  setContextText(
                    submission.contextOverride
                    ?? interpretation.interpretation.displayContext
                    ?? '',
                  );
                  setEditingContext(true);
                }}
                style={styles.changeAction}>
                <Text style={[styles.change, { color: colors.textSecondary }]}>Change</Text>
              </Pressable>
            </View>
            {editingContext ? <View style={styles.contextReserve} /> : null}
            {interpretation.redactionsApplied ? (
              <Text style={[styles.redaction, { color: colors.textSecondary }]}>Private details were removed before sharing.</Text>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            {error ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
            <PrimaryButton label="Ask people" loading={launching} onPress={() => void launch()} />
            <Text style={[styles.footnote, { color: colors.textTertiary }]}>
              {submission.media.length > 0
                ? 'Matched people see this. Your identity stays hidden.'
                : voiceNote
                  ? 'Matched people hear this. Your identity stays hidden.'
                  : 'Only the words above are shared. Your identity stays hidden.'}
            </Text>
          </View>
        </Animated.View>
      ) : null}
          </Screen>
        </Animated.View>
      </BlurTargetView>

      <FocusBlurBackdrop
        accessibilityLabel="Close context editor"
        active={contextFocused}
        animatedStyle={backdropStyle}
        blurTarget={focusBlurTargetRef}
        isDark={isDark}
        onDismiss={() => {
          Keyboard.dismiss();
          contextInputRef.current?.blur();
          setContextFocused(false);
        }}
        style={styles.backdrop}
      />

      {editingContext ? (
        <Animated.View
          onLayout={(event) => {
            contextComposerY.set(event.nativeEvent.layout.y);
            contextComposerHeight.set(event.nativeEvent.layout.height);
          }}
          renderToHardwareTextureAndroid
          style={[
            styles.contextComposer,
            { bottom: insets.bottom + 112 },
            contextComposerStyle,
          ]}>
          <Text style={[styles.contextLabel, { color: colors.textTertiary }]}>REAL CONTEXT</Text>
          <ForefeltMaterial
            materialStyle="regular"
            style={[
              styles.contextEditor,
              { borderColor: contextFocused ? colors.textSecondary : colors.border },
            ]}>
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]}
            />
            <TextInput
              ref={contextInputRef}
              accessibilityLabel="Real context"
              autoFocus
              blurOnSubmit
              keyboardAppearance={isDark ? 'dark' : 'light'}
              maxLength={80}
              onBlur={() => setContextFocused(false)}
              onChangeText={setContextText}
              onFocus={() => setContextFocused(true)}
              onSubmitEditing={changeContext}
              placeholder="What’s the real context?"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="done"
              selectionColor={colors.text}
              style={[styles.contextInput, { color: colors.text }]}
              submitBehavior="submit"
              value={contextText}
            />
          </ForefeltMaterial>
        </Animated.View>
      ) : null}

      {retakeMediaIndex !== null ? (
        <AskCameraCapture
          onCancel={() => setRetakeMediaIndex(null)}
          onCapture={(photo) => void captureReplacement(photo)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  background: { flex: 1 },
  screen: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.md },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { ...type.eyebrow },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.lg },
  stateTitle: { ...type.title, textAlign: 'center' },
  body: { ...type.body, textAlign: 'center', maxWidth: 380 },
  optionStack: { width: '100%', gap: space.sm, marginTop: space.md },
  ready: { flex: 1 },
  confirmation: { paddingTop: space['2xl'], paddingBottom: space.xl },
  title: { ...type.display, fontSize: 46, lineHeight: 49, marginBottom: space.xl },
  contentCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, padding: space.xl },
  voiceCardWrap: { marginTop: space.md },
  cardLabel: { ...type.eyebrow, marginBottom: space.sm },
  content: { ...type.body },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: space.lg },
  readBlock: { paddingVertical: space.xl },
  question: { ...type.title, fontSize: 28, lineHeight: 34 },
  audienceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.lg },
  audienceCopy: { flex: 1 },
  audience: { ...type.bodyStrong },
  changeAction: { minWidth: 56, minHeight: 48, alignItems: 'flex-end', justifyContent: 'center' },
  change: { ...type.caption },
  contextReserve: { height: 84 },
  contextComposer: {
    position: 'absolute',
    left: layout.gutter,
    right: layout.gutter,
    zIndex: 6,
    gap: space.xs,
  },
  contextLabel: { ...type.eyebrow, paddingHorizontal: space.xs },
  contextEditor: {
    minHeight: 62,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  contextInput: {
    ...type.body,
    minHeight: 62,
    paddingHorizontal: space.lg,
    paddingVertical: space.lg,
  },
  redaction: { ...type.caption, marginTop: space.md },
  footer: { gap: space.sm, paddingTop: space.sm },
  error: { ...type.caption, textAlign: 'center' },
  footnote: { ...type.caption, textAlign: 'center' },
  backdrop: { zIndex: 5 },
});
