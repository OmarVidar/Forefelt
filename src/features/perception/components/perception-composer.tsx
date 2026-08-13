import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, opacity, radius, space, type } from '@/design/tokens';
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
    const defaultQuestion = mediaComparison
      ? 'Which one?'
      : media.length === 1
        ? 'Does this look good?'
        : '';
    const effectiveContentA = contentA.trim() || defaultQuestion;
    const canSubmit = Boolean(effectiveContentA);
    const [placeholderIndex, setPlaceholderIndex] = useState(0);
    const placeholderOptions = mediaComparison
      ? ['Which one?']
      : media.length === 1
        ? ['Does this look good?']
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
      transitionHaptic();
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
      <View
        accessibilityLabel="Ask people composer"
        style={[
          styles.root,
          focused && styles.rootFocused,
          hasMedia ? styles.mediaRoot : styles.emptyRoot,
          !hasMedia && focused && styles.emptyRootFocused,
        ]}>
        {hasMedia ? (
          <PerceptionMediaGrid
            compact={compactMedia || focused}
            items={media.map((item) => ({
              id: item.localId,
              uri: item.uri,
              width: item.width,
              height: item.height,
              option: item.option,
            }))}
            onAddComparison={media.length === 1 ? addComparison : undefined}
            onRemove={onRemoveMedia}
            onReplace={onReplaceMedia}
            onRetake={onRetakeMedia}
            onSwap={mediaComparison ? onSwapMedia : undefined}
            showCompareSlot={media.length === 1}
          />
        ) : (
          <Pressable
            accessibilityHint="Opens the camera. Use the photo button inside this area to choose from your library."
            accessibilityLabel="Show it"
            accessibilityRole="button"
            disabled={!onCamera}
            onPress={onCamera}
            style={({ pressed }) => [
              styles.photoWell,
              focused && styles.photoWellFocused,
              { backgroundColor: colors.elevated, borderColor: colors.hairline },
              pressed && styles.pressed,
            ]}>
            <View pointerEvents="none" style={styles.frameLayer}>
              <View style={[styles.frameCorner, styles.frameTopLeft, { borderColor: colors.border }]} />
              <View style={[styles.frameCorner, styles.frameTopRight, { borderColor: colors.border }]} />
              <View style={[styles.frameCorner, styles.frameBottomLeft, { borderColor: colors.border }]} />
              <View style={[styles.frameCorner, styles.frameBottomRight, { borderColor: colors.border }]} />
            </View>
            <View style={[styles.wellIcon, { borderColor: colors.border }]}>
              <ForefeltIcon color={colors.text} name={icons.camera} size={focused ? 18 : 24} />
            </View>
            <View style={styles.wellCopy}>
              <Text style={[styles.wellTitle, { color: colors.text }]}>Show it</Text>
            </View>
            {onPhotos ? (
              <Pressable
                accessibilityLabel="Choose from photos"
                accessibilityRole="button"
                onPress={(event) => {
                  event.stopPropagation();
                  onPhotos();
                }}
                style={({ pressed }) => [
                  styles.libraryAction,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}>
                <ForefeltIcon color={colors.text} name={icons.photo} size={18} />
              </Pressable>
            ) : null}
          </Pressable>
        )}

        <View
          style={[
            styles.questionComposer,
            focused && styles.questionComposerFocused,
            hasMedia && styles.mediaQuestionComposer,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}>
          <TextInput
            ref={firstInput}
            accessibilityHint={!contentA.trim() && defaultQuestion ? `If left blank, Forefelt will ask ${defaultQuestion}` : undefined}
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
            style={[styles.input, focused && styles.inputFocused, { color: colors.text }]}
            submitBehavior="submit"
            testID="perception-input-a"
            textAlignVertical="center"
            value={contentA}
          />
          {canSubmit ? (
            <Pressable
              accessibilityLabel="Ask real people"
              accessibilityRole="button"
              onPress={submit}
              style={({ pressed }) => [
                styles.submit,
                focused && styles.submitFocused,
                { backgroundColor: colors.inverse },
                pressed && styles.pressed,
              ]}>
              {!focused ? (
                <Text style={[styles.submitLabel, { color: colors.inverseText }]}>Ask people</Text>
              ) : null}
              <ForefeltIcon color={colors.inverseText} name={icons.arrowUp} size={16} />
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  root: {
    gap: space.md,
  },
  rootFocused: {
    flex: 1,
  },
  emptyRoot: {
    minHeight: 238,
  },
  emptyRootFocused: {
    minHeight: 0,
  },
  mediaRoot: {
    minHeight: 0,
  },
  photoWell: {
    minHeight: 196,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    overflow: 'hidden',
    padding: space.xl,
  },
  photoWellFocused: {
    minHeight: 92,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    paddingRight: 72,
  },
  frameLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  frameCorner: {
    position: 'absolute',
    width: 24,
    height: 24,
  },
  frameTopLeft: {
    left: space.md,
    top: space.md,
    borderLeftWidth: 1,
    borderTopWidth: 1,
  },
  frameTopRight: {
    right: space.md,
    top: space.md,
    borderRightWidth: 1,
    borderTopWidth: 1,
  },
  frameBottomLeft: {
    left: space.md,
    bottom: space.md,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
  },
  frameBottomRight: {
    right: space.md,
    bottom: space.md,
    borderRightWidth: 1,
    borderBottomWidth: 1,
  },
  wellIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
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
    right: space.lg,
    bottom: space.lg,
    width: layout.minimumTouchTarget,
    height: layout.minimumTouchTarget,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  questionComposer: {
    minHeight: 58,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.lg,
    paddingRight: space.xs,
    paddingVertical: space.xs,
  },
  questionComposerFocused: {
    marginTop: 'auto',
  },
  mediaQuestionComposer: {
    marginHorizontal: space.sm,
  },
  input: {
    ...type.body,
    flex: 1,
    minHeight: 34,
    maxHeight: 88,
    padding: 0,
    paddingVertical: 0,
  },
  inputFocused: {
    minHeight: 34,
    maxHeight: 96,
  },
  submit: {
    minWidth: 128,
    height: 46,
    borderRadius: radius.pill,
    flexDirection: 'row',
    gap: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  submitFocused: {
    minWidth: layout.minimumTouchTarget,
    width: layout.minimumTouchTarget,
    paddingHorizontal: 0,
  },
  submitLabel: { ...type.caption },
  pressed: {
    opacity: opacity.pressed,
  },
});
