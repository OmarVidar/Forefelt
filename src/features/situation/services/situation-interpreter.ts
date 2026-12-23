import { env } from '@/config/env';
import type { SituationInterpretation } from '@/features/situation/model';
import { forefeltApi, type SituationInterpretationResponse } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

export class SituationInterpreterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SituationInterpreterError';
  }
}

type ScenarioPattern = {
  terms: string[];
  result: Omit<SituationInterpretation, 'context' | 'source' | 'timing' | 'mission'>;
};

const controlledPreviewPatterns: ScenarioPattern[] = [
  {
    terms: ['interview', 'recruiter', 'hiring'],
    result: {
      scenarioTitle: 'The interview',
      counterpartName: 'Alex',
      counterpartRole: 'Recruiter',
      focus: 'Answer directly before adding context.',
      skill: 'professional_communication',
    },
  },
  {
    terms: ['date', 'dating'],
    result: {
      scenarioTitle: 'The date',
      counterpartName: 'Maya',
      counterpartRole: 'Someone you are meeting',
      focus: 'Stay with one thread instead of searching for the next question.',
      skill: 'sustaining_conversation',
    },
  },
  {
    terms: ['party', 'group', 'friends', 'event'],
    result: {
      scenarioTitle: 'Joining the room',
      counterpartName: 'Jordan',
      counterpartRole: 'A person already in the group',
      focus: 'Enter without waiting for someone to invite you.',
      skill: 'group_entry',
    },
  },
  {
    terms: ['call', 'phone'],
    result: {
      scenarioTitle: 'The call',
      counterpartName: 'Sam',
      counterpartRole: 'The person answering',
      focus: 'State why you are calling in the first sentence.',
      skill: 'phone_calls',
    },
  },
  {
    terms: ['raise', 'boss', 'manager', 'promotion'],
    result: {
      scenarioTitle: 'The ask',
      counterpartName: 'Morgan',
      counterpartRole: 'Your manager',
      focus: 'Make the request clearly without weakening it first.',
      skill: 'assertiveness',
    },
  },
  {
    terms: ['boundary', 'say no', 'decline'],
    result: {
      scenarioTitle: 'Setting the boundary',
      counterpartName: 'Taylor',
      counterpartRole: 'Someone close to you',
      focus: 'Say no once without building a defense around it.',
      skill: 'boundaries',
    },
  },
  {
    terms: ['argument', 'disagree', 'conflict', 'uncomfortable'],
    result: {
      scenarioTitle: 'The difficult conversation',
      counterpartName: 'Casey',
      counterpartRole: 'The other person',
      focus: 'Name the issue without assigning motive.',
      skill: 'conflict',
    },
  },
];

const defaultPreview: ScenarioPattern['result'] = {
  scenarioTitle: 'The conversation',
  counterpartName: 'Jamie',
  counterpartRole: 'The person you are meeting',
  focus: 'Ask one second-question before changing topics.',
  skill: 'listening',
};

function localPreview(text: string): SituationInterpretation {
  const normalizedText = text.toLocaleLowerCase();
  const match = controlledPreviewPatterns.find(({ terms }) =>
    terms.some((term) => normalizedText.includes(term)),
  );

  return {
    ...(match?.result ?? defaultPreview),
    context: text,
    mission: {
      category: 'follow_up_question',
      title: 'Stay with one thread',
      instruction: 'Ask one genuine follow-up question before changing the subject.',
    },
    source: 'local-preview',
  };
}

function isInterpretation(value: unknown): value is SituationInterpretationResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.scenarioTitle === 'string' &&
    typeof candidate.context === 'string' &&
    typeof candidate.counterpartName === 'string' &&
    typeof candidate.counterpartRole === 'string' &&
    typeof candidate.focus === 'string' &&
    typeof candidate.skill === 'string' &&
    Boolean(candidate.mission) &&
    typeof candidate.mission === 'object' &&
    (candidate.simulationToken === null || typeof candidate.simulationToken === 'string')
  );
}

async function remoteInterpretation(
  text: string,
  signal?: AbortSignal,
): Promise<SituationInterpretation> {
  if (!env.apiBaseUrl) {
    throw new SituationInterpreterError('The interpretation service is not configured.');
  }

  try {
    const body: unknown = await forefeltApi.interpretSituation(text, { signal });
    if (!isInterpretation(body)) {
      throw new SituationInterpreterError('Forefelt received an incomplete interpretation.');
    }

    return {
      scenarioTitle: body.scenarioTitle,
      context: body.context,
      counterpartName: body.counterpartName,
      counterpartRole: body.counterpartRole,
      relationship: body.relationship,
      environment: body.environment,
      stakes: body.stakes,
      demeanor: body.simulationContext.demeanor,
      visualProfile: body.visualProfile,
      focus: body.focus,
      skill: body.skill,
      timing: body.timing,
      mission: body.mission,
      simulationToken: body.simulationToken,
      simulationTokenExpiresAt: body.simulationTokenExpiresAt,
      source: 'forefelt-api',
    };
  } catch (error) {
    if (error instanceof SituationInterpreterError) throw error;
    if (error instanceof ForefeltApiError) {
      if (error.code === 'cancelled') throw error;
      if (error.code === 'timeout' || error.code === 'auth_timeout') {
        throw new SituationInterpreterError('That took longer than expected. Tap Try again to retry.');
      }
      if (error.status === 429) {
        throw new SituationInterpreterError('Too many requests right now. Wait a moment and try again.');
      }
    }
    throw new SituationInterpreterError('We lost the connection. Your situation is still here.');
  }
}

export async function interpretSituation(
  text: string,
  options?: { signal?: AbortSignal },
) {
  const normalizedText = text.trim();
  if (!normalizedText) {
    throw new SituationInterpreterError('Tell Forefelt what is coming up first.');
  }

  if (!env.apiBaseUrl && __DEV__) {
    await new Promise((resolve) => setTimeout(resolve, 650));
    return localPreview(normalizedText);
  }

  return remoteInterpretation(normalizedText, options?.signal);
}
