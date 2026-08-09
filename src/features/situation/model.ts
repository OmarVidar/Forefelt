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
  focus: string;
  skill: SkillDimension;
  timing?: string;
  source: 'forefelt-api' | 'local-preview';
};
