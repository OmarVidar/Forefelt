import { CameraView, type CameraCapturedPicture, type CameraType, type FlashMode } from 'expo-camera';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { opacity, radius, space, type } from '@/design/tokens';

type Props = {
  onCancel: () => void;
  onCapture: (photo: CameraCapturedPicture) => void;
  onPhotos?: () => void;
};

export function AskCameraCapture({ onCancel, onCapture, onPhotos }: Props) {
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const [capturing, setCapturing] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');

  const capture = async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const photo = await camera.current?.takePictureAsync({
        quality: 0.92,
        imageType: 'jpg',
        skipProcessing: false,
      });
      if (photo) onCapture(photo);
    } catch {
      Alert.alert('Couldn’t take that photo', 'Try again.');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <View style={styles.root}>
      <CameraView
        ref={camera}
        facing={facing}
        flash={flash}
        mode="picture"
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={styles.shade} />
      <View style={[styles.topControls, { paddingTop: insets.top + space.sm }]}>
        <CameraAction accessibilityLabel="Close camera" icon={icons.close} label="Close" onPress={onCancel} />
        <View style={styles.topRight}>
          <CameraAction
            accessibilityLabel="Toggle flash"
            label={flash === 'off' ? 'Flash' : 'Auto'}
            onPress={() => setFlash((value) => (value === 'off' ? 'auto' : 'off'))}
          />
        </View>
      </View>
      <View style={[styles.bottomControls, { paddingBottom: insets.bottom + space.lg }]}>
        {onPhotos ? (
          <CameraAction accessibilityLabel="Choose from photos" icon={icons.photo} label="Photos" onPress={onPhotos} />
        ) : (
          <View style={styles.controlPlaceholder} />
        )}
        <Pressable
          accessibilityLabel="Take photo"
          accessibilityRole="button"
          disabled={capturing}
          onPress={() => void capture()}
          style={({ pressed }) => [
            styles.shutter,
            (pressed || capturing) && styles.pressed,
          ]}>
          <View style={styles.shutterInner} />
        </Pressable>
        <CameraAction
          accessibilityLabel="Switch camera"
          icon={icons.cameraSwitch}
          onPress={() => setFacing((value) => (value === 'back' ? 'front' : 'back'))}
        />
      </View>
    </View>
  );
}

function CameraAction({
  accessibilityLabel,
  icon,
  label,
  onPress,
}: {
  accessibilityLabel: string;
  icon?: (typeof icons)[keyof typeof icons];
  label?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
      {icon ? <ForefeltIcon color="#FFFFFF" name={icon} size={18} /> : null}
      {label ? <Text style={styles.actionLabel}>{label}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000000',
    zIndex: 20,
  },
  shade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  topControls: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topRight: {
    flexDirection: 'row',
    gap: space.sm,
  },
  action: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  actionLabel: {
    ...type.caption,
    color: '#FFFFFF',
  },
  bottomControls: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  controlPlaceholder: {
    width: 76,
    height: 44,
  },
  shutter: {
    width: 78,
    height: 78,
    borderRadius: radius.pill,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
