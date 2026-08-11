import { ImageBackground, StyleSheet, View, type ImageSourcePropType } from 'react-native';

import type {
  EnvironmentConfig,
  SceneType,
  VisualQualityTier,
} from '@/features/visual-rehearsal/types';

const environmentPlates: Record<SceneType, ImageSourcePropType> = {
  cozy_cafe: require('../../../../assets/environments/cozy-cafe.png'),
  restaurant: require('../../../../assets/environments/cozy-cafe.png'),
  upscale_restaurant: require('../../../../assets/environments/cozy-cafe.png'),
  office: require('../../../../assets/environments/interview-room.png'),
  interview_room: require('../../../../assets/environments/interview-room.png'),
  home_living_room: require('../../../../assets/environments/quiet-room.png'),
  party: require('../../../../assets/environments/party.png'),
  university: require('../../../../assets/environments/quiet-room.png'),
  gym: require('../../../../assets/environments/gym.png'),
  outdoor: require('../../../../assets/environments/quiet-room.png'),
  professional_video_call: require('../../../../assets/environments/interview-room.png'),
  casual_video_call: require('../../../../assets/environments/quiet-room.png'),
};

export function EnvironmentRenderer({
  environment,
  qualityTier,
}: {
  environment: EnvironmentConfig;
  qualityTier: VisualQualityTier;
}) {
  return (
    <ImageBackground
      accessibilityElementsHidden
      blurRadius={qualityTier === 'performance' ? 1 : 2.5}
      importantForAccessibility="no-hide-descendants"
      resizeMode="cover"
      source={environmentPlates[environment.sceneType]}
      style={styles.fill}>
      <View
        style={[
          styles.atmosphere,
          {
            backgroundColor: environment.palette.shadow,
            opacity: environment.timeOfDay === 'day' ? 0.12 : 0.23,
          },
        ]}
      />
      <View style={styles.topShade} />
      <View style={styles.bottomShade} />
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', inset: 0, overflow: 'hidden' },
  atmosphere: { position: 'absolute', inset: 0 },
  topShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '24%',
    backgroundColor: 'rgba(0,0,0,0.16)',
  },
  bottomShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '35%',
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
});
