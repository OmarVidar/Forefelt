import type {
  JudgeTest,
  PerceptionAudience,
  PerceptionResult,
  PerceptionResultOption,
} from '@/features/perception/model';

const technicalJudgeCopy = /\b(?:visual assets?|media items?|photo [ab]|image [ab]|option [ab]|candidate|comparison between|response object|preference sample|evaluation)\b/iu;
const genericJudgeContext = /^(?:a|an) (?:visual|image|photo|text|message|social) (?:comparison|decision|choice|message)\.?$/iu;

function cleanConsumerCopy(value: string) {
  return value.replace(/\s+/gu, ' ').trim();
}

function consumerQuestion(value: string) {
  const question = cleanConsumerCopy(value);
  if (!question || question.length > 120) return null;

  if (
    /^(?:please )?(?:choose|select) (?:your )?(?:preferred |favorite )?(?:image|photo|option)/iu.test(question) ||
    /which (?:of )?(?:these )?(?:two )?(?:visual assets?|images?|photos?) (?:is|are|works?|looks?)/iu.test(question)
  ) {
    return /(?:effective|works?|stronger|better)/iu.test(question)
      ? 'Which one works better?'
      : 'Which one would you pick?';
  }

  if (technicalJudgeCopy.test(question)) return null;
  return question;
}

function contextualJudgeFallback(test: Pick<JudgeTest, 'displayContext' | 'media' | 'testType'>) {
  const context = cleanConsumerCopy(test.displayContext).toLowerCase();
  if (/(?:outfit|shirt|shoes?|wear)/u.test(context)) return 'Which one would you wear?';
  if (/(?:post|profile|caption)/u.test(context)) return 'Which one would you post?';
  if (/(?:message|text|reply|send)/u.test(context)) return 'Which one lands better?';
  if (test.media.length === 1 || test.testType !== 'ab_choice') return 'What’s your take?';
  return 'Which one would you pick?';
}

export function judgeQuestion(test: JudgeTest) {
  const askerQuestion = test.media.length > 0 ? consumerQuestion(test.contentA) : null;
  return askerQuestion ?? consumerQuestion(test.question) ?? contextualJudgeFallback(test);
}

export function judgeContext(test: JudgeTest, question: string) {
  const context = cleanConsumerCopy(test.displayContext);
  if (
    !context ||
    context.length > 80 ||
    technicalJudgeCopy.test(context) ||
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
