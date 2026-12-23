import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';

import { supabase } from '@/features/auth/supabase';
import { profileAvatarUrl } from '@/features/auth/user-profile';
import type {
  JudgeTest,
  LocalPerceptionVoiceNote,
  PerceptionResultOption,
} from '@/features/perception/model';
import type {
  AskTopicSlug,
  PublicProfileView,
  SocialAskDetail,
  SocialAuthor,
  SocialComment,
  SocialFeedItem,
  SocialTakerAvatar,
  TopicSummary,
} from '@/features/social/model';
import { evictCachedVoiceNote } from '@/features/perception/voice-note-cache';
import { prefetchCachedImages, purgeCachedImages } from '@/lib/media-cache';
import {
  getCachedJson,
  getCachedSignedUrl,
  getMemoryCachedJson,
  mutateCachedJsonByPrefix,
  removeCachedJson,
  removeCachedSignedUrl,
  setCachedJson,
  setCachedSignedUrl,
} from '@/lib/persistent-cache';

const ASK_MEDIA_BUCKET = 'forefelt-ask-media';
const VOICE_NOTES_BUCKET = 'forefelt-voice-notes';
const MAX_VOICE_NOTE_BYTES = 10_485_760;
const FEED_CACHE_TTL_MS = 15 * 60 * 1_000;
const TOPICS_CACHE_TTL_MS = 20 * 60 * 1_000;
const SIGNED_URL_TTL_MS = 25 * 60 * 1_000;

let pendingJudgeItem: SocialFeedItem | null = null;
const askPurgeListeners = new Set<(testId: string) => void>();

export function subscribeAskPurged(listener: (testId: string) => void): () => void {
  askPurgeListeners.add(listener);
  return () => {
    askPurgeListeners.delete(listener);
  };
}

export function evictVoiceNoteAsset(input: {
  objectPath?: string | null;
  url?: string | null;
}): void {
  if (input.objectPath) {
    removeCachedSignedUrl(`${VOICE_NOTES_BUCKET}:${input.objectPath}`);
    evictCachedVoiceNote(input.objectPath);
  }
  if (input.url) {
    evictCachedVoiceNote(input.url);
  }
}

export function evictAskMediaAssets(input: {
  mediaPaths?: (string | null | undefined)[];
  voicePaths?: (string | null | undefined)[];
  voiceUrls?: (string | null | undefined)[];
  clearImages?: boolean;
}): void {
  let evictedImage = false;
  for (const path of input.mediaPaths ?? []) {
    if (!path) continue;
    removeCachedSignedUrl(`${ASK_MEDIA_BUCKET}:${path}`);
    evictedImage = true;
  }
  for (const path of input.voicePaths ?? []) {
    if (!path) continue;
    removeCachedSignedUrl(`${VOICE_NOTES_BUCKET}:${path}`);
    evictCachedVoiceNote(path);
  }
  for (const url of input.voiceUrls ?? []) {
    if (!url) continue;
    evictCachedVoiceNote(url);
  }
  if (evictedImage || input.clearImages) {
    void purgeCachedImages();
  }
}

/**
 * Immediately strips a deleted or unavailable ask from every client cache
 * (L1 RAM, L2 AsyncStorage feeds/details, signed URLs, local voice-note disk
 * files, and expo-image caches) and notifies active screens to remove it at once.
 */
export async function purgeAskFromClientCache(
  testId: string,
  options?: {
    mediaPaths?: (string | null | undefined)[];
    voicePaths?: (string | null | undefined)[];
    voiceUrls?: (string | null | undefined)[];
  },
): Promise<void> {
  clearPendingJudgeFeedItem(testId);
  removeCachedJson(`my_ask:${testId}`);
  removeCachedJson('social_topics');

  const collectedMediaPaths = new Set<string>(
    (options?.mediaPaths ?? []).filter((p): p is string => Boolean(p)),
  );
  const collectedVoicePaths = new Set<string>(
    (options?.voicePaths ?? []).filter((p): p is string => Boolean(p)),
  );
  const collectedVoiceUrls = new Set<string>(
    (options?.voiceUrls ?? []).filter((u): u is string => Boolean(u)),
  );
  let hadMedia = collectedMediaPaths.size > 0;

  await mutateCachedJsonByPrefix<SocialFeedItem[]>('social_feed:', (items) => {
    if (!Array.isArray(items)) return items;
    let changed = false;
    const filtered: SocialFeedItem[] = [];
    for (const item of items) {
      if (item.id === testId) {
        changed = true;
        for (const m of item.media ?? []) {
          if (m.objectPath) collectedMediaPaths.add(m.objectPath);
          if (m.url) hadMedia = true;
        }
        if (item.voiceNote?.objectPath) collectedVoicePaths.add(item.voiceNote.objectPath);
        if (item.voiceNote?.url) collectedVoiceUrls.add(item.voiceNote.url);
      } else {
        filtered.push(item);
      }
    }
    return changed ? filtered : items;
  });

  evictAskMediaAssets({
    mediaPaths: [...collectedMediaPaths],
    voicePaths: [...collectedVoicePaths],
    voiceUrls: [...collectedVoiceUrls],
    clearImages: hadMedia,
  });

  askPurgeListeners.forEach((listener) => {
    try {
      listener(testId);
    } catch {
      // Ignore individual screen listener errors.
    }
  });
}

