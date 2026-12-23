import { supabase } from '@/features/auth/supabase';
import type {
  MyAskItem,
  MyAskStatusAction,
  MyAsksResponse,
  MyAsksSummary,
} from '@/features/perception/model';
import { purgeAskFromClientCache } from '@/features/social/social-service';
import { getCachedSignedUrl, setCachedSignedUrl } from '@/lib/persistent-cache';

const ASK_MEDIA_BUCKET = 'forefelt-ask-media';
const VOICE_NOTES_BUCKET = 'forefelt-voice-notes';
const SIGNED_URL_TTL_MS = 25 * 60 * 1_000;

function requireSupabase() {
  if (!supabase) {
    throw new Error('Managing asks requires an active Forefelt account.');
  }
  return supabase;
}

async function signedAskMediaUrl(objectPath: string): Promise<string | undefined> {
  const cacheKey = `${ASK_MEDIA_BUCKET}:${objectPath}`;
  const cached = await getCachedSignedUrl(cacheKey);
  if (cached) return cached;
  const { data, error } = await requireSupabase().storage
    .from(ASK_MEDIA_BUCKET)
    .createSignedUrl(objectPath, 3_600);
  if (error || !data?.signedUrl) return undefined;
  setCachedSignedUrl(cacheKey, data.signedUrl, SIGNED_URL_TTL_MS);
  return data.signedUrl;
}

export async function fetchMyAsksSummary(): Promise<MyAsksSummary | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('forefelt_my_asks_summary');
    if (error || !data) return null;
    const raw = data as Partial<MyAsksSummary>;
    return {
      attentionBalance: Number(raw.attentionBalance ?? 0),
      totalCount: Number(raw.totalCount ?? 0),
      liveCount: Number(raw.liveCount ?? 0),
      completeCount: Number(raw.completeCount ?? 0),
      pausedCount: Number(raw.pausedCount ?? 0),
    };
  } catch {
    return null;
  }
}

export async function fetchMyAsks(limit = 50): Promise<MyAsksResponse> {
  const { data, error } = await requireSupabase().rpc('forefelt_my_asks', {
    p_limit: limit,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t load your asks.');
  }

  const raw = data as Partial<MyAsksResponse>;
  const rawTests = Array.isArray(raw.tests) ? (raw.tests as MyAskItem[]) : [];

  const hydratedTests = await Promise.all(
    rawTests.map(async (item) => {
      const mediaItems = Array.isArray(item.media) ? item.media : [];
      const signedMedia = await Promise.all(
        mediaItems.map(async (media) => ({
          ...media,
          url: media.objectPath ? await signedAskMediaUrl(media.objectPath) : undefined,
        })),
      );
      return {
        ...item,
        media: signedMedia,
        hasVoiceNote: Boolean(item.hasVoiceNote),
        voiceNoteDurationMs:
          typeof item.voiceNoteDurationMs === 'number' ? item.voiceNoteDurationMs : null,
        notesCount: Number(item.notesCount ?? 0),
        voiceNotesCount: Number(item.voiceNotesCount ?? 0),
      };
    }),
  );

  return {
    attentionBalance: Number(raw.attentionBalance ?? 0),
    totalCount: Number(raw.totalCount ?? hydratedTests.length),
    liveCount: Number(raw.liveCount ?? 0),
    completeCount: Number(raw.completeCount ?? 0),
    pausedCount: Number(raw.pausedCount ?? 0),
    tests: hydratedTests,
  };
}

export async function setMyAskStatus(
  testId: string,
  action: MyAskStatusAction,
): Promise<{ id: string; status: string; completedAt: string | null }> {
  const { data, error } = await requireSupabase().rpc('forefelt_set_my_ask_status', {
    p_test_id: testId,
    p_action: action,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t update that ask.');
  }
  return data as { id: string; status: string; completedAt: string | null };
}

export async function deleteMyAsk(testId: string): Promise<{
  deleted: boolean;
  refunded: number;
  attentionBalance: number;
}> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('forefelt_delete_my_ask', {
    p_test_id: testId,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t delete that ask.');
  }

  const result = data as {
    deleted: boolean;
    refunded: number;
    attentionBalance: number;
    mediaPaths?: string[];
    voicePaths?: string[];
  };

  // Best-effort cleanup of creator-owned media and ask voice note files.
  const mediaPaths = Array.isArray(result.mediaPaths) ? result.mediaPaths.filter(Boolean) : [];
  const voicePaths = Array.isArray(result.voicePaths) ? result.voicePaths.filter(Boolean) : [];

  if (mediaPaths.length > 0) {
    void client.storage.from(ASK_MEDIA_BUCKET).remove(mediaPaths).catch(() => undefined);
  }
  if (voicePaths.length > 0) {
    void client.storage.from(VOICE_NOTES_BUCKET).remove(voicePaths).catch(() => undefined);
  }

  // Immediately wipe this ask from all client caches (feed, detail, signed URLs,
  // local voice-note disk cache, and image cache).
  await purgeAskFromClientCache(testId, { mediaPaths, voicePaths });

  return {
    deleted: Boolean(result.deleted),
    refunded: Number(result.refunded ?? 0),
    attentionBalance: Number(result.attentionBalance ?? 0),
  };
}

export function askStatusLabel(status: string): string {
  if (status === 'collecting') return 'Live';
  if (status === 'complete') return 'Complete';
  if (status === 'cancelled') return 'Paused';
  if (status === 'expired') return 'Expired';
  return 'Closed';
}

export function askLeadingDisplay(ask: Pick<MyAskItem, 'testType' | 'leadingOption'>): string | null {
  const lead = ask.leadingOption;
  if (!lead) return null;
  const label =
    ask.testType === 'ab_choice'
      ? lead.id.toLowerCase() === 'a'
        ? 'THIS'
        : lead.id.toLowerCase() === 'b'
          ? 'THAT'
          : lead.label
      : lead.label;
  return `${lead.percentage}% · ${label}`;
}

export function formatAskRelativeTime(iso: string): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '';
  const diffMs = Math.max(0, Date.now() - timestamp);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
