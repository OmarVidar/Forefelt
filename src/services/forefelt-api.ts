import { supabase } from '@/features/auth/supabase';
import {
  establishBackendGuestSession,
  getValidBackendGuestSession,
} from '@/features/auth/backend-guest-session';
import type { SkillDimension, SituationInterpretation } from '@/features/situation/model';
import type { RehearsalHighlight, RehearsalTurn } from '@/features/rehearsal/model';
import type {
  JudgeTest,
  PerceptionHistoryItem,
  PerceptionInterpretationResponse,
  PerceptionMedia,
  PerceptionResult,
  RegisteredPerceptionMedia,
} from '@/features/perception/model';
import { ForefeltApiError, forefeltRequest } from '@/services/forefelt-http';

export type SituationInterpretationResponse = Omit<SituationInterpretation, 'source'> & {
  relationship: string;
  environment: string;
  stakes: 'low' | 'moderate' | 'high';
  concern: string;
  interpersonalChallenge: string;
  targetSkill: SkillDimension;
  simulationContext: {
    actorRole: string;
    demeanor: 'warm' | 'neutral' | 'reserved' | 'direct' | 'hurried';
    objective: string;
  };
  visualProfile: {
    identityId: string;
    seed: number;
    genderPresentation: 'masculine' | 'feminine';
    variant?: 'date' | 'professional' | 'social' | 'active' | 'casual';
  };
  mission: {
    category: string;
    title: string;
    instruction: string;
  };
  simulationToken: string | null;
  simulationTokenExpiresAt: string | null;
};

export type LiveTokenRequest = {
  simulationToken: string;
  locale?: string;
  difficulty?: 'gentle' | 'standard' | 'challenging';
};

export type LiveTokenResponse = {
  token: string;
  model: string;
  websocketUrl: string;
  newSessionExpiresAt: string;
  expiresAt: string;
  setup: { responseModalities: ['AUDIO'] };
};

export type BeyondPresenceSessionResponse = {
  livekitUrl: string;
  participantToken: string;
  avatarParticipantIdentity: string;
  activationToken: string;
  teardownToken: string;
  visualIdentityId: string;
  visualVariantId: string;
  avatarCategory:
    | 'medical'
    | 'interview'
    | 'date'
    | 'professional'
    | 'social'
    | 'default';
};

type ProtectedAuthorization =
  | { actor: 'authenticated'; value: string }
  | { actor: 'guest'; guestId: string; value: string };

const AUTH_LOOKUP_TIMEOUT_MS = 6_000;
const AI_REQUEST_TIMEOUT_MS = 30_000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, code: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ForefeltApiError('Forefelt took too long to verify your session.', code));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function protectedAuthorization(signal?: AbortSignal): Promise<ProtectedAuthorization> {
  if (signal?.aborted) {
    throw new ForefeltApiError('The request was cancelled.', 'cancelled');
  }

  if (supabase) {
    try {
      const sessionResult = await withTimeout(
        supabase.auth.getSession(),
        AUTH_LOOKUP_TIMEOUT_MS,
        'auth_timeout',
      );
      const accessToken = sessionResult.data.session?.access_token;
      if (accessToken) return { actor: 'authenticated', value: `Bearer ${accessToken}` };
    } catch (error) {
      if (error instanceof ForefeltApiError && error.code === 'auth_timeout') {
        throw error;
      }
    }
  }

  const guestSession = await withTimeout(
    getValidBackendGuestSession(),
    AUTH_LOOKUP_TIMEOUT_MS,
    'auth_timeout',
  );
  return {
    actor: 'guest',
    guestId: guestSession.guestId,
    value: `Guest ${guestSession.sessionToken}`,
  };
}

