import { PixelRatio, Platform } from 'react-native';

import type { SituationInterpretation } from '@/features/situation/model';
import { generateHumanIdentity, stableSeed } from '@/features/visual-rehearsal/identity/human-identity';
import type {
  EnvironmentConfig,
  HumanBehaviorState,
  SceneType,
  SimulationEvent,
  VisualQualityTier,
  VisualScenario,
  WardrobeCategory,
} from '@/features/visual-rehearsal/types';

function classify(interpreted: SituationInterpretation) {
  return `${interpreted.scenarioTitle} ${interpreted.context} ${interpreted.environment ?? ''} ${interpreted.counterpartRole}`.toLowerCase();
}

function sceneTypeFor(context: string): SceneType {
  if (/gym|workout|fitness/u.test(context)) return 'gym';
  if (/interview/u.test(context)) return 'interview_room';
  if (/office|manager|raise|recruiter|work/u.test(context)) return 'office';
  if (/café|cafe|coffee/u.test(context)) return 'cozy_cafe';
  if (/upscale|fine dining/u.test(context)) return 'upscale_restaurant';
  if (/restaurant|dinner|date/u.test(context)) return 'restaurant';
  if (/party|club|birthday|group/u.test(context)) return 'party';
  if (/parent|living room|home/u.test(context)) return 'home_living_room';
  if (/university|campus|class|professor/u.test(context)) return 'university';
  if (/park|outside|outdoor|walk/u.test(context)) return 'outdoor';
  if (/video|remote|zoom/u.test(context)) return 'professional_video_call';
  return 'casual_video_call';
}

function wardrobeFor(sceneType: SceneType, context: string): WardrobeCategory {
  if (sceneType === 'gym') return 'gym';
  if (sceneType === 'party') return 'party';
  if (sceneType === 'university') return 'university';
  if (sceneType === 'home_living_room') return 'home';
  if (sceneType === 'interview_room') return 'business_formal';
  if (sceneType === 'office' || sceneType === 'professional_video_call') {
    return /startup|casual/u.test(context) ? 'startup_professional' : 'business_casual';
  }
  if (sceneType === 'upscale_restaurant') return 'date_upscale';
  if (sceneType === 'restaurant' || sceneType === 'cozy_cafe') return 'date_smart';
  return 'streetwear';
}

const palettes: Record<SceneType, EnvironmentConfig['palette']> = {
  cozy_cafe: { background: '#201A17', midground: '#4D372A', light: '#D5A36C', shadow: '#0D0B0A' },
  restaurant: { background: '#171313', midground: '#4B3030', light: '#C98B66', shadow: '#090808' },
  upscale_restaurant: { background: '#111113', midground: '#353137', light: '#D0B88A', shadow: '#050506' },
  office: { background: '#14181B', midground: '#34414A', light: '#A9C0CC', shadow: '#080A0C' },
  interview_room: { background: '#151719', midground: '#3C4248', light: '#C3C8C9', shadow: '#08090A' },
  home_living_room: { background: '#201B18', midground: '#5B4A3C', light: '#D6B48A', shadow: '#0D0B09' },
  party: { background: '#151219', midground: '#493D58', light: '#C49AB8', shadow: '#080609' },
  university: { background: '#1B1D1C', midground: '#4B514A', light: '#C2BFA8', shadow: '#0B0C0B' },
  gym: { background: '#111416', midground: '#364047', light: '#A7B2B5', shadow: '#060809' },
  outdoor: { background: '#17201D', midground: '#466158', light: '#B8C9B5', shadow: '#0A0E0C' },
  professional_video_call: { background: '#17191C', midground: '#3A4148', light: '#BBC5CD', shadow: '#08090B' },
  casual_video_call: { background: '#1E1B19', midground: '#51463F', light: '#CFB59B', shadow: '#0C0A09' },
};

