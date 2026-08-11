import { router, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/core/button';
import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useLiveRehearsalSession } from '@/features/rehearsal/hooks/use-live-rehearsal-session';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';

export default function LiveRehearsalScreen() {
  const { colors } = useForefeltTheme();
  const { interpretation } = useSituationDraft();
  const {
    end: endSession,
    ending,
    error,
    muted,
    sessionState,
    stageTrace,
    time,
    toggleMute,
  } = useLiveRehearsalSession({ mode: 'voice' });

  const end = async () => {
    if (ending) return;
    await endSession();
    router.replace('/rehearsal/result' as Href);
  };
  const stateLabel = muted
    ? 'MUTED'
    : sessionState === 'speaking'
      ? `${interpretation?.counterpartName ?? 'ACTOR'} IS SPEAKING`
      : sessionState === 'hearing'
        ? 'LISTENING'
        : sessionState === 'thinking'
          ? 'THINKING'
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
