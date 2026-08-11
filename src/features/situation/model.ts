export type SkillDimension =
  | 'assertiveness'
  | 'boundaries'
  | 'conflict'
  | 'group_entry'
  | 'initiation'
  | 'listening'
  | 'phone_calls'
  | 'professional_communication'
  | 'sustaining_conversation';

export type SituationDraft = {
  text: string;
  voiceAssetUri?: string;
};

export type SituationInterpretation = {
  scenarioTitle: string;
  context: string;
  counterpartName: string;
  counterpartRole: string;
  relationship?: string;
  environment?: string;
  stakes?: 'low' | 'moderate' | 'high';
  demeanor?: 'warm' | 'neutral' | 'reserved' | 'direct' | 'hurried';
  visualProfile?: {
    identityId: string;
    seed: number;
    genderPresentation: 'masculine' | 'feminine';
    variant?: 'date' | 'professional' | 'social' | 'active' | 'casual';
  };
  focus: string;
  skill: SkillDimension;
  timing?: string;
  simulationToken?: string | null;
  simulationTokenExpiresAt?: string | null;
  mission: {
    category: string;
    title: string;
    instruction: string;
  };
  source: 'forefelt-api' | 'local-preview';
};
