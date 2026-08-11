import { RTCView } from '@livekit/react-native-webrtc';
import { StyleSheet, View } from 'react-native';

import { EnvironmentRenderer } from '@/features/visual-rehearsal/renderer/environment-renderer';
import type { EnvironmentConfig, VisualQualityTier } from '@/features/visual-rehearsal/types';

export function BeyondPresenceVideoSurface({
  streamURL,
  environment,
  qualityTier,
}: {
  streamURL: string | null;
  environment: EnvironmentConfig;
  qualityTier: VisualQualityTier;
}) {
  return (
    <View accessibilityLabel="Simulated rehearsal partner video" style={styles.surface}>
      <EnvironmentRenderer environment={environment} qualityTier={qualityTier} />
      {streamURL ? (
        <RTCView
          objectFit="cover"
          streamURL={streamURL}
          style={StyleSheet.absoluteFill}
          zOrder={0}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  surface: { flex: 1, overflow: 'hidden', backgroundColor: '#0B0B0B' },
});
