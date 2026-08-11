import type { SituationInterpretation } from '@/features/situation/model';
import type {
  AgeBand,
  GenderPresentation,
  HumanIdentity,
  WardrobeCategory,
  WardrobeProfile,
} from '@/features/visual-rehearsal/types';

const skinTones = ['#E7BEA4', '#D6A27F', '#B87955', '#8E583D', '#603D31', '#3E2924'] as const;
const hairTones = ['#151210', '#2B211B', '#4B3328', '#72503A', '#A8784D', '#C2A17B'] as const;
const eyeTones = ['#302821', '#554538', '#665F45', '#3F5558', '#53657A'] as const;
const wardrobeColors = ['#191A1D', '#2B2D31', '#4A4540', '#5A5B5D', '#756A5D', '#252E36'] as const;
const accentColors = ['#D7D1C8', '#B9B1A6', '#8E8982', '#CEC3B4'] as const;

export function stableSeed(value: string) {
  let seed = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    seed ^= value.charCodeAt(index);
    seed = Math.imul(seed, 16_777_619) >>> 0;
  }
  return seed;
}

function randomGenerator(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(values: readonly T[], random: () => number) {
  return values[Math.floor(random() * values.length)] ?? values[0]!;
}

function ageBandFor(role: string): AgeBand {
  const value = role.toLowerCase();
  if (/parent|father|mother|senior|director/u.test(value)) return 'mature';
  if (/recruiter|interviewer|manager|professor|boss/u.test(value)) return 'adult';
  return 'peer';
}

function ageFor(ageBand: AgeBand, random: () => number) {
  if (ageBand === 'mature') return 45 + Math.floor(random() * 20);
  if (ageBand === 'adult') return 28 + Math.floor(random() * 20);
  return 19 + Math.floor(random() * 9);
}

function wardrobeProfile(category: WardrobeCategory, random: () => number): WardrobeProfile {
  const structured = category === 'business_formal' || category === 'date_upscale';
  const open = category === 'date_smart' || category === 'business_casual';
  return {
    category,
    baseColor: pick(wardrobeColors, random),
    accentColor: pick(accentColors, random),
    collar: structured ? 'structured' : open ? 'open' : 'crew',
  };
}

export function generateHumanIdentity({
  interpretation,
  wardrobe,
}: {
  interpretation: SituationInterpretation;
  wardrobe: WardrobeCategory;
}): HumanIdentity {
  const fallbackSeed = stableSeed(
    `${interpretation.counterpartName}\u0000${interpretation.counterpartRole}\u0000${interpretation.context}`,
  );
  const seed = interpretation.visualProfile?.seed ?? fallbackSeed;
  const random = randomGenerator(seed);
  const genderPresentation: GenderPresentation =
    interpretation.visualProfile?.genderPresentation ?? 'neutral';
  const ageBand = ageBandFor(interpretation.counterpartRole);
  const hairStyles = ['close', 'crop', 'swept', 'waves', 'bob', 'long'] as const;
  const mannerisms = ['gaze_shift', 'head_tilt', 'posture_reset', 'small_smile'] as const;

  return {
    id: interpretation.visualProfile?.identityId ?? `human_${seed.toString(16).padStart(8, '0')}`,
    seed,
    name: interpretation.counterpartName,
    age: ageFor(ageBand, random),
    ageBand,
    genderPresentation,
    localeProfile: 'en-US',
    appearance: {
      skinTone: pick(skinTones, random),
      hairTone: pick(hairTones, random),
      eyeTone: pick(eyeTones, random),
      hairStyle: pick(hairStyles, random),
      faceShape: pick(['oval', 'soft', 'angular'] as const, random),
      build: pick(['slight', 'average', 'broad'] as const, random),
    },
    wardrobe: wardrobeProfile(wardrobe, random),
    voiceProfile:
      genderPresentation === 'masculine'
        ? 'charon'
        : genderPresentation === 'feminine'
          ? 'aoede'
          : 'default',
    personality: {
      warmth: interpretation.demeanor === 'warm' ? 0.72 : 0.42 + random() * 0.22,
      patience: interpretation.demeanor === 'hurried' ? 0.28 : 0.48 + random() * 0.3,
      confidence: interpretation.demeanor === 'reserved' ? 0.38 : 0.52 + random() * 0.28,
    },
    mannerisms: [pick(mannerisms, random), pick(mannerisms, random)],
    visualProvider: {
      provider: 'beyond_presence',
      variant: interpretation.visualProfile?.variant ?? 'casual',
    },
  };
}
