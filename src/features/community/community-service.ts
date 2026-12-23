import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';

import { supabase } from '@/features/auth/supabase';
import { profileAvatarUrl } from '@/features/auth/user-profile';
import type {
  CommunityBootstrap,
  CommunityChannel,
  CommunityEmoji,
  CommunityMessage,
  CommunityNotification,
  CommunityProfile,
  CommunityReportReason,
} from '@/features/community/model';
import { prefetchCachedImages, purgeCachedImages } from '@/lib/media-cache';
import {
  getCachedJson,
  getCachedSignedUrl,
  getMemoryCachedJson,
  removeCachedJson,
  removeCachedSignedUrl,
  setCachedJson,
  setCachedSignedUrl,
} from '@/lib/persistent-cache';

const COMMUNITY_MEDIA_BUCKET = 'forefelt-community';
const CHAT_MESSAGES_CACHE_TTL_MS = 30 * 60 * 1_000;
const CHAT_CHANNELS_CACHE_TTL_MS = 20 * 60 * 1_000;
const SIGNED_MEDIA_TTL_MS = 25 * 60 * 1_000;

function channelMessagesCacheKey(channelId: string): string {
  return `community_msgs:${channelId}`;
}

function sanitizeCommunityMessage(message: CommunityMessage): CommunityMessage {
  if (!message.deletedAt) return message;
  return {
    ...message,
    body: '',
    mentionUserIds: [],
    attachment: null,
    reactions: [],
  };
}

function client() {
  if (!supabase) throw new Error('Community is unavailable until account services are configured.');
  return supabase;
}

async function rpc<T>(name: string, parameters: Record<string, unknown> = {}) {
  const { data, error } = await client().rpc(name, parameters);
  if (error) throw new Error(communityErrorMessage(error.message));
  return data as T;
}

function communityErrorMessage(message: string) {
  if (/rate limit/iu.test(message)) return 'You’re moving fast. Take a breath, then try again.';
  if (/message too long/iu.test(message)) return 'Keep messages under 2,000 characters.';
  if (/access denied|authentication required/iu.test(message)) return 'Sign in again to continue in Community.';
  if (/attachment unavailable/iu.test(message)) return 'That photo is no longer available. Choose it again.';
  if (/message unavailable/iu.test(message)) return 'That message is no longer available.';
  return message || 'Community couldn’t complete that action.';
}

async function signedAttachmentUrl(objectPath: string) {
  const cacheKey = `${COMMUNITY_MEDIA_BUCKET}:${objectPath}`;
  const cached = await getCachedSignedUrl(cacheKey);
  if (cached) return cached;

  const { data, error } = await client().storage
    .from(COMMUNITY_MEDIA_BUCKET)
    .createSignedUrl(objectPath, 3_600);
  if (error || !data?.signedUrl) return undefined;
  setCachedSignedUrl(cacheKey, data.signedUrl, SIGNED_MEDIA_TTL_MS);
  return data.signedUrl;
}

async function hydrateMessage(message: CommunityMessage) {
  const clean = sanitizeCommunityMessage(message);
  if (!clean.attachment) return clean;
  const url = await signedAttachmentUrl(clean.attachment.objectPath);
  return {
    ...clean,
    attachment: { ...clean.attachment, url },
  };
}

function hydrateProfile(profile: CommunityProfile): CommunityProfile {
  return {
    ...profile,
    username: profile.username ?? null,
    avatarUrl: profileAvatarUrl(
      profile.avatarPath ?? null,
      profile.avatarVersion ?? 0,
    ) ?? profile.avatarUrl ?? null,
  };
}

async function socialProfiles(userIds: string[]) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map<string, CommunityProfile>();
  const profiles = await rpc<CommunityProfile[]>('forefelt_community_social_profiles', {
    p_user_ids: uniqueIds,
  });
  return new Map(profiles.map((profile) => {
    const hydrated = hydrateProfile(profile);
    return [hydrated.id, hydrated] as const;
  }));
}

async function hydrateMessages(messages: CommunityMessage[]) {
  const identities = await socialProfiles(messages.map((message) => message.author.id));
  return Promise.all(messages.map(async (message) => {
    const identity = identities.get(message.author.id);
    return hydrateMessage({
      ...message,
      author: identity
        ? { ...message.author, ...identity }
        : hydrateProfile(message.author),
    });
  }));
}

