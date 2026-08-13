import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { transitionHaptic } from '@/lib/haptics';
import type { LocalPerceptionMedia } from '@/features/perception/model';
import { PerceptionMediaGrid } from '@/features/perception/components/perception-media-grid';

type Props = {
  contentA: string;
  contentB: string;
  comparing: boolean;
  compactMedia?: boolean;
  media: LocalPerceptionMedia[];
  onChangeA: (value: string) => void;
  onChangeB: (value: string) => void;
  onCamera?: () => void;
  onComparingChange: (value: boolean) => void;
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
      contentB,
      comparing,
      compactMedia = false,
      media,
      onChangeA,
      onChangeB,
      onCamera,
      onComparingChange,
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
    const firstInput = useRef<TextInput>(null);
    const secondInput = useRef<TextInput>(null);
    const mediaComparison = media.length === 2;
    const textComparison = comparing && media.length === 0;
    const effectiveContentA = mediaComparison && !contentA.trim() ? 'Which one?' : contentA.trim();
    const canSubmit = Boolean(effectiveContentA) && (!textComparison || Boolean(contentB.trim()));
    const suggestions = media.length === 2
      ? ['Which one?', 'Which looks better?', 'Which should I pick?']
      : media.length === 1
        ? ['Does this look good?', 'Should I go with this?', 'Would you pick this?']
        : [];

    useImperativeHandle(forwardedRef, () => ({
      blur: () => {
        firstInput.current?.blur();
        secondInput.current?.blur();
      },
      focus: () => firstInput.current?.focus(),
    }), []);

    const submit = () => {
      if (!canSubmit) return;
      Keyboard.dismiss();
      firstInput.current?.blur();
      secondInput.current?.blur();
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
      <ForefeltMaterial
        accessibilityLabel="Ask people composer"
        materialStyle="regular"
        style={[styles.editor, { borderColor: colors.border }]}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]} />
        <PerceptionMediaGrid
          compact={compactMedia}
          items={media.map((item) => ({
            id: item.localId,
            uri: item.uri,
            width: item.width,
            height: item.height,
            option: item.option,
          }))}
          onRemove={onRemoveMedia}
          onReplace={onReplaceMedia}
          onRetake={onRetakeMedia}
          onSwap={mediaComparison ? onSwapMedia : undefined}
          showCompareSlot={media.length === 1 && !compactMedia}
          onAddComparison={media.length === 1 ? addComparison : undefined}
        />
        <TextInput
          ref={firstInput}
          accessibilityLabel={textComparison ? 'This version' : 'What you want help deciding'}
          autoCapitalize="sentences"
          enablesReturnKeyAutomatically
          keyboardAppearance={isDark ? 'dark' : 'light'}
          maxLength={2000}
          multiline
          onBlur={() => onFocusChange?.(false)}
          onChangeText={onChangeA}
          onFocus={() => onFocusChange?.(true)}
          onSubmitEditing={submit}
          placeholder={
            media.length === 2
              ? 'Which one?'
              : media.length === 1
                ? 'What do you want to ask?'
                : textComparison
                  ? 'This version'
                  : 'Type what you’re choosing or about to do…'
          }
          placeholderTextColor={colors.textTertiary}
          returnKeyType="send"
          selectionColor={colors.text}
          style={[styles.input, { color: colors.text }]}
          submitBehavior="submit"
          testID="perception-input-a"
          textAlignVertical="top"
          value={contentA}
        />
        {suggestions.length > 0 && !contentA.trim() ? (
          <View style={styles.suggestions}>
            {suggestions.map((suggestion) => (
              <Pressable
                accessibilityRole="button"
                key={suggestion}
                onPress={() => onChangeA(suggestion)}
                style={({ pressed }) => [styles.suggestion, { borderColor: colors.border }, pressed && styles.pressed]}>
                <Text style={[styles.suggestionLabel, { color: colors.textSecondary }]}>{suggestion}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {textComparison ? (
          <View style={[styles.second, { borderTopColor: colors.hairline }]}>
            <TextInput
              ref={secondInput}
              accessibilityLabel="Version B"
              autoCapitalize="sentences"
              enablesReturnKeyAutomatically
              keyboardAppearance={isDark ? 'dark' : 'light'}
              maxLength={2000}
              multiline
              onBlur={() => onFocusChange?.(false)}
              onChangeText={onChangeB}
              onFocus={() => onFocusChange?.(true)}
              onSubmitEditing={submit}
              placeholder="That version"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="send"
              selectionColor={colors.text}
              style={[styles.input, { color: colors.text }]}
              submitBehavior="submit"
              testID="perception-input-b"
              textAlignVertical="top"
              value={contentB}
            />
          </View>
        ) : null}

        <View style={styles.toolbar}>
          <View style={styles.mediaActions}>
            {onCamera && media.length === 0 ? (
              <Pressable
                accessibilityLabel="Open camera"
                accessibilityRole="button"
                onPress={onCamera}
                style={({ pressed }) => [styles.mediaAction, styles.mediaActionPrimary, { backgroundColor: colors.inverse }, pressed && styles.pressed]}>
                <ForefeltIcon color={colors.inverseText} name={icons.camera} size={17} />
                <Text style={[styles.compareLabel, { color: colors.inverseText }]}>Camera</Text>
              </Pressable>
            ) : null}
            {onPhotos && media.length === 0 ? (
              <Pressable
                accessibilityLabel="Choose photos"
                accessibilityRole="button"
                onPress={onPhotos}
                style={({ pressed }) => [styles.mediaAction, { borderColor: colors.border }, pressed && styles.pressed]}>
                <ForefeltIcon color={colors.textSecondary} name={icons.photo} size={17} />
                <Text style={[styles.compareLabel, { color: colors.textSecondary }]}>Photos</Text>
              </Pressable>
            ) : null}
            {media.length === 0 ? (
              <Pressable
                accessibilityLabel={comparing ? 'Use one version' : 'Compare two versions'}
                accessibilityRole="button"
                onPress={() => onComparingChange(!comparing)}
                style={({ pressed }) => [styles.compare, pressed && styles.pressed]}>
                <Text style={[styles.compareLabel, { color: colors.textSecondary }]}>
                  {comparing ? 'One version' : 'Compare versions'}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Pressable
            accessibilityLabel="Ask real people"
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={submit}
            style={({ pressed }) => [
              styles.submit,
              { backgroundColor: colors.inverse, opacity: canSubmit ? 1 : opacity.disabled },
              pressed && canSubmit && styles.pressed,
            ]}>
            <Text style={[styles.submitLabel, { color: colors.inverseText }]}>Ask people</Text>
            <ForefeltIcon color={colors.inverseText} name={icons.arrowRight} size={16} />
          </Pressable>
        </View>
      </ForefeltMaterial>
    );
  },
);

const styles = StyleSheet.create({
  editor: {
    minHeight: 142,
    overflow: 'hidden',
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.sm,
  },
  input: {
    ...type.body,
    minHeight: 58,
    maxHeight: 128,
    padding: 0,
    paddingBottom: space.sm,
    marginTop: space.sm,
  },
  suggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingBottom: space.sm,
  },
  suggestion: {
    minHeight: 34,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  suggestionLabel: {
    ...type.caption,
    fontSize: 11,
    lineHeight: 13,
  },
  second: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
  },
  toolbar: {
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mediaActions: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    flexWrap: 'wrap',
  },
  mediaAction: {
    minHeight: 38,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
  },
  mediaActionPrimary: {
    borderWidth: 0,
    paddingHorizontal: space.md,
  },
  compare: {
    minHeight: layout.minimumTouchTarget,
    justifyContent: 'center',
  },
  compareLabel: {
    ...type.caption,
  },
  submit: {
    minWidth: 124,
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
