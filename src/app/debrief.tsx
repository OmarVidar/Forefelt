import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut } from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { PrimaryButton } from '@/components/core/primary-button';
import { Screen } from '@/components/core/screen';
import { layout, motion, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import {
  clearScheduledCheckIn,
  debriefQuestion,
} from '@/features/rehearsal/real-world-check-in';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import {
  type ActiveMission,
  readActiveMission,
  saveDebriefEvidence,
} from '@/features/rehearsal/training-repository';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { useSpeechTranscription } from '@/features/situation/hooks/use-speech-transcription';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { consumerCopy } from '@/lib/consumer-copy';
import { forefeltApi } from '@/services/forefelt-api';

type Stage = 'result' | 'mission' | 'story' | 'logged';
type ResultChoice = 'rough' | 'okay' | 'good' | 'nailed';
type MissionChoice = 'yes' | 'almost' | 'no';

const resultChoices: { label: string; value: ResultChoice }[] = [
  { label: 'Rough', value: 'rough' },
  { label: 'Okay', value: 'okay' },
  { label: 'Good', value: 'good' },
  { label: 'Nailed it', value: 'nailed' },
];

const missionChoices: { label: string; value: MissionChoice }[] = [
  { label: 'Yep', value: 'yes' },
  { label: 'Almost', value: 'almost' },
  { label: 'Nope', value: 'no' },
];

export default function DebriefScreen() {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const { ownerKey } = useEntrySession();
  const { draft, interpretation, clearDraft } = useSituationDraft();
  const { debrief, setDebrief, resetRehearsal } = useRehearsal();
  const [missionLookup, setMissionLookup] = useState<{
    ownerKey: string;
    mission: ActiveMission | null;
  } | null>(null);
  const [stage, setStage] = useState<Stage>('result');
  const [resultChoice, setResultChoice] = useState<ResultChoice | null>(null);
  const [missionChoice, setMissionChoice] = useState<MissionChoice | null>(null);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const speech = useSpeechTranscription({ onTranscript: setNotes });
  const cancelSpeech = speech.cancel;

  useEffect(() => {
    let active = true;
    if (!ownerKey) return;

    void readActiveMission(ownerKey).then((mission) => {
      if (active) {
        setMissionLookup({ ownerKey, mission });
      }
    });

    return () => {
      active = false;
      void cancelSpeech();
    };
  }, [cancelSpeech, ownerKey]);

  const persistedMission =
    missionLookup?.ownerKey === ownerKey ? missionLookup.mission : null;
  const missionLoading = Boolean(ownerKey && missionLookup?.ownerKey !== ownerKey);

  const mission = useMemo<ActiveMission | null>(() => {
    if (interpretation) {
      return {
        ...interpretation.mission,
        targetSkill: interpretation.skill,
        savedAt: new Date().toISOString(),
        scenarioTitle: interpretation.scenarioTitle,
        timing: interpretation.timing,
        situationText: draft.text,
      };
    }
    return persistedMission;
  }, [draft.text, interpretation, persistedMission]);

  const transition = reducedMotion
    ? FadeIn.duration(motion.duration.response)
    : FadeIn.duration(motion.duration.standard).easing(Easing.out(Easing.cubic));

  const submit = async () => {
    if (!mission || !ownerKey || !resultChoice || !missionChoice || loading) return;
    setLoading(true);
    setError(null);

    const resultScale = {
      rough: { difficulty: 5, confidence: 1 },
      okay: { difficulty: 3, confidence: 3 },
      good: { difficulty: 2, confidence: 4 },
      nailed: { difficulty: 1, confidence: 5 },
    }[resultChoice];
    const attempted = missionChoice !== 'no';

    try {
      const result = await forefeltApi.interpretDebrief({
        missionCategory: mission.category,
        targetSkill: mission.targetSkill,
        attempted,
        completed: missionChoice === 'yes',
        difficulty: resultScale.difficulty,
        avoidance: attempted ? (missionChoice === 'almost' ? 'mild' : 'none') : 'not_applicable',
        subjectiveConfidence: resultScale.confidence,
        notes: notes.trim(),
      });
      await saveDebriefEvidence(ownerKey, mission.targetSkill, result);
      await clearScheduledCheckIn();
      setDebrief(result);
      setStage('logged');
    } catch {
      setError('That reflection didn’t save. Your answer is still here.');
    } finally {
      setLoading(false);
    }
  };

  const finish = async () => {
    await speech.cancel();
    await clearDraft();
    resetRehearsal();
    router.replace('/(tabs)');
  };

  if (missionLoading) {
    return (
      <Screen contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>COMING BACK</Text>
        </View>
      </Screen>
    );
  }

  if (!mission) {
    return (
      <Screen contentStyle={styles.screen}>
        <View style={styles.center}>
          <Text style={[styles.title, { color: colors.text }]}>Nothing to check in on yet.</Text>
        </View>
        <PrimaryButton label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      <View accessibilityLabel={`Debrief step ${stageIndex(stage)} of 4`} style={styles.progress}>
        {[1, 2, 3, 4].map((step) => (
          <View
            key={step}
            style={[
              styles.progressDot,
              { backgroundColor: step <= stageIndex(stage) ? colors.text : colors.hairline },
            ]}
          />
        ))}
      </View>

      <Animated.View
        entering={transition}
        exiting={FadeOut.duration(motion.duration.fast)}
        key={stage}
        style={styles.stage}>
        {stage === 'result' ? (
          <>
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>REAL LIFE</Text>
            <Text style={[styles.title, { color: colors.text }]}>
              {debriefQuestion({
                scenarioTitle: mission.scenarioTitle,
                situationText: mission.situationText,
              })}
            </Text>
            <View style={styles.resultGrid}>
              {resultChoices.map((choice) => (
                <Choice
                  active={resultChoice === choice.value}
                  key={choice.value}
                  label={choice.label}
                  onPress={() => setResultChoice(choice.value)}
                />
              ))}
            </View>
          </>
        ) : null}

        {stage === 'mission' ? (
          <>
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>YOUR MOVE</Text>
            <Text style={[styles.title, { color: colors.text }]}>Did you do it?</Text>
            <Text style={[styles.mission, { color: colors.text }]}>
              {consumerCopy(mission.instruction, {
                fallback: 'Take one clear move into the conversation.',
                maximumWords: 18,
              })}
            </Text>
            <View style={styles.choiceStack}>
              {missionChoices.map((choice) => (
                <Choice
                  active={missionChoice === choice.value}
                  key={choice.value}
                  label={choice.label}
                  onPress={() => setMissionChoice(choice.value)}
                />
              ))}
            </View>
          </>
        ) : null}

        {stage === 'story' ? (
          <>
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>15 SECONDS</Text>
            <Text style={[styles.title, { color: colors.text }]}>What happened?</Text>
            <Pressable
              accessibilityLabel={speech.state === 'listening' ? 'Stop recording' : 'Tell Forefelt what happened'}
              accessibilityRole="button"
              onPress={() => void (speech.state === 'listening' ? speech.stop() : speech.start())}
              style={[
                styles.voiceControl,
                {
                  backgroundColor: speech.state === 'listening' ? colors.inverse : colors.surface,
                  borderColor: speech.state === 'listening' ? colors.inverse : colors.border,
                },
              ]}>
              <ForefeltIcon
                color={speech.state === 'listening' ? colors.inverseText : colors.text}
                name={speech.state === 'listening' ? icons.stop : icons.waveform}
                size={28}
              />
              <Text
                style={[
                  styles.voiceLabel,
                  { color: speech.state === 'listening' ? colors.inverseText : colors.text },
                ]}>
                {speech.state === 'listening' ? 'Listening…' : 'Tell Forefelt'}
              </Text>
            </Pressable>
            <TextInput
              accessibilityLabel="What happened"
              maxLength={600}
              multiline
              onChangeText={setNotes}
              placeholder="Or type a quick note"
              placeholderTextColor={colors.textTertiary}
              style={[
                styles.notes,
                { color: colors.text, borderBottomColor: colors.hairline },
              ]}
              value={notes}
            />
            {speech.error || error ? (
              <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>
                {error ?? speech.error}
              </Text>
            ) : null}
          </>
        ) : null}

        {stage === 'logged' ? (
          <>
            <View style={[styles.loggedMark, { borderColor: colors.text }]}>
              <ForefeltIcon color={colors.text} name={icons.check} size={28} />
            </View>
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>REP LOGGED</Text>
            <Text style={[styles.title, { color: colors.text }]}>That counts.</Text>
            <Text style={[styles.reflection, { color: colors.textSecondary }]}>
              {consumerCopy(debrief?.interpretationNote, {
                fallback: 'You turned a real moment into evidence.',
                maximumWords: 18,
              })}
            </Text>
          </>
        ) : null}
      </Animated.View>

      <View style={styles.footer}>
        {stage === 'result' ? (
          <PrimaryButton
            disabled={!resultChoice}
            label="Next"
            onPress={() => setStage('mission')}
          />
        ) : null}
        {stage === 'mission' ? (
          <PrimaryButton
            disabled={!missionChoice}
            label="Next"
            onPress={() => setStage('story')}
          />
        ) : null}
        {stage === 'story' ? (
          <PrimaryButton label="Log this rep" loading={loading} onPress={() => void submit()} />
        ) : null}
        {stage === 'logged' ? <PrimaryButton label="Done" onPress={() => void finish()} /> : null}
      </View>
    </Screen>
  );
}

function stageIndex(stage: Stage) {
  return { result: 1, mission: 2, story: 3, logged: 4 }[stage];
}

function Choice({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useForefeltTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        styles.choice,
        {
          backgroundColor: active ? colors.inverse : colors.surface,
          borderColor: active ? colors.inverse : colors.border,
        },
      ]}>
      <Text style={[styles.choiceText, { color: active ? colors.inverseText : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.xl,
    paddingBottom: space.sm,
  },
  progress: {
    flexDirection: 'row',
    gap: space.xs,
  },
  progressDot: {
    width: 18,
    height: 2,
    borderRadius: radius.pill,
  },
  stage: {
    flex: 1,
    justifyContent: 'center',
    gap: space.lg,
    paddingVertical: space.lg,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
  },
  eyebrow: { ...type.eyebrow },
  title: { ...type.title, maxWidth: 360 },
  mission: { ...type.bodyStrong, maxWidth: 350 },
  reflection: { ...type.body, maxWidth: 350 },
  resultGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: space.sm,
  },
  choiceStack: {
    gap: space.sm,
    marginTop: space.sm,
  },
  choice: {
    minWidth: 132,
    minHeight: 52,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  choiceText: { ...type.bodyStrong },
  voiceControl: {
    minHeight: 82,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  voiceLabel: { ...type.bodyStrong },
  notes: {
    minHeight: 74,
    maxHeight: 104,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.md,
    ...type.body,
  },
  error: { ...type.caption },
  loggedMark: {
    width: 58,
    height: 58,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    minHeight: 58,
  },
});
