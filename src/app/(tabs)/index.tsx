import { router } from 'expo-router';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { SituationComposer } from '@/features/situation/components/situation-composer';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { Reveal } from '@/motion/reveal';
import { analytics } from '@/services/analytics';

export default function HomeScreen() {
  const { colors } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const { draft, setText } = useSituationDraft();
  const compact = width < 380 || height < 720;

  const submit = () => {
    const characterCount = draft.text.trim().length;
    if (!characterCount) return;
    analytics.track('situation_created', { input_method: 'text', character_count: characterCount });
    router.push('/situation/review');
  };

  return (
    <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={layout.tabBarHeight}
        style={styles.keyboardAvoider}>
        <View style={[styles.thresholdLine, { backgroundColor: colors.hairline }]} />

        <Reveal style={styles.prompt}>
          <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>WHAT’S NEXT</Text>
          <Text
            maxFontSizeMultiplier={1.16}
            style={[styles.title, compact && styles.compactTitle, { color: colors.text }]}>
            What are you{`\n`}walking into?
          </Text>
          <Text maxFontSizeMultiplier={1.3} style={[styles.guidance, { color: colors.textSecondary }]}>
            Describe what’s coming. We’ll find the part worth practicing.
          </Text>
        </Reveal>

        <Reveal delay={110} style={styles.composerWrap}>
          <SituationComposer
            onChangeText={setText}
            onSubmit={submit}
            value={draft.text}
          />
        </Reveal>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingBottom: layout.tabBarHeight + space.sm,
  },
  keyboardAvoider: {
    flex: 1,
  },
  thresholdLine: {
    width: 34,
    height: 1,
    marginTop: space.xl,
  },
  prompt: {
    flex: 1,
    justifyContent: 'center',
    paddingTop: space.xl,
    paddingBottom: space.md,
  },
  eyebrow: {
    ...type.eyebrow,
    marginBottom: space.lg,
  },
  title: {
    ...type.display,
    marginBottom: space.lg,
  },
  compactTitle: {
    fontSize: 45,
    lineHeight: 48,
  },
  guidance: {
    ...type.body,
    maxWidth: 350,
  },
  composerWrap: {
    paddingBottom: space.sm,
  },
});
