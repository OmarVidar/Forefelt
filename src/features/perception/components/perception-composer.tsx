import { BlurTargetView, BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  type AnimatedStyle,
  FadeIn,
  LinearTransition,
} from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useReduceTransparency } from '@/hooks/use-reduce-transparency';
import { transitionHaptic } from '@/lib/haptics';
import type { LocalPerceptionMedia } from '@/features/perception/model';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';

type Props = {
  compactEmpty?: boolean;
  contentA: string;
  focusBackdropStyle?: AnimatedStyle<ViewStyle>;
  focused?: boolean;
  media: LocalPerceptionMedia[];
  onChangeA: (value: string) => void;
  onCamera?: () => void;
  onFocusChange?: (focused: boolean) => void;
  onPhotos?: () => void;
  onRemoveMedia?: (index: number) => void;
  onReplaceMedia?: (index: number) => void;
  onRetakeMedia?: (index: number) => void;
  onDismissFocus?: () => void;
  onQuestionLayout?: (event: LayoutChangeEvent) => void;
  onSubmit: () => void;
  questionAnimatedStyle?: AnimatedStyle<ViewStyle>;
};

export type PerceptionComposerHandle = {
  blur: () => void;
  focus: () => void;
};

export const PerceptionComposer = forwardRef<PerceptionComposerHandle, Props>(
  function PerceptionComposer(
    {
      compactEmpty = false,
      contentA,
      focusBackdropStyle,
      focused = false,
      media,
      onChangeA,
      onCamera,
      onFocusChange,
      onPhotos,
      onRemoveMedia,
      onReplaceMedia,
      onRetakeMedia,
      onDismissFocus,
      onQuestionLayout,
      onSubmit,
      questionAnimatedStyle,
    },
    forwardedRef,
  ) {
    const { colors, isDark } = useForefeltTheme();
    const { height: windowHeight, width: windowWidth } = useWindowDimensions();
    const reducedMotion = useReducedMotion();
    const reduceTransparency = useReduceTransparency();
    const firstInput = useRef<TextInput>(null);
    const mediaBlurTargetRef = useRef<View>(null);
    const mediaComparison = media.length === 2;
    const hasMedia = media.length > 0;
    const effectiveContentA = mediaComparison && !contentA.trim() ? 'Which one?' : contentA.trim();
    const canSubmit = Boolean(effectiveContentA);
    const [placeholderIndex, setPlaceholderIndex] = useState(0);
    const placeholderOptions = mediaComparison
      ? ['Which one?']
      : media.length === 1
        ? ['Does this look good?', 'Should I go with this?', 'Would you pick this?']
        : ['Which one should I wear?', 'Should I send this?', 'New kicks or the old ones?'];
    const placeholder = placeholderOptions[placeholderIndex % placeholderOptions.length] ?? 'What do you want to ask?';

    useEffect(() => {
      if (reducedMotion || contentA.trim() || placeholderOptions.length < 2) return;
      const timer = setInterval(() => {
        setPlaceholderIndex((value) => value + 1);
      }, 8_500);
      return () => clearInterval(timer);
    }, [contentA, placeholderOptions.length, reducedMotion]);

    useImperativeHandle(forwardedRef, () => ({
      blur: () => {
        firstInput.current?.blur();
      },
      focus: () => firstInput.current?.focus(),
    }), []);

    const submit = () => {
      if (!canSubmit) return;
      Keyboard.dismiss();
      firstInput.current?.blur();
      transitionHaptic();
      onSubmit();
    };

    const addComparison = () => {
      if (onCamera && onPhotos) {
        Alert.alert('Compare another', undefined, [
          { text: 'Take another', onPress: onCamera },
          { text: 'Choose one', onPress: onPhotos },
          { text: 'Cancel', style: 'cancel' },
        ]);
        return;
      }
      if (onCamera) onCamera();
      else onPhotos?.();
    };

    return (
      <Animated.View
        accessibilityLabel="Ask people composer"
        layout={reducedMotion ? undefined : LinearTransition.duration(motion.duration.standard)}
        style={[
          styles.root,
          hasMedia ? styles.mediaRoot : styles.emptyRoot,
          !hasMedia && compactEmpty && styles.emptyRootCompact,
        ]}>
        {hasMedia ? (
          <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.standard)}>
            <PerceptionMediaGrid
              items={media.map((item) => ({
                id: item.localId,
                uri: item.uri,
                width: item.width,
                height: item.height,
                option: item.option,
              }))}
              mode="compose"
              onAddComparison={media.length === 1 ? addComparison : undefined}
              onRemove={onRemoveMedia}
              onReplace={onReplaceMedia}
              onRetake={onRetakeMedia}
              showCompareSlot={media.length === 1}
            />
          </Animated.View>
        ) : (
          <Pressable
            accessibilityHint="Opens the camera. Use the photo button inside this area to choose from your library."
            accessibilityLabel="Show people"
            accessibilityRole="button"
            disabled={!onCamera}
            onPress={onCamera}
            style={({ pressed }) => [
              styles.photoWell,
              compactEmpty && styles.photoWellCompact,
              focused && styles.photoWellFocused,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && styles.pressed,
            ]}>
            <View
              style={[
                styles.wellIcon,
                compactEmpty && styles.wellIconCompact,
                { backgroundColor: colors.inverse },
              ]}>
              <ForefeltIcon color={colors.inverseText} name={icons.camera} size={focused ? 18 : 24} />
            </View>
            <View style={styles.wellCopy}>
              <Text style={[styles.wellTitle, { color: colors.text }]}>Show people</Text>
              {!focused ? (
                <Text style={[styles.wellHint, { color: colors.textSecondary }]}>Take a picture</Text>
              ) : null}
            </View>
            {onPhotos ? (
              <Pressable
                accessibilityLabel="Choose from library"
                accessibilityRole="button"
                onPress={(event) => {
                  event.stopPropagation();
                  onPhotos();
                }}
                style={({ pressed }) => [
                  styles.libraryAction,
                  { backgroundColor: colors.canvas, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}>
                <ForefeltIcon color={colors.text} name={icons.photo} size={18} />
                {!focused ? <Text style={[styles.libraryLabel, { color: colors.text }]}>Photos</Text> : null}
              </Pressable>
            ) : null}
          </Pressable>
        )}

        {hasMedia ? (
          <Animated.View
            pointerEvents={focused ? 'auto' : 'none'}
            style={[
              styles.mediaFocusBackdrop,
              {
                bottom: -(layout.tabBarHeight + windowHeight * 0.1),
                height: windowHeight * 1.34,
                left: -(windowWidth * 0.18 + space.sm),
                width: windowWidth * 1.36,
              },
              focusBackdropStyle,
            ]}>
            <BlurTargetView
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              pointerEvents="none"
              ref={mediaBlurTargetRef}
              style={StyleSheet.absoluteFill}>
              {media.map((item, index) => (
                <Image
                  key={`focus-atmosphere-${item.localId}`}
                  blurRadius={reduceTransparency ? 42 : 34}
                  contentFit="cover"
                  source={{ uri: item.uri }}
                  style={[
                    StyleSheet.absoluteFill,
                    styles.atmosphereImage,
                    {
                      opacity: reduceTransparency
                        ? media.length === 2 ? 0.16 : 0.22
                        : media.length === 2 ? 0.32 : 0.48,
                      transform: [
                        { translateX: media.length === 2 ? (index === 0 ? -windowWidth * 0.1 : windowWidth * 0.1) : 0 },
                        { scale: media.length === 2 ? 1.12 : 1.08 },
                      ],
                    },
                  ]}
                />
              ))}
            </BlurTargetView>
            {!reduceTransparency ? (
              <BlurView
                blurMethod="dimezisBlurViewSdk31Plus"
                blurReductionFactor={2.5}
                blurTarget={mediaBlurTargetRef}
                intensity={54}
                pointerEvents="none"
                style={StyleSheet.absoluteFill}
                tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
              />
            ) : null}
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: colors.canvas,
                  opacity: reduceTransparency ? 0.74 : isDark ? 0.56 : 0.6,
                },
              ]}
            />
            <Pressable
              accessibilityLabel="Close question editor"
              accessibilityRole="button"
              onPress={onDismissFocus}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        ) : null}

        <Animated.View
          onLayout={onQuestionLayout}
          style={[
            styles.questionComposition,
            focused && styles.questionCompositionFocused,
            questionAnimatedStyle,
          ]}>
          <ForefeltMaterial
            accessibilityLabel="Ask people question composer"
            materialStyle="regular"
            style={[
              styles.questionPanel,
              !hasMedia && compactEmpty && styles.questionPanelCompact,
              focused && styles.questionPanelFocused,
              { borderColor: focused ? colors.textSecondary : colors.border },
            ]}>
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]}
            />
            <TextInput
              ref={firstInput}
              accessibilityHint={mediaComparison && !contentA.trim() ? 'If left blank, Forefelt will ask Which one?' : undefined}
              accessibilityLabel="What you want to ask people"
              autoCapitalize="sentences"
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

            <View style={styles.toolbar}>
              <View />
              {canSubmit ? (
                <Pressable
                  accessibilityLabel="Ask real people"
                  accessibilityRole="button"
                  onPress={submit}
                  style={({ pressed }) => [
                    styles.submit,
                    { backgroundColor: colors.inverse },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.submitLabel, { color: colors.inverseText }]}>Ask people</Text>
                  <ForefeltIcon color={colors.inverseText} name={icons.arrowUp} size={16} />
                </Pressable>
              ) : null}
            </View>
          </ForefeltMaterial>
        </Animated.View>
      </Animated.View>
    );
  },
);

