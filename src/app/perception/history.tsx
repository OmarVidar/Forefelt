import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import type { PerceptionHistoryItem } from '@/features/perception/model';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';

export default function PerceptionHistoryScreen() {
  const { colors } = useForefeltTheme();
  const [tests, setTests] = useState<PerceptionHistoryItem[]>([]);
  const [attentionBalance, setAttentionBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const value = await forefeltApi.perceptionHistory(30);
      setTests(value.tests);
      setAttentionBalance(value.attentionBalance);
    } catch {
      setError('Couldn’t load your history. Try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.scrollContent} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.balance, { color: colors.textSecondary }]}>{attentionBalance} attention</Text>
        </View>
        <View style={styles.header}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>YOUR SIGNAL</Text>
          <Text style={[styles.title, { color: colors.text }]}>Your asks</Text>
        </View>

        {loading && tests.length === 0 ? (
          <View style={styles.center}><Text style={[styles.body, { color: colors.textSecondary }]}>Loading your asks</Text></View>
        ) : error && tests.length === 0 ? (
          <View style={styles.center}>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{error}</Text>
            <Button label="Try again" onPress={() => void load()} variant="secondary" showArrow={false} />
          </View>
        ) : tests.length === 0 ? (
          <View style={styles.center}>
            <Text style={[styles.stateTitle, { color: colors.text }]}>Nothing asked yet.</Text>
            <Button label="Ask people" onPress={() => router.replace('/(tabs)')} />
          </View>
        ) : (
          <View style={styles.list}>
            {tests.map((test) => (
              <Pressable
                accessibilityRole="button"
                key={test.id}
                onPress={() => {
                  analytics.track('result_viewed', { source: 'history' });
                  router.push({ pathname: '/perception/results', params: { testId: test.id } });
                }}
                style={({ pressed }) => [
                  styles.item,
                  { borderColor: colors.border, backgroundColor: colors.surface, opacity: pressed ? 0.72 : 1 },
                ]}>
                <View style={styles.itemTop}>
                  <Text numberOfLines={1} style={[styles.context, { color: colors.text }]}>{test.displayContext}</Text>
                  <Text style={[styles.version, { color: colors.textTertiary }]}>v{test.versionNumber}</Text>
                </View>
                <Text numberOfLines={2} style={[styles.question, { color: colors.textSecondary }]}>{test.question}</Text>
                <Text style={[styles.meta, { color: colors.textTertiary }]}>{test.sampleSize} real {test.sampleSize === 1 ? 'response' : 'responses'} · {readableStatus(test.status)}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function readableStatus(status: string) {
  if (status === 'collecting') return 'Waiting for people';
  if (status === 'complete') return 'Complete';
  if (status === 'cancelled') return 'Cancelled';
  return 'Not active';
}

const styles = StyleSheet.create({
  scrollContent: { minHeight: '100%', paddingHorizontal: layout.gutter, paddingBottom: space['5xl'] },
  topBar: { paddingTop: space.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  balance: { ...type.caption },
  header: { paddingTop: space['3xl'], paddingBottom: space['3xl'] },
  eyebrow: { ...type.eyebrow, marginBottom: space.md },
  title: { ...type.title },
  list: { gap: space.md },
  item: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space.lg },
  itemTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  context: { ...type.bodyStrong, flex: 1 },
  version: { ...type.caption },
  question: { ...type.body, marginTop: space.xs },
  meta: { ...type.caption, marginTop: space.md },
  center: { minHeight: 420, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  body: { ...type.body, textAlign: 'center' },
  stateTitle: { ...type.title, textAlign: 'center' },
});
