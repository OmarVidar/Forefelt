import * as Haptics from 'expo-haptics';
import { isDevice } from 'expo-device';
import { Platform } from 'react-native';

function canUseHaptics() {
  return isDevice && (Platform.OS === 'ios' || Platform.OS === 'android');
}

export function selectionHaptic() {
  if (canUseHaptics()) {
    void Haptics.selectionAsync();
  }
}

export function transitionHaptic() {
  if (canUseHaptics()) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

export function confirmationHaptic() {
  if (canUseHaptics()) {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
}

export function rehearsalHaptic() {
  if (canUseHaptics()) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }
}

export function goLiveHaptic() {
  if (canUseHaptics()) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
  }
}
