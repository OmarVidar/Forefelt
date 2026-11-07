import { router, useFocusEffect } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, type CameraCapturedPicture } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';

import { Screen } from '@/components/core/screen';
import { FocusBlurBackdrop } from '@/components/core/focus-blur-backdrop';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  PerceptionComposer,
  type PerceptionComposerHandle,
} from '@/features/perception/components/perception-composer';
import { AskCameraCapture } from '@/features/perception/components/ask-camera-capture';
import { ForefeltApertureTransition } from '@/features/perception/components/forefelt-aperture-transition';
import {
  applyStableMediaOptions,
  createLocalPerceptionMedia,
  type SourceImage,
} from '@/features/perception/media';
import type { LocalPerceptionMedia } from '@/features/perception/model';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { transitionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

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
  const { status } = useEntrySession();
  const { begin } = usePerceptionDraft();
  const [contentA, setContentA] = useState('');
  const [media, setMedia] = useState<LocalPerceptionMedia[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [apertureActive, setApertureActive] = useState(false);
  const [replaceMediaIndex, setReplaceMediaIndex] = useState<number | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [restingComposerHeight, setRestingComposerHeight] = useState(compact ? 310 : 374);
  const composerRef = useRef<PerceptionComposerHandle>(null);
  const focusBlurTargetRef = useRef<View>(null);
  const focusedRef = useRef(false);
  const pickingPhotosRef = useRef(false);
  const cameraOpeningRef = useRef(false);
  const apertureIntentRef = useRef<ApertureIntent | null>(null);
  const navigationPendingRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const keyboard = useAnimatedKeyboard();
  const focusProgress = useSharedValue(0);
  const containerHeight = useSharedValue(0);
  const composerY = useSharedValue(0);
  const currentComposerY = useSharedValue(0);
  const composerHeight = useSharedValue(248);
  const questionY = useSharedValue(0);
  const currentQuestionY = useSharedValue(0);
  const questionHeight = useSharedValue(126);
  const mediaMode = media.length > 0;

  const composerSpacerHeight = media.length === 0
    ? restingComposerHeight + space.lg
    : Math.round(Math.min(
      height * 0.64,
      560,
    ));

  const handleComposerFocusChange = useCallback((focused: boolean) => {
    focusedRef.current = focused;
    setComposerFocused(focused);
  }, []);

  useEffect(() => {
    focusProgress.set(withTiming(composerFocused ? 1 : 0, {
      duration: reducedMotion ? 130 : 320,
      easing: Easing.bezier(0.22, 0.72, 0.2, 1),
    }));
  }, [composerFocused, focusProgress, reducedMotion]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subscription = Keyboard.addListener(eventName, () => {
      if (!focusedRef.current) return;
      composerRef.current?.blur();
      handleComposerFocusChange(false);
    });
    return () => subscription.remove();
  }, [handleComposerFocusChange]);

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 1], [1, 0.68]),
    transform: [{ scale: interpolate(focusProgress.value, [0, 1], [1, 0.985]) }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));
  const mediaAtmosphereStyle = useAnimatedStyle(() => ({
    opacity: focusProgress.value,
    transform: [{
      scale: reducedMotion
        ? 1
        : interpolate(focusProgress.value, [0, 1], [1.02, 1.075]),
    }],
  }), [reducedMotion]);
  const composerStyle = useAnimatedStyle(() => {
    const availableHeight = Math.max(0, containerHeight.value - keyboard.height.value);
    const compositionHeight = composerHeight.value;
    const centeredTop = (availableHeight - compositionHeight) / 2;
    const targetTop = Math.max(
      insets.top + space.lg,
      Math.min(centeredTop, availableHeight - compositionHeight - space.lg),
    );
    return {
      transform: [
        {
          translateY:
            composerY.value - currentComposerY.value
            + (targetTop - composerY.value) * focusProgress.value,
        },
        { scale: reducedMotion ? 1 : interpolate(focusProgress.value, [0, 1], [1, 1.015]) },
      ],
    };
  }, [insets.top, reducedMotion]);
  const questionComposerStyle = useAnimatedStyle(() => {
    const availableHeight = Math.max(0, containerHeight.value - keyboard.height.value);
    const centeredTop = (availableHeight - questionHeight.value) / 2;
    const targetTop = Math.max(
      insets.top + space.lg,
      Math.min(centeredTop, availableHeight - questionHeight.value - space.lg),
    );
    const restingTop = composerY.value + questionY.value;
    const currentTop = currentComposerY.value + currentQuestionY.value;
    return {
      transform: [
        {
          translateY:
            restingTop - currentTop
            + (targetTop - restingTop) * focusProgress.value,
        },
        { scale: reducedMotion ? 1 : interpolate(focusProgress.value, [0, 1], [1, 1.015]) },
      ],
    };
  }, [insets.top, reducedMotion]);
  useFocusEffect(
    useCallback(() => {
      navigationPendingRef.current = false;
      return () => {
        Keyboard.dismiss();
        composerRef.current?.blur();
        handleComposerFocusChange(false);
      };
    }, [handleComposerFocusChange]),
  );

  const submit = () => {
    if (navigationPendingRef.current) return;
    const first = contentA.trim();
    const effectiveFirst = media.length === 2 && !first ? 'Which one?' : first;
    if (!effectiveFirst) return;
    if (status !== 'authenticated') {
      navigationPendingRef.current = true;
      router.push('/(tabs)/you');
      return;
    }
    analytics.track('perception_submission_started', {
      test_type: media.length === 2 ? 'ab_choice' : 'single_perception',
      content_type: media.length > 0 ? 'image' : 'text',
    });
    begin({
      contentA: effectiveFirst,
      contentB: null,
      contextOverride: null,
      parentTestId: null,
      media: applyStableMediaOptions(media),
    });
    handleComposerFocusChange(false);
    navigationPendingRef.current = true;
    requestAnimationFrame(() => router.push('/perception/confirm'));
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
    composerRef.current?.blur();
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
    composerRef.current?.blur();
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
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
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
    setMedia((current) => applyStableMediaOptions(current.filter((_, itemIndex) => itemIndex !== index)));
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
    await addPreparedMedia(
      { uri: photo.uri, width: photo.width, height: photo.height },
      index,
    );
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
    <View
      onLayout={(event) => containerHeight.set(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <BlurTargetView ref={focusBlurTargetRef} style={styles.background}>
        <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
          <Animated.View pointerEvents={composerFocused ? 'none' : 'auto'} style={[styles.homeContent, backgroundStyle]}>
            <View style={[styles.thresholdLine, { backgroundColor: colors.textTertiary }]} />
            <Reveal style={[styles.prompt, mediaMode && styles.mediaPrompt]}>
              <View style={[styles.promptTopLine, mediaMode && styles.mediaPromptTopLine]}>
                <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>ASK PEOPLE</Text>
              </View>
              {!mediaMode ? (
                <>
                  <Text
                    maxFontSizeMultiplier={1.12}
                    style={[
                      styles.title,
                      compact && styles.compactTitle,
                      { color: colors.text },
                    ]}>
                    What you gonna do?
                  </Text>
                </>
              ) : null}
            </Reveal>
          </Animated.View>
          <Animated.View style={{ height: composerSpacerHeight }} />
        </Screen>
      </BlurTargetView>

      <FocusBlurBackdrop
        accessibilityLabel="Close preview editor"
        active={composerFocused}
        animatedStyle={backdropStyle}
        blurTarget={focusBlurTargetRef}
        isDark={isDark}
        onDismiss={() => {
          Keyboard.dismiss();
          composerRef.current?.blur();
          handleComposerFocusChange(false);
        }}
        style={styles.backdrop}
      />

      <Animated.View
        onLayout={(event) => {
          const measuredHeight = event.nativeEvent.layout.height;
          const nextY = event.nativeEvent.layout.y;
          currentComposerY.set(nextY);
          if (!focusedRef.current) composerY.set(nextY);
          composerHeight.set(measuredHeight);
          if (!composerFocused && !mediaMode) {
            setRestingComposerHeight((current) => (
              Math.abs(current - measuredHeight) > 0.5 ? measuredHeight : current
            ));
          }
        }}
        style={[
          styles.composerWrap,
          mediaMode && styles.mediaComposerWrap,
          !mediaMode && composerStyle,
        ]}>
        <Reveal delay={110}>
          <PerceptionComposer
            ref={composerRef}
            compactEmpty={compact}
            contentA={contentA}
            focused={composerFocused}
            focusBackdropStyle={mediaAtmosphereStyle}
            media={media}
            onChangeA={setContentA}
            onCamera={media.length < 2 ? () => void openCamera() : undefined}
            onDismissFocus={() => {
              Keyboard.dismiss();
              composerRef.current?.blur();
              handleComposerFocusChange(false);
            }}
            onFocusChange={handleComposerFocusChange}
            onPhotos={media.length < 2 ? () => void pickPhotos() : undefined}
            onQuestionLayout={(event) => {
              const nextY = event.nativeEvent.layout.y;
              currentQuestionY.set(nextY);
              if (!focusedRef.current) questionY.set(nextY);
              questionHeight.set(event.nativeEvent.layout.height);
            }}
            onRemoveMedia={removeMedia}
            onReplaceMedia={(index) => void pickPhotos(index)}
            onRetakeMedia={(index) => void openCamera(index)}
            onSubmit={submit}
            questionAnimatedStyle={mediaMode ? questionComposerStyle : undefined}
          />
        </Reveal>
      </Animated.View>
      {cameraOpen ? Platform.OS === 'android' ? (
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
  screen: { paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight + space.sm },
  homeContent: { flex: 1 },
  thresholdLine: { width: 34, height: 2, marginTop: space.xl, borderRadius: 1 },
  prompt: { flex: 1, justifyContent: 'flex-end', paddingTop: space.xl, paddingBottom: space.xl },
  mediaPrompt: { justifyContent: 'flex-start', paddingTop: space.lg },
  promptTopLine: { minHeight: 28, marginBottom: space.md, justifyContent: 'center' },
  mediaPromptTopLine: { marginBottom: 0 },
  eyebrow: { ...type.eyebrow },
  title: { ...type.display, marginBottom: 0, maxWidth: 520, flexShrink: 1 },
  compactTitle: { fontSize: 43, lineHeight: 46 },
  composerWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: layout.tabBarHeight + space.sm,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: layout.gutter,
    paddingBottom: space.sm,
    zIndex: 2,
  },
  mediaComposerWrap: {
    paddingHorizontal: space.sm,
  },
  backdrop: { zIndex: 1 },
});
