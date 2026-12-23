import * as Crypto from 'expo-crypto';

import {
  applyStableMediaOptions,
  cleanupRegisteredPerceptionMedia,
  uploadAndRegisterPerceptionMedia,
} from '@/features/perception/media';
import type {
  LocalPerceptionMedia,
  LocalPerceptionVoiceNote,
  RegisteredPerceptionMedia,
} from '@/features/perception/model';
import {
  attachAskVoiceNote,
  deleteLocalVoiceNote,
} from '@/features/perception/voice-note-service';
import type { AskTopicSlug } from '@/features/social/model';
import { setAskMeta } from '@/features/social/social-service';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

export type PublishAskInput = {
  contentA: string;
  contentB?: string | null;
  contextOverride?: string | null;
  parentTestId?: string | null;
  media?: LocalPerceptionMedia[];
  voiceNote?: LocalPerceptionVoiceNote | null;
  topic?: AskTopicSlug | null;
  isAnonymous?: boolean;
  userId?: string | null;
};

export async function publishPerceptionAsk(input: PublishAskInput): Promise<{
  testId: string;
  testType: string;
}> {
  const idempotencyKey = Crypto.randomUUID();
  const stableMedia = applyStableMediaOptions(input.media ?? []);
  let registeredMedia: RegisteredPerceptionMedia[] = [];

  try {
    registeredMedia =
      stableMedia.length > 0
        ? await uploadAndRegisterPerceptionMedia({
            media: stableMedia,
            draftId: idempotencyKey,
          })
        : [];

    let prepared = await forefeltApi.interpretPerception({
      idempotencyKey,
      contentA: input.contentA,
      contentB: input.contentB ?? null,
      contextOverride: input.contextOverride ?? null,
      media: registeredMedia,
    });

    let result;
    try {
      result = await forefeltApi.launchPerceptionTest({
        idempotencyKey,
        interpretationToken: prepared.interpretationToken,
        parentTestId: input.parentTestId ?? null,
      });
    } catch (launchError) {
      if (launchError instanceof ForefeltApiError && launchError.code === 'invalid_interpretation') {
        const fresh = await forefeltApi.interpretPerception({
          idempotencyKey,
          contentA: input.contentA,
          contentB: input.contentB ?? null,
          contextOverride: input.contextOverride ?? null,
          media: registeredMedia,
        });
        prepared = fresh;
        result = await forefeltApi.launchPerceptionTest({
          idempotencyKey,
          interpretationToken: fresh.interpretationToken,
          parentTestId: input.parentTestId ?? null,
        });
      } else {
        throw launchError;
      }
    }

    await setAskMeta({
      testId: result.testId,
      topic: input.topic ?? null,
      isAnonymous: Boolean(input.isAnonymous),
    }).catch(() => undefined);

    if (input.voiceNote && input.userId) {
      let attached = false;
      for (let attempt = 0; attempt < 2 && !attached; attempt += 1) {
        try {
          await attachAskVoiceNote({
            userId: input.userId,
            testId: result.testId,
            note: input.voiceNote,
          });
          attached = true;
        } catch {
          // Retry once so the launched ask isn't stranded without its voice note.
        }
      }
      if (attached) {
        deleteLocalVoiceNote(input.voiceNote.uri);
      }
    }

    analytics.track('test_launched', { test_type: prepared.interpretation.testType });
    return {
      testId: result.testId,
      testType: prepared.interpretation.testType,
    };
  } catch (error) {
    if (registeredMedia.length > 0) {
      void cleanupRegisteredPerceptionMedia(registeredMedia);
    }
    throw error;
  }
}
