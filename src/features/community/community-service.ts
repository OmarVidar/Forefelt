import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';

import { supabase } from '@/features/auth/supabase';
import type {
  CommunityBootstrap,
  CommunityChannel,
  CommunityEmoji,
  CommunityMessage,
  CommunityNotification,
  CommunityProfile,
  CommunityReportReason,
} from '@/features/community/model';

const COMMUNITY_MEDIA_BUCKET = 'forefelt-community';
const signedMediaCache = new Map<string, { url: string; expiresAt: number }>();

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
  const cached = signedMediaCache.get(objectPath);
  if (cached && cached.expiresAt > Date.now()) return cached.url;

  const { data, error } = await client().storage
    .from(COMMUNITY_MEDIA_BUCKET)
    .createSignedUrl(objectPath, 3_600);
  if (error) return undefined;
  signedMediaCache.set(objectPath, {
    url: data.signedUrl,
    expiresAt: Date.now() + 55 * 60 * 1_000,
  });
  return data.signedUrl;
}

async function hydrateMessage(message: CommunityMessage) {
  if (!message.attachment) return message;
  const url = await signedAttachmentUrl(message.attachment.objectPath);
  return {
    ...message,
    attachment: { ...message.attachment, url },
  };
}

export const communityService = {
  bootstrap() {
    return rpc<CommunityBootstrap>('forefelt_community_bootstrap');
  },

  channels() {
    return rpc<CommunityChannel[]>('forefelt_community_channels');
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
    return Promise.all(messages.map(hydrateMessage));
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
    return hydrateMessage(message);
  },

  async editMessage(messageId: string, body: string) {
    const message = await rpc<CommunityMessage>('forefelt_community_edit_message', {
      p_message_id: messageId,
      p_body: body,
    });
    return hydrateMessage(message);
  },

  async deleteMessage(messageId: string) {
    const message = await rpc<CommunityMessage>('forefelt_community_delete_message', {
      p_message_id: messageId,
    });
    return hydrateMessage(message);
  },

  async toggleReaction(messageId: string, emoji: CommunityEmoji) {
    const result = await rpc<{ active: boolean; message: CommunityMessage }>(
      'forefelt_community_toggle_reaction',
      { p_message_id: messageId, p_emoji: emoji },
    );
    return { ...result, message: await hydrateMessage(result.message) };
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

  notifications() {
    return rpc<CommunityNotification[]>('forefelt_community_notifications', { p_limit: 60 });
  },

  markNotificationsRead() {
    return rpc<number>('forefelt_community_mark_notifications_read');
  },

  searchMembers(channelId: string, query: string) {
    return rpc<CommunityProfile[]>('forefelt_community_search_members', {
      p_channel_id: channelId,
      p_query: query,
      p_limit: 8,
    });
  },

  profile(userId: string) {
    return rpc<CommunityProfile>('forefelt_community_profile', { p_user_id: userId });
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

