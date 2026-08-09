import { useEventListener } from 'expo';
import { useCallback, useState } from 'react';
import { Linking } from 'react-native';

import ForefeltSpeech, {
  type SpeechState,
} from '../../../../modules/forefelt-speech';
import { confirmationHaptic, transitionHaptic } from '@/lib/haptics';

type SpeechTranscriptionOptions = {
  onTranscript: (transcript: string) => void;
};

export function useSpeechTranscription({ onTranscript }: SpeechTranscriptionOptions) {
  const [state, setState] = useState<SpeechState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);

  useEventListener(ForefeltSpeech, 'onTranscription', ({ transcript, isFinal }) => {
    onTranscript(transcript);
    if (isFinal) confirmationHaptic();
  });
  useEventListener(ForefeltSpeech, 'onSpeechState', ({ state: nextState }) => {
    setState(nextState);
  });
  useEventListener(ForefeltSpeech, 'onSpeechError', () => {
    setError('That transcription stopped early. You can keep typing.');
    setState('idle');
  });

  const start = useCallback(async () => {
    setError(null);
    setPermissionDenied(false);
    try {
      const permission = await ForefeltSpeech.requestPermissionsAsync();
      if (permission.speech !== 'granted' || !permission.microphone) {
        setPermissionDenied(true);
        setError('Microphone and speech access are needed to transcribe here.');
        return;
      }
      transitionHaptic();
      await ForefeltSpeech.startAsync();
    } catch (caught) {
      const onDeviceUnavailable =
        caught instanceof Error && caught.message.toLowerCase().includes('on-device');
      setError(
        onDeviceUnavailable
          ? 'On-device transcription isn’t available for this language. You can keep typing.'
          : 'The microphone didn’t start properly. Try again.',
      );
      setState('idle');
    }
  }, []);

  const stop = useCallback(async () => {
    try {
      await ForefeltSpeech.stopAsync();
    } catch {
      setError('That transcription didn’t finish properly. You can keep typing.');
      setState('idle');
    }
  }, []);

  const cancel = useCallback(async () => {
    await ForefeltSpeech.cancelAsync().catch(() => undefined);
    setState('idle');
  }, []);

  return {
    state,
    error,
    permissionDenied,
    start,
    stop,
    cancel,
    openSettings: () => Linking.openSettings(),
  };
}
