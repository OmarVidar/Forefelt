import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { transitionHaptic } from '@/lib/haptics';

type Props = {
  contentA: string;
  contentB: string;
  comparing: boolean;
  onChangeA: (value: string) => void;
  onChangeB: (value: string) => void;
  onComparingChange: (value: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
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
      onChangeA,
      onChangeB,
      onComparingChange,
      onFocusChange,
      onSubmit,
    },
    forwardedRef,
  ) {
    const { colors, isDark } = useForefeltTheme();
    const firstInput = useRef<TextInput>(null);
    const secondInput = useRef<TextInput>(null);
    const canSubmit = Boolean(contentA.trim()) && (!comparing || Boolean(contentB.trim()));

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

    return (
      <ForefeltMaterial
        accessibilityLabel="Human preview composer"
        materialStyle="regular"
        style={[styles.editor, { borderColor: colors.border }]}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]} />
        <TextInput
          ref={firstInput}
          accessibilityLabel={comparing ? 'Version A' : 'What you want to test'}
          autoCapitalize="sentences"
          enablesReturnKeyAutomatically
          keyboardAppearance={isDark ? 'dark' : 'light'}
          maxLength={2000}
          multiline
          onBlur={() => onFocusChange?.(false)}
          onChangeText={onChangeA}
          onFocus={() => onFocusChange?.(true)}
          onSubmitEditing={submit}
          placeholder={comparing ? 'Version A' : 'Paste a message, caption, or intro…'}
          placeholderTextColor={colors.textTertiary}
          returnKeyType="send"
          selectionColor={colors.text}
          style={[styles.input, { color: colors.text }]}
          submitBehavior="submit"
          testID="perception-input-a"
          textAlignVertical="top"
          value={contentA}
        />

        {comparing ? (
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
              placeholder="Version B"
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
          <Pressable
            accessibilityLabel={comparing ? 'Use one version' : 'Compare two versions'}
            accessibilityRole="button"
            onPress={() => onComparingChange(!comparing)}
            style={({ pressed }) => [styles.compare, pressed && styles.pressed]}>
            <Text style={[styles.compareLabel, { color: colors.textSecondary }]}>
              {comparing ? 'One version' : 'Compare A / B'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Preview with real people"
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={submit}
            style={({ pressed }) => [
              styles.submit,
              { backgroundColor: colors.inverse, opacity: canSubmit ? 1 : opacity.disabled },
              pressed && canSubmit && styles.pressed,
            ]}>
            <ForefeltIcon color={colors.inverseText} name={icons.arrowUp} size={18} />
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
  compare: {
    minHeight: layout.minimumTouchTarget,
    justifyContent: 'center',
  },
  compareLabel: {
    ...type.caption,
  },
  submit: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
