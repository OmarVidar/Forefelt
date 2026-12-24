import { CameraView, type CameraCapturedPicture, type CameraType, type FlashMode } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { opacity, radius, space, type } from '@/design/tokens';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { selectionHaptic } from '@/lib/haptics';

type Props = {
  onCancel: () => void;
  onCapture: (photo: CameraCapturedPicture) => void;
  onPhotos?: () => void;
};

export function AskCameraCapture({ onCancel, onCapture, onPhotos }: Props) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const camera = useRef<CameraView>(null);
  const capturingRef = useRef(false);
  const mountedRef = useRef(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [screenFlashActive, setScreenFlashActive] = useState(false);
  const shutterBlink = useSharedValue(0);

  const flashEnabled = flash !== 'off';
  const torchEnabled = facing === 'back' && flashEnabled && cameraReady && !cameraError;
  const flashAvailable = cameraReady && !cameraError;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelAnimation(shutterBlink);
    };
  }, [shutterBlink]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [onCancel]);

  const shutterBlinkStyle = useAnimatedStyle(() => ({
    opacity: shutterBlink.value,
  }));

  const capture = async () => {
    if (capturingRef.current || !cameraReady || cameraError) return;
    capturingRef.current = true;
    setCapturing(true);
    selectionHaptic();

    if (!reducedMotion) {
      shutterBlink.set(
        withSequence(
          withTiming(0.36, { duration: 35 }),
          withTiming(0, { duration: 85 }),
        ),
      );
    }

    const useFrontScreenFlash = facing === 'front' && flashEnabled;
    try {
      if (useFrontScreenFlash) {
        setScreenFlashActive(true);
        await new Promise((resolve) => setTimeout(resolve, 75));
        if (!mountedRef.current) return;
      }
      // skipProcessing: true writes CameraX/AVCapture's hardware-encoded JPEG
      // directly to cache (~15ms) instead of doing a multi-second CPU Bitmap
      // decode + re-encode. EXIF orientation & downscaling are normalized off
      // the UI path in media.ts while the preview displays instantaneously.
      const photo = await camera.current?.takePictureAsync({
        quality: 0.86,
        imageType: 'jpg',
        shutterSound: false,
        skipProcessing: true,
      });
      if (!mountedRef.current) return;
      if (photo) onCapture(photo);
    } catch {
      if (mountedRef.current) {
        Alert.alert('Couldn’t take that photo', 'Try again.');
      }
    } finally {
      if (mountedRef.current) {
        if (useFrontScreenFlash) {
          setScreenFlashActive(false);
        }
        capturingRef.current = false;
        setCapturing(false);
      }
    }
  };

  const toggleFlash = () => {
    selectionHaptic();
    setFlash((value) => (
      value === 'off' ? (facing === 'front' ? 'screen' : 'on') : 'off'
    ));
  };

  const switchCamera = () => {
    selectionHaptic();
    setCameraReady(false);
    setCameraError(null);
    setScreenFlashActive(false);
    setFlash('off');
    setFacing((value) => (value === 'back' ? 'front' : 'back'));
  };

  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeIn.duration(95)}
      style={styles.root}>
      <StatusBar style="light" />
      <CameraView
        ref={camera}
        animateShutter={false}
        enableTorch={torchEnabled}
        facing={facing}
        flash={facing === 'front' && Platform.OS === 'android' ? 'off' : flash}
        mode="picture"
        onCameraReady={() => {
          setCameraError(null);
          setCameraReady(true);
        }}
        onMountError={() => {
          setCameraReady(false);
          setCameraError('The camera could not start. Close it and try again.');
        }}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={styles.shade} />
      <Animated.View
        pointerEvents="none"
        style={[styles.shutterFlashOverlay, shutterBlinkStyle]}
      />
      {screenFlashActive ? (
        <View pointerEvents="none" style={styles.screenFlashOverlay} />
      ) : null}
      <View style={[styles.topControls, { paddingTop: insets.top + space.sm }]}>
        <CameraAction accessibilityLabel="Close camera" icon={icons.close} label="Close" onPress={onCancel} />
        <View style={styles.topRight}>
          <CameraAction
            accessibilityLabel={flashEnabled ? 'Turn flash off' : 'Turn flash on'}
            disabled={!flashAvailable}
            icon={flashEnabled ? icons.flashOn : icons.flashOff}
            label={flashEnabled ? 'On' : 'Off'}
            onPress={toggleFlash}
            selected={flashEnabled}
          />
        </View>
      </View>
      <View style={[styles.bottomControls, { paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.controlSlot}>
          {onPhotos ? (
            <CameraAction accessibilityLabel="Choose from photos" icon={icons.photo} label="Photos" onPress={onPhotos} />
          ) : null}
        </View>
        <Pressable
          accessibilityLabel="Take photo"
          accessibilityRole="button"
          accessibilityState={{ disabled: capturing || !cameraReady || Boolean(cameraError) }}
          disabled={capturing || !cameraReady || Boolean(cameraError)}
          onPress={() => void capture()}
          style={({ pressed }) => [
            styles.shutter,
            (pressed || capturing || !cameraReady || cameraError) && styles.pressed,
          ]}>
          <View style={styles.shutterInner} />
        </Pressable>
        <View style={[styles.controlSlot, styles.controlSlotEnd]}>
          <CameraAction
            accessibilityLabel="Switch camera"
            disabled={!cameraReady || Boolean(cameraError)}
            icon={icons.cameraSwitch}
            onPress={switchCamera}
          />
        </View>
      </View>
      {cameraError ? (
        <View pointerEvents="none" style={styles.errorBanner}>
          <Text accessibilityLiveRegion="polite" style={styles.errorText}>{cameraError}</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

function CameraAction({
  accessibilityLabel,
  icon,
  label,
  onPress,
  disabled = false,
  selected = false,
}: {
  accessibilityLabel: string;
  icon?: (typeof icons)[keyof typeof icons];
  label?: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        selected && styles.actionSelected,
        (pressed || disabled) && styles.pressed,
      ]}>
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
  shutterFlashOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000000',
    zIndex: 14,
  },
  screenFlashOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#FFFDF8',
    zIndex: 15,
  },
  topControls: {
    position: 'absolute',
    top: 0,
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
  controlSlot: {
    width: 96,
    height: 44,
    alignItems: 'flex-start',
  },
  controlSlotEnd: {
    alignItems: 'flex-end',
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
  actionSelected: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  errorBanner: {
    position: 'absolute',
    top: '46%',
    left: space.xl,
    right: space.xl,
    alignItems: 'center',
  },
  errorText: {
    ...type.caption,
    color: '#FFFFFF',
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.58)',
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
});
