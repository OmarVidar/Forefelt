import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { transitionHaptic } from '@/lib/haptics';
import type { LocalPerceptionMedia } from '@/features/perception/model';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';

type Props = {
  contentA: string;
  compactMedia?: boolean;
  focused?: boolean;
  media: LocalPerceptionMedia[];
  onChangeA: (value: string) => void;
  onCamera?: () => void;
  onFocusChange?: (focused: boolean) => void;
  onPhotos?: () => void;
  onRemoveMedia?: (index: number) => void;
  onReplaceMedia?: (index: number) => void;
  onRetakeMedia?: (index: number) => void;
  onSwapMedia?: () => void;
  onSubmit: () => void;
};

export type PerceptionComposerHandle = {
  blur: () => void;
  focus: () => void;
};

export const PerceptionComposer = forwardRef<PerceptionComposerHandle, Props>(
  function PerceptionComposer(
    {
      contentA,
      compactMedia = false,
      focused = false,
      media,
      onChangeA,
      onCamera,
      onFocusChange,
      onPhotos,
      onRemoveMedia,
      onReplaceMedia,
      onRetakeMedia,
      onSwapMedia,
      onSubmit,
    },
    forwardedRef,
  ) {
    const { colors, isDark } = useForefeltTheme();
    const reducedMotion = useReducedMotion();
    const firstInput = useRef<TextInput>(null);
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
        style={[styles.root, hasMedia ? styles.mediaRoot : styles.emptyRoot]}>
        {hasMedia ? (
          <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(motion.duration.standard)}>
            <PerceptionMediaGrid
              compact={compactMedia || focused}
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
              onSwap={mediaComparison ? onSwapMedia : undefined}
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
              focused && styles.photoWellFocused,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && styles.pressed,
            ]}>
            <View style={[styles.wellIcon, { backgroundColor: colors.inverse }]}>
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

        <View
          style={[
            styles.questionPanel,
            hasMedia && styles.questionPanelWithMedia,
            focused && styles.questionPanelFocused,
            {
              backgroundColor: hasMedia ? 'transparent' : colors.surface,
              borderColor: hasMedia ? colors.hairline : colors.border,
            },
          ]}>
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
              hasMedia && styles.inputWithMedia,
              focused && styles.inputFocused,
              { color: colors.text },
            ]}
            submitBehavior="submit"
            testID="perception-input-a"
            textAlignVertical="top"
            value={contentA}
          />
        </View>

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
      </Animated.View>
    );
  },
);

const styles = StyleSheet.create({
  root: {
    gap: space.sm,
  },
  emptyRoot: {
    minHeight: 248,
  },
  mediaRoot: {
    minHeight: 0,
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
  questionPanel: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xs,
  },
  questionPanelWithMedia: {
    borderWidth: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 0,
    paddingHorizontal: space.xs,
    paddingTop: space.md,
  },
  questionPanelFocused: {
    paddingTop: space.sm,
  },
  input: {
    ...type.body,
    minHeight: 62,
    maxHeight: 130,
    padding: 0,
    paddingBottom: space.sm,
  },
  inputWithMedia: {
    ...type.bodyStrong,
    fontSize: 22,
    lineHeight: 29,
    minHeight: 56,
  },
  inputFocused: {
    minHeight: 72,
    maxHeight: 150,
  },
  submit: {
    alignSelf: 'flex-end',
    minWidth: 132,
    height: 44,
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
