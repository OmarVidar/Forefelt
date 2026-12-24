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
const MAX_IMAGE_EDGE = 1600;

export type SourceImage = {
  uri: string;
  width: number;
  height: number;
};

type PreparedUploadAsset = {
  uri: string;
  width: number;
  height: number;
};

// Holds background resize/JPEG normalization tasks keyed by localId so captured
// and picked photos display instantaneously (0ms) on screen while preparing off
// the critical path for upload.
const stagedPreparationTasks = new Map<string, Promise<PreparedUploadAsset>>();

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

async function normalizeImageForUpload(source: SourceImage): Promise<PreparedUploadAsset> {
  const validWidth = Number.isFinite(source.width) && source.width > 0 ? source.width : 0;
  const validHeight = Number.isFinite(source.height) && source.height > 0 ? source.height : 0;
  const largestEdge = Math.max(validWidth, validHeight);
  const resize =
    largestEdge > MAX_IMAGE_EDGE
      ? validWidth >= validHeight
        ? { width: MAX_IMAGE_EDGE }
        : { height: MAX_IMAGE_EDGE }
      : null;

  const normalized = await manipulateAsync(
    source.uri,
    resize ? [{ resize }] : [],
    { compress: 0.82, format: SaveFormat.JPEG },
  );

  // If raw EXIF dimensions weren't reported (e.g. skipProcessing on camera) and
  // the decoded image exceeded MAX_IMAGE_EDGE, downscale cleanly once.
  const decodedMax = Math.max(normalized.width, normalized.height);
  if (!resize && decodedMax > MAX_IMAGE_EDGE) {
    const secondPass = await manipulateAsync(
      normalized.uri,
      [
        {
          resize:
            normalized.width >= normalized.height
              ? { width: MAX_IMAGE_EDGE }
              : { height: MAX_IMAGE_EDGE },
        },
      ],
      { compress: 0.82, format: SaveFormat.JPEG },
    );
    return {
      uri: secondPass.uri,
      width: secondPass.width,
      height: secondPass.height,
    };
  }

  return {
    uri: normalized.uri,
    width: normalized.width,
    height: normalized.height,
  };
}

/**
 * Synchronously stages a captured or picked photo for instant 0ms UI preview
 * while kicking off JPEG normalization + downscaling in the background.
 */
export function stageLocalPerceptionMedia(source: SourceImage): LocalPerceptionMedia {
  const localId = Crypto.randomUUID();
  const safeWidth = Number.isFinite(source.width) && source.width > 0 ? source.width : 1;
  const safeHeight = Number.isFinite(source.height) && source.height > 0 ? source.height : 1;

  const task = normalizeImageForUpload(source);
  // Prevent unhandled rejection warnings if the user discards the photo before upload.
  task.catch(() => undefined);
  stagedPreparationTasks.set(localId, task);

  return {
    localId,
    uri: source.uri,
    width: safeWidth,
    height: safeHeight,
    option: null,
  };
}

export function discardStagedPerceptionMedia(localId: string): void {
  stagedPreparationTasks.delete(localId);
}

async function resolvePreparedAsset(item: LocalPerceptionMedia): Promise<PreparedUploadAsset> {
  const existing = stagedPreparationTasks.get(item.localId);
  if (existing) {
    try {
      return await existing;
    } catch {
      stagedPreparationTasks.delete(item.localId);
    }
  }
  return normalizeImageForUpload({
    uri: item.uri,
    width: item.width,
    height: item.height,
  });
}

export async function createLocalPerceptionMedia(source: SourceImage): Promise<LocalPerceptionMedia> {
  const normalized = await normalizeImageForUpload(source);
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
  const client = supabase;

  // Prepare and upload both photos in parallel for minimal post latency.
  return Promise.all(
    stableMedia.map(async (item): Promise<RegisteredPerceptionMedia> => {
      const prepared = await resolvePreparedAsset(item);
      stagedPreparationTasks.delete(item.localId);

      const objectPath = `${userId}/perception/${draftId}/${item.localId}.jpg`;
      const file = new File(prepared.uri);
      const byteSize = file.size;
      if (byteSize < 1) {
        throw new ForefeltApiError('That image could not be read.', 'invalid_media');
      }

      const { error } = await client.storage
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
        width: prepared.width,
        height: prepared.height,
      });

      return {
        id: result.media.id,
        kind: 'image',
        option: item.option,
        objectPath,
      };
    }),
  );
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