function environmentFor(sceneType: SceneType, seed: number): EnvironmentConfig {
  const professional = ['office', 'interview_room', 'professional_video_call'].includes(sceneType);
  const social = ['party', 'restaurant', 'upscale_restaurant', 'cozy_cafe'].includes(sceneType);
  return {
    id: `${sceneType}_${seed % 7}`,
    sceneType,
    formality: professional ? 'professional' : social ? 'social' : 'casual',
    timeOfDay: social ? 'evening' : 'day',
    lightingMood: professional ? 'focused' : social ? 'warm' : 'soft',
    ambientNoise: sceneType === 'party' || sceneType === 'gym' ? 'active' : social ? 'social' : 'low',
    socialDensity: sceneType === 'party' ? 'busy' : social ? 'medium' : 'low',
    cameraStyle:
      sceneType === 'office' || sceneType === 'interview_room'
        ? 'desk'
        : sceneType.endsWith('video_call')
          ? 'video_call'
          : sceneType === 'gym' || sceneType === 'party'
            ? 'standing'
            : 'table_conversation',
    palette: palettes[sceneType],
    props:
      sceneType === 'gym'
        ? ['rack', 'bench']
        : professional
          ? ['window', 'desk', 'notes']
          : social
            ? ['lamp', 'table', 'background_people']
            : ['window', 'plant'],
  };
}

function behaviorFor(interpreted: SituationInterpretation): HumanBehaviorState {
  const demeanor = interpreted.demeanor ?? 'neutral';
  return {
    engagement: demeanor === 'hurried' ? 0.38 : 0.62,
    warmth: demeanor === 'warm' ? 0.75 : demeanor === 'reserved' ? 0.35 : 0.52,
    confidence: demeanor === 'reserved' ? 0.42 : 0.65,
    patience: demeanor === 'hurried' ? 0.3 : 0.62,
    attention: 0.78,
    amusement: 0.08,
    skepticism: demeanor === 'direct' ? 0.3 : 0.12,
    discomfort: 0.05,
    distraction: demeanor === 'hurried' ? 0.32 : 0.1,
    speaking: false,
    listening: false,
    expression: demeanor === 'reserved' ? 'neutral' : 'interested',
    gazeTarget: 'user',
  };
}

function eventsFor(sceneType: SceneType, seed: number): SimulationEvent[] {
  const base = 11_000 + (seed % 5_000);
  const events: SimulationEvent[] = [
    { id: `gaze_${seed}`, type: 'attention_shift', triggerAfterMs: base, durationMs: 1_500 },
    { id: `posture_${seed}`, type: 'posture_adjust', triggerAfterMs: base + 9_000, durationMs: 1_100 },
  ];
  if (sceneType === 'interview_room' || sceneType === 'office') {
    events.push({ id: `notes_${seed}`, type: 'check_notes', triggerAfterMs: base + 17_000, durationMs: 2_000 });
  } else if (sceneType === 'party' || sceneType === 'gym' || sceneType === 'cozy_cafe') {
    events.push({ id: `ambient_${seed}`, type: 'ambient_distraction', triggerAfterMs: base + 15_000, durationMs: 1_700 });
  }
  return events;
}

export function visualQualityFor(width: number): VisualQualityTier {
  if (Platform.OS === 'web' || width < 360 || PixelRatio.get() > 3.2) return 'performance';
  return width >= 430 ? 'high' : 'balanced';
}

export function resolveVisualScenario(
  interpretation: SituationInterpretation,
  width = 390,
): VisualScenario {
  const context = classify(interpretation);
  const seed = interpretation.visualProfile?.seed ?? stableSeed(context);
  const sceneType = sceneTypeFor(context);
  const wardrobe = wardrobeFor(sceneType, context);
  const identity = generateHumanIdentity({ interpretation, wardrobe });
  return {
    id: `visual_${seed.toString(16)}_${sceneType}`,
    seed,
    participants: [identity],
    environment: environmentFor(sceneType, seed),
    behavior: behaviorFor(interpretation),
    events: eventsFor(sceneType, seed),
    qualityTier: visualQualityFor(width),
  };
}
