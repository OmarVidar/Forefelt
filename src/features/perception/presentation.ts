import type {
  PerceptionAudience,
  PerceptionResult,
  PerceptionResultOption,
} from '@/features/perception/model';

export function audienceDisplayName(audience: PerceptionAudience) {
  const noun = audience.gender === 'female'
    ? 'Women'
    : audience.gender === 'male'
      ? 'Men'
      : 'People';
  const minimum = audience.ageMin;
  const maximum = audience.ageMax;
  const description = audience.description.trim();
  const technicalFullRange = /(?:ages?\s*)?18\s*(?:[–-]|to)\s*(?:100|120)/i.test(description);

  if (minimum && maximum && maximum < 100) return `${noun} ${minimum}–${maximum}`;
  if (minimum && minimum > 18 && !maximum) return `${noun} ${minimum}+`;
  if (description && !technicalFullRange) return description;
  if (audience.gender === 'any') return 'Adults';
  return noun;
}

export function resultOptionDisplayName(
  result: Pick<PerceptionResult, 'testType'>,
  option: Pick<PerceptionResultOption, 'id' | 'label'>,
) {
  if (result.testType !== 'ab_choice') return option.label;
  if (option.id.toLowerCase() === 'a') return 'THIS';
  if (option.id.toLowerCase() === 'b') return 'THAT';
  return option.label;
}