function feedCacheKey(mode: 'for_you' | 'following', topic: AskTopicSlug | null): string {
  return `social_feed:${mode}:${topic ?? 'all'}`;
}

export function getMemoryCachedSocialFeed(
  mode: 'for_you' | 'following',
  topic: AskTopicSlug | null,
): SocialFeedItem[] | null {
  return getMemoryCachedJson<SocialFeedItem[]>(feedCacheKey(mode, topic), FEED_CACHE_TTL_MS);
}

export function getCachedSocialFeed(
  mode: 'for_you' | 'following',
  topic: AskTopicSlug | null,
): Promise<SocialFeedItem[] | null> {
  return getCachedJson<SocialFeedItem[]>(feedCacheKey(mode, topic), FEED_CACHE_TTL_MS);
}

export function setCachedSocialFeed(
  mode: 'for_you' | 'following',
  topic: AskTopicSlug | null,
  items: SocialFeedItem[],
): void {
  setCachedJson(feedCacheKey(mode, topic), items.slice(0, 24));
}

export function getMemoryCachedTopicSummaries(): TopicSummary[] | null {
  return getMemoryCachedJson<TopicSummary[]>('social_topics', TOPICS_CACHE_TTL_MS);
}

export function getCachedTopicSummaries(): Promise<TopicSummary[] | null> {
  return getCachedJson<TopicSummary[]>('social_topics', TOPICS_CACHE_TTL_MS);
}

export function setCachedTopicSummaries(topics: TopicSummary[]): void {
  setCachedJson('social_topics', topics);
}

export function setPendingJudgeFeedItem(item: SocialFeedItem | null) {
  pendingJudgeItem = item;
}

export function peekPendingJudgeFeedItem(testId: string): SocialFeedItem | null {
  if (!pendingJudgeItem || pendingJudgeItem.id !== testId) return null;
  return pendingJudgeItem;
}

export function clearPendingJudgeFeedItem(testId?: string) {
  if (!testId || pendingJudgeItem?.id === testId) {
    pendingJudgeItem = null;
  }
}

function requireSupabase() {
  if (!supabase) {
    throw new Error('Forefelt account connection is required.');
  }
  return supabase;
}

function hydrateAuthor(author: SocialAuthor): SocialAuthor {
  if (!author) return author;
  if (author.isAnonymous) {
    return { ...author, avatarPath: null, avatarVersion: 0, avatarUrl: null };
  }
  const resolved =
    profileAvatarUrl(author.avatarPath ?? null, author.avatarVersion ?? 0)
    ?? author.avatarUrl
    ?? null;
  return {
    ...author,
    avatarUrl: resolved,
  };
}

function hydrateTaker(taker: SocialTakerAvatar): SocialTakerAvatar {
  const resolved =
    profileAvatarUrl(taker.avatarPath ?? null, taker.avatarVersion ?? 0)
    ?? taker.avatarUrl
    ?? null;
  return {
    ...taker,
    displayName: taker.displayName || 'Member',
    avatarUrl: resolved,
  };
}

function hydrateTakers(list: unknown): SocialTakerAvatar[] {
  if (!Array.isArray(list)) return [];
  return (list as SocialTakerAvatar[])
    .filter((entry) => Boolean(entry && entry.userId))
    .slice(0, 3)
    .map(hydrateTaker);
}

async function signStorageObject(
  bucket: string,
  objectPath: string | null | undefined,
): Promise<string | undefined> {
  if (!objectPath) return undefined;
  const cacheKey = `${bucket}:${objectPath}`;
  const cached = await getCachedSignedUrl(cacheKey);
  if (cached) return cached;
  const { data, error } = await requireSupabase().storage
    .from(bucket)
    .createSignedUrl(objectPath, 3_600);
  if (error || !data?.signedUrl) return undefined;
  setCachedSignedUrl(cacheKey, data.signedUrl, SIGNED_URL_TTL_MS);
  return data.signedUrl;
}

