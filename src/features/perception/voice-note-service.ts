import { Camera } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import ForefeltSpeech from '../../../modules/forefelt-speech';
import { supabase } from '@/features/auth/supabase';
import type {
  LocalPerceptionVoiceNote,
  PerceptionResponseNote,
  PerceptionVoiceNote,
} from '@/features/perception/model';
import { getCachedSignedUrl, setCachedSignedUrl } from '@/lib/persistent-cache';

const VOICE_NOTES_BUCKET = 'forefelt-voice-notes';
const MAX_VOICE_NOTE_BYTES = 10_485_760;
const SIGNED_AUDIO_TTL_MS = 25 * 60 * 1_000;

export const VOICE_NOTE_ONLY_FALLBACK = 'Listen to this voice note.';

export function isVoiceNoteFallbackText(text: string | null | undefined): boolean {
  return (text ?? '').trim().toLowerCase() === VOICE_NOTE_ONLY_FALLBACK.toLowerCase();
}

export function localVoiceNoteExists(uri: string | null | undefined): boolean {
  if (!uri || !uri.startsWith('file://')) return false;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

function requireSupabase() {
  if (!supabase) {
    throw new Error('Voice notes require an active Forefelt account.');
  }
  return supabase;
}

export async function requestVoiceNoteMicrophonePermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    const result = await Camera.requestMicrophonePermissionsAsync();
    return result.granted;
  }
  return ForefeltSpeech.requestMicrophonePermissionAsync();
}

export function formatVoiceDuration(durationMs: number): string {
  const safeSeconds = Math.max(0, Math.round(durationMs / 1_000));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function compressWaveform(levels: number[], bars = 26): number[] {
  if (levels.length === 0) {
    return Array.from({ length: bars }, (_, idx) => {
      const wave = Math.sin((idx / bars) * Math.PI) * 34 + 22;
      return Math.round(wave);
    });
  }

  const out: number[] = [];
  for (let i = 0; i < bars; i += 1) {
    const start = Math.floor((i * levels.length) / bars);
    const end = Math.max(start + 1, Math.floor(((i + 1) * levels.length) / bars));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end && j < levels.length; j += 1) {
      sum += levels[j] ?? 0;
      count += 1;
    }
    const avg = count > 0 ? sum / count : 0;
    out.push(Math.max(12, Math.min(100, Math.round(12 + avg * 88))));
  }
  return out;
}

export function deleteLocalVoiceNote(uri: string | null | undefined) {
  if (!uri || !uri.startsWith('file://')) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Best-effort local temp cleanup.
  }
}

async function signedVoiceNoteUrl(objectPath: string): Promise<string | undefined> {
  const cacheKey = `${VOICE_NOTES_BUCKET}:${objectPath}`;
  const cached = await getCachedSignedUrl(cacheKey);
  if (cached) return cached;
  const { data, error } = await requireSupabase().storage
    .from(VOICE_NOTES_BUCKET)
    .createSignedUrl(objectPath, 3_600);
  if (error || !data?.signedUrl) return undefined;
  setCachedSignedUrl(cacheKey, data.signedUrl, SIGNED_AUDIO_TTL_MS);
  return data.signedUrl;
}

async function uploadVoiceNoteFile({
  userId,
  scope,
  note,
}: {
  userId: string;
  scope: 'ask' | 'judge';
  note: LocalPerceptionVoiceNote;
}) {
  const file = new File(note.uri);
  if (!file.exists || file.size < 1 || file.size > MAX_VOICE_NOTE_BYTES) {
    throw new Error('That voice note could not be uploaded.');
  }
  const bytes = await file.arrayBuffer();
  const objectPath = `${userId}/${scope}/${Crypto.randomUUID()}.m4a`;
  const mimeType = note.mimeType || 'audio/mp4';

  const { error } = await requireSupabase().storage
    .from(VOICE_NOTES_BUCKET)
    .upload(objectPath, bytes, {
      contentType: mimeType,
      upsert: false,
    });

  if (error) {
    throw new Error('Voice note upload failed. Try again.');
  }

  return {
    objectPath,
    mimeType,
    byteSize: file.size,
  };
}

