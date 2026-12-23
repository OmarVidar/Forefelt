import { Redirect, Tabs } from 'expo-router';
import { useCallback, useMemo } from 'react';

import {
  ForefeltTabBar,
  type ForefeltTabBarProps,
} from '@/components/core/forefelt-tab-bar';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';

export default function TabLayout() {
  const { colors } = useForefeltTheme();
  const { status } = useEntrySession();

  const renderTabBar = useCallback(
    (props: ForefeltTabBarProps) => <ForefeltTabBar {...props} />,
    [],
  );

  const screenOptions = useMemo(
    () => ({
      headerShown: false,
      sceneStyle: { backgroundColor: colors.canvas },
      lazy: true,
    }),
    [colors.canvas],
  );

  if (status === 'loading') return null;
  if (status === 'entry') return <Redirect href="/" />;

  return (
    <Tabs
      backBehavior="history"
      initialRouteName={status === 'authenticated' ? 'community' : 'practice'}
      screenOptions={screenOptions}
      tabBar={renderTabBar}>
      <Tabs.Screen name="community" options={{ title: 'Community' }} />
      <Tabs.Screen name="judge" options={{ title: 'Judge' }} />
      <Tabs.Screen name="index" options={{ title: 'Ask' }} />
      <Tabs.Screen name="practice" options={{ title: 'Practice' }} />
      <Tabs.Screen name="you" options={{ title: 'You' }} />
      <Tabs.Screen name="activity" options={{ href: null }} />
      <Tabs.Screen name="progress" options={{ href: null }} />
    </Tabs>
  );
}