export function formatCompactCount(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(safe);
}

export function formatShortRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1_000));
  if (diffSec < 45) return 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const date = new Date(ts);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatCompactRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1_000));
  if (diffSec < 45) return 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const date = new Date(ts);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export async function setAskMeta({
  testId,
  topic,
  isAnonymous,
}: {
  testId: string;
  topic: AskTopicSlug | null;
  isAnonymous: boolean;
}): Promise<void> {
  if (!supabase) return;
  await supabase.rpc('forefelt_set_ask_meta', {
    p_test_id: testId,
    p_topic: topic,
    p_is_anonymous: isAnonymous,
  });
}

export async function fetchTopicSummaries(): Promise<TopicSummary[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('forefelt_topic_summaries');
  if (error || !Array.isArray(data)) return [];
  const rows = data as TopicSummary[];
  const hydratedTopics = await Promise.all(
    rows.map(async (row) => ({
      ...row,
      asksCount: Number(row.asksCount ?? 0),
      takesCount: Number(row.takesCount ?? 0),
      coverUrl: await signStorageObject(ASK_MEDIA_BUCKET, row.coverPath),
    })),
  );
  setCachedTopicSummaries(hydratedTopics);
  prefetchCachedImages(
    hydratedTopics.map((t) => ({ objectPath: t.coverPath, uri: t.coverUrl, prefix: 'topic-cover' })),
  );
  return hydratedTopics;
}

export async function fetchSocialFeed({
  mode = 'for_you',
  topic = null,
  limit = 20,
  cursorCreatedAt = null,
  cursorId = null,
}: {
  mode?: 'for_you' | 'following';
  topic?: AskTopicSlug | null;
  limit?: number;
  cursorCreatedAt?: string | null;
  cursorId?: string | null;
}): Promise<SocialFeedItem[]> {
  const { data, error } = await requireSupabase().rpc('forefelt_social_feed', {
    p_mode: mode,
    p_topic: topic,
    p_limit: limit,
    p_cursor_created_at: cursorCreatedAt,
    p_cursor_id: cursorId,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t load the feed.');
  }
  const rawItems = Array.isArray((data as { items?: unknown }).items)
    ? ((data as { items: SocialFeedItem[] }).items)
    : [];

  const hydratedItems = await Promise.all(
    rawItems.map(async (item) => {
      const signedMedia = await Promise.all(
        (item.media ?? []).map(async (m) => ({
          ...m,
          url: await signStorageObject(ASK_MEDIA_BUCKET, m.objectPath),
        })),
      );
      const voiceNote = item.voiceNote?.objectPath
        ? {
            ...item.voiceNote,
            waveform: Array.isArray(item.voiceNote.waveform) ? item.voiceNote.waveform : [],
            url: await signStorageObject(VOICE_NOTES_BUCKET, item.voiceNote.objectPath),
          }
        : null;
      return {
        ...item,
        author: hydrateAuthor(item.author),
        media: signedMedia,
        voiceNote,
        takesCount: Number(item.takesCount ?? 0),
        recentTakers: hydrateTakers(item.recentTakers),
        commentsCount: Number(item.commentsCount ?? 0),
        likesCount: Number(item.likesCount ?? 0),
        results: Array.isArray(item.results) ? item.results : [],
      };
    }),
  );

  if (!cursorCreatedAt && !cursorId) {
    setCachedSocialFeed(mode, topic, hydratedItems);
  }
  prefetchCachedImages(
    hydratedItems
      .slice(0, 8)
      .flatMap((it) =>
        it.media.map((m) => ({ id: m.id, objectPath: m.objectPath, uri: m.url, prefix: 'ask-photo' })),
      ),
  );
  return hydratedItems;
}

export async function fetchAskSocialDetail(testId: string): Promise<SocialAskDetail | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('forefelt_ask_social_detail', {
      p_test_id: testId,
    });
    if (error || !data) return null;
    const raw = data as SocialAskDetail;
    const signedMedia = Array.isArray(raw.media)
      ? await Promise.all(
          raw.media.map(async (m) => ({
            ...m,
            url: await signStorageObject(ASK_MEDIA_BUCKET, m.objectPath),
          })),
        )
      : undefined;
    return {
      ...raw,
      author: hydrateAuthor(raw.author),
      media: signedMedia,
      takesCount: Number(raw.takesCount ?? 0),
      recentTakers: hydrateTakers(raw.recentTakers),
      commentsCount: Number(raw.commentsCount ?? 0),
      likesCount: Number(raw.likesCount ?? 0),
      results: Array.isArray(raw.results) ? raw.results : [],
    };
  } catch {
    return null;
  }
}

