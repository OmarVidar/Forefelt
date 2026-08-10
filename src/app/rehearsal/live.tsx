import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { GeminiLiveSession } from '@/features/rehearsal/services/gemini-live';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';

type SessionState = 'connecting' | 'listening' | 'speaking' | 'ended';

export default function LiveRehearsalScreen() {
  const { colors } = useForefeltTheme();
  const { interpretation } = useSituationDraft();
  const { takeLiveToken, setTurns } = useRehearsal();
  const [provisioning] = useState(() => takeLiveToken());
  const [stageTrace, setStageTrace] = useState<string>('Initializing');
  const [sessionState, setSessionState] = useState<SessionState>(
    provisioning ? 'connecting' : 'ended',
  );
  const [muted, setMuted] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(
    provisioning ? null : 'This rehearsal needs a fresh connection.',
  );
  const [seconds, setSeconds] = useState(0);
  const sessionRef = useRef<GeminiLiveSession | null>(null);

  useEffect(() => {
    if (!provisioning) {
      return;
    }

    const session = new GeminiLiveSession(provisioning, {
      onState: setSessionState,
      onTurns: setTurns,
      onError: setError,
      onStageTrace: setStageTrace,
    });
    sessionRef.current = session;
    try {
      session.start();
    } catch {
      queueMicrotask(() => {
        setError('The rehearsal connection could not open.');
        setSessionState('ended');
      });
    }

    return () => {
      sessionRef.current = null;
      void session.end();
    };
  }, [provisioning, setTurns]);

  useEffect(() => {
    if (sessionState === 'connecting' || sessionState === 'ended') return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [sessionState]);

  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    await sessionRef.current?.setMuted(next).catch(() => {
      setMuted(!next);
      setError('Mute could not be changed.');
    });
  };

  const end = async () => {
    if (ending) return;
    setEnding(true);
    const completedTurns = await sessionRef.current?.end();
    if (completedTurns) setTurns(completedTurns);
    router.replace('/rehearsal/result' as Href);
  };

  const minutes = Math.floor(seconds / 60);
  const time = `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
  const stateLabel = muted
    ? 'MUTED'
    : sessionState === 'speaking'
      ? `${interpretation?.counterpartName ?? 'ACTOR'} IS SPEAKING`
      : sessionState === 'listening'
        ? 'SPEAK WHEN READY'
        : sessionState === 'connecting'
          ? `CONNECTING (${stageTrace})`
          : 'ENDED';

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <Text style={[styles.topLabel, { color: colors.textSecondary }]}>LIVE REHEARSAL</Text>
        <Text style={[styles.time, { color: colors.textSecondary }]}>{time}</Text>
      </View>

      <View style={styles.presence}>
        <View style={[styles.presenceCore, { backgroundColor: colors.inverse }]}>
          <ForefeltIcon color={colors.inverseText} name={icons.waveform} size={30} />
        </View>
        <Text style={[styles.name, { color: colors.text }]}>
          {(interpretation?.counterpartName ?? 'YOUR ACTOR').toUpperCase()}
        </Text>
        <Text accessibilityLiveRegion="polite" style={[styles.state, { color: colors.textSecondary }]}>
          {stateLabel}
        </Text>
        {error ? (
          <Text accessibilityLiveRegion="assertive" style={[styles.error, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
      </View>

      <View style={styles.controls}>
        <Button
          disabled={sessionState === 'connecting' || sessionState === 'ended'}
          label={muted ? 'Unmute' : 'Mute'}
          onPress={() => void toggleMute()}
          showArrow={false}
          variant="secondary"
        />
        <Button
          label={sessionState === 'ended' ? 'Continue' : 'End rehearsal'}
          loading={ending}
          onPress={() => void end()}
          showArrow={false}
          variant="destructive"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.md,
    paddingBottom: space.md,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topLabel: { ...type.eyebrow },
  time: { ...type.caption },
  presence: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
  },
  presenceCore: {
    width: 106,
    height: 106,
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xl,
  },
  name: { ...type.title, textAlign: 'center' },
  state: { ...type.eyebrow, textAlign: 'center' },
  error: { ...type.caption, textAlign: 'center', maxWidth: 320, marginTop: space.md },
  controls: { gap: space.sm },
});
