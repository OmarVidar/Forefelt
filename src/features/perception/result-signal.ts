import type { PerceptionResult } from './model';

export type PerceptionSignal = {
  headline: string;
  detail: string;
  leadingOptionId: string | null;
};

export function perceptionSignal(result: PerceptionResult): PerceptionSignal {
  if (result.sampleSize === 0) {
    return {
      headline: 'Finding the right people.',
      detail: 'No human responses yet.',
      leadingOptionId: null,
    };
  }

  const ranked = [...result.options].sort((left, right) => right.count - left.count);
  const leader = ranked[0];
  const runnerUp = ranked[1];
  if (!leader) {
    return { headline: 'A signal is forming.', detail: `${result.sampleSize} people reacted.`, leadingOptionId: null };
  }

  const spread = runnerUp ? leader.percentage - runnerUp.percentage : leader.percentage;
  if (result.sampleSize >= 4 && runnerUp && spread <= 15) {
    return {
      headline: 'People are split.',
      detail: `${result.sampleSize} people reacted.`,
      leadingOptionId: leader.id,
    };
  }

  if (result.sampleSize >= 3 && leader.percentage >= 75) {
    return {
      headline: `${leader.label} is landing strongest.`,
      detail: `${result.sampleSize} people reacted.`,
      leadingOptionId: leader.id,
    };
  }

  return {
    headline: 'A signal is forming.',
    detail: `${result.sampleSize} people reacted.`,
    leadingOptionId: leader.id,
  };
}
