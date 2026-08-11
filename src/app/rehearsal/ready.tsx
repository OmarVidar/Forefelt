import { Camera } from 'expo-camera';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import ForefeltSpeech from '../../../modules/forefelt-speech';

import { BackButton } from '@/components/core/back-button';
import { Button } from '@/components/core/button';
import { Screen } from '@/components/core/screen';
import { capabilities } from '@/config/env';
import { layout, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { saveRehearsalContext } from '@/features/rehearsal/training-repository';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { EnvironmentRenderer } from '@/features/visual-rehearsal/renderer/environment-renderer';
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
  const [loadingMode, setLoadingMode] = useState<RehearsalMode | null>(null);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const visualScenario = useMemo(
    () => (interpretation ? resolveVisualScenario(interpretation, width) : null),
    [interpretation, width],
  );
  const compact = height < 740;

  const begin = async (mode: RehearsalMode) => {
    if (!interpretation?.simulationToken || loadingMode) return;
    setLoadingMode(mode);
    setError(null);

    try {
      const microphoneGranted = await ForefeltSpeech.requestMicrophonePermissionAsync();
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

      const token = await forefeltApi.issueLiveToken({
        simulationToken: interpretation.simulationToken,
        locale: 'en-US',
        difficulty: 'standard',
      });
      prepareLiveToken(token);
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
        <BackButton onPress={() => router.replace('/(tabs)')} />
        <View style={styles.missingState}>
          <Text style={[styles.missingTitle, { color: colors.text }]}>That situation needs shaping first.</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>Your words are still safe. Start again from Home.</Text>
        </View>
        <Button label="Go home" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.topLabel, { color: colors.textSecondary }]}>YOUR REHEARSAL</Text>
      </View>

      <View
        style={[
          styles.preview,
          compact && styles.compactPreview,
          { borderColor: colors.border },
        ]}>
        <EnvironmentRenderer
          environment={visualScenario.environment}
          qualityTier={visualScenario.qualityTier}
        />
        <View style={styles.previewAperture}>
          <View style={styles.previewApertureCore} />
        </View>
        <View style={styles.previewIdentity}>
          <Text style={styles.name}>{interpretation.counterpartName}</Text>
          <Text style={styles.context}>
            {interpretation.counterpartRole} · {sceneLabel(visualScenario.environment.sceneType)}
          </Text>
        </View>
        <View style={styles.liveIndicator}>
          <View style={styles.liveDot} />
          <Text style={styles.liveLabel}>VISUAL REHEARSAL</Text>
        </View>
      </View>

      <View style={[styles.modeCopy, compact && styles.compactModeCopy]}>
        <Text style={[styles.modeTitle, { color: colors.text }]}>Practice this face-to-face.</Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>Same person. Same Gemini rehearsal. More of the moment.</Text>
      </View>

      <View style={styles.footer}>
        {error ? (
          <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        <Button
          disabled={!interpretation.simulationToken || !capabilities.visualRehearsal}
          label="Video Call"
          loading={loadingMode === 'video'}
          onPress={() => void begin('video')}
        />
        {!capabilities.visualRehearsal ? (
          <Text style={[styles.availability, { color: colors.textSecondary }]}>Video Call isn’t available on this device. Voice Call still works.</Text>
        ) : null}
        <Button
          disabled={!interpretation.simulationToken}
          label="Voice Call"
          loading={loadingMode === 'voice'}
          onPress={() => {
            if (cameraDenied) analytics.track('video_fallback_to_voice');
            void begin('voice');
          }}
          showArrow={false}
          variant="secondary"
        />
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
  preview: {
    height: 300,
    marginTop: space.lg,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  compactPreview: { height: 240 },
  previewAperture: {
    position: 'absolute',
    alignSelf: 'center',
    top: '24%',
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.34)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  previewApertureCore: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  previewIdentity: { position: 'absolute', left: space.lg, bottom: space.lg },
  name: { ...type.title, color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 10 },
  context: { ...type.caption, color: 'rgba(255,255,255,0.72)', marginTop: space.xxs },
  liveIndicator: {
    position: 'absolute',
    right: space.md,
    top: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.34)',
  },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF' },
  liveLabel: { ...type.eyebrow, fontSize: 9, color: '#FFFFFF' },
  modeCopy: { flex: 1, justifyContent: 'center', gap: space.sm, paddingVertical: space.md },
  compactModeCopy: { paddingVertical: space.sm },
  modeTitle: { ...type.title },
  body: { ...type.body },
  footer: { gap: space.sm },
  error: { ...type.caption, textAlign: 'center' },
  availability: { ...type.caption, textAlign: 'center' },
  missingState: { flex: 1, justifyContent: 'center', gap: space.md },
  missingTitle: { ...type.title },
});
