import { router } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/core/back-button';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { readableSkill } from '@/features/progress/progress-aggregator';
import { useProgressSnapshot } from '@/features/progress/use-progress-snapshot';
import { analytics } from '@/services/analytics';

export default function ProgressScreen() {
  const { colors } = useForefeltTheme();
  const { ownerKey } = useEntrySession();
  const { snapshot } = useProgressSnapshot(ownerKey);

  useEffect(() => analytics.track('progress_viewed'), []);

  if (!snapshot) {
    return (
      <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.navigate('/(tabs)/activity')} />
        </View>
        <View style={styles.headerPlaceholder} />
        <View style={[styles.heroPlaceholder, { backgroundColor: colors.surface }]} />
        <View style={[styles.modulePlaceholder, { backgroundColor: colors.surface }]} />
        <View style={[styles.modulePlaceholder, { backgroundColor: colors.surface }]} />
      </Screen>
    );
  }

  const hasHistory = snapshot.totalRehearsals > 0 || snapshot.totalRealWorldReps > 0;
  const maxWeek = Math.max(...snapshot.weeklyRepCounts, 1);

  return (
    <Screen edges={['top', 'left', 'right']} contentStyle={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.navigate('/(tabs)/activity')} />
        </View>
        <View style={styles.header}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>YOUR MAP</Text>
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: colors.text }]}>Progress happens out there.</Text>
        </View>

        <View style={[styles.hero, { backgroundColor: colors.inverse }]}>
          <View>
            <Text style={[styles.heroMetric, { color: colors.inverseText }]}>{snapshot.totalRealWorldReps}</Text>
            <Text style={[styles.heroLabel, { color: colors.inverseText }]}>REAL-WORLD REPS</Text>
          </View>
          <View style={styles.heroSide}>
            <Text style={[styles.heroWeek, { color: colors.inverseText }]}>+{snapshot.repsThisWeek}</Text>
            <Text style={[styles.heroSub, { color: colors.inverseText }]}>this week</Text>
            {snapshot.completionRate !== null ? (
              <Text style={[styles.heroMeta, { color: colors.inverseText }]}>{snapshot.completionRate}% of attempted missions completed</Text>
            ) : null}
          </View>
        </View>

        {!hasHistory ? (
          <View style={styles.emptyState}>
            <Text style={[styles.moduleTitle, { color: colors.text }]}>Your first signal starts with a rep.</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>Rehearse what’s coming, then tell Forefelt what happened in real life.</Text>
            <PrimaryButton label="Practice what’s next" onPress={() => router.navigate('/(tabs)/practice')} />
          </View>
        ) : (
          <>
            <Section title="LAST 4 WEEKS">
              <View style={styles.weekChart}>
                {snapshot.weeklyRepCounts.map((count, index) => (
                  <View key={index} style={styles.weekColumn}>
                    <View style={styles.barFrame}>
                      <View
                        style={[
                          styles.bar,
                          {
                            backgroundColor: colors.text,
                            height: count ? Math.max(8, (count / maxWeek) * 64) : 2,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[styles.weekCount, { color: colors.textSecondary }]}>{count}</Text>
                  </View>
                ))}
              </View>
            </Section>

            <Section title="SKILL MAP">
              {snapshot.skillMap.length ? snapshot.skillMap.map((item) => (
                <View key={item.skill} style={[styles.skillRow, { borderBottomColor: colors.hairline }]}>
                  <View style={styles.skillCopy}>
                    <Text style={[styles.skillName, { color: colors.text }]}>{readableSkill(item.skill)}</Text>
                    <Text style={[styles.skillStatus, { color: colors.textSecondary }]}>
                      {item.status === 'strongest' ? 'Strongest' : item.status === 'growing' ? 'Growing' : 'Needs reps'}
                    </Text>
                  </View>
                  <Text style={[styles.skillCount, { color: colors.text }]}>{item.realWorldCount}</Text>
                </View>
              )) : (
                <Text style={[styles.body, { color: colors.textSecondary }]}>Complete a few reps and your skill map will take shape.</Text>
              )}
            </Section>

            <Section title="WHAT’S IMPROVING">
              {snapshot.improving.length ? snapshot.improving.map((item) => (
                <Insight key={item} text={item} />
              )) : (
                <Text style={[styles.body, { color: colors.textSecondary }]}>A few more real-world reps and Forefelt can start spotting improvement here.</Text>
              )}
            </Section>

            <Section title="WHAT KEEPS SHOWING UP">
              {snapshot.recurringPatterns.length ? snapshot.recurringPatterns.map((item) => (
                <Insight key={item} text={item} />
              )) : (
                <Text style={[styles.body, { color: colors.textSecondary }]}>No repeated blocker is supported by your history yet.</Text>
              )}
            </Section>

            {snapshot.recentReps.length ? (
              <Section title="RECENT REPS">
                {snapshot.recentReps.map((rep) => (
                  <View key={rep.id} style={[styles.rep, { borderBottomColor: colors.hairline }]}>
                    <View style={styles.repTop}>
                      <Text style={[styles.repTitle, { color: colors.text }]}>{rep.title}</Text>
                      <Text style={[styles.repState, { color: colors.textSecondary }]}>{rep.completed ? 'Done' : 'Attempted'}</Text>
                    </View>
                    <Text style={[styles.repSummary, { color: colors.textSecondary }]}>{rep.summary}</Text>
                  </View>
                ))}
              </Section>
            ) : null}

            <Section title="PRACTICE NEXT">
              <View style={[styles.recommendation, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.recommendationTitle, { color: colors.text }]}>
                  {snapshot.recommendation?.title ?? 'Log one real-world rep after your next rehearsal.'}
                </Text>
                <Text style={[styles.body, { color: colors.textSecondary }]}>
                  {snapshot.recommendation?.reason ?? 'That gives Forefelt evidence to shape your next practice.'}
                </Text>
              </View>
            </Section>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function Section({ children, title }: { children: ReactNode; title: string }) {
  const { colors } = useForefeltTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>{title}</Text>
      {children}
    </View>
  );
}

function Insight({ text }: { text: string }) {
  const { colors } = useForefeltTheme();
  return (
    <View style={[styles.insight, { borderBottomColor: colors.hairline }]}>
      <View style={[styles.insightDot, { backgroundColor: colors.text }]} />
      <Text style={[styles.insightText, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter, paddingBottom: layout.tabBarHeight },
  content: { paddingTop: space['2xl'], paddingBottom: space['3xl'], gap: space['2xl'] },
  topBar: { minHeight: layout.minimumTouchTarget, justifyContent: 'center' },
  header: { gap: space.md },
  eyebrow: { ...type.eyebrow },
  title: { ...type.title, maxWidth: 380 },
  headerPlaceholder: { height: 112 },
  heroPlaceholder: { height: 160, borderRadius: radius.xl },
  modulePlaceholder: { height: 190, borderRadius: radius.lg },
  hero: { minHeight: 160, borderRadius: radius.xl, padding: space.xl, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  heroMetric: { ...type.metric },
  heroLabel: { ...type.eyebrow, opacity: 0.72 },
  heroSide: { alignItems: 'flex-end', maxWidth: 145 },
  heroWeek: { fontSize: 30, lineHeight: 34, fontWeight: '600' },
  heroSub: { ...type.caption, opacity: 0.72 },
  heroMeta: { ...type.caption, opacity: 0.66, textAlign: 'right', marginTop: space.md },
  section: { gap: space.sm },
  sectionLabel: { ...type.eyebrow, marginBottom: space.xs },
  moduleTitle: { fontSize: 25, lineHeight: 30, fontWeight: '600', letterSpacing: -0.4 },
  body: { ...type.body },
  emptyState: { flex: 1, minHeight: 340, justifyContent: 'center', gap: space.lg },
  weekChart: { height: 104, flexDirection: 'row', alignItems: 'flex-end', gap: space.lg },
  weekColumn: { flex: 1, alignItems: 'center', gap: space.xs },
  barFrame: { height: 66, justifyContent: 'flex-end' },
  bar: { width: 18, borderRadius: radius.pill },
  weekCount: { ...type.caption },
  skillRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  skillCopy: { flex: 1, gap: 2 },
  skillName: { ...type.bodyStrong },
  skillStatus: { ...type.caption },
  skillCount: { fontSize: 25, lineHeight: 29, fontWeight: '500' },
  insight: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: space.md, borderBottomWidth: StyleSheet.hairlineWidth },
  insightDot: { width: 6, height: 6, borderRadius: 3 },
  insightText: { ...type.body, flex: 1 },
  rep: { gap: space.xs, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth },
  repTop: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  repTitle: { ...type.bodyStrong, flex: 1 },
  repState: { ...type.caption },
  repSummary: { ...type.caption },
  recommendation: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
  recommendationTitle: { fontSize: 23, lineHeight: 29, fontWeight: '600', letterSpacing: -0.35 },
});
