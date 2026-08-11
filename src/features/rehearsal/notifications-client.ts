import { Platform } from 'react-native';

type NotificationsModule = typeof import('expo-notifications');

let modulePromise: Promise<NotificationsModule | null> | null = null;

/**
 * Development builds compiled before expo-notifications was added do not contain
 * its native modules. Loading lazily keeps the rest of Forefelt usable until the
 * native client is rebuilt, while rebuilt clients receive the full integration.
 */
export function loadNotifications() {
  if (Platform.OS === 'web') return Promise.resolve(null);

  modulePromise ??= import('expo-notifications').catch(() => null);
  return modulePromise;
}
