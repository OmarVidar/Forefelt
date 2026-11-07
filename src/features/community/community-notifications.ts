import { Platform } from 'react-native';

import type { CommunityNotification } from '@/features/community/model';
import { loadNotifications } from '@/features/rehearsal/notifications-client';

export async function surfaceCommunityNotification(notification: CommunityNotification) {
  if (Platform.OS === 'web') return;
  const Notifications = await loadNotifications();
  if (!Notifications) return;
  const permission = await Notifications.getPermissionsAsync();
  if (permission.status !== 'granted') return;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('community', {
      name: 'Community mentions and replies',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: null,
    });
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title: notification.kind === 'mention'
        ? `${notification.actor.displayName} mentioned you`
        : `${notification.actor.displayName} replied to you`,
      body: notification.messageBody.trim().slice(0, 140) || `Open #${notification.channelName}`,
      data: {
        route: '/(tabs)/community',
        channelId: notification.channelId,
        messageId: notification.messageId,
        kind: `community-${notification.kind}`,
      },
      sound: false,
    },
    trigger: Platform.OS === 'android'
      ? { channelId: 'community' }
      : null,
  });
}

