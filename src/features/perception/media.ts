import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import { supabase } from '@/features/auth/supabase';
import type {
  LocalPerceptionMedia,
  PerceptionMediaOption,
  RegisteredPerceptionMedia,
} from '@/features/perception/model';
import { forefeltApi } from '@/services/forefelt-api';
import { ForefeltApiError } from '@/services/forefelt-http';

const ASK_MEDIA_BUCKET = 'forefelt-ask-media';
const MAX_IMAGE_EDGE = 1800;

export type SourceImage = {
  uri: string;
  width: number;
  height: number;
};

export function optionForIndex(index: number, total: number): PerceptionMediaOption {
  if (total < 2) return null;
  return index === 0 ? 'A' : 'B';
}

export function applyStableMediaOptions(media: LocalPerceptionMedia[]): LocalPerceptionMedia[] {
  return media.map((item, index) => ({
    ...item,
    option: optionForIndex(index, media.length),
  }));
}

export async function createLocalPerceptionMedia(source: SourceImage): Promise<LocalPerceptionMedia> {
  const largestEdge = Math.max(source.width, source.height);
  const resize =
    largestEdge > MAX_IMAGE_EDGE
      ? source.width >= source.height
        ? { width: MAX_IMAGE_EDGE }
        : { height: MAX_IMAGE_EDGE }
      : null;

  const normalized = await manipulateAsync(
    source.uri,
    resize ? [{ resize }] : [],
    { compress: 0.84, format: SaveFormat.JPEG },
  );

  return {
    localId: Crypto.randomUUID(),
    uri: normalized.uri,
    width: normalized.width,
    height: normalized.height,
    option: null,
  };
}

export async function uploadAndRegisterPerceptionMedia({
  media,
  draftId,
}: {
  media: LocalPerceptionMedia[];
  draftId: string;
}): Promise<RegisteredPerceptionMedia[]> {
  if (media.length === 0) return [];
  if (media.length > 2) {
    throw new ForefeltApiError('Use up to two photos.', 'too_many_media');
  }
  if (!supabase) {
    throw new ForefeltApiError('Sign in before using photos.', 'not_configured');
  }

  const user = await supabase.auth.getUser();
  const userId = user.data.user?.id;
  if (!userId) {
    throw new ForefeltApiError('Sign in before using photos.', 'not_authenticated', 401);
  }

  const stableMedia = applyStableMediaOptions(media);
  const registered: RegisteredPerceptionMedia[] = [];

  for (const item of stableMedia) {
    const objectPath = `${userId}/perception/${draftId}/${item.localId}.jpg`;
    const file = new File(item.uri);
    const byteSize = file.size;
    if (byteSize < 1) {
      throw new ForefeltApiError('That image could not be read.', 'invalid_media');
    }

    const { error } = await supabase.storage
      .from(ASK_MEDIA_BUCKET)
      .upload(objectPath, file, {
        contentType: 'image/jpeg',
        upsert: true,
      });

    if (error) {
      throw new ForefeltApiError('Couldn’t upload the photo. Try again.', 'media_upload_failed');
    }

    const result = await forefeltApi.registerPerceptionMedia({
      objectPath,
      width: item.width,
      height: item.height,
    });

    registered.push({
      id: result.media.id,
      kind: 'image',
      option: item.option,
      objectPath,
    });
  }

  return registered;
}

export async function cleanupRegisteredPerceptionMedia(
  media: RegisteredPerceptionMedia[] | null,
) {
  if (!media?.length || !supabase) return;
  const paths = media
    .map((item) => item.objectPath)
    .filter((value): value is string => Boolean(value));
  if (paths.length === 0) return;
  await supabase.storage.from(ASK_MEDIA_BUCKET).remove(paths);
}
