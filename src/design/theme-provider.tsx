import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useColorScheme } from 'react-native';

import {
  darkTheme,
  lightTheme,
  type AppearancePreference,
  type ForefeltTheme,
} from '@/design/theme';
import { getAppearancePreference, saveAppearancePreference } from '@/lib/preferences';

type ForefeltThemeContextValue = ForefeltTheme & {
  appearance: AppearancePreference;
  ready: boolean;
  setAppearance: (appearance: AppearancePreference) => Promise<void>;
};

const ThemeContext = createContext<ForefeltThemeContextValue>({
  ...darkTheme,
  appearance: 'system',
  ready: false,
  setAppearance: async () => undefined,
});

export function ForefeltThemeProvider({ children }: PropsWithChildren) {
  const colorScheme = useColorScheme();
  const [appearance, setAppearanceState] = useState<AppearancePreference>('system');
  const [appearanceHydrated, setAppearanceHydrated] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void getAppearancePreference()
      .then((stored) => {
        if (active) setAppearanceState(stored);
      })
      .finally(() => {
        if (active) setAppearanceHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const resolvedScheme = appearance === 'system' ? colorScheme : appearance;
  const theme = useMemo(
    () => (resolvedScheme === 'light' ? lightTheme : darkTheme),
    [resolvedScheme],
  );

  const setAppearance = useCallback(async (nextAppearance: AppearancePreference) => {
    setAppearanceState(nextAppearance);
    await saveAppearancePreference(nextAppearance);
  }, []);

  useEffect(() => {
    if (!appearanceHydrated) return;
    let active = true;
    void SystemUI.setBackgroundColorAsync(theme.colors.canvas).finally(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [appearanceHydrated, theme.colors.canvas]);

  const contextValue = useMemo<ForefeltThemeContextValue>(
    () => ({ ...theme, appearance, ready, setAppearance }),
    [appearance, ready, setAppearance, theme],
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      <StatusBar animated style={theme.isDark ? 'light' : 'dark'} />
      {children}
    </ThemeContext.Provider>
  );
}

export function useForefeltTheme() {
  return useContext(ThemeContext);
}
