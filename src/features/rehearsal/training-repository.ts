import { secureStorage } from '@/features/auth/secure-storage';
import type { LocalOwnerKey } from '@/features/auth/local-experience-repository';
import type { DebriefInterpretation } from '@/features/rehearsal/model';
import type { SkillDimension, SituationInterpretation } from '@/features/situation/model';

export type ActiveMission = SituationInterpretation['mission'] & {
  targetSkill: SkillDimension;
  savedAt: string;
  scenarioTitle?: string;
  timing?: string;
  situationText?: string;
};

type TrainingState = {
  version: 1;
  activeMission: ActiveMission | null;
  evidence: {
    targetSkill: SkillDimension;
    relevantSkillEvidence: string[];
    newTrainingNeed: SkillDimension | null;
    completedAt: string;
  }[];
};

function key(ownerKey: LocalOwnerKey) {
  return `forefelt.training.${ownerKey.replace(':', '.')}.v1`;
}

async function read(ownerKey: LocalOwnerKey): Promise<TrainingState> {
  const stored = await secureStorage.getItem(key(ownerKey));
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as TrainingState;
      if (parsed.version === 1 && Array.isArray(parsed.evidence)) return parsed;
    } catch {}
  }
  return { version: 1, activeMission: null, evidence: [] };
}

export async function saveActiveMission(
  ownerKey: LocalOwnerKey,
  mission: SituationInterpretation['mission'],
  targetSkill: SkillDimension,
  context?: {
    scenarioTitle?: string;
    timing?: string;
    situationText?: string;
  },
) {
  const state = await read(ownerKey);
  await secureStorage.setItem(
    key(ownerKey),
    JSON.stringify({
      ...state,
      activeMission: {
        ...mission,
        targetSkill,
        savedAt: new Date().toISOString(),
        ...context,
      },
    } satisfies TrainingState),
  );
}

export async function readActiveMission(
  ownerKey: LocalOwnerKey,
) {
  return (await read(ownerKey)).activeMission;
}

export async function saveDebriefEvidence(
  ownerKey: LocalOwnerKey,
  targetSkill: SkillDimension,
  debrief: DebriefInterpretation,
) {
  const state = await read(ownerKey);
  const next: TrainingState = {
    version: 1,
    activeMission: null,
    evidence: [
      ...state.evidence,
      {
        targetSkill,
        relevantSkillEvidence: debrief.relevantSkillEvidence,
        newTrainingNeed: debrief.newTrainingNeed,
        completedAt: new Date().toISOString(),
      },
    ].slice(-50),
  };
  await secureStorage.setItem(key(ownerKey), JSON.stringify(next));
}
