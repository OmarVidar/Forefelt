import { router } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import { publishPerceptionAsk } from '@/features/perception/publish-ask';
import { goLiveHaptic } from '@/lib/haptics';
import { ForefeltApiError } from '@/services/forefelt-http';

export default function PerceptionReviseScreen() {
  const { colors, isDark } = useForefeltTheme();
  const { user } = useEntrySession();
  const { submission, markLaunched } = usePerceptionDraft();
  const [contentA, setContentA] = useState(submission?.contentA ?? '');
  const [contentB, setContentB] = useState(submission?.contentB ?? '');
  const [submitting, setSubmitting] = useState(false);
  const hasSecondVersion = Boolean(submission?.contentB?.trim());
  const first = contentA.trim();
  const second = hasSecondVersion ? contentB.trim() : '';
  const canSubmit = Boolean(submission && first && (!hasSecondVersion || second) && !submitting);

  const submit = async () => {
    if (!canSubmit || !submission) return;
    Keyboard.dismiss();
    setSubmitting(true);
    goLiveHaptic();
    try {
      const { testId } = await publishPerceptionAsk({
        contentA: first,
        contentB: second || null,
        contextOverride: submission.contextOverride,
        parentTestId: submission.parentTestId,
        media: [],
        voiceNote: null,
        topic: submission.topic ?? null,
        isAnonymous: Boolean(submission.isAnonymous),
        userId: user?.id ?? null,
      });
      markLaunched();
      router.replace({ pathname: '/perception/results', params: { testId } });
    } catch (caught) {
      if (caught instanceof ForefeltApiError && caught.code === 'adult_profile_required') {
        Alert.alert(
          'Finish your profile',
          'Add your name, age, and gender once, then post your ask.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Finish profile', onPress: () => router.push('/auth/profile') },
          ],
        );
      } else {
        const message = caught instanceof Error && caught.message
          ? caught.message
          : 'Couldn’t post this version. Nothing was spent.';
        Alert.alert('Couldn’t post your ask', message);
      }
    } finally {
      setSubmitting(false);
    }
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
              editable={!submitting}
              enablesReturnKeyAutomatically
              keyboardAppearance={isDark ? 'dark' : 'light'}
              maxLength={2000}
              multiline
              onChangeText={setContentA}
              onSubmitEditing={() => void submit()}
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
                  editable={!submitting}
                  enablesReturnKeyAutomatically
                  keyboardAppearance={isDark ? 'dark' : 'light'}
                  maxLength={2000}
                  multiline
                  onChangeText={setContentB}
                  onSubmitEditing={() => void submit()}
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
          <Button disabled={!canSubmit} label="Ask people" loading={submitting} onPress={() => void submit()} />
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