async function protectedRequest<T>(
  path: `/v1/${string}`,
  body: unknown,
  timeoutMs?: number,
  signal?: AbortSignal,
): Promise<T> {
  const authorization = await protectedAuthorization(signal);
  const request = (value: string) =>
    forefeltRequest<T>(path, {
      method: 'POST',
      authorization: value,
      body,
      timeoutMs,
      signal,
    });

  try {
    return await request(authorization.value);
  } catch (error) {
    if (!(error instanceof ForefeltApiError) || error.status !== 401 || signal?.aborted) throw error;

    if (authorization.actor === 'guest') {
      const refreshed = await withTimeout(
        establishBackendGuestSession(authorization.guestId),
        AUTH_LOOKUP_TIMEOUT_MS,
        'auth_timeout',
      );
      return request(`Guest ${refreshed.sessionToken}`);
    }

    if (!supabase) throw error;
    const refreshed = await withTimeout(
      supabase.auth.refreshSession(),
      AUTH_LOOKUP_TIMEOUT_MS,
      'auth_timeout',
    );
    const accessToken = refreshed.data.session?.access_token;
    if (!accessToken) throw error;
    return request(`Bearer ${accessToken}`);
  }
}

export const forefeltApi = {
  health() {
    return forefeltRequest<{ ok: true; service: 'forefelt-api'; version: 'v1' }>('/v1/health', {
      timeoutMs: 4_000,
    });
  },

  appUpdateConfig(platform: 'android' | 'ios') {
    return forefeltRequest<{ config: Record<string, unknown> | null }>(
      `/v1/app/update-config?platform=${platform}`,
      { timeoutMs: 8_000 },
    );
  },

  emailAccountStatus(email: string) {
    return forefeltRequest<{ exists: boolean }>('/v1/auth/email-account-status', {
      method: 'POST',
      body: { email: email.trim().toLowerCase() },
    });
  },

  signUpWithoutEmail(input: {
    firstName: string;
    username: string;
    age: number;
    gender: 'male' | 'female' | 'prefer_not_to_say';
  }) {
    return forefeltRequest<{
      accessToken: string;
      refreshToken: string;
      profile: {
        userId: string;
        displayName: string;
        username: string | null;
        avatarPath: string | null;
        avatarVersion: number;
        avatarUrl: string | null;
        updatedAt: string;
      };
    }>('/v1/auth/signup-without-email', {
      method: 'POST',
      body: input,
      timeoutMs: 15_000,
    });
  },

  async interpretSituation(text: string, options?: { signal?: AbortSignal }) {
    return protectedRequest<SituationInterpretationResponse>(
      '/v1/situations/interpret',
      { text },
      AI_REQUEST_TIMEOUT_MS,
      options?.signal,
    );
  },

  async interpretPerception(input: {
    idempotencyKey: string;
    contentA: string;
    contentB?: string | null;
    contextOverride?: string | null;
    media?: RegisteredPerceptionMedia[];
  }) {
    return protectedRequest<PerceptionInterpretationResponse>('/v1/perception/interpret', {
      idempotencyKey: input.idempotencyKey,
      contentA: input.contentA,
      contentB: input.contentB ?? null,
      contextOverride: input.contextOverride ?? null,
      media: (input.media ?? []).map((item) => ({
        id: item.id,
        kind: item.kind,
        option: item.option,
      })),
    }, AI_REQUEST_TIMEOUT_MS);
  },

  async registerPerceptionMedia(input: {
    objectPath: string;
    width: number;
    height: number;
  }) {
    return protectedRequest<{ media: PerceptionMedia & { status: string } }>(
      '/v1/perception/media/register',
      input,
    );
  },

  async launchPerceptionTest(input: {
    idempotencyKey: string;
    interpretationToken: string;
    parentTestId?: string | null;
  }) {
    return protectedRequest<{ testId: string; status: string; created: boolean }>(
      '/v1/perception/tests/launch',
      {
        idempotencyKey: input.idempotencyKey,
        interpretationToken: input.interpretationToken,
        parentTestId: input.parentTestId ?? null,
      },
    );
  },

  async nextPerceptionTest() {
    return protectedRequest<{ test: JudgeTest | null; attentionBalance: number }>(
      '/v1/perception/tests/next',
      {},
    );
  },

  async submitPerceptionResponse(input: {
    testId: string;
    optionId: string;
    exposureDurationMs?: number | null;
  }) {
    return protectedRequest<{
      responseId: string;
      accepted: boolean;
      duplicate: boolean;
      attentionBalance: number;
    }>('/v1/perception/responses', {
      testId: input.testId,
      optionId: input.optionId,
      exposureDurationMs: input.exposureDurationMs ?? null,
    });
  },

  async perceptionResults(testId: string) {
    return protectedRequest<PerceptionResult>('/v1/perception/tests/results', { testId });
  },

  async perceptionHistory(limit = 20) {
    return protectedRequest<{ tests: PerceptionHistoryItem[]; attentionBalance: number }>(
      '/v1/perception/tests/history',
      { limit },
    );
  },

  async reportPerceptionTest(testId: string, reason: 'private_information' | 'harassment' | 'sexual_content' | 'minor_safety' | 'hate' | 'threat' | 'other') {
    return protectedRequest<{ reported: true }>('/v1/perception/tests/report', { testId, reason });
  },

  async skipPerceptionTest(testId: string) {
    return protectedRequest<{ skipped: true }>('/v1/perception/tests/skip', { testId });
  },

  async recordPerceptionOutcome(
    testId: string,
    outcome: 'better_than_expected' | 'about_as_expected' | 'worse_than_expected',
  ) {
    return protectedRequest<{ saved: true; outcome: string }>('/v1/perception/tests/outcome', {
      testId,
      outcome,
    });
  },

  async issueLiveToken(input: LiveTokenRequest) {
    return protectedRequest<LiveTokenResponse>('/v1/gemini/live-token', input);
  },

  async issueDebriefLiveToken(input: {
    locale?: string;
    scenarioTitle: string;
    situationText?: string;
    targetSkill: SkillDimension;
    missionTitle: string;
    missionInstruction: string;
    rehearsalSummary?: string;
    strengths?: string[];
    nextPractice?: string[];
  }) {
    return protectedRequest<LiveTokenResponse>('/v1/gemini/debrief-live-token', input);
  },

  async issueVisualHumanSession(simulationToken: string) {
    return protectedRequest<BeyondPresenceSessionResponse>('/v1/visual-human/session', {
      simulationToken,
    });
  },

  async endVisualHumanSession(teardownToken: string) {
    return protectedRequest<{ ended: true }>('/v1/visual-human/session/end', {
      teardownToken,
    });
  },

  async startVisualHumanSession(activationToken: string) {
    return protectedRequest<{ started: true }>('/v1/visual-human/session/start', {
      activationToken,
    });
  },

  async evaluateRehearsal(input: {
    targetSkill: SkillDimension;
    context: string;
    turns: { speaker: 'user' | 'actor'; text: string }[];
  }) {
    return protectedRequest<{
      summary: string;
      highlights: RehearsalHighlight[];
      strengths: string[];
      nextPractice: string[];
      confidenceNote: string;
      limitation: string;
    }>('/v1/rehearsals/evaluate', input, AI_REQUEST_TIMEOUT_MS);
  },

  async interpretDebrief(input: {
    missionCategory: string;
    targetSkill: SkillDimension;
    attempted: boolean;
    completed: boolean;
    difficulty: number;
    avoidance: 'none' | 'mild' | 'significant' | 'not_applicable';
    subjectiveConfidence: number;
    notes?: string;
    conversation?: RehearsalTurn[];
    scenarioTitle?: string;
    missionInstruction?: string;
    rehearsalSummary?: string;
  }) {
    return protectedRequest<{
      missionAttempted: boolean;
      missionCompleted: boolean;
      difficulty: number;
      avoidance: string;
      subjectiveConfidence: number;
      relevantSkillEvidence: string[];
      newTrainingNeed: SkillDimension | null;
      interpretationNote: string;
      whatWorked: string[];
      whatDidnt: string[];
      unexpected: string[];
      nextMove: string | null;
      summary: string;
      recommendedPracticeType: string | null;
      recommendationReason: string | null;
      limitation: string;
    }>('/v1/debriefs/interpret', input, AI_REQUEST_TIMEOUT_MS);
  },

  migrateGuest(input: {
    accessToken: string;
    migrationReceipt: string;
    experience: { version: 1; situationText: string; updatedAt: string };
  }) {
    return forefeltRequest<{
      status: 'migrated' | 'already_migrated';
      migrationId: string;
      experienceMigrated: boolean;
    }>('/v1/account/migrate-guest', {
      method: 'POST',
      authorization: `Bearer ${input.accessToken}`,
      body: {
        migrationReceipt: input.migrationReceipt,
        experience: input.experience,
      },
    });
  },

  deleteAccount() {
    return protectedRequest<{ deleted: true }>('/v1/account/delete', {});
  },
};
