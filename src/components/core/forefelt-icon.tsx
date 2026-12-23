import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, type ColorValue } from 'react-native';

import { resolveForefeltSymbolWeight } from '@/components/core/forefelt-symbol-weight';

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
  attachment: { ios: 'paperclip', android: 'attach_file', web: 'attach_file' },
  back: { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' },
  bell: { ios: 'bell.fill', android: 'notifications', web: 'notifications' },
  camera: { ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' },
  cameraSwitch: { ios: 'arrow.triangle.2.circlepath.camera', android: 'flip_camera_ios', web: 'flip_camera_ios' },
  check: { ios: 'checkmark', android: 'check', web: 'check' },
  chevronRight: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
  comment: { ios: 'bubble.right', android: 'chat_bubble_outline', web: 'chat_bubble_outline' },
  copy: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' },
  delete: { ios: 'trash', android: 'delete', web: 'delete' },
  download: { ios: 'arrow.down.circle', android: 'download', web: 'download' },
  edit: { ios: 'pencil', android: 'edit', web: 'edit' },
  eyeOff: { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' },
  flashOff: { ios: 'bolt.slash.fill', android: 'flash_off', web: 'flash_off' },
  flashOn: { ios: 'bolt.fill', android: 'flash_on', web: 'flash_on' },
  globe: { ios: 'globe', android: 'public', web: 'public' },
  heart: { ios: 'heart', android: 'favorite_border', web: 'favorite_border' },
  heartFilled: { ios: 'heart.fill', android: 'favorite', web: 'favorite' },
  inbox: { ios: 'envelope', android: 'mail_outline', web: 'mail_outline' },
  info: { ios: 'info.circle', android: 'info', web: 'info' },
  more: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' },
  moreVertical: { ios: 'ellipsis', android: 'more_vert', web: 'more_vert' },
  history: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
  lock: { ios: 'lock.fill', android: 'lock', web: 'lock' },
  people: { ios: 'person.2', android: 'group', web: 'group' },
  person: { ios: 'person', android: 'person_outline', web: 'person_outline' },
  photo: { ios: 'photo.on.rectangle', android: 'photo_library', web: 'photo_library' },
  plus: { ios: 'plus', android: 'add', web: 'add' },
  scales: { ios: 'scalemass', android: 'balance', web: 'balance' },
  settings: { ios: 'gearshape', android: 'settings', web: 'settings' },
  microphone: { ios: 'mic.fill', android: 'mic', web: 'mic' },
  microphoneOff: { ios: 'mic.slash.fill', android: 'mic_off', web: 'mic_off' },
  speaker: { ios: 'speaker.wave.2.fill', android: 'volume_up', web: 'volume_up' },
  speakerOff: { ios: 'speaker.wave.1.fill', android: 'volume_down', web: 'volume_down' },
  bluetooth: { ios: 'wave.3.right', android: 'bluetooth_audio', web: 'bluetooth_audio' },
  headphones: { ios: 'headphones', android: 'headphones', web: 'headphones' },
  phone: { ios: 'phone.fill', android: 'phone_in_talk', web: 'phone_in_talk' },
  video: { ios: 'video.fill', android: 'videocam', web: 'videocam' },
  videoOff: { ios: 'video.slash.fill', android: 'videocam_off', web: 'videocam_off' },
  phoneDown: { ios: 'phone.down.fill', android: 'call_end', web: 'call_end' },
  play: { ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' },
  pause: { ios: 'pause.fill', android: 'pause', web: 'pause' },
  popout: { ios: 'pip.enter', android: 'picture_in_picture_alt', web: 'picture_in_picture_alt' },
  expand: { ios: 'arrow.up.left.and.arrow.down.right', android: 'open_in_full', web: 'open_in_full' },
  privacy: { ios: 'hand.raised', android: 'privacy_tip', web: 'privacy_tip' },
  reply: { ios: 'arrowshape.turn.up.left.fill', android: 'reply', web: 'reply' },
  send: { ios: 'arrow.up.circle.fill', android: 'send', web: 'send' },
  share: { ios: 'square.and.arrow.up', android: 'ios_share', web: 'ios_share' },
  smile: { ios: 'face.smiling', android: 'sentiment_satisfied', web: 'sentiment_satisfied' },
  stop: { ios: 'stop.fill', android: 'stop', web: 'stop' },
  swap: { ios: 'arrow.left.arrow.right', android: 'swap_horiz', web: 'swap_horiz' },
  tabAsk: { ios: 'person.2', android: 'group', web: 'group' },
  tabCommunity: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
  tabJudge: { ios: 'hand.tap', android: 'how_to_vote', web: 'how_to_vote' },
  tabPractice: { ios: 'waveform.circle', android: 'graphic_eq', web: 'graphic_eq' },
  tabYou: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' },
  waveform: { ios: 'waveform', android: 'graphic_eq', web: 'graphic_eq' },
} as const satisfies Record<string, SymbolViewProps['name']>;

export function ForefeltIcon({ name, color, size = 22, weight = 'medium' }: ForefeltIconProps) {
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={color}
      type="monochrome"
      weight={resolveForefeltSymbolWeight(weight)}
      style={[styles.icon, { width: size, height: size }]}
    />
  );
}

const styles = StyleSheet.create({
  icon: {
    flexShrink: 0,
  },
});
