import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { saveDebriefEvidence } from '@/features/rehearsal/training-repository';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { forefeltApi } from '@/services/forefelt-api';

export default function DebriefScreen() {
  const { colors } = useForefeltTheme();
  const { ownerKey } = useEntrySession();
  const { interpretation, clearDraft } = useSituationDraft();
  const { debrief, setDebrief, resetRehearsal } = useRehearsal();
  const [attempted, setAttempted] = useState(true);
  const [completed, setCompleted] = useState(false);
  const [difficulty, setDifficulty] = useState(3);
  const [confidence, setConfidence] = useState(3);
  const [avoidance, setAvoidance] = useState<'none' | 'mild' | 'significant'>('none');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!interpretation || !ownerKey || loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await forefeltApi.interpretDebrief({
        missionCategory: interpretation.mission.category,
        targetSkill: interpretation.skill,
        attempted,
        completed: attempted && completed,
        difficulty,
        avoidance: attempted ? avoidance : 'not_applicable',
        subjectiveConfidence: confidence,
        notes: notes.trim(),
      });
      await saveDebriefEvidence(ownerKey, interpretation.skill, result);
      setDebrief(result);
    } catch {
      setError('Forefelt could not save that reflection yet. Your answers are still here.');
    } finally {
      setLoading(false);
    }
  };

  const finish = async () => {
    await clearDraft();
    resetRehearsal();
    router.replace('/(tabs)');
  };

  if (!interpretation) {
    return (
      <Screen contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>There is no active mission to debrief.</Text>
        </View>
        <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  if (debrief) {
    return (
      <Screen contentStyle={styles.screen}>
        <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>DEBRIEF</Text>
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>That counts.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{debrief.interpretationNote}</Text>
          {debrief.relevantSkillEvidence.map((evidence) => (
            <Text key={evidence} style={[styles.evidence, { color: colors.text }]}>
              {evidence}
            </Text>
          ))}
        </View>
        <PrimaryButton label="Done" onPress={() => void finish()} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>DEBRIEF</Text>
        <Text style={[styles.title, { color: colors.text }]}>How did it actually go?</Text>
        <Text style={[styles.mission, { color: colors.textSecondary }]}>{interpretation.mission.instruction}</Text>

        <ChoiceRow
          label="Did you attempt it?"
          onSelect={(value) => {
            setAttempted(value);
            if (!value) setCompleted(false);
          }}
          options={[
            { label: 'Yes', value: true },
            { label: 'Not yet', value: false },
          ]}
          selected={attempted}
        />
        <ChoiceRow
          disabled={!attempted}
          label="Did you complete it?"
          onSelect={setCompleted}
          options={[
            { label: 'Yes', value: true },
            { label: 'Not fully', value: false },
          ]}
          selected={completed}
        />
        <ScaleRow label="Difficulty" onSelect={setDifficulty} selected={difficulty} />
        <ScaleRow label="Confidence afterward" onSelect={setConfidence} selected={confidence} />
        <ChoiceRow
          disabled={!attempted}
          label="Avoidance"
          onSelect={setAvoidance}
          options={[
            { label: 'None', value: 'none' },
            { label: 'Some', value: 'mild' },
            { label: 'A lot', value: 'significant' },
          ]}
          selected={avoidance}
        />

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>WHAT STOOD OUT? (OPTIONAL)</Text>
          <TextInput
            maxLength={1000}
            multiline
            onChangeText={setNotes}
            placeholder="A moment you noticed"
            placeholderTextColor={colors.textTertiary}
            style={[
              styles.input,
              { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            value={notes}
          />
        </View>
      </ScrollView>

      {error ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
      <PrimaryButton label="Save debrief" loading={loading} onPress={() => void submit()} />
    </Screen>
  );
}

function ChoiceRow<T extends string | boolean>({
  label,
  options,
  selected,
  onSelect,
  disabled = false,
}: {
  label: string;
  options: { label: string; value: T }[];
  selected: T;
  onSelect: (value: T) => void;
  disabled?: boolean;
}) {
  const { colors } = useForefeltTheme();
  return (
    <View style={[styles.field, disabled && styles.disabled]}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label.toUpperCase()}</Text>
      <View style={styles.choiceRow}>
        {options.map((option) => {
          const active = option.value === selected;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled }}
              disabled={disabled}
              key={String(option.value)}
              onPress={() => onSelect(option.value)}
              style={[
                styles.choice,
                {
                  backgroundColor: active ? colors.inverse : colors.surface,
                  borderColor: active ? colors.inverse : colors.border,
                },
              ]}>
              <Text style={[styles.choiceText, { color: active ? colors.inverseText : colors.text }]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function ScaleRow({
  label,
  selected,
  onSelect,
}: {
  label: string;
  selected: number;
  onSelect: (value: number) => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label.toUpperCase()}</Text>
      <View style={styles.scaleRow}>
        {[1, 2, 3, 4, 5].map((value) => {
          const active = value === selected;
          return (
            <Pressable
              accessibilityLabel={`${label} ${value} of 5`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              key={value}
              onPress={() => onSelect(value)}
              style={[
                styles.scale,
                {
                  backgroundColor: active ? colors.inverse : colors.surface,
                  borderColor: active ? colors.inverse : colors.border,
                },
              ]}>
              <Text style={[styles.choiceText, { color: active ? colors.inverseText : colors.text }]}>{value}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter, paddingTop: space.xl, paddingBottom: space.sm },
  scroll: { paddingBottom: space.xl, gap: space.xl },
  eyebrow: { ...type.eyebrow },
  title: { ...type.title },
  body: { ...type.body },
  mission: { ...type.body },
  center: { flex: 1, justifyContent: 'center', gap: space.md },
  evidence: { ...type.bodyStrong },
  field: { gap: space.sm },
  label: { ...type.eyebrow },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  choice: {
    minHeight: 46,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  choiceText: { ...type.caption },
  scaleRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.xs },
  scale: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: 112,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
    textAlignVertical: 'top',
    ...type.body,
  },
  disabled: { opacity: 0.4 },
  error: { ...type.caption, marginBottom: space.sm },
});
