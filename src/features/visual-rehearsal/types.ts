import type { SharedValue } from 'react-native-reanimated';

export type RehearsalMode = 'voice' | 'video';
export type VisualQualityTier = 'high' | 'balanced' | 'performance';
export type GenderPresentation = 'masculine' | 'feminine' | 'neutral';
export type AgeBand = 'peer' | 'adult' | 'mature';
export type VisualProvider = 'beyond_presence';
export type VisualVariant = 'date' | 'professional' | 'social' | 'active' | 'casual';

export type VisualProviderIdentity = {
  provider: VisualProvider;
  variant: VisualVariant;
  variantId?: string;
};

export type WardrobeCategory =
  | 'date_casual'
  | 'date_smart'
  | 'date_upscale'
  | 'business_formal'
  | 'business_casual'
  | 'startup_professional'
  | 'university'
  | 'party'
  | 'streetwear'
  | 'gym'
  | 'home'
  | 'hospitality';

export type SceneType =
  | 'cozy_cafe'
  | 'restaurant'
  | 'upscale_restaurant'
  | 'office'
  | 'interview_room'
  | 'home_living_room'
  | 'party'
  | 'university'
  | 'gym'
  | 'outdoor'
  | 'professional_video_call'
  | 'casual_video_call';

export type HumanAppearance = {
  skinTone: string;
  hairTone: string;
  eyeTone: string;
  hairStyle: 'close' | 'crop' | 'swept' | 'waves' | 'bob' | 'long';
  faceShape: 'oval' | 'soft' | 'angular';
  build: 'slight' | 'average' | 'broad';
};

export type WardrobeProfile = {
  category: WardrobeCategory;
  baseColor: string;
  accentColor: string;
  collar: 'crew' | 'open' | 'structured';
};

export type HumanIdentity = {
  id: string;
  seed: number;
  name: string;
  age: number;
  ageBand: AgeBand;
  genderPresentation: GenderPresentation;
  localeProfile: string;
  appearance: HumanAppearance;
  wardrobe: WardrobeProfile;
  voiceProfile: 'aoede' | 'charon' | 'default';
  personality: {
    warmth: number;
    patience: number;
    confidence: number;
  };
  mannerisms: readonly ('gaze_shift' | 'head_tilt' | 'posture_reset' | 'small_smile')[];
  visualProvider?: VisualProviderIdentity;
};

export type EnvironmentConfig = {
  id: string;
  sceneType: SceneType;
  formality: 'casual' | 'social' | 'professional' | 'formal';
  timeOfDay: 'day' | 'evening' | 'night';
  lightingMood: 'soft' | 'warm' | 'neutral' | 'focused';
  ambientNoise: 'quiet' | 'low' | 'social' | 'active';
  socialDensity: 'private' | 'low' | 'medium' | 'busy';
  cameraStyle: 'table_conversation' | 'desk' | 'standing' | 'video_call';
  palette: {
    background: string;
    midground: string;
    light: string;
    shadow: string;
  };
  props: readonly string[];
};

export type HumanBehaviorState = {
  engagement: number;
  warmth: number;
  confidence: number;
  patience: number;
  attention: number;
  amusement: number;
  skepticism: number;
  discomfort: number;
  distraction: number;
  speaking: boolean;
  listening: boolean;
  expression: 'neutral' | 'interested' | 'amused' | 'skeptical' | 'uncomfortable' | 'thinking';
  gazeTarget: 'user' | 'away' | 'notes';
};

export type HumanAnimationState = {
  mouth: SharedValue<number>;
  blink: SharedValue<number>;
  breath: SharedValue<number>;
  gazeX: SharedValue<number>;
  headTilt: SharedValue<number>;
  warmth: SharedValue<number>;
  skepticism: SharedValue<number>;
};

export type SimulationEvent = {
  id: string;
  type: 'attention_shift' | 'posture_adjust' | 'check_notes' | 'ambient_distraction';
  triggerAfterMs: number;
  durationMs: number;
  payload?: Readonly<Record<string, number | string>>;
};

export type VisualScenario = {
  id: string;
  seed: number;
  participants: readonly HumanIdentity[];
  environment: EnvironmentConfig;
  behavior: HumanBehaviorState;
  events: readonly SimulationEvent[];
  qualityTier: VisualQualityTier;
};

export type HumanRendererProps = {
  identity: HumanIdentity;
  environment: EnvironmentConfig;
  animation: HumanAnimationState;
  qualityTier: VisualQualityTier;
  compact?: boolean;
};
