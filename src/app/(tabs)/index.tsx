import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
} from 'react-native-reanimated';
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
import { transitionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

export default function HomeScreen() {
  const { colors } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const { status } = useEntrySession();
  const { begin } = usePerceptionDraft();
  const [contentA, setContentA] = useState('');
  const [media, setMedia] = useState<LocalPerceptionMedia[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [replaceMediaIndex, setReplaceMediaIndex] = useState<number | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const composerRef = useRef<PerceptionComposerHandle>(null);
  const focusedRef = useRef(false);
  const pickingPhotosRef = useRef(false);
  const keyboard = useAnimatedKeyboard();
  const compact = width < 380 || height < 720;
  const mediaMode = media.length > 0;
  const compactMedia = mediaMode && (composerFocused || compact || height < 780);

  useEffect(() => {
    focusedRef.current = composerFocused;
  }, [composerFocused]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subscription = Keyboard.addListener(eventName, () => {
      if (!focusedRef.current) return;
      composerRef.current?.blur();
      setComposerFocused(false);
    });
    return () => subscription.remove();
  }, []);

  const canvasInsetStyle = useAnimatedStyle(() => ({
    paddingBottom: keyboard.height.value > 0
      ? keyboard.height.value + space.sm
      : layout.tabBarHeight + space.md,
  }));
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
    const effectiveFirst = !first && media.length === 2
      ? 'Which one?'
      : !first && media.length === 1
        ? 'Does this look good?'
        : first;
    if (!effectiveFirst) return;
    if (status !== 'authenticated') {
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
      setMedia((current) => {
        const next = [...current];
        if (replaceIndex !== null) {
          next[replaceIndex] = nextItem;
          return applyStableMediaOptions(next.slice(0, 2));
        }
        return applyStableMediaOptions([...next, nextItem].slice(0, 2));
      });
      transitionHaptic();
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
    transitionHaptic();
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
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
        <Animated.View
          style={[
            styles.canvas,
            composerFocused && styles.canvasFocused,
            canvasInsetStyle,
          ]}>
          <Reveal
            style={[
              styles.identity,
              mediaMode && styles.mediaIdentity,
              composerFocused && styles.focusedIdentity,
            ]}>
            <View style={[styles.promptTopLine, mediaMode && styles.mediaPromptTopLine]}>
              <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>ASK PEOPLE</Text>
            </View>
            {!mediaMode && !composerFocused ? (
              <Text
                maxFontSizeMultiplier={1.12}
                style={[
                  styles.title,
                  compact && styles.compactTitle,
                  { color: colors.text },
                ]}>
                What you gonna do?
              </Text>
            ) : null}
          </Reveal>

          <Reveal
            delay={90}
            style={[
              styles.composerSlot,
              mediaMode && styles.mediaComposerSlot,
              composerFocused && styles.composerSlotFocused,
            ]}>
            <PerceptionComposer
              ref={composerRef}
              contentA={contentA}
              focused={composerFocused}
              media={media}
              compactMedia={compactMedia}
              onChangeA={setContentA}
              onCamera={media.length < 2 ? () => void openCamera() : undefined}
              onFocusChange={setComposerFocused}
              onPhotos={media.length < 2 ? () => void pickPhotos() : undefined}
              onRemoveMedia={removeMedia}
              onReplaceMedia={(index) => void pickPhotos(index)}
              onRetakeMedia={(index) => void openCamera(index)}
              onSwapMedia={swapMedia}
              onSubmit={submit}
            />
          </Reveal>
        </Animated.View>
      </Screen>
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

const styles = StyleSheet.create({
  root: { flex: 1 },
  screen: { paddingHorizontal: layout.gutter },
  canvas: {
    flex: 1,
    paddingTop: space.lg,
  },
  canvasFocused: {
    paddingTop: space.md,
  },
  identity: {
    marginBottom: space.lg,
  },
  mediaIdentity: {
    marginBottom: space.sm,
  },
  focusedIdentity: {
    marginBottom: space.xs,
  },
  promptTopLine: { minHeight: 22, marginBottom: space.sm, justifyContent: 'center' },
  mediaPromptTopLine: { marginBottom: 0 },
  eyebrow: { ...type.eyebrow },
  title: { ...type.display, lineHeight: 51, marginBottom: 0, maxWidth: 520, flexShrink: 1 },
  compactTitle: { fontSize: 42, lineHeight: 43 },
  composerSlot: {
    width: '100%',
  },
  mediaComposerSlot: {
    marginHorizontal: -space.sm,
  },
  composerSlotFocused: {
    flex: 1,
  },
});
