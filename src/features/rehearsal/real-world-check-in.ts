import { Platform } from 'react-native';

import { secureStorage } from '@/features/auth/secure-storage';
import { loadNotifications } from '@/features/rehearsal/notifications-client';

const PROMPT_DISMISSED_KEY = 'forefelt.notifications.check-in-dismissed.v1';
const SCHEDULED_CHECK_IN_KEY = 'forefelt.notifications.scheduled-check-in.v1';

export type CheckInPermissionState =
  | 'granted'
  | 'ask'
  | 'denied'
  | 'unavailable';

export function debriefQuestion({
  scenarioTitle,
  situationText,
}: {
  scenarioTitle?: string;
  situationText?: string;
}) {
  const context = `${scenarioTitle ?? ''} ${situationText ?? ''}`.toLowerCase();

  if (/\bdate\b/u.test(context)) return 'How did your date go?';
  if (/\binterview\b/u.test(context)) return 'How did the interview go?';
  if (/\bparents?\b/u.test(context)) return 'How did meeting them go?';
  if (/\b(?:recruiter|phone|call)\b/u.test(context)) return 'How did the call go?';
  if (/\b(?:join|group|party|networking)\b/u.test(context)) return 'Did you go for it?';
  if (/\braise\b/u.test(context)) return 'How did asking go?';

  const title = scenarioTitle?.trim().toLowerCase();
  return title && title.split(/\s+/u).length <= 5
    ? `How did ${title} go?`
    : 'How did it go?';
}

function checkInDate({
  timing,
  situationText,
}: {
  timing?: string;
  situationText?: string;
}) {
  const context = `${timing ?? ''} ${situationText ?? ''}`.toLowerCase();
  const relative = context.match(/\bin\s+(\d{1,3})\s*(minute|minutes|hour|hours|day|days)\b/u);

  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2] ?? '';
    const unitMs = unit.startsWith('minute')
      ? 60_000
      : unit.startsWith('hour')
        ? 3_600_000
        : 86_400_000;
    return new Date(Date.now() + amount * unitMs + 60 * 60_000);
  }

  if (/\btomorrow\b/u.test(context)) {
    return new Date(Date.now() + 27 * 3_600_000);
  }

  if (/\btonight\b/u.test(context)) {
    return new Date(Date.now() + 6 * 3_600_000);
  }

  return new Date(Date.now() + 4 * 3_600_000);
}

export async function checkInPermissionState(): Promise<CheckInPermissionState> {
  if (Platform.OS === 'web') return 'unavailable';

  const Notifications = await loadNotifications();
  if (!Notifications) return 'unavailable';

  const permission = await Notifications.getPermissionsAsync();
  if (permission.status === 'granted') return 'granted';
  return permission.canAskAgain ? 'ask' : 'denied';
}

export async function requestCheckInPermission() {
  if (Platform.OS === 'web') return false;

  const Notifications = await loadNotifications();
  if (!Notifications) return false;

  const permission = await Notifications.requestPermissionsAsync({
    ios: {
      allowAlert: true,
      allowBadge: false,
      allowSound: false,
    },
  });
  return permission.status === 'granted';
}

export async function wasCheckInPromptDismissed() {
  return (await secureStorage.getItem(PROMPT_DISMISSED_KEY)) === 'true';
}

export async function dismissCheckInPrompt() {
  await secureStorage.setItem(PROMPT_DISMISSED_KEY, 'true');
}

export async function scheduleRealWorldCheckIn(input: {
  scenarioTitle?: string;
  timing?: string;
  situationText?: string;
}) {
  const Notifications = await loadNotifications();
  if (!Notifications) return null;

  const previousIdentifier = await secureStorage.getItem(SCHEDULED_CHECK_IN_KEY);
  if (previousIdentifier) {
    await Notifications.cancelScheduledNotificationAsync(previousIdentifier).catch(() => undefined);
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('real-world-check-ins', {
      name: 'Real-world check-ins',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: null,
    });
  }

  const identifier = await Notifications.scheduleNotificationAsync({
    content: {
      title: debriefQuestion(input),
      body: 'Your real-world rep is ready to log.',
      data: {
        route: '/debrief',
        kind: 'real-world-check-in',
      },
      sound: false,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: checkInDate(input),
      channelId: Platform.OS === 'android' ? 'real-world-check-ins' : undefined,
    },
  });

  await secureStorage.setItem(SCHEDULED_CHECK_IN_KEY, identifier);
  return identifier;
}

export async function clearScheduledCheckIn() {
  const identifier = await secureStorage.getItem(SCHEDULED_CHECK_IN_KEY);
  if (identifier) {
    const Notifications = await loadNotifications();
    await Notifications?.cancelScheduledNotificationAsync(identifier).catch(() => undefined);
    await secureStorage.removeItem(SCHEDULED_CHECK_IN_KEY);
  }
}
