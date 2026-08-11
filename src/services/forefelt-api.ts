import { supabase } from '@/features/auth/supabase';
import {
  establishBackendGuestSession,
  getValidBackendGuestSession,
} from '@/features/auth/backend-guest-session';
import type { SkillDimension, SituationInterpretation } from '@/features/situation/model';
import type { RehearsalHighlight, RehearsalTurn } from '@/features/rehearsal/model';
import { env } from '@/config/env';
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
  developmentCreatorIntroRequested?: boolean;
};

export type LiveTokenResponse = {
  token: string;
  model: string;
  websocketUrl: string;
  newSessionExpiresAt: string;
  expiresAt: string;
  setup: { responseModalities: ['AUDIO'] };
  developmentCreatorIntroEnabled?: boolean;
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

async function protectedAuthorization(): Promise<ProtectedAuthorization> {
  const sessionResult = await supabase?.auth.getSession();
  const accessToken = sessionResult?.data.session?.access_token;
  if (accessToken) return { actor: 'authenticated', value: `Bearer ${accessToken}` };

  const guestSession = await getValidBackendGuestSession();
  return {
    actor: 'guest',
    guestId: guestSession.guestId,
    value: `Guest ${guestSession.sessionToken}`,
  };
}

async function protectedRequest<T>(
  path: `/v1/${string}`,
  body: unknown,
  baseUrl?: string,
): Promise<T> {
  const authorization = await protectedAuthorization();
  const request = (value: string) =>
    forefeltRequest<T>(path, {
      method: 'POST',
      authorization: value,
      body,
      baseUrl,
    });

  try {
    return await request(authorization.value);
  } catch (error) {
    if (!(error instanceof ForefeltApiError) || error.status !== 401) throw error;

    if (authorization.actor === 'guest') {
      const refreshed = await establishBackendGuestSession(authorization.guestId);
      return request(`Guest ${refreshed.sessionToken}`);
    }

    const refreshed = await supabase?.auth.refreshSession();
    const accessToken = refreshed?.data.session?.access_token;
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

  async interpretSituation(text: string) {
    return protectedRequest<SituationInterpretationResponse>('/v1/situations/interpret', { text });
  },

  async issueLiveToken(input: LiveTokenRequest) {
    const developmentLiveApiBaseUrl =
      __DEV__ ? env.developmentLiveApiBaseUrl : undefined;

    try {
      return await protectedRequest<LiveTokenResponse>(
        '/v1/gemini/live-token',
        input,
        developmentLiveApiBaseUrl,
      );
    } catch (error) {
      /*
       * A development client can temporarily be ahead of the deployed
       * Worker. Older strict schemas reject the optional easter-egg flag.
       * Retry once with the stable production payload so rehearsal startup
       * never depends on that nonessential development behavior.
       */
      if (
        input.developmentCreatorIntroRequested !== true ||
        !(error instanceof ForefeltApiError) ||
        error.status !== 400 ||
        error.code !== 'invalid_request'
      ) {
        throw error;
      }

      const {
        developmentCreatorIntroRequested: _developmentOnly,
        ...compatibleInput
      } = input;

      if (__DEV__) {
        console.warn(
          '[GeminiLive] development intro unavailable on current backend; starting rehearsal normally',
        );
      }

      return protectedRequest<LiveTokenResponse>(
        '/v1/gemini/live-token',
        compatibleInput,
        developmentLiveApiBaseUrl,
      );
    }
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
    }>('/v1/rehearsals/evaluate', input);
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
    }>('/v1/debriefs/interpret', input);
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
};
