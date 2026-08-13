import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { radius, layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';

export default function PerceptionReviseScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { submission, begin } = usePerceptionDraft();
  const [contentA, setContentA] = useState(submission?.contentA ?? '');
  const [contentB, setContentB] = useState(submission?.contentB ?? '');
  const hasSecondVersion = Boolean(submission?.contentB?.trim());
  const first = contentA.trim();
  const second = hasSecondVersion ? contentB.trim() : '';
  const canSubmit = Boolean(submission && first && (!hasSecondVersion || second));

  const submit = () => {
    if (!canSubmit || !submission) return;
    Keyboard.dismiss();
    begin({
      contentA: first,
      contentB: second || null,
      contextOverride: submission.contextOverride,
      parentTestId: submission.parentTestId,
      media: [],
    });
    router.replace('/perception/confirm');
  };

  return (
    <Screen contentStyle={styles.screen}>
      <BackButton onPress={() => router.back()} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.keyboard}>
        <View style={styles.header}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>NEW VERSION</Text>
          <Text style={[styles.title, { color: colors.text }]}>Change what people see.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>The first result stays intact.</Text>
        </View>
        <View style={styles.form}>
          <View style={[styles.editor, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {hasSecondVersion ? <Text style={[styles.label, { color: colors.textTertiary }]}>THIS</Text> : null}
            <TextInput
              accessibilityLabel={hasSecondVersion ? 'This version' : 'New version'}
              autoCapitalize="sentences"
              enablesReturnKeyAutomatically
              keyboardAppearance={isDark ? 'dark' : 'light'}
              maxLength={2000}
              multiline
              onChangeText={setContentA}
              onSubmitEditing={submit}
              placeholder={hasSecondVersion ? 'This version' : 'What should people judge?'}
              placeholderTextColor={colors.textTertiary}
              returnKeyType="send"
              selectionColor={colors.text}
              style={[styles.input, { color: colors.text }]}
              submitBehavior="submit"
              textAlignVertical="top"
              value={contentA}
            />
            {hasSecondVersion ? (
              <View style={[styles.second, { borderTopColor: colors.hairline }]}>
                <Text style={[styles.label, { color: colors.textTertiary }]}>THAT</Text>
                <TextInput
                  accessibilityLabel="That version"
                  autoCapitalize="sentences"
                  enablesReturnKeyAutomatically
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  maxLength={2000}
                  multiline
                  onChangeText={setContentB}
                  onSubmitEditing={submit}
                  placeholder="That version"
                  placeholderTextColor={colors.textTertiary}
                  returnKeyType="send"
                  selectionColor={colors.text}
                  style={[styles.input, { color: colors.text }]}
                  submitBehavior="submit"
                  textAlignVertical="top"
                  value={contentB}
                />
              </View>
            ) : null}
          </View>
          <Button disabled={!canSubmit} label="Ask people" onPress={submit} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.xl },
  keyboard: { flex: 1, justifyContent: 'space-between', paddingTop: space['4xl'] },
  header: { gap: space.md },
  eyebrow: { ...type.eyebrow },
  title: { ...type.title, maxWidth: 430 },
  body: { ...type.body },
  form: { gap: space.md },
  editor: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.sm,
  },
  label: { ...type.eyebrow, marginBottom: space.sm },
  input: {
    ...type.body,
    minHeight: 88,
    maxHeight: 160,
    padding: 0,
    paddingBottom: space.md,
  },
  second: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
  },
});
