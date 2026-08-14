import { router } from 'expo-router';
import { BlurView } from 'expo-blur';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  type AnimatedStyle,
  Easing,
  FadeIn,
  FadeOut,
  interpolate,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { ForefeltMaterial } from '@/components/core/forefelt-material';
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
import { useLiveDebriefSession } from '@/features/rehearsal/hooks/use-live-debrief-session';
import {
  type ActiveMission,
  readActiveMission,
  saveDebriefDraft,
  saveDebriefEvidence,
} from '@/features/rehearsal/training-repository';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { useReduceTransparency } from '@/hooks/use-reduce-transparency';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { consumerCopy } from '@/lib/consumer-copy';
import { confirmationHaptic } from '@/lib/haptics';
import { forefeltApi } from '@/services/forefelt-api';
import { analytics } from '@/services/analytics';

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
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { ownerKey } = useEntrySession();
  const { draft, interpretation, clearDraft } = useSituationDraft();
  const { debrief, evaluation, setDebrief, resetRehearsal } = useRehearsal();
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
  const [noteSaved, setNoteSaved] = useState(false);
  const [noteFocused, setNoteFocused] = useState(false);
  const noteInputRef = useRef<TextInput>(null);
  const noteFocusedRef = useRef(false);
  const keyboard = useAnimatedKeyboard();
  const focusProgress = useSharedValue(0);
  const containerHeight = useSharedValue(0);
  const noteY = useSharedValue(0);
  const noteHeight = useSharedValue(82);

  useEffect(() => {
    let active = true;
    if (!ownerKey) return;

    void readActiveMission(ownerKey).then((mission) => {
      if (active) {
        setMissionLookup({ ownerKey, mission });
        if (mission?.quickNote) setNotes(mission.quickNote);
      }
    });

    return () => {
      active = false;
    };
  }, [ownerKey]);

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
  const voice = useLiveDebriefSession({ mission, evaluation });

  useEffect(() => {
    noteFocusedRef.current = noteFocused;
    focusProgress.set(withTiming(noteFocused ? 1 : 0, {
      duration: reducedMotion ? motion.duration.response : motion.duration.standard,
      easing: Easing.bezier(0.22, 0.72, 0.2, 1),
    }));
  }, [focusProgress, noteFocused, reducedMotion]);

  useEffect(() => {
    const eventName = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subscription = Keyboard.addListener(eventName, () => {
      if (!noteFocusedRef.current) return;
      noteInputRef.current?.blur();
      setNoteFocused(false);
    });
    return () => {
      subscription.remove();
      Keyboard.dismiss();
    };
  }, []);

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 1], [1, 0.66]),
    transform: [{ scale: reducedMotion ? 1 : interpolate(focusProgress.value, [0, 1], [1, 0.987]) }],
  }), [reducedMotion]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: focusProgress.value }));

  const noteComposerStyle = useAnimatedStyle(() => {
    const availableHeight = Math.max(0, containerHeight.value - keyboard.height.value);
    const centeredTop = (availableHeight - noteHeight.value) / 2;
    const targetTop = Math.max(
      insets.top + space.lg,
      Math.min(centeredTop, availableHeight - noteHeight.value - space.lg),
    );
    return {
      transform: [
        { translateY: (targetTop - noteY.value) * focusProgress.value },
        { scale: reducedMotion ? 1 : interpolate(focusProgress.value, [0, 1], [1, 1.012]) },
      ],
    };
  }, [insets.top, reducedMotion]);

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
      const voiceTurns = voice.state !== 'idle' && voice.state !== 'ended'
        ? await voice.stop()
        : voice.turns;
      const result = await forefeltApi.interpretDebrief({
        missionCategory: mission.category,
        targetSkill: mission.targetSkill,
        attempted,
        completed: missionChoice === 'yes',
        difficulty: resultScale.difficulty,
        avoidance: attempted ? (missionChoice === 'almost' ? 'mild' : 'none') : 'not_applicable',
        subjectiveConfidence: resultScale.confidence,
        notes: notes.trim(),
        conversation: voiceTurns,
        scenarioTitle: mission.scenarioTitle ?? mission.title,
        missionInstruction: mission.instruction,
        rehearsalSummary: evaluation?.summary,
      });
      await saveDebriefEvidence(ownerKey, {
        mission,
        debrief: result,
        quickNote: notes,
        voiceDebriefTurns: voiceTurns,
      });
      await clearScheduledCheckIn();
      setDebrief(result);
      setStage('logged');
      analytics.track('real_world_rep_logged', { completed: result.missionCompleted });
      analytics.track('debrief_completed');
    } catch {
      setError('That reflection didn’t save. Your answer is still here.');
    } finally {
      setLoading(false);
    }
  };

  const finish = async () => {
    if (voice.state !== 'idle' && voice.state !== 'ended') await voice.stop();
    await clearDraft();
    resetRehearsal();
    router.replace('/(tabs)');
  };

  const saveNote = async () => {
    Keyboard.dismiss();
    noteInputRef.current?.blur();
    setNoteFocused(false);
    if (!ownerKey || !notes.trim()) return;
    try {
      await saveDebriefDraft(ownerKey, notes);
      setNoteSaved(true);
      confirmationHaptic();
      analytics.track('quick_note_added');
    } catch {
      setError('That note didn’t save. Your words are still here.');
    }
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
    <View
      onLayout={(event) => containerHeight.set(event.nativeEvent.layout.height)}
      style={[styles.root, { backgroundColor: colors.canvas }]}>
      <Animated.View
        accessibilityElementsHidden={noteFocused}
        importantForAccessibility={noteFocused ? 'no-hide-descendants' : 'auto'}
        pointerEvents={noteFocused ? 'none' : 'auto'}
        style={[styles.background, backgroundStyle]}>
        <Screen contentStyle={styles.screen}>
          <View style={styles.contentFrame}>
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
          <ScrollView
            contentContainerStyle={styles.storyContent}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>AFTER THE REP</Text>
            <Text style={[styles.title, { color: colors.text }]}>What happened?</Text>
            <Pressable
              accessibilityLabel={voice.state === 'idle' || voice.state === 'ended' ? 'Start a voice debrief with Forefelt' : 'End voice debrief'}
              accessibilityRole="button"
              onPress={() => void (voice.state === 'idle' || voice.state === 'ended' ? voice.start() : voice.stop())}
              style={[
                styles.voiceControl,
                {
                  backgroundColor: voice.state !== 'idle' && voice.state !== 'ended' ? colors.inverse : colors.surface,
                  borderColor: voice.state !== 'idle' && voice.state !== 'ended' ? colors.inverse : colors.border,
                },
              ]}>
              <ForefeltIcon
                color={voice.state !== 'idle' && voice.state !== 'ended' ? colors.inverseText : colors.text}
                name={voice.state !== 'idle' && voice.state !== 'ended' ? icons.stop : icons.waveform}
                size={28}
              />
              <View style={styles.voiceCopy}>
                <Text style={[styles.voiceLabel, { color: voice.state !== 'idle' && voice.state !== 'ended' ? colors.inverseText : colors.text }]}>
                  {voiceLabel(voice.state, voice.turns.length)}
                </Text>
                <Text style={[styles.voiceHint, { color: voice.state !== 'idle' && voice.state !== 'ended' ? colors.inverseText : colors.textSecondary }]}>
                  {voice.state === 'idle' || voice.state === 'ended' ? 'Talk it through with Forefelt' : 'Tap to end the debrief'}
                </Text>
              </View>
            </Pressable>
            {voice.error || error ? (
              <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>
                {error ?? voice.error}
              </Text>
            ) : null}
            <View style={styles.noteReserve} />
          </ScrollView>
        ) : null}

        {stage === 'logged' ? (
          <>
            <View style={[styles.loggedMark, { borderColor: colors.text }]}>
              <ForefeltIcon color={colors.text} name={icons.check} size={28} />
            </View>
            <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>REP LOGGED</Text>
            <Text style={[styles.title, { color: colors.text }]}>That counts.</Text>
            <Text style={[styles.reflection, { color: colors.textSecondary }]}>
              {consumerCopy(debrief?.summary ?? debrief?.interpretationNote, {
                fallback: 'You turned a real moment into evidence.',
                maximumWords: 26,
              })}
            </Text>
            {debrief?.nextMove ? (
              <View style={[styles.nextMove, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.noteLabel, { color: colors.textTertiary }]}>NEXT MOVE</Text>
                <Text style={[styles.mission, { color: colors.text }]}>{debrief.nextMove}</Text>
              </View>
            ) : null}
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
          </View>
        </Screen>
      </Animated.View>

      <DebriefFocusBackdrop
        active={noteFocused}
        animatedStyle={backdropStyle}
        isDark={isDark}
        onDismiss={() => {
          Keyboard.dismiss();
          noteInputRef.current?.blur();
          setNoteFocused(false);
        }}
      />

      {stage === 'story' ? (
        <Animated.View
          onLayout={(event) => {
            noteY.set(event.nativeEvent.layout.y);
            noteHeight.set(event.nativeEvent.layout.height);
          }}
          style={[
            styles.noteComposer,
            { bottom: insets.bottom + 58 + space.lg },
            noteComposerStyle,
          ]}>
          <Text style={[styles.noteLabel, { color: colors.textTertiary }]}>ADD A QUICK NOTE</Text>
          <ForefeltMaterial
            materialStyle="regular"
            style={[
              styles.notesSurface,
              { borderColor: noteFocused ? colors.textSecondary : colors.border },
            ]}>
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]}
            />
            <TextInput
              ref={noteInputRef}
              accessibilityLabel="Quick note"
              blurOnSubmit
              keyboardAppearance={isDark ? 'dark' : 'light'}
              maxLength={600}
              multiline={false}
              onBlur={() => setNoteFocused(false)}
              onChangeText={(value) => {
                setNotes(value);
                setNoteSaved(false);
              }}
              onFocus={() => setNoteFocused(true)}
              onSubmitEditing={() => void saveNote()}
              placeholder="Anything else worth remembering?"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="send"
              selectionColor={colors.text}
              submitBehavior="submit"
              style={[styles.notes, { color: colors.text }]}
              value={notes}
            />
          </ForefeltMaterial>
          <View style={styles.savedSlot}>
            {noteSaved ? (
              <Text accessibilityLiveRegion="polite" style={[styles.saved, { color: colors.textSecondary }]}>Note saved</Text>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

function DebriefFocusBackdrop({
  active,
  animatedStyle,
  isDark,
  onDismiss,
}: {
  active: boolean;
  animatedStyle: AnimatedStyle<ViewStyle>;
  isDark: boolean;
  onDismiss: () => void;
}) {
  const reduceTransparency = useReduceTransparency();

  return (
    <Animated.View
      pointerEvents={active ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, styles.backdrop, animatedStyle]}>
      {!reduceTransparency ? (
        <BlurView
          blurMethod="dimezisBlurViewSdk31Plus"
          intensity={68}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
        />
      ) : null}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: reduceTransparency
              ? isDark
                ? '#050505'
                : '#F5F3EE'
              : isDark
                ? 'rgba(0,0,0,0.14)'
                : 'rgba(244,243,239,0.12)',
          },
        ]}
      />
      <Pressable
        accessibilityLabel="Close quick note editor"
        accessibilityRole="button"
        onPress={onDismiss}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

function voiceLabel(state: ReturnType<typeof useLiveDebriefSession>['state'], turnCount: number) {
  if (state === 'connecting') return 'Forefelt is joining…';
  if (state === 'hearing' || state === 'listening') return 'Listening…';
  if (state === 'thinking') return 'Thinking…';
  if (state === 'speaking') return 'Forefelt is speaking';
  if (state === 'ended' && turnCount) return 'Debrief captured';
  return 'Tell Forefelt';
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
  root: {
    flex: 1,
  },
  background: {
    flex: 1,
  },
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.xl,
    paddingBottom: space.sm,
  },
  contentFrame: {
    flex: 1,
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
  nextMove: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space.lg, gap: space.xs },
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
  voiceCopy: { flex: 1, gap: 2 },
  voiceHint: { ...type.caption, opacity: 0.72 },
  storyContent: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: space.lg,
    paddingVertical: space.lg,
  },
  noteReserve: { height: 120 },
  noteComposer: {
    position: 'absolute',
    left: layout.gutter,
    right: layout.gutter,
    zIndex: 2,
    gap: space.xs,
  },
  noteLabel: { ...type.eyebrow },
  notesSurface: {
    minHeight: 62,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  notes: {
    minHeight: 62,
    paddingHorizontal: space.lg,
    paddingVertical: space.lg,
    ...type.body,
  },
  savedSlot: { minHeight: 18 },
  saved: { ...type.caption, paddingHorizontal: space.xs },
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
  backdrop: {
    zIndex: 1,
  },
});
