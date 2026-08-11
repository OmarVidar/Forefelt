function directAddress(value: string) {
  return value
    .replace(/\bthe user['’]s\b/giu, 'your')
    .replace(/\bthe user\b/giu, (match) =>
      match[0] === match[0]?.toUpperCase() ? 'You' : 'you',
    )
    .replace(/\s+/gu, ' ')
    .trim();
}

function wordCount(value: string) {
  return value ? value.split(/\s+/u).length : 0;
}

export function consumerCopy(
  value: string | null | undefined,
  {
    fallback,
    maximumWords = 18,
  }: {
    fallback: string;
    maximumWords?: number;
  },
) {
  const normalized = directAddress(value ?? '');
  if (!normalized) return fallback;
  if (wordCount(normalized) <= maximumWords) return normalized;

  const firstSentence = normalized.match(/^[^.!?]+[.!?]/u)?.[0]?.trim();
  if (firstSentence && wordCount(firstSentence) <= maximumWords) {
    return firstSentence;
  }

  const firstClause = normalized.split(/[,;—]/u)[0]?.trim();
  if (firstClause && wordCount(firstClause) <= maximumWords) {
    return /[.!?]$/u.test(firstClause) ? firstClause : `${firstClause}.`;
  }

  return fallback;
}
