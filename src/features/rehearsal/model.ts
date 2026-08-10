import type { SkillDimension } from '@/features/situation/model';

export type RehearsalTurn = {
  speaker: 'user' | 'actor';
  text: string;
};

export type RehearsalEvaluation = {
  summary: string;
  observations: {
    turnIndex: number;
    evidence: string;
    impact: string;
    targetSkill: SkillDimension;
  }[];
  strengths: string[];
  nextPractice: string[];
  confidenceNote: string;
  limitation: string;
};

export type DebriefInterpretation = {
  missionAttempted: boolean;
  missionCompleted: boolean;
  difficulty: number;
  avoidance: string;
  subjectiveConfidence: number;
  relevantSkillEvidence: string[];
  newTrainingNeed: SkillDimension | null;
  interpretationNote: string;
  limitation: string;
};