export function judgeTestFromSocialDetail(detail: SocialAskDetail): JudgeTest | null {
  if (!detail.testType || typeof detail.contentA !== 'string' || !Array.isArray(detail.responseOptions)) {
    return null;
  }
  return {
    id: detail.id,
    testType: detail.testType,
    contentType: detail.contentType === 'image' ? 'image' : 'text',
    contentA: detail.contentA,
    contentB: detail.contentB ?? null,
    displayContext: detail.displayContext ?? '',
    question: detail.question ?? detail.contentA,
    responseOptions: detail.responseOptions,
    versionNumber: Number(detail.versionNumber ?? 1),
    media: (detail.media ?? [])
      .filter((m) => Boolean(m.url))
      .map((m) => ({
        id: m.id,
        kind: 'image' as const,
        option: m.option,
        mimeType: 'image/jpeg',
        byteSize: 0,
        width: m.width,
        height: m.height,
        url: m.url as string,
      })),
  };
}

export async function castSocialTake({
  testId,
  optionId,
  exposureDurationMs = null,
}: {
  testId: string;
  optionId: string;
  exposureDurationMs?: number | null;
}): Promise<{
  accepted: boolean;
  duplicate: boolean;
  myOptionId: string | null;
  takesCount: number;
  attentionBalance: number;
  results: PerceptionResultOption[];
}> {
  const { data, error } = await requireSupabase().rpc('forefelt_cast_social_take', {
    p_test_id: testId,
    p_option_id: optionId,
    p_exposure_duration_ms: exposureDurationMs,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t save your take.');
  }
  const raw = data as {
    accepted?: boolean;
    duplicate?: boolean;
    myOptionId?: string | null;
    takesCount?: number;
    attentionBalance?: number;
    results?: PerceptionResultOption[];
  };
  return {
    accepted: Boolean(raw.accepted),
    duplicate: Boolean(raw.duplicate),
    myOptionId: raw.myOptionId ?? null,
    takesCount: Number(raw.takesCount ?? 0),
    attentionBalance: Number(raw.attentionBalance ?? 0),
    results: Array.isArray(raw.results) ? raw.results : [],
  };
}

export async function toggleAskLike(
  testId: string,
): Promise<{ liked: boolean; likesCount: number }> {
  const { data, error } = await requireSupabase().rpc('forefelt_toggle_ask_like', {
    p_test_id: testId,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t update like.');
  }
  const raw = data as { liked?: boolean; likesCount?: number };
  return {
    liked: Boolean(raw.liked),
    likesCount: Number(raw.likesCount ?? 0),
  };
}

export async function fetchAskComments(
  testId: string,
  limit = 40,
): Promise<SocialComment[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('forefelt_list_ask_comments', {
    p_test_id: testId,
    p_limit: limit,
  });
  if (error || !Array.isArray(data)) return [];
  const rows = data as SocialComment[];
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      author: hydrateAuthor(row.author),
      waveform: Array.isArray(row.waveform) ? row.waveform : [],
      likesCount: Number(row.likesCount ?? 0),
      url: await signStorageObject(VOICE_NOTES_BUCKET, row.objectPath),
    })),
  );
}

