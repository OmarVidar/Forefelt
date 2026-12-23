import type {
  JudgeTest,
  PerceptionAudience,
  PerceptionResult,
  PerceptionResultOption,
} from './model';
const VOICE_NOTE_ONLY_FALLBACK_LOWER = 'listen to this voice note.';
const genericJudgeContext = /^(?:a|an) (?:visual|image|photo|text|message|social) (?:comparison|decision|choice|message)\.?$/iu;

function isVoiceNoteFallback(value: string | null | undefined) {
  return (value ?? '').trim().toLowerCase() === VOICE_NOTE_ONLY_FALLBACK_LOWER;
}

function cleanConsumerCopy(value: string) {
  return value.replace(/\s+/gu, ' ').trim();
}

export function verbatimAskText({
  contentA,
  question,
  mediaCount = 0,
  hasVoiceNote = false,
  voiceOnlyLabel = null,
}: {
  contentA?: string | null;
  question?: string | null;
  mediaCount?: number;
  hasVoiceNote?: boolean;
  voiceOnlyLabel?: string | null;
}): string | null {
  const rawA = (contentA ?? '').trim();
  const rawQ = (question ?? '').trim();
  const isPhotoPlaceholder = /^photo [ab]$/iu.test(rawA);
  const isVoiceFallbackA = isVoiceNoteFallback(rawA);
  const isVoiceFallbackQ = isVoiceNoteFallback(rawQ);

  // Voice-only asks (no typed text) shouldn't show a generated headline above the player.
  if (hasVoiceNote && (isVoiceFallbackA || (!rawA && isVoiceFallbackQ))) {
    return voiceOnlyLabel;
  }

  // Prefer the exact text the user typed whenever it isn't a photo placeholder or voice fallback.
  if (rawA && !isPhotoPlaceholder && !isVoiceFallbackA) {
    return rawA;
  }

  // For 2-photo asks (where Postgres stores 'Photo A' in content_a), show the saved question verbatim.
  if (rawQ && !isVoiceFallbackQ) {
    return rawQ;
  }

  if (mediaCount === 2) {
    return 'Which one?';
  }

  return voiceOnlyLabel;
}

export function judgeQuestion(test: JudgeTest, hasVoiceNote = false): string {
  return (
    verbatimAskText({
      contentA: test.contentA,
      question: test.question,
      mediaCount: test.media.length,
      hasVoiceNote,
      voiceOnlyLabel: null,
    }) ?? ''
  );
}

export function judgeContext(test: JudgeTest, question: string) {
  const context = cleanConsumerCopy(test.displayContext);
  if (
    !context ||
    context.length > 80 ||
    genericJudgeContext.test(context) ||
    context.toLocaleLowerCase() === question.toLocaleLowerCase()
  ) {
    return null;
  }
  return context;
}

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
