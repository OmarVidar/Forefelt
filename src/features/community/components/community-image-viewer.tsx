import { Image } from 'expo-image';
import { useEffect, useMemo } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, motion, opacity, palette, space, type } from '@/design/tokens';
import type { CommunityMessage } from '@/features/community/model';
import { selectionHaptic } from '@/lib/haptics';
import { stableImageCacheKey } from '@/lib/media-cache';

const previewTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function CommunityImageViewer({
  message,
  onClose,
}: {
  message: CommunityMessage | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const imageUrl = message?.deletedAt ? undefined : message?.attachment?.url;
  const imageCacheKey = imageUrl
    ? stableImageCacheKey({
        id: message?.attachment?.id,
        objectPath: message?.attachment?.objectPath,
        uri: imageUrl,
        prefix: 'chat-img',
      })
    : undefined;
  const open = Boolean(imageUrl);

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const backdropOpacity = useSharedValue(1);

  useEffect(() => {
    scale.set(1);
    savedScale.set(1);
    translateX.set(0);
    translateY.set(0);
    savedX.set(0);
    savedY.set(0);
    backdropOpacity.set(1);
  }, [backdropOpacity, imageUrl, savedScale, savedX, savedY, scale, translateX, translateY]);

  useEffect(() => () => {
    cancelAnimation(scale);
    cancelAnimation(translateX);
    cancelAnimation(translateY);
    cancelAnimation(backdropOpacity);
  }, [backdropOpacity, scale, translateX, translateY]);

  const createdAt = message?.createdAt ?? null;
  const formattedTimestamp = useMemo(() => {
    if (!createdAt) return '';
    return previewTimeFormatter.format(new Date(createdAt));
  }, [createdAt]);

  const composedGesture = useMemo(() => {
    const clampPan = (x: number, y: number, currentScale: number) => {
      'worklet';
      const maxX = ((currentScale - 1) * width) / 2;
      const maxY = ((currentScale - 1) * height) / 2;
      return {
        x: Math.min(Math.max(x, -maxX), maxX),
        y: Math.min(Math.max(y, -maxY), maxY),
      };
    };

    const pinch = Gesture.Pinch()
      .onStart(() => {
        savedScale.set(scale.get());
      })
      .onUpdate((event) => {
        const next = Math.min(Math.max(savedScale.get() * event.scale, 1), 4);
        scale.set(next);
      })
      .onEnd(() => {
        const current = scale.get();
        if (current <= 1.05) {
          scale.set(withSpring(1, motion.spring.soft));
          savedScale.set(1);
          translateX.set(withSpring(0, motion.spring.soft));
          translateY.set(withSpring(0, motion.spring.soft));
          savedX.set(0);
          savedY.set(0);
        } else {
          savedScale.set(current);
          const clamped = clampPan(translateX.get(), translateY.get(), current);
          translateX.set(withSpring(clamped.x, motion.spring.soft));
          translateY.set(withSpring(clamped.y, motion.spring.soft));
          savedX.set(clamped.x);
          savedY.set(clamped.y);
        }
      });

    const pan = Gesture.Pan()
      .maxPointers(2)
      .onStart(() => {
        savedX.set(translateX.get());
        savedY.set(translateY.get());
      })
      .onUpdate((event) => {
        const currentScale = scale.get();
        if (currentScale > 1.05) {
          const clamped = clampPan(
            savedX.get() + event.translationX,
            savedY.get() + event.translationY,
            currentScale,
          );
          translateX.set(clamped.x);
          translateY.set(clamped.y);
        } else {
          translateY.set(event.translationY);
          const progress = Math.min(1, Math.abs(event.translationY) / 260);
          backdropOpacity.set(1 - progress * 0.55);
        }
      })
      .onEnd((event) => {
        const currentScale = scale.get();
        if (currentScale > 1.05) {
          savedX.set(translateX.get());
          savedY.set(translateY.get());
          return;
        }
        const shouldDismiss =
          Math.abs(event.translationY) > 110 || Math.abs(event.velocityY) > 900;
        if (shouldDismiss) {
          backdropOpacity.set(withTiming(0, { duration: 140 }));
          runOnJS(onClose)();
          return;
        }
        translateY.set(withSpring(0, motion.spring.soft));
        backdropOpacity.set(withTiming(1, { duration: 160 }));
      });

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd(() => {
        if (scale.get() > 1.1) {
          scale.set(withSpring(1, motion.spring.soft));
          savedScale.set(1);
          translateX.set(withSpring(0, motion.spring.soft));
          translateY.set(withSpring(0, motion.spring.soft));
          savedX.set(0);
          savedY.set(0);
        } else {
          scale.set(withSpring(2.5, motion.spring.soft));
          savedScale.set(2.5);
        }
      });

    return Gesture.Simultaneous(doubleTap, Gesture.Simultaneous(pinch, pan));
  }, [backdropOpacity, height, onClose, savedScale, savedX, savedY, scale, translateX, translateY, width]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  const imageAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible={open}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />

        <View style={styles.stage}>
          <GestureDetector gesture={composedGesture}>
            <Animated.View style={[styles.imageFrame, imageAnimatedStyle]}>
              {imageUrl ? (
                <Image
                  accessibilityLabel="Full screen photo preview"
                  cachePolicy="memory-disk"
                  contentFit="contain"
                  recyclingKey={imageCacheKey ?? imageUrl}
                  source={imageCacheKey ? { uri: imageUrl, cacheKey: imageCacheKey } : { uri: imageUrl }}
                  style={{ width, height: height * 0.78 }}
                  transition={0}
                />
              ) : null}
            </Animated.View>
          </GestureDetector>
        </View>

        <Animated.View
          entering={FadeIn.duration(motion.duration.fast)}
          pointerEvents="box-none"
          style={[styles.topBar, { paddingTop: insets.top + space.sm }]}>
          <View style={styles.metaCopy}>
            <Text numberOfLines={1} style={styles.authorName}>
              {message?.author.displayName ?? 'Member'}
            </Text>
            {formattedTimestamp ? (
              <Text numberOfLines={1} style={styles.timestamp}>
                {formattedTimestamp}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityLabel="Close photo preview"
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => {
              selectionHaptic();
              onClose();
            }}
            style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
            <ForefeltIcon color={palette.paper} name={icons.close} size={20} />
          </Pressable>
        </Animated.View>

        {message?.body ? (
          <View
            pointerEvents="none"
            style={[styles.captionBar, { paddingBottom: insets.bottom + space.md }]}>
            <Text numberOfLines={4} style={styles.captionText}>
              {message.body}
            </Text>
          </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    backgroundColor: 'rgba(5, 5, 5, 0.96)',
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageFrame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: layout.gutter,
    paddingBottom: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    backgroundColor: 'rgba(5, 5, 5, 0.45)',
  },
  metaCopy: {
    flex: 1,
    gap: 2,
  },
  authorName: {
    ...type.bodyStrong,
    color: palette.paper,
    fontSize: 15,
    lineHeight: 19,
  },
  timestamp: {
    ...type.caption,
    color: palette.ash,
    fontSize: 12,
    lineHeight: 15,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(245, 243, 238, 0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245, 243, 238, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: layout.gutter,
    paddingTop: space.md,
    backgroundColor: 'rgba(5, 5, 5, 0.62)',
  },
  captionText: {
    ...type.body,
    color: palette.paper,
    fontSize: 15,
    lineHeight: 21,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