export async function addAskComment({
  userId,
  testId,
  body,
  parentCommentId = null,
  voiceNote = null,
}: {
  userId: string;
  testId: string;
  body?: string | null;
  parentCommentId?: string | null;
  voiceNote?: LocalPerceptionVoiceNote | null;
}): Promise<{ comment: SocialComment; commentsCount: number }> {
  const cleanBody = body?.trim() || null;
  if (!cleanBody && !voiceNote) {
    throw new Error('Write a comment or record a voice note.');
  }

  let uploaded: { objectPath: string; mimeType: string; byteSize: number } | null = null;
  if (voiceNote) {
    const file = new File(voiceNote.uri);
    if (!file.exists || file.size < 1 || file.size > MAX_VOICE_NOTE_BYTES) {
      throw new Error('Voice note could not be uploaded.');
    }
    const bytes = await file.arrayBuffer();
    const objectPath = `${userId}/comment/${Crypto.randomUUID()}.m4a`;
    const mimeType = voiceNote.mimeType || 'audio/mp4';
    const { error: uploadError } = await requireSupabase().storage
      .from(VOICE_NOTES_BUCKET)
      .upload(objectPath, bytes, {
        contentType: mimeType,
        upsert: false,
      });
    if (uploadError) {
      throw new Error('Voice note upload failed. Try again.');
    }
    uploaded = { objectPath, mimeType, byteSize: file.size };
  }

  try {
    const { data, error } = await requireSupabase().rpc('forefelt_add_ask_comment', {
      p_test_id: testId,
      p_body: cleanBody,
      p_parent_comment_id: parentCommentId,
      p_object_path: uploaded?.objectPath ?? null,
      p_mime_type: uploaded?.mimeType ?? null,
      p_byte_size: uploaded?.byteSize ?? null,
      p_duration_ms: voiceNote
        ? Math.max(250, Math.min(180_000, Math.round(voiceNote.durationMs)))
        : null,
      p_waveform: voiceNote ? voiceNote.waveform.slice(0, 40) : [],
    });
    if (error || !data) {
      throw new Error(error?.message || 'Comment couldn’t be posted.');
    }
    const raw = data as { comment: SocialComment; commentsCount: number };
    const signedUrl = await signStorageObject(VOICE_NOTES_BUCKET, raw.comment.objectPath);
    return {
      comment: {
        ...raw.comment,
        author: hydrateAuthor(raw.comment.author),
        waveform: Array.isArray(raw.comment.waveform) ? raw.comment.waveform : [],
        url: signedUrl,
      },
      commentsCount: Number(raw.commentsCount ?? 0),
    };
  } catch (caught) {
    if (uploaded) {
      await requireSupabase().storage
        .from(VOICE_NOTES_BUCKET)
        .remove([uploaded.objectPath])
        .catch(() => undefined);
    }
    throw caught;
  }
}

export async function toggleCommentLike(
  commentId: string,
): Promise<{ liked: boolean; likesCount: number }> {
  const { data, error } = await requireSupabase().rpc('forefelt_toggle_comment_like', {
    p_comment_id: commentId,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t update comment like.');
  }
  const raw = data as { liked?: boolean; likesCount?: number };
  return {
    liked: Boolean(raw.liked),
    likesCount: Number(raw.likesCount ?? 0),
  };
}

export async function toggleFollowUser(
  targetUserId: string,
): Promise<{ following: boolean; followersCount: number }> {
  const { data, error } = await requireSupabase().rpc('forefelt_toggle_follow', {
    p_target_user_id: targetUserId,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t update follow.');
  }
  const raw = data as { following?: boolean; followersCount?: number };
  return {
    following: Boolean(raw.following),
    followersCount: Number(raw.followersCount ?? 0),
  };
}

export async function fetchPublicProfileView(
  targetUserId: string | null = null,
): Promise<PublicProfileView> {
  const { data, error } = await requireSupabase().rpc('forefelt_public_profile_view', {
    p_target_user_id: targetUserId,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Couldn’t load profile.');
  }
  const raw = data as PublicProfileView;

  const asks = await Promise.all(
    (raw.asks ?? []).map(async (ask) => ({
      ...ask,
      media: await Promise.all(
        (ask.media ?? []).map(async (m) => ({
          ...m,
          url: await signStorageObject(ASK_MEDIA_BUCKET, m.objectPath),
        })),
      ),
    })),
  );

  const takes = await Promise.all(
    (raw.takes ?? []).map(async (tk) => ({
      ...tk,
      thumbnailUrl: await signStorageObject(ASK_MEDIA_BUCKET, tk.thumbnailPath),
    })),
  );

  return {
    ...raw,
    profile: hydrateAuthor(raw.profile),
    asksCount: Number(raw.asksCount ?? 0),
    takesCount: Number(raw.takesCount ?? 0),
    followersCount: Number(raw.followersCount ?? 0),
    followingCount: Number(raw.followingCount ?? 0),
    attentionBalance: raw.attentionBalance === null ? null : Number(raw.attentionBalance),
    asks,
    takes,
  };
}

export async function fetchFollowList(
  targetUserId: string | null,
  kind: 'followers' | 'following',
): Promise<SocialAuthor[]> {
  const { data, error } = await requireSupabase().rpc('forefelt_follow_list', {
    p_target_user_id: targetUserId,
    p_kind: kind,
  });
  if (error || !Array.isArray(data)) return [];
  return (data as SocialAuthor[]).map(hydrateAuthor);
}
