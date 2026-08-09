import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';

export default function NotFoundScreen() {
  const { colors } = useForefeltTheme();

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.content}>
        <Text style={[styles.title, { color: colors.text }]}>Nothing is waiting here.</Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>Your situation is still on Home.</Text>
      </View>
      <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingBottom: space.sm,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    gap: space.md,
  },
  title: {
    ...type.title,
  },
  body: {
    ...type.body,
  },
});
