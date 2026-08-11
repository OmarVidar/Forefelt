import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import { radius, space, type } from '@/design/tokens';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useLiveRehearsalSession } from '@/features/rehearsal/hooks/use-live-rehearsal-session';
import { saveRehearsalContext } from '@/features/rehearsal/training-repository';
import { useSituationDraft } from '@/features/situation/situation-draft-provider';
import { BeyondPresenceVideoSurface } from '@/features/visual-rehearsal/providers/beyond-presence/beyond-presence-video-surface';
import { useBeyondPresenceSession } from '@/features/visual-rehearsal/providers/beyond-presence/use-beyond-presence-session';
import { resolveVisualScenario } from '@/features/visual-rehearsal/scenario/visual-scenario-resolver';
import { rehearsalHaptic, selectionHaptic } from '@/lib/haptics';
import { analytics } from '@/services/analytics';

import ForefeltSpeech from '../../../modules/forefelt-speech';

type MicrophonePermissionState = 'checking' | 'granted' | 'denied';

export default function VideoRehearsalScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { ownerKey } = useEntrySession();
  const { interpretation } = useSituationDraft();
  const visualScenario = useMemo(
    () => (interpretation ? resolveVisualScenario(interpretation, width) : null),
    [interpretation, width],
  );
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [microphonePermission, setMicrophonePermission] =
    useState<MicrophonePermissionState>('checking');
  const intentionalExit = useRef(false);
  const visualHuman = useBeyondPresenceSession({
    simulationToken: interpretation?.simulationToken,
    behavior: visualScenario?.behavior ?? fallbackBehavior,
  });
  const {
    appState,
    end: endSession,
    ending,
    error,
    muted,
    sessionState,
    stageTrace,
    time,
    toggleMute,
  } = useLiveRehearsalSession({
    mode: 'video',
    // The avatar transport can touch iOS media state while negotiating. Start the
    // proven native Gemini duplex path only after that negotiation settles so
    // ForefeltSpeech is the final owner of the microphone audio session.
    enabled: microphonePermission === 'granted' && visualHuman.ready,
    onActorAudioChunk: visualHuman.pushActorAudio,
    onActorInterrupted: visualHuman.interruptActor,
    onActorTurnComplete: visualHuman.completeActorTurn,
  });

  useEffect(() => {
    let active = true;
    void ForefeltSpeech.requestMicrophonePermissionAsync()
      .then((granted) => {
        if (active) setMicrophonePermission(granted ? 'granted' : 'denied');
      })
      .catch(() => {
        if (active) setMicrophonePermission('denied');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (!intentionalExit.current) analytics.track('video_rehearsal_abandoned');
    };
  }, []);

  useEffect(() => {
    if (!ownerKey || !visualHuman.visualVariantId) return;
    void saveRehearsalContext(ownerKey, {
      rehearsalMode: 'video',
      humanIdentityId: visualScenario?.participants[0]?.id,
      humanSeed: visualScenario?.seed,
      environmentId: visualScenario?.environment.id,
      visualProvider: 'beyond_presence',
      visualVariantId: visualHuman.visualVariantId,
    }).catch(() => undefined);
  }, [ownerKey, visualHuman.visualVariantId, visualScenario]);

  const end = async () => {
    if (ending) return;
    intentionalExit.current = true;
    rehearsalHaptic();
    await endSession();
    await visualHuman.stop();
    router.replace('/rehearsal/result' as Href);
  };

  const fallbackToVoice = async () => {
    intentionalExit.current = true;
    analytics.track('video_fallback_to_voice');
    await endSession();
    await visualHuman.stop();
    router.replace('/rehearsal/ready' as Href);
  };

  if (!interpretation || !visualScenario) {
    return (
      <Screen contentStyle={styles.missing} style={styles.missingCanvas}>
        <StatusBar style="light" />
        <Text style={styles.missingTitle}>This visual rehearsal needs a fresh setup.</Text>
        <CallControl icon={icons.phoneDown} label="Go back" onPress={() => router.replace('/rehearsal/ready')} />
      </Screen>
    );
  }

  const stateLabel = visualHuman.state === 'failed'
    ? 'VIDEO UNAVAILABLE'
    : !visualHuman.ready
    ? 'CONNECTING'
    : microphonePermission === 'checking'
      ? 'OPENING MICROPHONE'
      : microphonePermission === 'denied'
        ? 'MICROPHONE OFF'
    : muted
    ? 'MUTED'
    : sessionState === 'speaking'
      ? `${interpretation.counterpartName.toUpperCase()} IS SPEAKING`
      : sessionState === 'hearing'
        ? 'LISTENING'
        : sessionState === 'thinking'
          ? 'THINKING'
      : sessionState === 'listening'
        ? 'SPEAK WHEN READY'
        : sessionState === 'connecting'
          ? preparationLabel(stageTrace)
          : 'CALL ENDED';
  const cameraGranted = permission?.granted === true;
  const cameraUnavailable = permission !== null && !cameraGranted;
  const microphoneDenied = microphonePermission === 'denied';
  const cameraActive = cameraGranted && cameraEnabled && appState === 'active';

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <View style={styles.callSurface}>
        <BeyondPresenceVideoSurface
          environment={visualScenario.environment}
          qualityTier={visualScenario.qualityTier}
          streamURL={visualHuman.streamURL}
        />

        <View
          style={[
            styles.topOverlay,
            {
              top: insets.top + space.sm,
              left: insets.left + space.lg,
              right: insets.right + space.lg,
            },
          ]}>
          <View>
            <Text style={styles.callName}>{interpretation.counterpartName}</Text>
            <Text accessibilityLiveRegion="polite" style={styles.callState}>{stateLabel}</Text>
          </View>
          <Text style={styles.time}>{time}</Text>
        </View>

        {visualHuman.state === 'connecting' || (visualHuman.ready && sessionState === 'connecting') ? (
          <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(220)} style={styles.connecting}>
            <View style={styles.connectingRule} />
            <Text style={styles.connectingText}>
              {!visualHuman.ready ? `BRINGING ${interpretation.counterpartName.toUpperCase()} IN` : preparationLabel(stageTrace)}
            </Text>
          </Animated.View>
        ) : null}

        <View
          style={[
            styles.selfView,
            {
              right: insets.right + space.md,
              bottom: insets.bottom + 126,
            },
            !cameraActive && styles.selfViewInactive,
          ]}>
          {cameraActive ? (
            <CameraView
              active={cameraActive}
              animateShutter={false}
              facing="front"
              mirror
              mode="picture"
              onCameraReady={() => setCameraReady(true)}
              onMountError={() => {
                setCameraReady(false);
                setCameraError('Your camera preview stopped. The rehearsal is still live.');
              }}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={styles.cameraPlaceholder}>
              <ForefeltIcon color="rgba(255,255,255,0.72)" name={icons.videoOff} size={22} />
              <Text style={styles.youLabel}>YOU</Text>
            </View>
          )}
          {cameraActive && !cameraReady ? <View style={styles.cameraPreparing} /> : null}
          <View style={styles.selfBadge}><Text style={styles.selfBadgeText}>YOU</Text></View>
        </View>

        {(cameraUnavailable || microphoneDenied || cameraError || error || visualHuman.error) ? (
          <View
            style={[
              styles.issueCard,
              {
                left: insets.left + space.md,
                bottom: insets.bottom + 126,
              },
            ]}>
            <Text style={styles.issueText}>
              {microphoneDenied
                ? 'Microphone access is needed for the conversation.'
                : visualHuman.error ?? error ?? cameraError ?? 'Camera access is off. The rehearsal can continue without self-view.'}
            </Text>
            <View style={styles.issueActions}>
              {visualHuman.state === 'failed' ? (
                <Pressable onPress={visualHuman.retry}><Text style={styles.issueAction}>Try again</Text></Pressable>
              ) : null}
              {cameraUnavailable ? (
                permission?.canAskAgain ? (
                  <Pressable onPress={() => void requestPermission()}><Text style={styles.issueAction}>Enable camera</Text></Pressable>
                ) : (
                  <Pressable onPress={() => void Linking.openSettings()}><Text style={styles.issueAction}>Open settings</Text></Pressable>
                )
              ) : null}
              {microphoneDenied ? (
                <Pressable onPress={() => void Linking.openSettings()}>
                  <Text style={styles.issueAction}>Microphone settings</Text>
                </Pressable>
              ) : null}
              {(cameraUnavailable || visualHuman.state === 'failed') ? (
                <Pressable onPress={() => void fallbackToVoice()}><Text style={styles.issueAction}>Use Voice Call</Text></Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={[styles.controls, { bottom: insets.bottom + space.md }]}>
          <CallControl
            active={!muted}
            disabled={microphonePermission !== 'granted' || sessionState === 'connecting' || sessionState === 'ended'}
            icon={muted ? icons.microphoneOff : icons.microphone}
            label={muted ? 'Unmute' : 'Mute'}
            onPress={() => void toggleMute()}
          />
          <CallControl
            active={cameraEnabled}
            icon={cameraEnabled ? icons.video : icons.videoOff}
            label={cameraEnabled ? 'Camera off' : 'Camera on'}
            onPress={() => {
              selectionHaptic();
              setCameraEnabled((value) => !value);
              setCameraReady(false);
            }}
          />
          <CallControl
            destructive
            disabled={ending}
            icon={icons.phoneDown}
            label="End"
            onPress={() => void end()}
          />
        </View>
      </View>
    </View>
  );
}

function CallControl({
  icon,
  label,
  onPress,
  active = false,
  destructive = false,
  disabled = false,
}: {
  icon: typeof icons[keyof typeof icons];
  label: string;
  onPress: () => void;
  active?: boolean;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.controlWrap, disabled && styles.disabled, pressed && styles.pressed]}>
      <View style={[styles.control, active && styles.controlActive, destructive && styles.controlEnd]}>
        <ForefeltIcon
          color={active || destructive ? '#090909' : '#FFFFFF'}
          name={icon}
          size={22}
        />
      </View>
      <Text style={styles.controlLabel}>{label}</Text>
    </Pressable>
  );
}

