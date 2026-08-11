import type { SkillDimension } from '@/features/situation/model';

export type RehearsalTurn = {
  speaker: 'user' | 'actor';
  text: string;
};

export type RehearsalHighlightType =
  | 'strong'
  | 'lost_them'
  | 'good_recovery'
  | 'missed_opening'
  | 'cleaner_answer'
  | 'strong_question'
  | 'silence_handled'
  | 'over_explaining'
  | 'best_moment';

export type RehearsalHighlight = {
  type: RehearsalHighlightType;
  title: string;
  turnIndex: number;
  evidence: string;
  context: string;
  insight: string;
  betterMove: string | null;
  targetSkill: SkillDimension;
};

export type RehearsalEvaluation = {
  summary: string;
  highlights: RehearsalHighlight[];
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
  whatWorked: string[];
  whatDidnt: string[];
  unexpected: string[];
  nextMove: string | null;
  summary: string;
  recommendedPracticeType: string | null;
  recommendationReason: string | null;
  limitation: string;
};