export async function attachAskVoiceNote({
  userId,
  testId,
  note,
}: {
  userId: string;
  testId: string;
  note: LocalPerceptionVoiceNote;
}): Promise<PerceptionVoiceNote> {
  const uploaded = await uploadVoiceNoteFile({ userId, scope: 'ask', note });
  try {
    const { data, error } = await requireSupabase().rpc('forefelt_attach_ask_voice_note', {
      p_test_id: testId,
      p_object_path: uploaded.objectPath,
      p_mime_type: uploaded.mimeType,
      p_byte_size: uploaded.byteSize,
      p_duration_ms: Math.max(250, Math.min(180_000, Math.round(note.durationMs))),
      p_waveform: note.waveform.slice(0, 40),
    });
    if (error || !data) {
      throw new Error(error?.message || 'Voice note could not be attached.');
    }
    const saved = data as PerceptionVoiceNote;
    const url = await signedVoiceNoteUrl(saved.objectPath);
    return { ...saved, url };
  } catch (caught) {
    await requireSupabase().storage.from(VOICE_NOTES_BUCKET).remove([uploaded.objectPath]).catch(() => undefined);
    throw caught;
  }
}

export async function fetchAskVoiceNote(testId: string): Promise<PerceptionVoiceNote | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('forefelt_get_ask_voice_note', {
      p_test_id: testId,
    });
    if (error || !data) return null;
    const note = data as PerceptionVoiceNote;
    if (!note.objectPath) return null;
    const url = await signedVoiceNoteUrl(note.objectPath);
    if (!url) return null;
    return {
      ...note,
      waveform: Array.isArray(note.waveform) ? note.waveform : [],
      url,
    };
  } catch {
    return null;
  }
}

export async function submitJudgeNote({
  userId,
  testId,
  text,
  voiceNote,
  standalone,
}: {
  userId: string;
  testId: string;
  text?: string | null;
  voiceNote?: LocalPerceptionVoiceNote | null;
  standalone: boolean;
}): Promise<{ id: string; attentionBalance: number }> {
  const cleanText = text?.trim() || null;
  if (!cleanText && !voiceNote) {
    throw new Error('Add a note or voice note first.');
  }

  let uploaded: { objectPath: string; mimeType: string; byteSize: number } | null = null;
  if (voiceNote) {
    uploaded = await uploadVoiceNoteFile({ userId, scope: 'judge', note: voiceNote });
  }

  try {
    const { data, error } = await requireSupabase().rpc('forefelt_submit_judge_note', {
      p_test_id: testId,
      p_note_text: cleanText,
      p_object_path: uploaded?.objectPath ?? null,
      p_mime_type: uploaded?.mimeType ?? null,
      p_byte_size: uploaded?.byteSize ?? null,
      p_duration_ms: voiceNote ? Math.max(250, Math.min(180_000, Math.round(voiceNote.durationMs))) : null,
      p_waveform: voiceNote ? voiceNote.waveform.slice(0, 40) : [],
      p_standalone: standalone,
    });
    if (error || !data) {
      throw new Error(error?.message || 'Your take could not be saved.');
    }
    return data as { id: string; attentionBalance: number };
  } catch (caught) {
    if (uploaded) {
      await requireSupabase().storage.from(VOICE_NOTES_BUCKET).remove([uploaded.objectPath]).catch(() => undefined);
    }
    throw caught;
  }
}

export async function fetchPerceptionResultNotes(testId: string): Promise<PerceptionResponseNote[]> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase.rpc('forefelt_get_perception_notes', {
      p_test_id: testId,
    });
    if (error || !Array.isArray(data)) return [];
    const items = data as PerceptionResponseNote[];
    return Promise.all(
      items.map(async (item) => {
        const url = item.objectPath ? await signedVoiceNoteUrl(item.objectPath) : undefined;
        return {
          ...item,
          waveform: Array.isArray(item.waveform) ? item.waveform : [],
          url,
        };
      }),
    );
  } catch {
    return [];
  }
}
