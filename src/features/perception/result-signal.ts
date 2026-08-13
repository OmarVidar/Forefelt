import type { PerceptionResult } from './model';
import { resultOptionDisplayName } from './presentation';

export type PerceptionSignal = {
  headline: string;
  detail: string;
  leadingOptionId: string | null;
  stage: 'waiting' | 'first' | 'emerging' | 'split' | 'clear' | 'strong';
};

export function perceptionSignal(result: PerceptionResult): PerceptionSignal {
  if (result.sampleSize === 0) {
    return {
      headline: 'Finding the right people.',
      detail: 'No human responses yet.',
      leadingOptionId: null,
      stage: 'waiting',
    };
  }

  const ranked = [...result.options].sort((left, right) => right.count - left.count);
  const leader = ranked[0];
  const runnerUp = ranked[1];
  if (!leader) {
    return {
      headline: 'A signal is forming.',
      detail: `${result.sampleSize} people reacted.`,
      leadingOptionId: null,
      stage: 'emerging',
    };
  }

  const spread = runnerUp ? leader.percentage - runnerUp.percentage : leader.percentage;
  const leaderName = resultOptionDisplayName(result, leader);

  if (result.sampleSize <= 2) {
    return {
      headline: 'First reactions are in.',
      detail: `${result.sampleSize} ${result.sampleSize === 1 ? 'person has' : 'people have'} reacted.`,
      leadingOptionId: leader.id,
      stage: 'first',
    };
  }

  if (runnerUp && spread <= 14) {
    return {
      headline: 'People are split.',
      detail: `${result.sampleSize} people reacted.`,
      leadingOptionId: leader.id,
      stage: 'split',
    };
  }

  if (result.sampleSize >= 8 && spread >= 35) {
    return {
      headline: `People are clearly leaning ${leaderName}.`,
      detail: `${result.sampleSize} people reacted.`,
      leadingOptionId: leader.id,
      stage: 'strong',
    };
  }

  if (result.sampleSize >= 5 && spread >= 20) {
    return {
      headline: `${leaderName} is landing better.`,
      detail: `${result.sampleSize} people reacted.`,
      leadingOptionId: leader.id,
      stage: 'clear',
    };
  }

  return {
    headline: `${leaderName} is starting ahead.`,
    detail: `${result.sampleSize} people reacted.`,
    leadingOptionId: leader.id,
    stage: 'emerging',
  };
}
