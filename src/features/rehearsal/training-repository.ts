import { secureStorage } from '@/features/auth/secure-storage';
import type { LocalOwnerKey } from '@/features/auth/local-experience-repository';
import type {
  DebriefInterpretation,
  RehearsalEvaluation,
  RehearsalTurn,
} from '@/features/rehearsal/model';
import type { SkillDimension, SituationInterpretation } from '@/features/situation/model';
import type { RehearsalMode } from '@/features/visual-rehearsal/types';

export type ActiveMission = SituationInterpretation['mission'] & {
  targetSkill: SkillDimension;
  savedAt: string;
  scenarioTitle?: string;
  timing?: string;
  situationText?: string;
  rehearsalMode?: RehearsalMode;
  humanIdentityId?: string;
  humanSeed?: number;
  environmentId?: string;
  visualProvider?: 'beyond_presence';
  visualVariantId?: string;
  quickNote?: string;
};

export type StoredRehearsalReport = {
  id: string;
  targetSkill: SkillDimension;
  scenarioTitle: string;
  summary: string;
  highlights: RehearsalEvaluation['highlights'];
  strengths: string[];
  nextPractice: string[];
  completedAt: string;
};

export type StoredRealWorldRep = {
  id: string;
  targetSkill: SkillDimension;
  missionCategory: string;
  scenarioTitle: string;
  attempted: boolean;
  completed: boolean;
  difficulty: number;
  confidence: number;
  relevantSkillEvidence: string[];
  newTrainingNeed: SkillDimension | null;
  summary: string;
  whatWorked: string[];
  whatDidnt: string[];
  unexpected: string[];
  nextMove: string | null;
  recommendedPracticeType: string | null;
  recommendationReason: string | null;
  quickNote: string | null;
  voiceDebriefTurns: RehearsalTurn[];
  completedAt: string;
};

export type TrainingHistory = {
  activeMission: ActiveMission | null;
  rehearsals: StoredRehearsalReport[];
  realWorldReps: StoredRealWorldRep[];
};

type LegacyEvidence = {
  targetSkill: SkillDimension;
  relevantSkillEvidence: string[];
  newTrainingNeed: SkillDimension | null;
  completedAt: string;
};

type TrainingState = {
  version: 1;
  activeMission: ActiveMission | null;
  evidence: LegacyEvidence[];
  rehearsals?: StoredRehearsalReport[];
  realWorldReps?: StoredRealWorldRep[];
};

const listeners = new Set<(ownerKey: LocalOwnerKey) => void>();
const activeMissionListeners = new Set<
  (ownerKey: LocalOwnerKey, mission: ActiveMission | null) => void
>();

function key(ownerKey: LocalOwnerKey) {
  return `forefelt.training.${ownerKey.replace(':', '.')}.v1`;
}

function emptyState(): TrainingState {
  return { version: 1, activeMission: null, evidence: [], rehearsals: [], realWorldReps: [] };
}

async function read(ownerKey: LocalOwnerKey): Promise<TrainingState> {
  const stored = await secureStorage.getItem(key(ownerKey));
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as TrainingState;
      if (parsed.version === 1 && Array.isArray(parsed.evidence)) {
        return {
          ...parsed,
          rehearsals: Array.isArray(parsed.rehearsals) ? parsed.rehearsals : [],
          realWorldReps: Array.isArray(parsed.realWorldReps) ? parsed.realWorldReps : [],
        };
      }
    } catch {}
  }
  return emptyState();
}

async function write(ownerKey: LocalOwnerKey, state: TrainingState) {
  await secureStorage.setItem(key(ownerKey), JSON.stringify(state));
  listeners.forEach((listener) => listener(ownerKey));
  activeMissionListeners.forEach((listener) => listener(ownerKey, state.activeMission));
}

export function subscribeToTrainingHistory(listener: (ownerKey: LocalOwnerKey) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeToActiveMission(
  listener: (ownerKey: LocalOwnerKey, mission: ActiveMission | null) => void,
) {
  activeMissionListeners.add(listener);
  return () => {
    activeMissionListeners.delete(listener);
  };
}

export async function readTrainingHistory(ownerKey: LocalOwnerKey): Promise<TrainingHistory> {
  const state = await read(ownerKey);
  const legacyReps: StoredRealWorldRep[] = state.evidence.map((item, index) => ({
    id: `legacy-${item.completedAt}-${index}`,
    targetSkill: item.targetSkill,
    missionCategory: 'legacy',
    scenarioTitle: 'Real-world rep',
    attempted: true,
    completed: false,
    difficulty: 3,
    confidence: 3,
    relevantSkillEvidence: item.relevantSkillEvidence,
    newTrainingNeed: item.newTrainingNeed,
    summary: item.relevantSkillEvidence[0] ?? 'A real-world rep was logged.',
    whatWorked: item.relevantSkillEvidence,
    whatDidnt: [],
    unexpected: [],
    nextMove: null,
    recommendedPracticeType: null,
    recommendationReason: null,
    quickNote: null,
    voiceDebriefTurns: [],
    completedAt: item.completedAt,
  }));

  return {
    activeMission: state.activeMission,
    rehearsals: state.rehearsals ?? [],
    realWorldReps: [...legacyReps, ...(state.realWorldReps ?? [])]
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt))
      .slice(-100),
  };
}

export async function saveActiveMission(
  ownerKey: LocalOwnerKey,
  mission: SituationInterpretation['mission'],
  targetSkill: SkillDimension,
  context?: { scenarioTitle?: string; timing?: string; situationText?: string },
) {
  const state = await read(ownerKey);
  await write(ownerKey, {
    ...state,
    activeMission: {
      ...mission,
      targetSkill,
      savedAt: new Date().toISOString(),
      ...context,
    },
  });
}