export const communityService = {
  getMemoryCachedMessages(channelId: string): CommunityMessage[] | null {
    const cached = getMemoryCachedJson<CommunityMessage[]>(
      channelMessagesCacheKey(channelId),
      CHAT_MESSAGES_CACHE_TTL_MS,
    );
    return cached ? cached.map(sanitizeCommunityMessage) : null;
  },

  async getCachedMessages(channelId: string): Promise<CommunityMessage[] | null> {
    const cached = await getCachedJson<CommunityMessage[]>(
      channelMessagesCacheKey(channelId),
      CHAT_MESSAGES_CACHE_TTL_MS,
    );
    return cached ? cached.map(sanitizeCommunityMessage) : null;
  },

  setCachedMessages(channelId: string, messages: CommunityMessage[]): void {
    const persistable = messages
      .filter((message) => !message.id.startsWith('optimistic:'))
      .slice(0, 35)
      .map(sanitizeCommunityMessage);
    setCachedJson(channelMessagesCacheKey(channelId), persistable);
  },

  clearCachedMessages(channelId: string): void {
    removeCachedJson(channelMessagesCacheKey(channelId));
  },

  evictAttachments(objectPaths: (string | null | undefined)[]): void {
    let evicted = false;
    for (const objectPath of objectPaths) {
      if (!objectPath) continue;
      removeCachedSignedUrl(`${COMMUNITY_MEDIA_BUCKET}:${objectPath}`);
      evicted = true;
    }
    if (evicted) {
      void purgeCachedImages();
    }
  },

  getCachedChannels(): Promise<CommunityChannel[] | null> {
    return getCachedJson<CommunityChannel[]>('community_channels', CHAT_CHANNELS_CACHE_TTL_MS);
  },

  setCachedChannels(channels: CommunityChannel[]): void {
    setCachedJson('community_channels', channels);
  },

  async bootstrap() {
    const bootstrap = await rpc<CommunityBootstrap>('forefelt_community_bootstrap');
    const identities = await socialProfiles([bootstrap.profile.id]);
    setCachedJson('community_channels', bootstrap.channels);
    return {
      ...bootstrap,
      profile: identities.has(bootstrap.profile.id)
        ? { ...bootstrap.profile, ...identities.get(bootstrap.profile.id)! }
        : hydrateProfile(bootstrap.profile),
    };
  },

  async channels() {
    const list = await rpc<CommunityChannel[]>('forefelt_community_channels');
    setCachedJson('community_channels', list);
    return list;
  },

  async messages(input: {
    channelId: string;
    before?: { createdAt: string; id: string } | null;
    limit?: number;
  }) {
    const messages = await rpc<CommunityMessage[]>('forefelt_community_message_page', {
      p_channel_id: input.channelId,
      p_before_created_at: input.before?.createdAt ?? null,
      p_before_id: input.before?.id ?? null,
      p_limit: input.limit ?? 30,
    });
    const hydrated = await hydrateMessages(messages);
    if (!input.before) {
      this.setCachedMessages(input.channelId, hydrated);
    }
    prefetchCachedImages(
      hydrated
        .filter((m) => Boolean(m.attachment?.url && !m.deletedAt))
        .slice(0, 12)
        .map((m) => ({
          id: m.attachment?.id,
          objectPath: m.attachment?.objectPath,
          uri: m.attachment?.url,
          prefix: 'chat-img',
        })),
    );
    return hydrated;
  },

  async sendMessage(input: {
    channelId: string;
    body: string;
    clientNonce: string;
    replyToId?: string | null;
    mentionUserIds?: string[];
    attachmentId?: string | null;
  }) {
    const message = await rpc<CommunityMessage>('forefelt_community_send_message', {
      p_channel_id: input.channelId,
      p_body: input.body,
      p_reply_to_id: input.replyToId ?? null,
      p_client_nonce: input.clientNonce,
      p_mention_user_ids: input.mentionUserIds ?? [],
      p_attachment_id: input.attachmentId ?? null,
    });
    return (await hydrateMessages([message]))[0] ?? hydrateMessage(message);
  },

  async editMessage(messageId: string, body: string) {
    const message = await rpc<CommunityMessage>('forefelt_community_edit_message', {
      p_message_id: messageId,
      p_body: body,
    });
    return (await hydrateMessages([message]))[0] ?? hydrateMessage(message);
  },

  async deleteMessage(messageId: string) {
    const message = await rpc<CommunityMessage>('forefelt_community_delete_message', {
      p_message_id: messageId,
    });
    return (await hydrateMessages([message]))[0] ?? hydrateMessage(message);
  },

  async toggleReaction(messageId: string, emoji: CommunityEmoji) {
    const result = await rpc<{ active: boolean; message: CommunityMessage }>(
      'forefelt_community_toggle_reaction',
      { p_message_id: messageId, p_emoji: emoji },
    );
    const message = (await hydrateMessages([result.message]))[0] ?? await hydrateMessage(result.message);
    return { ...result, message };
  },

  markRead(channelId: string, messageId?: string | null) {
    return rpc<CommunityChannel[]>('forefelt_community_mark_read', {
      p_channel_id: channelId,
      p_message_id: messageId ?? null,
    });
  },

  setNotifications(channelId: string, level: 'mentions' | 'muted') {
    return rpc<CommunityChannel[]>('forefelt_community_set_notifications', {
      p_channel_id: channelId,
      p_level: level,
    });
  },

  async notifications() {
    const notifications = await rpc<CommunityNotification[]>('forefelt_community_notifications', { p_limit: 60 });
    const identities = await socialProfiles(notifications.map((notification) => notification.actor.id));
    return notifications.map((notification) => ({
      ...notification,
      actor: identities.has(notification.actor.id)
        ? { ...notification.actor, ...identities.get(notification.actor.id)! }
        : hydrateProfile(notification.actor),
    }));
  },

  markNotificationsRead() {
    return rpc<number>('forefelt_community_mark_notifications_read');
  },

  async searchMembers(channelId: string, query: string) {
    const profiles = await rpc<CommunityProfile[]>('forefelt_community_search_members', {
      p_channel_id: channelId,
      p_query: query,
      p_limit: 8,
    });
    return profiles.map(hydrateProfile);
  },

  async profile(userId: string) {
    const profile = await rpc<CommunityProfile>('forefelt_community_profile', { p_user_id: userId });
    return hydrateProfile(profile);
  },

  toggleBlock(userId: string) {
    return rpc<boolean>('forefelt_community_toggle_block', { p_user_id: userId });
  },

  reportMessage(messageId: string, reason: CommunityReportReason, detail?: string) {
    return rpc<boolean>('forefelt_community_report_message', {
      p_message_id: messageId,
      p_reason: reason,
      p_detail: detail?.trim() || null,
    });
  },

  async uploadImage(input: {
    userId: string;
    uri: string;
    mimeType?: string | null;
    width: number;
    height: number;
  }) {
    const mimeType = input.mimeType && ['image/jpeg', 'image/png', 'image/webp'].includes(input.mimeType)
      ? input.mimeType
      : 'image/jpeg';
    const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const attachmentId = Crypto.randomUUID();
    const objectPath = `${input.userId}/community/${attachmentId}.${extension}`;
    const file = new File(input.uri);
    if (file.size < 1 || file.size > 10_485_760) {
      throw new Error('Choose an image smaller than 10 MB.');
    }
    const bytes = await file.arrayBuffer();

    const { error: uploadError } = await client().storage
      .from(COMMUNITY_MEDIA_BUCKET)
      .upload(objectPath, bytes, { contentType: mimeType, upsert: false });
    if (uploadError) throw new Error('The photo couldn’t upload. Try again.');

    try {
      return await rpc<{
        id: string;
        objectPath: string;
        mimeType: string;
        width: number;
        height: number;
      }>('forefelt_community_register_attachment', {
        p_object_path: objectPath,
        p_mime_type: mimeType,
        p_byte_size: file.size,
        p_width: input.width,
        p_height: input.height,
      });
    } catch (error) {
      await client().storage.from(COMMUNITY_MEDIA_BUCKET).remove([objectPath]);
      throw error;
    }
  },
};

