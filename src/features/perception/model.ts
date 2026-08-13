export type PerceptionTestType = 'single_perception' | 'ab_choice' | 'first_impression';
export type PerceptionContentType = 'text' | 'image';

export type PerceptionMediaOption = 'A' | 'B' | null;

export type LocalPerceptionMedia = {
  localId: string;
  uri: string;
  width: number;
  height: number;
  option: PerceptionMediaOption;
};

export type RegisteredPerceptionMedia = {
  id: string;
  kind: 'image';
  option: PerceptionMediaOption;
  objectPath?: string;
};

export type PerceptionMedia = {
  id: string;
  kind: 'image';
  option: PerceptionMediaOption;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  byteSize: number;
  width: number;
  height: number;
  url?: string;
};

export type PerceptionResponseOption = {
  id: string;
  label: string;
};

export type PerceptionAudience = {
  description: string;
  ageMin?: number;
  ageMax?: number;
  gender: 'any' | 'male' | 'female';
  language: string;
  contextTags: string[];
};

export type PerceptionInterpretation = {
  testType: PerceptionTestType;
  contentType: PerceptionContentType;
  inferredContext: string;
  displayContext: string;
  userObjective: string;
  question: string;
  responseOptions: PerceptionResponseOption[];
  recommendedAudience: PerceptionAudience;
  confidence: {
    context: number;
    audience: number;
    question: number;
  };
  requiresClarification: boolean;
  clarification: {
    question: string;
    options: string[];
  } | null;
  moderation: {
    allowed: boolean;
    reason: string | null;
  };
};

export type PerceptionInterpretationResponse = {
  interpretation: PerceptionInterpretation;
  sanitizedContentA: string;
  sanitizedContentB: string | null;
  redactionsApplied: boolean;
  interpretationToken: string;
  interpretationExpiresAt: string;
};

export type JudgeTest = {
  id: string;
  testType: PerceptionTestType;
  contentType: PerceptionContentType;
  contentA: string;
  contentB: string | null;
  displayContext: string;
  question: string;
  responseOptions: PerceptionResponseOption[];
  versionNumber: number;
  media: PerceptionMedia[];
};

export type PerceptionResultOption = PerceptionResponseOption & {
  count: number;
  percentage: number;
};

export type PerceptionResult = {
  id: string;
  testType: PerceptionTestType;
  contentType: PerceptionContentType;
  contentA: string;
  contentB: string | null;
  displayContext: string;
  inferredContext: string;
  userObjective: string;
  question: string;
  audience: PerceptionAudience;
  status: string;
  sampleSize: number;
  targetResponseCount: number;
  versionNumber: number;
  rootTestId: string | null;
  parentTestId: string | null;
  outcome: string | null;
  options: PerceptionResultOption[];
  media: PerceptionMedia[];
  createdAt: string;
  launchedAt: string | null;
  completedAt: string | null;
};

export type PerceptionHistoryItem = {
  id: string;
  testType: PerceptionTestType;
  contentType: PerceptionContentType;
  displayContext: string;
  question: string;
  status: string;
  sampleSize: number;
  targetResponseCount: number;
  versionNumber: number;
  outcome: string | null;
  createdAt: string;
};
