import { Camera } from 'expo-camera';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import ForefeltSpeech from '../../../modules/forefelt-speech';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { capabilities } from '@/config/env';
import { layout, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useActiveVoiceCall } from '@/features/rehearsal/active-voice-call-provider';
import { loadNotifications } from '@/features/rehearsal/notifications-client';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { saveRehearsalContext } from '@/features/rehearsal/training-repository';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { CallModeCard } from '@/features/visual-rehearsal/components/call-mode-card';
import { resolveVisualScenario } from '@/features/visual-rehearsal/scenario/visual-scenario-resolver';
import type { RehearsalMode } from '@/features/visual-rehearsal/types';
import { analytics } from '@/services/analytics';
import { forefeltApi } from '@/services/forefelt-api';

export default function RehearsalReadyScreen() {
  const { colors } = useForefeltTheme();
  const { width, height } = useWindowDimensions();
  const { ownerKey } = useEntrySession();
  const { interpretation } = useSituationDraft();
  const { prepareLiveToken } = useRehearsal();
  const voiceCall = useActiveVoiceCall();
  const [loadingMode, setLoadingMode] = useState<RehearsalMode | null>(null);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const visualScenario = useMemo(
    () => (interpretation ? resolveVisualScenario(interpretation, width) : null),
    [interpretation, width],
  );
  const compact = height < 740;
  const rehearsalPerson = visualScenario?.participants[0];

  const begin = async (mode: RehearsalMode) => {
    if (!interpretation?.simulationToken || loadingMode) return;
    setLoadingMode(mode);
    setError(null);

    try {
      const microphoneGranted =
        Platform.OS === 'android'
          ? (await Camera.requestMicrophonePermissionsAsync()).granted
          : await ForefeltSpeech.requestMicrophonePermissionAsync();

      if (!microphoneGranted) {
        setError('Microphone access is needed for a spoken rehearsal.');
        return;
      }

      if (mode === 'video') {
        const cameraPermission = await Camera.requestCameraPermissionsAsync();
        if (!cameraPermission.granted) {
          setCameraDenied(true);
          analytics.track('camera_permission_denied');
          setError('Camera access is off. Voice Call is still ready.');
          return;
        }
      }

      if (voiceCall.active) {
        await voiceCall.endCall({ navigateToResult: false });
      }

      if (mode === 'voice' && Platform.OS === 'android') {
        try {
          const Notifications = await loadNotifications();
          if (Notifications) {
            const current = await Notifications.getPermissionsAsync();
            if (current.status === 'undetermined') {
              await Notifications.requestPermissionsAsync();
            }
          }
        } catch {
          // Never block starting a voice call if notifications are unavailable.
        }
      }

      const token = await forefeltApi.issueLiveToken({
        simulationToken: interpretation.simulationToken,
        locale: 'en-US',
        difficulty: 'standard',
      });

      if (mode === 'voice') {
        voiceCall.startCall(token, {
          counterpartName: interpretation.counterpartName?.trim() || 'Your Actor',
          counterpartRole: interpretation.counterpartRole?.trim() || 'Voice rehearsal',
          ambientTint: visualScenario?.environment.palette.midground ?? '#2C2A27',
        });
      } else {
        prepareLiveToken(token);
      }
      analytics.track('rehearsal_mode_selected', { mode });

      if (ownerKey && visualScenario) {
        await saveRehearsalContext(ownerKey, {
          rehearsalMode: mode,
          humanIdentityId: visualScenario.participants[0]?.id,
          humanSeed: visualScenario.seed,
          environmentId: visualScenario.environment.id,
        }).catch(() => undefined);
      }

      router.push((mode === 'video' ? '/rehearsal/video' : '/rehearsal/live') as Href);
    } catch {
      setError('The rehearsal could not start. Your situation is still here.');
    } finally {
      setLoadingMode(null);
    }
  };

  if (!interpretation || !visualScenario) {
    return (
      <Screen contentStyle={styles.screen}>
        <BackButton onPress={() => router.replace('/(tabs)/practice')} />
        <View style={styles.missingState}>
          <Text style={[styles.missingTitle, { color: colors.text }]}>That situation needs shaping first.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Your words are still safe. Start again from Practice.</Text>
        </View>
        <Button label="Back to Practice" onPress={() => router.replace('/(tabs)/practice')} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topLabel, { color: colors.textSecondary }]}>YOUR REHEARSAL</Text>
      </View>

      <View style={[styles.identity, compact && styles.identityCompact]}>
        <Text style={[styles.identityLabel, { color: colors.textTertiary }]}>PRACTICING WITH</Text>
        <Text style={[styles.name, { color: colors.text }]}>{interpretation.counterpartName}</Text>
        <Text style={[styles.context, { color: colors.textSecondary }]}>
          {interpretation.counterpartRole} · {sceneLabel(visualScenario.environment.sceneType)}
        </Text>
      </View>

      <View style={[styles.modeCopy, compact && styles.compactModeCopy]}>
        <Text style={[styles.modeTitle, { color: colors.text }]}>Choose how you enter it.</Text>
      </View>

      <View style={[styles.cards, compact && styles.cardsCompact]}>
        <CallModeCard
          compact={compact}
          disabled={
            !interpretation.simulationToken ||
            !capabilities.visualRehearsal ||
            Boolean(loadingMode)
          }
          loading={loadingMode === 'video'}
          mode="video"
          onPress={() => void begin('video')}
          palette={visualScenario.environment.palette}
          presentation={rehearsalPerson?.genderPresentation ?? 'neutral'}
          seed={rehearsalPerson?.seed ?? visualScenario.seed}
        />
        <CallModeCard
          compact={compact}
          disabled={!interpretation.simulationToken || Boolean(loadingMode)}
          loading={loadingMode === 'voice'}
          mode="voice"
          onPress={() => {
            if (cameraDenied) analytics.track('video_fallback_to_voice');
            void begin('voice');
          }}
          palette={visualScenario.environment.palette}
          presentation={rehearsalPerson?.genderPresentation ?? 'neutral'}
          seed={rehearsalPerson?.seed ?? visualScenario.seed}
        />
      </View>

      <View style={styles.footer}>
        {error ? (
          <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        {!capabilities.visualRehearsal ? (
          <Text style={[styles.availability, { color: colors.textSecondary }]}>Video Call isn’t available on this device. Voice Call still works.</Text>
        ) : null}
        {cameraDenied ? (
          <Button
            label="Camera settings"
            onPress={() => void Linking.openSettings()}
            showArrow={false}
            variant="quiet"
          />
        ) : null}
      </View>
    </Screen>
  );
}

function sceneLabel(sceneType: string) {
  return sceneType.replaceAll('_', ' ').replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.sm },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topLabel: { ...type.eyebrow },
  identity: { marginTop: space.xl },
  identityCompact: { marginTop: space.md },
  identityLabel: { ...type.eyebrow },
  name: { ...type.title, marginTop: space.xxs },
  context: { ...type.caption, marginTop: space.xxs },
  modeCopy: { paddingTop: space.xl, paddingBottom: space.md },
  compactModeCopy: { paddingTop: space.md, paddingBottom: space.sm },
  modeTitle: { ...type.bodyStrong },
  cards: { flex: 1, justifyContent: 'center', gap: space.sm },
  cardsCompact: { gap: space.xs },
  body: { ...type.body },
  footer: { gap: space.xs, paddingTop: space.xs },
  error: { ...type.caption, textAlign: 'center' },
  availability: { ...type.caption, textAlign: 'center' },
  missingState: { flex: 1, justifyContent: 'center', gap: space.md },
  missingTitle: { ...type.title },
});