const styles = StyleSheet.create({
  root: {
    gap: space.sm,
    overflow: 'visible',
  },
  emptyRoot: {
    minHeight: 248,
  },
  emptyRootCompact: {
    gap: space.xs,
  },
  mediaRoot: {
    minHeight: 0,
  },
  mediaFocusBackdrop: {
    position: 'absolute',
    overflow: 'hidden',
    zIndex: 1,
  },
  atmosphereImage: {
    backfaceVisibility: 'hidden',
  },
  photoWell: {
    minHeight: 224,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    overflow: 'hidden',
    padding: space.lg,
  },
  photoWellCompact: {
    minHeight: 176,
    padding: space.md,
  },
  photoWellFocused: {
    minHeight: 82,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    paddingRight: 64,
  },
  wellIcon: {
    width: 62,
    height: 62,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wellIconCompact: {
    width: 52,
    height: 52,
  },
  wellCopy: {
    alignItems: 'center',
    gap: space.xxs,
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
    height: layout.minimumTouchTarget,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: space.xs,
    paddingHorizontal: space.md,
  },
  libraryLabel: { ...type.caption },
  questionComposition: {
    zIndex: 2,
  },
  questionCompositionFocused: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 8,
  },
  questionPanel: {
    minHeight: 126,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.xs,
  },
  questionPanelCompact: {
    minHeight: 112,
    paddingTop: space.md,
  },
  questionPanelFocused: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    ...type.body,
    minHeight: 54,
    maxHeight: 128,
    padding: 0,
    paddingBottom: space.sm,
  },
  inputCompact: {
    minHeight: 46,
  },
  toolbar: {
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  submit: {
    minWidth: 132,
    height: 40,
    borderRadius: radius.pill,
    flexDirection: 'row',
    gap: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  submitLabel: { ...type.caption },
  pressed: {
    opacity: opacity.pressed,
  },
});
