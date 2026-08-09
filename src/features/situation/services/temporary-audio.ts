import { File } from 'expo-file-system';

export function discardTemporaryAudio(uri?: string) {
  if (!uri?.startsWith('file://')) return;

  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Cleanup must never block the user from leaving a voice flow.
  }
}
