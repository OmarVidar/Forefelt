import { router, useFocusEffect } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, type CameraCapturedPicture } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { FocusBlurBackdrop } from '@/components/core/focus-blur-backdrop';
import { ForefeltHeader } from '@/components/core/forefelt-header';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { fonts, layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { AskCameraCapture } from '@/features/perception/components/ask-camera-capture';
import { ForefeltApertureTransition } from '@/features/perception/components/forefelt-aperture-transition';
import {
  PerceptionComposer,
  type PerceptionComposerHandle,
} from '@/features/perception/components/perception-composer';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';
import {
  applyStableMediaOptions,
  createLocalPerceptionMedia,
  type SourceImage,
} from '@/features/perception/media';
import type {
  LocalPerceptionMedia,
  LocalPerceptionVoiceNote,
  MyAsksSummary,
} from '@/features/perception/model';
import { fetchMyAsksSummary } from '@/features/perception/my-asks-service';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { publishPerceptionAsk } from '@/features/perception/publish-ask';
import {
  VOICE_NOTE_ONLY_FALLBACK,
  localVoiceNoteExists,
} from '@/features/perception/voice-note-service';
import { ASK_TOPICS, type AskTopicSlug } from '@/features/social/model';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { goLiveHaptic, selectionHaptic, transitionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';
import { ForefeltApiError } from '@/services/forefelt-http';

type ApertureIntent =
  | { type: 'open-camera' }
  | { type: 'capture'; photo: CameraCapturedPicture }
  | { type: 'cancel-camera' }
  | { type: 'open-photos'; replaceIndex: number | null };

export default function HomeScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 380 || height < 720;
  const { status, user } = useEntrySession();
  const { markLaunched, launchCount } = usePerceptionDraft();
  const [contentA, setContentA] = useState('');
  const [media, setMedia] = useState<LocalPerceptionMedia[]>([]);
  const [voiceNote, setVoiceNote] = useState<LocalPerceptionVoiceNote | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<AskTopicSlug | null>(null);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [asksSummary, setAsksSummary] = useState<MyAsksSummary | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [apertureActive, setApertureActive] = useState(false);
  const [replaceMediaIndex, setReplaceMediaIndex] = useState<number | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [screenActive, setScreenActive] = useState(true);
  const composerRef = useRef<PerceptionComposerHandle>(null);
  const focusBlurTargetRef = useRef<View>(null);
  const focusedRef = useRef(false);
  const focusedAtRef = useRef(0);
  const seenLaunchCountRef = useRef(launchCount);
  const pickingPhotosRef = useRef(false);
  const cameraOpeningRef = useRef(false);
  const apertureIntentRef = useRef<ApertureIntent | null>(null);
  const navigationPendingRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const keyboard = useReanimatedKeyboardAnimation();
  const screenFocused = useSharedValue(true);
  const focusProgress = useSharedValue(0);
  const mediaMode = media.length > 0;
  const composerRestingBottom = (layout.tabBarHeight ?? 80) + Math.max(insets.bottom, 6) + space.xs;
  const scrollBottomPadding = composerRestingBottom + (voiceNote ? 184 : 136) + space.lg;

  useEffect(() => {
    if (launchCount === seenLaunchCountRef.current) return;
    seenLaunchCountRef.current = launchCount;
    setContentA('');
    setMedia([]);
    setVoiceNote(null);
    setSelectedTopic(null);
    setIsAnonymous(false);
  }, [launchCount]);

  const handleComposerFocusChange = useCallback((focused: boolean) => {
    if (focused) {
      focusedAtRef.current = Date.now();
    }
    focusedRef.current = focused;
    setComposerFocused(focused);
  }, []);

  const dismissComposerFocus = useCallback(() => {
    Keyboard.dismiss();
    composerRef.current?.blur();
    handleComposerFocusChange(false);
  }, [handleComposerFocusChange]);

  useEffect(() => {
    focusProgress.set(
      withTiming(composerFocused ? 1 : 0, {
        duration: reducedMotion ? 130 : 280,
        easing: Easing.bezier(0.22, 0.72, 0.2, 1),
      }),
    );
    return () => cancelAnimation(focusProgress);
  }, [composerFocused, focusProgress, reducedMotion]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const sub = Keyboard.addListener(eventName, () => {
      if (!focusedRef.current) return;
      if (Date.now() - focusedAtRef.current < 300) return;
      composerRef.current?.blur();
      handleComposerFocusChange(false);
    });
    return () => sub.remove();
  }, [handleComposerFocusChange]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));

  const composerStyle = useAnimatedStyle(() => {
    if (!screenFocused.value && focusProgress.value === 0) {
      return { transform: [{ translateY: 0 }] };
    }
    const keyboardHeight = Math.max(0, -keyboard.height.value);
    const keyboardLift = Math.max(0, keyboardHeight + 12 - composerRestingBottom);
    const focusLift = 8 * focusProgress.value;
    return {
      transform: [{ translateY: -Math.max(keyboardLift, focusLift) }],
    };
  }, [composerRestingBottom]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      screenFocused.set(true);
      setScreenActive(true);
      navigationPendingRef.current = false;
      setVoiceNote((current) => (current && !localVoiceNoteExists(current.uri) ? null : current));
      if (status === 'authenticated') {
        void fetchMyAsksSummary().then((summary) => {
          if (active && summary) setAsksSummary(summary);
        });
      }
      return () => {
        active = false;
        screenFocused.set(false);
        setScreenActive(false);
        Keyboard.dismiss();
        composerRef.current?.cancelActiveRecording();
        composerRef.current?.blur();
        void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
        handleComposerFocusChange(false);
      };
    }, [handleComposerFocusChange, screenFocused, status]),
  );

  const submit = async () => {
    if (navigationPendingRef.current || submitting) return;
    const first = contentA.trim();
    const effectiveFirst = first
      || (voiceNote ? VOICE_NOTE_ONLY_FALLBACK : media.length === 2 ? 'Which one?' : '');
    if (!effectiveFirst) return;
    if (status !== 'authenticated') {
      navigationPendingRef.current = true;
      router.push('/(tabs)/you');
      return;
    }

    Keyboard.dismiss();
    composerRef.current?.blur();
    handleComposerFocusChange(false);
    void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    analytics.track('perception_submission_started', {
      test_type: media.length === 2 ? 'ab_choice' : 'single_perception',
      content_type: media.length > 0 ? 'image' : voiceNote ? 'voice_note' : 'text',
    });

    navigationPendingRef.current = true;
    setSubmitting(true);
    goLiveHaptic();

    try {
      const { testId } = await publishPerceptionAsk({
        contentA: effectiveFirst,
        contentB: null,
        contextOverride: null,
        parentTestId: null,
        media,
        voiceNote,
        topic: selectedTopic,
        isAnonymous,
        userId: user?.id ?? null,
      });

      setContentA('');
      setMedia([]);
      setVoiceNote(null);
      setSelectedTopic(null);
      setIsAnonymous(false);
      markLaunched();
      router.push({ pathname: '/perception/results', params: { testId } });
    } catch (caught) {
      navigationPendingRef.current = false;
      if (caught instanceof ForefeltApiError && caught.code === 'adult_profile_required') {
        Alert.alert(
          'One thing before you ask people',
          'Human Exchange is for adults. Add your name, age, and gender once, then post your ask.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Finish profile', onPress: () => router.push('/auth/profile') },
          ],
        );
      } else {
        const message = caught instanceof Error && caught.message
          ? caught.message
          : 'Couldn’t post this ask. Nothing was spent.';
        Alert.alert('Couldn’t post your ask', message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showPermissionDenied = (kind: 'camera' | 'photos', canAskAgain: boolean) => {
    const actions: Parameters<typeof Alert.alert>[2] = [{ text: 'Not now', style: 'cancel' }];
    if (!canAskAgain) {
      actions.push({ text: 'Settings', onPress: () => void Linking.openSettings() });
    }
    Alert.alert(
      kind === 'camera' ? 'Camera needs access.' : 'Photos need access.',
      kind === 'camera'
        ? 'Allow camera access to show people what you’re deciding.'
        : 'Allow photo access to choose something from your library.',
      actions,
    );
  };

  const addPreparedMedia = async (source: SourceImage, replaceIndex: number | null) => {
    try {
      const nextItem = await createLocalPerceptionMedia(source);
      setMedia((current) => {
        const next = [...current];
        if (replaceIndex !== null) {
          next[replaceIndex] = nextItem;
          return applyStableMediaOptions(next.slice(0, 2));
        }
        return applyStableMediaOptions([...next, nextItem].slice(0, 2));
      });
      transitionHaptic();
      return true;
    } catch {
      Alert.alert('Couldn’t use that photo', 'Try another photo or keep asking with text.');
      return false;
    }
  };

  const openCamera = async (replaceIndex: number | null = null) => {
    if (cameraOpeningRef.current || apertureActive) return;
    cameraOpeningRef.current = true;
    Keyboard.dismiss();
    composerRef.current?.cancelActiveRecording();
    composerRef.current?.blur();
    void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    handleComposerFocusChange(false);
    transitionHaptic();
    try {
      const permission = await Camera.requestCameraPermissionsAsync();
      if (!permission.granted) {
        cameraOpeningRef.current = false;
        showPermissionDenied('camera', permission.canAskAgain);
        return;
      }
      setReplaceMediaIndex(replaceIndex);
      if (Platform.OS === 'android') {
        setCameraOpen(true);
        cameraOpeningRef.current = false;
        return;
      }
      apertureIntentRef.current = { type: 'open-camera' };
      setApertureActive(true);
    } catch {
      cameraOpeningRef.current = false;
      Alert.alert('Couldn’t open the camera', 'Try again or keep asking with text.');
    }
  };

  const pickPhotos = async (replaceIndex: number | null = null, fromCamera = false) => {
    if (pickingPhotosRef.current) return;
    Keyboard.dismiss();
    composerRef.current?.cancelActiveRecording();
    composerRef.current?.blur();
    void ForefeltSpeech.stopVoiceNotePlaybackAsync().catch(() => undefined);
    handleComposerFocusChange(false);
    pickingPhotosRef.current = true;
    if (!fromCamera) transitionHaptic();
    try {
      const remainingSlots = replaceIndex === null ? Math.max(0, 2 - media.length) : 1;
      if (remainingSlots < 1) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: remainingSlots > 1,
        selectionLimit: remainingSlots,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        quality: 0.92,
      });
      if (result.canceled) return;
      const assets = Array.isArray(result.assets)
        ? result.assets
            .filter((asset) => Boolean(asset?.uri) && (!asset.type || asset.type === 'image'))
            .slice(0, remainingSlots)
        : [];
      if (assets.length === 0) return;
      let preparedCount = 0;
      for (const [offset, asset] of assets.entries()) {
        if (!asset.uri) continue;
        preparedCount += 1;
        await addPreparedMedia(
          {
            uri: asset.uri,
            width: Number.isFinite(asset.width) && asset.width > 0 ? asset.width : 1,
            height: Number.isFinite(asset.height) && asset.height > 0 ? asset.height : 1,
          },
          replaceIndex === null ? null : replaceIndex + offset,
        );
      }
      if (preparedCount === 0) {
        Alert.alert('Couldn’t use that photo', 'Try another photo or keep asking with text.');
      }
    } catch {
      const permission = await ImagePicker.getMediaLibraryPermissionsAsync(false).catch(() => null);
      if (permission && !permission.granted && permission.accessPrivileges === 'none') {
        showPermissionDenied('photos', permission.canAskAgain);
      } else {
        Alert.alert('Couldn’t open Photos', 'Try again or keep asking with text.');
      }
    } finally {
      pickingPhotosRef.current = false;
    }
  };

  const removeMedia = (index: number) => {
    setMedia((current) =>
      applyStableMediaOptions(current.filter((_, itemIndex) => itemIndex !== index)),
    );
  };

  const beginAperture = (intent: ApertureIntent) => {
    apertureIntentRef.current = intent;
    setApertureActive(true);
  };

  const closeAndroidCamera = () => {
    setCameraOpen(false);
    setReplaceMediaIndex(null);
    cameraOpeningRef.current = false;
  };

  const captureAndroidPhoto = async (photo: CameraCapturedPicture) => {
    const index = replaceMediaIndex;
    closeAndroidCamera();
    await addPreparedMedia({ uri: photo.uri, width: photo.width, height: photo.height }, index);
  };

  const openAndroidPhotos = async () => {
    const index = replaceMediaIndex;
    closeAndroidCamera();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await pickPhotos(index, true);
  };

  const handleApertureCovered = async () => {
    const intent = apertureIntentRef.current;
    apertureIntentRef.current = null;
    if (!intent) {
      setApertureActive(false);
      return;
    }

    if (intent.type === 'open-camera') {
      setCameraOpen(true);
      cameraOpeningRef.current = false;
      requestAnimationFrame(() => setApertureActive(false));
      return;
    }

    const index = replaceMediaIndex;
    setCameraOpen(false);
    setReplaceMediaIndex(null);

    if (intent.type === 'capture') {
      await addPreparedMedia(
        { uri: intent.photo.uri, width: intent.photo.width, height: intent.photo.height },
        index,
      );
    } else if (intent.type === 'open-photos') {
      await pickPhotos(intent.replaceIndex, true);
    }

    setApertureActive(false);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <BlurTargetView ref={focusBlurTargetRef} style={styles.background}>
        <View
          pointerEvents={composerFocused ? 'none' : 'auto'}
          style={styles.homeContent}>
          <Screen edges={['top', 'left', 'right']}>
            <ForefeltHeader
              rightSlot={
                status === 'authenticated' && asksSummary && asksSummary.totalCount > 0 ? (
                  <Pressable
                    accessibilityHint="View results, pause, or delete your asks"
                    accessibilityLabel="Your asks"
                    accessibilityRole="button"
                    onPress={() => {
                      transitionHaptic();
                      router.push('/perception/history');
                    }}
                    style={({ pressed }) => [
                      styles.myAsksChip,
                      { backgroundColor: colors.elevated, borderColor: colors.border },
                      pressed && styles.pressed,
                    ]}>
                    {asksSummary.liveCount > 0 ? (
                      <View style={[styles.liveSignalDot, { backgroundColor: colors.accent }]} />
                    ) : null}
                    <Text style={[styles.myAsksLabel, { color: colors.text }]}>
                      {asksSummary.liveCount > 0
                        ? `${asksSummary.liveCount} live`
                        : `${asksSummary.totalCount} asks`}
                    </Text>
                  </Pressable>
                ) : null
              }
              title="Ask"
            />

            <ScrollView
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: scrollBottomPadding },
              ]}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              {!mediaMode ? (
                <Reveal style={styles.headingBlock}>
                  <Text
                    maxFontSizeMultiplier={1.12}
                    style={[
                      styles.title,
                      compact && styles.compactTitle,
                      { color: colors.text },
                    ]}>
                    What you gonna do?
                  </Text>
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                    Share a photo, voice note, or question for honest human takes.
                  </Text>
                </Reveal>
              ) : null}

              {mediaMode ? (
                <Animated.View
                  entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.standard)}
                  style={styles.mediaStage}>
                  <PerceptionMediaGrid
                    items={media.map((item) => ({
                      id: item.localId,
                      uri: item.uri,
                      width: item.width,
                      height: item.height,
                      option: item.option,
                    }))}
                    mode="compose"
                    onAddComparison={media.length === 1 ? () => void openCamera() : undefined}
                    onRemove={removeMedia}
                    onReplace={(index) => void pickPhotos(index)}
                    onRetake={(index) => void openCamera(index)}
                    showCompareSlot={media.length === 1}
                  />
                  <Text style={[styles.mediaHint, { color: colors.textTertiary }]}>
                    Hold a photo to retake, swap, or remove.
                  </Text>
                </Animated.View>
              ) : (
                <Pressable
                  accessibilityHint="Opens the camera. Use the photo button inside this area to choose from your library."
                  accessibilityLabel="Show people"
                  accessibilityRole="button"
                  onPress={() => void openCamera()}
                  style={({ pressed }) => [
                    styles.photoWell,
                    compact && styles.photoWellCompact,
                    { backgroundColor: colors.elevated, borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}>
                  <View
                    style={[
                      styles.wellIcon,
                      compact && styles.wellIconCompact,
                      { backgroundColor: colors.inverse },
                    ]}>
                    <ForefeltIcon color={colors.inverseText} name={icons.camera} size={22} />
                  </View>
                  <View style={styles.wellCopy}>
                    <Text style={[styles.wellTitle, { color: colors.text }]}>Show people</Text>
                    <Text style={[styles.wellHint, { color: colors.textSecondary }]}>
                      Take a picture
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel="Choose from library"
                    accessibilityRole="button"
                    onPress={(event) => {
                      event.stopPropagation();
                      void pickPhotos();
                    }}
                    style={({ pressed }) => [
                      styles.libraryAction,
                      { backgroundColor: colors.canvas, borderColor: colors.border },
                      pressed && styles.pressed,
                    ]}>
                    <ForefeltIcon color={colors.text} name={icons.photo} size={17} />
                    <Text style={[styles.libraryLabel, { color: colors.text }]}>Photos</Text>
                  </Pressable>
                </Pressable>
              )}

              <View
                style={[
                  styles.topicSection,
                  {
                    backgroundColor: isDark ? '#111110' : colors.surface,
                    borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : colors.border,
                  },
                ]}>
                <View style={styles.topicSectionHeader}>
                  <View style={styles.topicLabelGroup}>
                    <Text style={[styles.topicEyebrow, { color: colors.textTertiary }]}>
                      TOPIC
                    </Text>
                    {selectedTopic ? (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => {
                          selectionHaptic();
                          setSelectedTopic(null);
                        }}>
                        <Text style={[styles.topicClear, { color: colors.accent }]}>Clear</Text>
                      </Pressable>
                    ) : null}
                  </View>

                  <Pressable
                    accessibilityLabel={
                      isAnonymous ? 'Audience: Anonymous' : 'Audience: Public profile'
                    }
                    accessibilityRole="button"
                    onPress={() => {
                      selectionHaptic();
                      setIsAnonymous((prev) => !prev);
                    }}
                    style={({ pressed }) => [
                      styles.privacyPill,
                      {
                        backgroundColor: isAnonymous
                          ? colors.accentSoft
                          : isDark
                            ? 'rgba(255,255,255,0.04)'
                            : colors.canvas,
                        borderColor: isAnonymous ? colors.accent : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <ForefeltIcon
                      color={isAnonymous ? colors.accent : colors.textSecondary}
                      name={isAnonymous ? icons.eyeOff : icons.globe}
                      size={13}
                    />
                    <Text
                      style={[
                        styles.privacyLabel,
                        { color: isAnonymous ? colors.text : colors.textSecondary },
                      ]}>
                      {isAnonymous ? 'Anonymous' : 'Public'}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.topicGrid}>
                  {ASK_TOPICS.map((topic) => {
                    const active = selectedTopic === topic.slug;
                    return (
                      <Pressable
                        key={topic.slug}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => {
                          selectionHaptic();
                          setSelectedTopic(active ? null : topic.slug);
                        }}
                        style={({ pressed }) => [
                          styles.topicTile,
                          {
                            backgroundColor: active
                              ? colors.accentSoft
                              : isDark
                                ? '#181817'
                                : colors.elevated,
                            borderColor: active
                              ? colors.accent
                              : isDark
                                ? 'rgba(255,255,255,0.08)'
                                : colors.border,
                          },
                          pressed && styles.pressed,
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.topicTileLabel,
                            {
                              color: active ? colors.text : colors.textSecondary,
                              fontFamily: active ? fonts.semibold : fonts.medium,
                            },
                          ]}>
                          {topic.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>
          </Screen>
        </View>
      </BlurTargetView>

      <FocusBlurBackdrop
        accessibilityLabel="Close question editor"
        active={composerFocused}
        animatedStyle={backdropStyle}
        blurTarget={focusBlurTargetRef}
        isDark={isDark}
        onDismiss={dismissComposerFocus}
        style={styles.backdrop}
      />

      <Animated.View
        style={[
          styles.composerWrap,
          { bottom: composerRestingBottom },
          composerStyle,
        ]}>
        <PerceptionComposer
          ref={composerRef}
          compactEmpty={compact}
          contentA={contentA}
          focused={composerFocused}
          isScreenActive={screenActive}
          mediaCount={media.length}
          onChangeA={setContentA}
          onChangeVoiceNote={setVoiceNote}
          onFocusChange={handleComposerFocusChange}
          onSubmit={() => void submit()}
          submitting={submitting}
          voiceNote={voiceNote}
        />
      </Animated.View>

      {cameraOpen ? (
        Platform.OS === 'android' ? (
          <Modal
            animationType="fade"
            hardwareAccelerated
            navigationBarTranslucent
            onRequestClose={closeAndroidCamera}
            presentationStyle="fullScreen"
            statusBarTranslucent
            visible>
            <View style={styles.cameraModal}>
              <AskCameraCapture
                onCancel={closeAndroidCamera}
                onCapture={(photo) => void captureAndroidPhoto(photo)}
                onPhotos={() => void openAndroidPhotos()}
              />
            </View>
          </Modal>
        ) : (
          <AskCameraCapture
            onCancel={() => beginAperture({ type: 'cancel-camera' })}
            onCapture={(photo) => beginAperture({ type: 'capture', photo })}
            onPhotos={() => beginAperture({ type: 'open-photos', replaceIndex: replaceMediaIndex })}
          />
        )
      ) : null}

      <ForefeltApertureTransition
        active={apertureActive}
        onCovered={() => void handleApertureCovered()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  background: { flex: 1 },
  cameraModal: { flex: 1, backgroundColor: '#000000' },
  homeContent: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: layout.gutter,
    paddingTop: space.sm,
    gap: space.md,
  },
  myAsksChip: {
    height: 30,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveSignalDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  myAsksLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
  },
  headingBlock: {
    gap: 6,
    paddingTop: space.xs,
  },
  title: {
    ...type.display,
    fontSize: 34,
    lineHeight: 38,
    maxWidth: 420,
  },
  compactTitle: {
    fontSize: 30,
    lineHeight: 34,
  },
  subtitle: {
    ...type.body,
    fontSize: 14.5,
    lineHeight: 20,
    maxWidth: 340,
  },
  topicSection: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
    marginTop: 2,
  },
  topicSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  topicLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topicEyebrow: {
    ...type.eyebrow,
    fontSize: 10.5,
    letterSpacing: 1.2,
  },
  topicClear: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
  },
  privacyPill: {
    height: 30,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  privacyLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
  },
  topicGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  topicTile: {
    flexGrow: 1,
    flexBasis: '30%',
    height: 38,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topicTileLabel: {
    fontSize: 13,
    lineHeight: 16,
    letterSpacing: -0.1,
  },
  mediaStage: {
    gap: space.xs,
    paddingTop: 2,
  },
  mediaHint: {
    fontFamily: fonts.regular,
    fontSize: 12,
    textAlign: 'center',
  },
  photoWell: {
    minHeight: 196,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    overflow: 'hidden',
    padding: space.lg,
    marginTop: space.xs,
  },
  photoWellCompact: {
    minHeight: 164,
    padding: space.md,
  },
  wellIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wellIconCompact: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  wellCopy: {
    alignItems: 'center',
    gap: 2,
  },
  wellTitle: {
    ...type.bodyStrong,
  },
  wellHint: {
    ...type.caption,
  },
  libraryAction: {
    position: 'absolute',
    right: space.md,
    bottom: space.md,
    minWidth: layout.minimumTouchTarget,
    height: 38,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 13,
  },
  libraryLabel: {
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  composerWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: layout.gutter,
    zIndex: 2,
  },
  backdrop: {
    zIndex: 1,
    elevation: 0,
  },
  pressed: { opacity: opacity.pressed },
});