function preparationLabel(stage: string) {
  if (stage.includes('setup')) return 'BRINGING THEM IN';
  if (stage.includes('audio')) return 'OPENING THE ROOM';
  if (stage.includes('websocket')) return 'CONNECTING';
  return 'PREPARING YOUR REHEARSAL';
}

const fallbackBehavior = {
  engagement: 0.5,
  warmth: 0.5,
  confidence: 0.5,
  patience: 0.5,
  attention: 0.7,
  amusement: 0,
  skepticism: 0,
  discomfort: 0,
  distraction: 0,
  speaking: false,
  listening: false,
  expression: 'neutral' as const,
  gazeTarget: 'user' as const,
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#050505' },
  callSurface: { flex: 1, overflow: 'hidden', backgroundColor: '#111111' },
  topOverlay: {
    position: 'absolute',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  callName: { ...type.bodyStrong, color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 8 },
  callState: { ...type.eyebrow, color: 'rgba(255,255,255,0.65)', marginTop: 4 },
  time: { ...type.caption, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  connecting: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.24)' },
  connectingRule: { width: 28, height: 1, backgroundColor: '#FFFFFF', marginBottom: space.md },
  connectingText: { ...type.eyebrow, color: '#FFFFFF' },
  selfView: {
    position: 'absolute',
    width: 104,
    height: 142,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#191919',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  selfViewInactive: { borderColor: 'rgba(255,255,255,0.16)' },
  cameraPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  cameraPreparing: { position: 'absolute', inset: 0, backgroundColor: '#171717' },
  youLabel: { ...type.eyebrow, color: 'rgba(255,255,255,0.55)' },
  selfBadge: { position: 'absolute', left: 8, bottom: 7, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 },
  selfBadgeText: { ...type.eyebrow, color: '#FFFFFF', fontSize: 8 },
  issueCard: { position: 'absolute', right: 132, padding: space.md, borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.65)', gap: space.sm },
  issueText: { ...type.caption, color: '#FFFFFF' },
  issueActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  issueAction: { ...type.caption, color: '#FFFFFF', textDecorationLine: 'underline' },
  controls: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: space.xl },
  controlWrap: { minWidth: 64, alignItems: 'center', gap: 7 },
  control: { width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(15,15,15,0.72)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.28)', alignItems: 'center', justifyContent: 'center' },
  controlActive: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  controlEnd: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  controlLabel: { ...type.caption, color: '#FFFFFF', fontSize: 11 },
  disabled: { opacity: 0.38 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  missingCanvas: { backgroundColor: '#050505' },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl, padding: space.xl, backgroundColor: '#050505' },
  missingTitle: { ...type.title, color: '#FFFFFF', textAlign: 'center' },
});
