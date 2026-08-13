import { router, useFocusEffect } from 'expo-router';
import { BlurView } from 'expo-blur';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  type AnimatedStyle,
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
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  PerceptionComposer,
  type PerceptionComposerHandle,
} from '@/features/perception/components/perception-composer';
import { AskCameraCapture } from '@/features/perception/components/ask-camera-capture';
import {
  applyStableMediaOptions,
  createLocalPerceptionMedia,
  type SourceImage,
} from '@/features/perception/media';
import type { LocalPerceptionMedia } from '@/features/perception/model';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

const FOCUSED_SUPPORT_HEIGHT = 40;

export default function HomeScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { status } = useEntrySession();
  const { begin } = usePerceptionDraft();
  const [contentA, setContentA] = useState('');
  const [contentB, setContentB] = useState('');
  const [comparing, setComparing] = useState(false);
  const [media, setMedia] = useState<LocalPerceptionMedia[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [replaceMediaIndex, setReplaceMediaIndex] = useState<number | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const composerRef = useRef<PerceptionComposerHandle>(null);
  const focusedRef = useRef(false);
  const pickingPhotosRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const keyboard = useAnimatedKeyboard();
  const focusProgress = useSharedValue(0);
  const containerHeight = useSharedValue(0);
  const composerY = useSharedValue(0);
  const composerHeight = useSharedValue(142);
  const compact = width < 380 || height < 720;
  const mediaMode = media.length > 0;
  const compactMedia = mediaMode && (composerFocused || compact || height < 780);
  const composerSpacerHeight = media.length === 0
    ? comparing
      ? 246
      : 154
    : Math.round(Math.min(
      height * (composerFocused ? 0.44 : media.length === 1 ? 0.56 : 0.5),
      media.length === 1 ? 520 : 410,
    ));

  useEffect(() => {
    focusedRef.current = composerFocused;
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
      setComposerFocused(false);
    });
    return () => subscription.remove();
  }, []);

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 1], [1, 0.68]),
    transform: [{ scale: interpolate(focusProgress.value, [0, 1], [1, 0.985]) }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));
  const composerStyle = useAnimatedStyle(() => {
    const availableHeight = Math.max(0, containerHeight.value - keyboard.height.value);
    const compositionHeight = composerHeight.value + FOCUSED_SUPPORT_HEIGHT * focusProgress.value;
    const centeredTop = (availableHeight - compositionHeight) / 2;
    const targetTop = Math.max(
      insets.top + space.lg,
      Math.min(centeredTop, availableHeight - compositionHeight - space.lg),
    );
    return {
      transform: [
        { translateY: (targetTop - composerY.value) * focusProgress.value },
        { scale: reducedMotion ? 1 : interpolate(focusProgress.value, [0, 1], [1, 1.015]) },
      ],
    };
  }, [insets.top, reducedMotion]);
  const supportingCopyStyle = useAnimatedStyle(() => ({
    opacity: focusProgress.value,
    transform: [{ translateY: reducedMotion ? 0 : interpolate(focusProgress.value, [0, 1], [5, 0]) }],
  }), [reducedMotion]);

  useFocusEffect(
    useCallback(() => {
      return () => {
        Keyboard.dismiss();
        focusedRef.current = false;
        setComposerFocused(false);
      };
    }, []),
  );

  const submit = () => {
    const first = contentA.trim();
    const second = comparing && media.length === 0 ? contentB.trim() : '';
    const effectiveFirst = media.length === 2 && !first ? 'Which one?' : first;
    if (!effectiveFirst || (comparing && media.length === 0 && !second)) return;
    if (status !== 'authenticated') {
      router.push('/(tabs)/you');
      return;
    }
    analytics.track('perception_submission_started', {
      test_type: media.length === 2 || comparing ? 'ab_choice' : 'single_perception',
      content_type: media.length > 0 ? 'image' : 'text',
    });
    begin({
      contentA: effectiveFirst,
      contentB: second || null,
      contextOverride: null,
      parentTestId: null,
      media: applyStableMediaOptions(media),
    });
    focusedRef.current = false;
    setComposerFocused(false);
    requestAnimationFrame(() => router.push('/perception/confirm'));
  };

  const showPermissionDenied = (kind: 'camera' | 'photos') => {
    Alert.alert(
      kind === 'camera' ? 'Camera is off' : 'Photos are off',
      kind === 'camera'
        ? 'Turn on camera access to capture what you want people to judge.'
        : 'Turn on photo access to choose images for your Ask.',
      [
        { text: 'Keep typing', style: 'cancel' },
        { text: 'Settings', onPress: () => void Linking.openSettings() },
      ],
    );
  };

  const addPreparedMedia = async (source: SourceImage, replaceIndex: number | null) => {
    try {
      const nextItem = await createLocalPerceptionMedia(source);
      setComparing(false);
      setContentB('');
      setMedia((current) => {
        const next = [...current];
        if (replaceIndex !== null) {
          next[replaceIndex] = nextItem;
          return applyStableMediaOptions(next.slice(0, 2));
        }
        return applyStableMediaOptions([...next, nextItem].slice(0, 2));
      });
    } catch {
      Alert.alert('Couldn’t use that photo', 'Try another photo or keep asking with text.');
    }
  };

  const openCamera = async (replaceIndex: number | null = null) => {
    Keyboard.dismiss();
    composerRef.current?.blur();
    focusedRef.current = false;
    setComposerFocused(false);
    const permission = await Camera.requestCameraPermissionsAsync();
    if (!permission.granted) {
      showPermissionDenied('camera');
      return;
    }
    setReplaceMediaIndex(replaceIndex);
    setCameraOpen(true);
  };

  const pickPhotos = async (replaceIndex: number | null = null) => {
    if (pickingPhotosRef.current) return;
    Keyboard.dismiss();
    composerRef.current?.blur();
    focusedRef.current = false;
    setComposerFocused(false);
    pickingPhotosRef.current = true;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync(false);
      if (!permission.granted) {
        showPermissionDenied('photos');
        return;
      }
      const remainingSlots = replaceIndex === null ? Math.max(0, 2 - media.length) : 1;
      if (remainingSlots < 1) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'images',
        allowsMultipleSelection: remainingSlots > 1,
        selectionLimit: remainingSlots,
        quality: 1,
      });
      if (result.canceled) return;
      const assets = Array.isArray(result.assets) ? result.assets.slice(0, remainingSlots) : [];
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
      Alert.alert('Couldn’t open Photos', 'Try again or keep asking with text.');
    } finally {
      pickingPhotosRef.current = false;
    }
  };

  const removeMedia = (index: number) => {
    setMedia((current) => applyStableMediaOptions(current.filter((_, itemIndex) => itemIndex !== index)));
  };

  const swapMedia = () => {
    setMedia((current) => {
      if (current.length !== 2) return current;
      const first = current[0];
      const second = current[1];
      if (!first || !second) return current;
      return applyStableMediaOptions([second, first]);
    });
  };

  const capturePhoto = (photo: CameraCapturedPicture) => {
    const index = replaceMediaIndex;
    setCameraOpen(false);
    setReplaceMediaIndex(null);
    void addPreparedMedia(
      {
        uri: photo.uri,
        width: photo.width,
        height: photo.height,
      },
      index,
    );
  };

  return (
    <View
      onLayout={(event) => containerHeight.set(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
        <Animated.View pointerEvents={composerFocused ? 'none' : 'auto'} style={[styles.homeContent, backgroundStyle]}>
          <View style={[styles.thresholdLine, { backgroundColor: colors.hairline }]} />
          <Reveal style={[styles.prompt, mediaMode && styles.mediaPrompt]}>
            <View style={styles.promptTopLine}>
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
                <Text maxFontSizeMultiplier={1.25} style={[styles.guidance, { color: colors.textSecondary }]}>
                  Show it or type it.
                </Text>
              </>
            ) : null}
          </Reveal>
        </Animated.View>
        <View style={{ height: composerSpacerHeight }} />
      </Screen>

      <FocusBackdrop
        active={composerFocused}
        isDark={isDark}
        animatedStyle={backdropStyle}
        onDismiss={() => {
          Keyboard.dismiss();
          composerRef.current?.blur();
          setComposerFocused(false);
        }}
      />

      <Animated.View
        onLayout={(event) => {
          composerY.set(event.nativeEvent.layout.y);
          composerHeight.set(event.nativeEvent.layout.height);
        }}
        style={[styles.composerWrap, composerStyle]}>
        <Reveal delay={110}>
          <PerceptionComposer
            ref={composerRef}
            comparing={comparing}
            contentA={contentA}
            contentB={contentB}
            media={media}
            compactMedia={compactMedia}
            onChangeA={setContentA}
            onChangeB={setContentB}
            onCamera={media.length < 2 ? () => void openCamera() : undefined}
            onComparingChange={(value) => {
              setComparing(value);
              if (!value) setContentB('');
            }}
            onFocusChange={setComposerFocused}
            onPhotos={media.length < 2 ? () => void pickPhotos() : undefined}
            onRemoveMedia={removeMedia}
            onReplaceMedia={(index) => void pickPhotos(index)}
            onRetakeMedia={(index) => void openCamera(index)}
            onSwapMedia={swapMedia}
            onSubmit={submit}
          />
        </Reveal>
        <Animated.View pointerEvents="none" style={[styles.supportingCopyWrap, supportingCopyStyle]}>
          <Text style={[styles.supportingCopy, { color: colors.textSecondary }]}>
            We’ll find the people whose take matters
          </Text>
        </Animated.View>
      </Animated.View>
      {cameraOpen ? (
        <AskCameraCapture
          onCancel={() => {
            setCameraOpen(false);
            setReplaceMediaIndex(null);
          }}
          onCapture={capturePhoto}
          onPhotos={() => {
            const index = replaceMediaIndex;
            setCameraOpen(false);
            setReplaceMediaIndex(null);
            void pickPhotos(index);
          }}
        />
      ) : null}
    </View>
  );
}