export async function readActiveMission(ownerKey: LocalOwnerKey) {
  return (await read(ownerKey)).activeMission;
}

export async function saveRehearsalContext(
  ownerKey: LocalOwnerKey,
  context: {
    rehearsalMode: RehearsalMode;
    humanIdentityId?: string;
    humanSeed?: number;
    environmentId?: string;
    visualProvider?: 'beyond_presence';
    visualVariantId?: string;
  },
) {
  const state = await read(ownerKey);
  if (!state.activeMission) return;
  await write(ownerKey, {
    ...state,
    activeMission: { ...state.activeMission, ...context },
  });
}

export async function saveDebriefDraft(ownerKey: LocalOwnerKey, quickNote: string) {
  const state = await read(ownerKey);
  if (!state.activeMission) return;
  await write(ownerKey, {
    ...state,
    activeMission: { ...state.activeMission, quickNote: quickNote.trim() },
  });
}

export async function saveRehearsalReport(
  ownerKey: LocalOwnerKey,
  input: {
    targetSkill: SkillDimension;
    scenarioTitle: string;
    evaluation: RehearsalEvaluation;
  },
) {
  const state = await read(ownerKey);
  const id = `rehearsal-${state.activeMission?.savedAt ?? new Date().toISOString()}`;
  const record: StoredRehearsalReport = {
    id,
    targetSkill: input.targetSkill,
    scenarioTitle: input.scenarioTitle,
    summary: input.evaluation.summary,
    highlights: input.evaluation.highlights,
    strengths: input.evaluation.strengths,
    nextPractice: input.evaluation.nextPractice,
    completedAt: new Date().toISOString(),
  };
  const rehearsals = [...(state.rehearsals ?? []).filter((item) => item.id !== id), record].slice(-100);
  await write(ownerKey, { ...state, rehearsals });
}

export async function saveDebriefEvidence(
  ownerKey: LocalOwnerKey,
  input: {
    mission: ActiveMission;
    debrief: DebriefInterpretation;
    quickNote?: string;
    voiceDebriefTurns?: RehearsalTurn[];
  },
) {
  const state = await read(ownerKey);
  const completedAt = new Date().toISOString();
  const record: StoredRealWorldRep = {
    id: `rep-${input.mission.savedAt}`,
    targetSkill: input.mission.targetSkill,
    missionCategory: input.mission.category,
    scenarioTitle: input.mission.scenarioTitle ?? input.mission.title,
    attempted: input.debrief.missionAttempted,
    completed: input.debrief.missionCompleted,
    difficulty: input.debrief.difficulty,
    confidence: input.debrief.subjectiveConfidence,
    relevantSkillEvidence: input.debrief.relevantSkillEvidence,
    newTrainingNeed: input.debrief.newTrainingNeed,
    summary: input.debrief.summary || input.debrief.interpretationNote,
    whatWorked: input.debrief.whatWorked,
    whatDidnt: input.debrief.whatDidnt,
    unexpected: input.debrief.unexpected,
    nextMove: input.debrief.nextMove,
    recommendedPracticeType: input.debrief.recommendedPracticeType,
    recommendationReason: input.debrief.recommendationReason,
    quickNote: input.quickNote?.trim() || null,
    voiceDebriefTurns: (input.voiceDebriefTurns ?? []).slice(-20),
    completedAt,
  };
  const realWorldReps = [
    ...(state.realWorldReps ?? []).filter((item) => item.id !== record.id),
    record,
  ].slice(-100);
  await write(ownerKey, { ...state, activeMission: null, realWorldReps });
}

export async function migrateGuestTrainingHistory(
  guestOwner: LocalOwnerKey,
  userOwner: LocalOwnerKey,
): Promise<boolean> {
  if (guestOwner === userOwner) return false;
  const guestState = await read(guestOwner);
  const hasGuestData = Boolean(
    guestState.activeMission
    || guestState.evidence.length > 0
    || (guestState.rehearsals?.length ?? 0) > 0
    || (guestState.realWorldReps?.length ?? 0) > 0,
  );
  if (!hasGuestData) return false;

  const userState = await read(userOwner);
  const activeMission =
    guestState.activeMission && (
      !userState.activeMission
      || guestState.activeMission.savedAt > userState.activeMission.savedAt
    )
      ? guestState.activeMission
      : userState.activeMission;

  const rehearsalById = new Map<string, StoredRehearsalReport>();
  for (const item of [...(guestState.rehearsals ?? []), ...(userState.rehearsals ?? [])]) {
    rehearsalById.set(item.id, item);
  }
  const rehearsals = Array.from(rehearsalById.values())
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt))
    .slice(-100);

  const repById = new Map<string, StoredRealWorldRep>();
  for (const item of [...(guestState.realWorldReps ?? []), ...(userState.realWorldReps ?? [])]) {
    repById.set(item.id, item);
  }
  const realWorldReps = Array.from(repById.values())
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt))
    .slice(-100);

  const evidenceByKey = new Map<string, LegacyEvidence>();
  for (const item of [...guestState.evidence, ...userState.evidence]) {
    evidenceByKey.set(`${item.targetSkill}:${item.completedAt}`, item);
  }
  const evidence = Array.from(evidenceByKey.values())
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt))
    .slice(-100);

  await write(userOwner, {
    version: 1,
    activeMission,
    evidence,
    rehearsals,
    realWorldReps,
  });
  await secureStorage.removeItem(key(guestOwner));
  return true;
}
