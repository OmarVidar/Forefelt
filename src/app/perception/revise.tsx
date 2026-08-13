import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { PerceptionComposer } from '@/features/perception/components/perception-composer';
import { usePerceptionDraft } from '@/features/perception/perception-draft-provider';

export default function PerceptionReviseScreen() {
  const { colors } = useForefeltTheme();
  const { submission, begin } = usePerceptionDraft();
  const [contentA, setContentA] = useState(submission?.contentA ?? '');
  const [contentB, setContentB] = useState(submission?.contentB ?? '');
  const [comparing, setComparing] = useState(Boolean(submission?.contentB));

  const submit = () => {
    const first = contentA.trim();
    const second = comparing ? contentB.trim() : '';
    if (!submission || !first || (comparing && !second)) return;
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
        <PerceptionComposer
          comparing={comparing}
          contentA={contentA}
          contentB={contentB}
          media={[]}
          onChangeA={setContentA}
          onChangeB={setContentB}
          onComparingChange={(value) => {
            setComparing(value);
            if (!value) setContentB('');
          }}
          onSubmit={submit}
        />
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
});
