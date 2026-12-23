import type {
  MyAskItem,
  PerceptionMediaOption,
  PerceptionResponseOption,
  PerceptionResultOption,
  PerceptionTestType,
  PerceptionVoiceNote,
} from '@/features/perception/model';

export type AskTopicSlug =
  | 'tonight'
  | 'first_dates'
  | 'real_talk'
  | 'style'
  | 'texts'
  | 'career';

export const ASK_TOPICS: { slug: AskTopicSlug; title: string }[] = [
  { slug: 'tonight', title: 'Tonight' },
  { slug: 'first_dates', title: 'First dates' },
  { slug: 'real_talk', title: 'Real talk' },
  { slug: 'style', title: 'Style' },
  { slug: 'texts', title: 'Texts' },
  { slug: 'career', title: 'Career' },
];

export type SocialAuthor = {
  userId: string | null;
  displayName: string;
  username: string | null;
  avatarPath?: string | null;
  avatarVersion?: number;
  avatarUrl: string | null;
  isAnonymous: boolean;
  isMe: boolean;
  isFollowing: boolean;
};

export type SocialTakerAvatar = {
  userId: string;
  displayName: string;
  avatarPath?: string | null;
  avatarVersion?: number;
  avatarUrl: string | null;
};

export type SocialMediaItem = {
  id: string;
  objectPath: string;
  option: PerceptionMediaOption;
  width: number;
  height: number;
  url?: string;
};

export type TopicSummary = {
  slug: AskTopicSlug;
  title: string;
  asksCount: number;
  takesCount: number;
  coverPath: string | null;
  coverUrl?: string;
};

export type SocialFeedItem = {
  id: string;
  testType: PerceptionTestType;
  contentType: 'text' | 'image';
  contentA: string;
  contentB: string | null;
  displayContext: string;
  question: string;
  topic: AskTopicSlug;
  status: string;
  isAnonymous: boolean;
  createdAt: string;
  author: SocialAuthor;
  media: SocialMediaItem[];
  voiceNote: PerceptionVoiceNote | null;
  responseOptions: PerceptionResponseOption[];
  takesCount: number;
  targetResponseCount: number;
  recentTakers: SocialTakerAvatar[];
  commentsCount: number;
  likesCount: number;
  likedByMe: boolean;
  myOptionId: string | null;
  resultsRevealed: boolean;
  results: PerceptionResultOption[];
};

export type SocialAskDetail = {
  id: string;
  testType?: PerceptionTestType;
  contentType?: 'text' | 'image';
  contentA?: string;
  contentB?: string | null;
  displayContext?: string;
  question?: string;
  responseOptions?: PerceptionResponseOption[];
  versionNumber?: number;
  media?: SocialMediaItem[];
  topic: AskTopicSlug;
  createdAt: string;
  status: string;
  isAnonymous: boolean;
  author: SocialAuthor;
  takesCount: number;
  targetResponseCount: number;
  recentTakers: SocialTakerAvatar[];
  commentsCount: number;
  likesCount: number;
  likedByMe: boolean;
  myOptionId: string | null;
  resultsRevealed: boolean;
  results: PerceptionResultOption[];
};

export type SocialComment = {
  id: string;
  testId: string;
  parentCommentId: string | null;
  body: string | null;
  objectPath: string | null;
  mimeType: string | null;
  byteSize: number | null;
  durationMs: number | null;
  waveform: number[];
  likesCount: number;
  likedByMe: boolean;
  canLike: boolean;
  createdAt: string;
  author: SocialAuthor;
  url?: string;
};

export type UserTakeItem = {
  id: string;
  testId: string;
  question: string;
  displayContext: string;
  optionId: string;
  optionLabel: string;
  takesCount: number;
  createdAt: string;
  thumbnailPath: string | null;
  thumbnailUrl?: string;
};

export type PublicProfileView = {
  profile: SocialAuthor;
  isMe: boolean;
  asksCount: number;
  takesCount: number;
  followersCount: number;
  followingCount: number;
  attentionBalance: number | null;
  asks: (MyAskItem & { likesCount?: number; isAnonymous?: boolean })[];
  takes: UserTakeItem[];
};
