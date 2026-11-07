export type CommunityRole = 'member' | 'guide' | 'moderator';

export type CommunityProfile = {
  id: string;
  displayName: string;
  username: string | null;
  avatarPath?: string | null;
  avatarVersion?: number;
  avatarUrl: string | null;
  bio?: string | null;
  role: CommunityRole;
  joinedAt?: string;
  isModerator?: boolean;
  isBlocked?: boolean;
  messageCount?: number;
};

export type CommunityChannel = {
  id: string;
  slug: string;
  name: string;
  description: string;
  position: number;
  isDefault: boolean;
  notificationLevel: 'all' | 'mentions' | 'muted';
  memberCount: number;
  unreadCount: number;
  lastMessage: {
    body: string;
    createdAt: string;
    authorName: string;
  } | null;
};

export type CommunityReaction = {
  emoji: CommunityEmoji;
  count: number;
  reactedByMe: boolean;
};

export type CommunityAttachment = {
  id: string;
  objectPath: string;
  kind: 'image';
  mimeType: string;
  width: number;
  height: number;
  url?: string;
};

export type CommunityMessage = {
  id: string;
  channelId: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  clientNonce: string;
  mentionUserIds: string[];
  author: CommunityProfile;
  replyTo: {
    id: string;
    body: string;
    deleted: boolean;
    authorName: string;
  } | null;
  attachment: CommunityAttachment | null;
  reactions: CommunityReaction[];
  delivery?: 'sending' | 'sent' | 'failed';
};

export type CommunityNotification = {
  id: string;
  kind: 'mention' | 'reply';
  channelId: string;
  channelName: string;
  messageId: string;
  messageBody: string;
  actor: CommunityProfile;
  readAt: string | null;
  createdAt: string;
};

export type CommunityBootstrap = {
  profile: CommunityProfile;
  channels: CommunityChannel[];
};

export type CommunityEmoji = '❤️' | '👏' | '✨' | '😂' | '🤝' | '🔥';

export const communityEmojis: CommunityEmoji[] = ['❤️', '👏', '✨', '😂', '🤝', '🔥'];

export type CommunityReportReason =
  | 'spam'
  | 'harassment'
  | 'hate'
  | 'sexual_content'
  | 'threat'
  | 'private_information'
  | 'other';

export type CommunityRealtimeEvent =
  | { kind: 'message'; operation: 'INSERT' | 'UPDATE' | 'DELETE' }
  | { kind: 'reaction'; operation: 'INSERT' | 'DELETE' }
  | { kind: 'profile'; userId: string }
  | { kind: 'typing'; userId: string; displayName: string; typing: boolean };

