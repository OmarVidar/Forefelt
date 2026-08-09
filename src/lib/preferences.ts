import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AppearancePreference } from '@/design/theme';

const ONBOARDING_KEY = 'forefelt:onboarding-complete:v1';
const ENTRY_MODE_KEY = 'forefelt:entry-mode:v2';
const APPEARANCE_KEY = 'forefelt:appearance:v1';

export type CompletedEntryMode = 'guest' | 'account';

export async function getCompletedEntryMode(): Promise<CompletedEntryMode | null> {
  const stored = await AsyncStorage.getItem(ENTRY_MODE_KEY);
  if (stored === 'guest' || stored === 'account') return stored;

  // Preserve existing installs without conflating guest entry with authentication.
  if ((await AsyncStorage.getItem(ONBOARDING_KEY)) === 'true') {
    await AsyncStorage.setItem(ENTRY_MODE_KEY, 'guest');
    return 'guest';
  }

  return null;
}

export async function saveCompletedEntryMode(mode: CompletedEntryMode) {
  await AsyncStorage.multiSet([
    [ENTRY_MODE_KEY, mode],
    [ONBOARDING_KEY, 'true'],
  ]);
}

export async function clearCompletedEntryMode() {
  await AsyncStorage.multiRemove([ENTRY_MODE_KEY, ONBOARDING_KEY]);
}

export async function getAppearancePreference(): Promise<AppearancePreference> {
  const stored = await AsyncStorage.getItem(APPEARANCE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export async function saveAppearancePreference(preference: AppearancePreference) {
  await AsyncStorage.setItem(APPEARANCE_KEY, preference);
}

export async function clearLocalPreferences() {
  await AsyncStorage.multiRemove([ONBOARDING_KEY, ENTRY_MODE_KEY, APPEARANCE_KEY]);
}
