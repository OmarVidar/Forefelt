import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, type ColorValue } from 'react-native';

type ForefeltIconProps = {
  name: SymbolViewProps['name'];
  color: ColorValue;
  size?: number;
  weight?: SymbolViewProps['weight'];
};

export const icons = {
  appearance: { ios: 'circle.lefthalf.filled', android: 'contrast', web: 'contrast' },
  arrowRight: { ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' },
  arrowUp: { ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' },
  back: { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' },
  camera: { ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' },
  cameraSwitch: { ios: 'arrow.triangle.2.circlepath.camera', android: 'flip_camera_ios', web: 'flip_camera_ios' },
  check: { ios: 'checkmark', android: 'check', web: 'check' },
  chevronRight: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
  info: { ios: 'info.circle', android: 'info', web: 'info' },
  more: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' },
  history: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
  lock: { ios: 'lock.fill', android: 'lock', web: 'lock' },
  photo: { ios: 'photo.on.rectangle', android: 'photo_library', web: 'photo_library' },
  microphone: { ios: 'mic.fill', android: 'mic', web: 'mic' },
  microphoneOff: { ios: 'mic.slash.fill', android: 'mic_off', web: 'mic_off' },
  video: { ios: 'video.fill', android: 'videocam', web: 'videocam' },
  videoOff: { ios: 'video.slash.fill', android: 'videocam_off', web: 'videocam_off' },
  phoneDown: { ios: 'phone.down.fill', android: 'call_end', web: 'call_end' },
  privacy: { ios: 'hand.raised', android: 'privacy_tip', web: 'privacy_tip' },
  stop: { ios: 'stop.fill', android: 'stop', web: 'stop' },
  swap: { ios: 'arrow.left.arrow.right', android: 'swap_horiz', web: 'swap_horiz' },
  waveform: { ios: 'waveform', android: 'graphic_eq', web: 'graphic_eq' },
} as const satisfies Record<string, SymbolViewProps['name']>;

export function ForefeltIcon({ name, color, size = 22, weight = 'medium' }: ForefeltIconProps) {
  return (
    <SymbolView
      name={name}
      tintColor={color}
      type="monochrome"
      weight={weight}
      style={[styles.icon, { width: size, height: size }]}
    />
  );
}

const styles = StyleSheet.create({
  icon: {
    flexShrink: 0,
  },
});