function FocusBackdrop({
  active,
  animatedStyle,
  isDark,
  onDismiss,
}: {
  active: boolean;
  animatedStyle: AnimatedStyle<ViewStyle>;
  isDark: boolean;
  onDismiss: () => void;
}) {
  return (
    <Animated.View pointerEvents={active ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, styles.backdrop, animatedStyle]}>
      <BlurView
        blurMethod="dimezisBlurViewSdk31Plus"
        intensity={68}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
      />
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(0,0,0,0.12)' : 'rgba(244,243,239,0.1)' }]}
      />
      <Pressable accessibilityLabel="Close preview editor" accessibilityRole="button" onPress={onDismiss} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  screen: { paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight + space.sm },
  homeContent: { flex: 1 },
  thresholdLine: { width: 34, height: 1, marginTop: space.xl },
  prompt: { flex: 1, justifyContent: 'center', paddingTop: space.xl, paddingBottom: space.md },
  mediaPrompt: { justifyContent: 'flex-start', paddingTop: space.lg },
  promptTopLine: { minHeight: 28, marginBottom: space.md, justifyContent: 'center' },
  eyebrow: { ...type.eyebrow },
  title: { ...type.display, marginBottom: space.lg, maxWidth: 520, flexShrink: 1 },
  compactTitle: { fontSize: 43, lineHeight: 46 },
  mediaTitle: { fontSize: 44, lineHeight: 47, maxWidth: 360 },
  guidance: { ...type.body, maxWidth: 350 },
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
  supportingCopyWrap: {
    position: 'absolute',
    top: '100%',
    left: layout.gutter,
    right: layout.gutter,
    paddingTop: space.md,
  },
  supportingCopy: { ...type.caption, textAlign: 'center' },
  backdrop: { zIndex: 1 },
});
