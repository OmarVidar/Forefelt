import '@/features/visual-rehearsal/providers/beyond-presence/livekit-runtime';

import { InterTight_400Regular } from '@expo-google-fonts/inter-tight/400Regular';
import { InterTight_500Medium } from '@expo-google-fonts/inter-tight/500Medium';
import { InterTight_600SemiBold } from '@expo-google-fonts/inter-tight/600SemiBold';
import { InterTight_700Bold } from '@expo-google-fonts/inter-tight/700Bold';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import type { NotificationResponse } from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { ForefeltLaunchOverlay } from '@/components/brand/forefelt-launch-overlay';
import {
  ForefeltPortalHost,
  ForefeltPortalProvider,
} from '@/components/core/forefelt-portal';
import { motion, palette } from '@/design/tokens';
import { ForefeltThemeProvider, useForefeltTheme } from '@/design/theme-provider';
import { EntrySessionProvider, useEntrySession } from '@/features/auth/entry-session-provider';
import { CommunityProvider } from '@/features/community/community-provider';
import {
  UserProfileProvider,
  useUserProfileState,
} from '@/features/auth/user-profile-provider';
import { PerceptionDraftProvider, usePerceptionDraft } from '@/features/perception/perception-draft-provider';
import {
  ActiveMissionProvider,
  useActiveMissionState,
} from '@/features/rehearsal/active-mission-provider';
import {
  ActiveVoiceCallProvider,
  useActiveVoiceCall,
} from '@/features/rehearsal/active-voice-call-provider';
import { FloatingVoiceCallBar } from '@/features/rehearsal/components/floating-voice-call-bar';
import { loadNotifications } from '@/features/rehearsal/notifications-client';
import { RehearsalProvider, useRehearsal } from '@/features/rehearsal/rehearsal-provider';
import { SituationDraftProvider, useSituationDraft } from '@/features/situation/situation-draft-provider';
import { AppUpdateProvider } from '@/features/updates/app-update-provider';
import { ReducedMotionProvider, useReducedMotion } from '@/hooks/use-reduced-motion';

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 360, fade: true });

function ForefeltNavigator() {
  const theme = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const navigationTheme = useMemo(
    () => ({
      ...(theme.isDark ? DarkTheme : DefaultTheme),
      colors: {
        ...(theme.isDark ? DarkTheme.colors : DefaultTheme.colors),
        primary: theme.colors.text,
        background: theme.colors.canvas,
        card: theme.colors.elevated,
        text: theme.colors.text,
        border: theme.colors.hairline,
        notification: theme.colors.text,
      },
    }),
    [theme],
  );

  if (!theme.ready) {
    return <View style={{ flex: 1, backgroundColor: palette.ink }} />;
  }

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <Stack
        screenOptions={{
          animation: reducedMotion ? 'fade' : 'simple_push',
          animationDuration: reducedMotion ? motion.duration.fast : motion.duration.standard,
          animationMatchesGesture: true,
          contentStyle: { backgroundColor: theme.colors.canvas },
          fullScreenGestureEnabled: false,
          gestureEnabled: true,
          headerShown: false,
        }}>
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
        <Stack.Screen name="inbox" />
        <Stack.Screen name="follows" />
        <Stack.Screen name="profile/[userId]" />
        <Stack.Screen name="situation/review" />
        <Stack.Screen name="perception/results" />
        <Stack.Screen name="perception/revise" />
        <Stack.Screen name="perception/history" />
        <Stack.Screen
          name="auth/callback"
          options={{
            animation: 'fade',
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="auth/profile"
          options={{
            animation: reducedMotion ? 'fade' : 'slide_from_bottom',
            presentation: 'formSheet',
            sheetAllowedDetents: [0.62],
            sheetCornerRadius: 30,
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="auth/email"
          options={{
            animation: reducedMotion ? 'fade' : 'slide_from_bottom',
            presentation: 'formSheet',
            sheetAllowedDetents: [0.62],
            sheetCornerRadius: 30,
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen name="rehearsal/ready" />
        <Stack.Screen name="rehearsal/live" options={{ gestureEnabled: true }} />
        <Stack.Screen name="rehearsal/video" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="rehearsal/result" options={{ gestureEnabled: false }} />
        <Stack.Screen name="rehearsal/go-live" options={{ gestureEnabled: false }} />
        <Stack.Screen name="debrief" />
        <Stack.Screen name="settings/index" />
        <Stack.Screen
          name="settings/appearance"
          options={{
            animation: reducedMotion ? 'fade' : 'slide_from_bottom',
            presentation: Platform.OS === 'ios' ? 'formSheet' : 'modal',
            sheetAllowedDetents: [0.52],
            sheetCornerRadius: 30,
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen name="settings/profile" />
        <Stack.Screen name="settings/privacy" />
        <Stack.Screen name="settings/about" />
      </Stack>
    </NavigationThemeProvider>
  );
}

function AppShell({ fontsReady }: { fontsReady: boolean }) {
  const theme = useForefeltTheme();
  const { status } = useEntrySession();

  useEffect(() => {
    if (theme.ready && fontsReady) void SplashScreen.hideAsync();
  }, [fontsReady, theme.ready]);

  useEffect(() => {
    if (status === 'loading' || status === 'entry') return;

    let active = true;
    let removeListener: (() => void) | undefined;

    void loadNotifications().then((Notifications) => {
      if (!active || !Notifications) return;

      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        }),
      });

      const openNotification = (response: NotificationResponse | null) => {
        const route = response?.notification.request.content.data?.route;
        if (route !== '/debrief' && route !== '/inbox' && route !== '/(tabs)/community') return;
        Notifications.clearLastNotificationResponse();
        if (route === '/debrief') router.push('/debrief');
        else router.push('/inbox' as never);
      };

      openNotification(Notifications.getLastNotificationResponse());
      const subscription = Notifications.addNotificationResponseReceivedListener(openNotification);
      removeListener = () => subscription.remove();
    });

    return () => {
      active = false;
      removeListener?.();
    };
  }, [status]);

  return (
    <View style={[styles.appCanvas, { backgroundColor: theme.colors.canvas }]}>
      <UserProfileProvider>
        <CommunityProvider>
          <SituationDraftProvider>
            <PerceptionDraftProvider>
              <ActiveMissionProvider>
                <RehearsalProvider>
                  <ActiveVoiceCallProvider>
                    <ReadyApplication fontsReady={fontsReady} />
                  </ActiveVoiceCallProvider>
                </RehearsalProvider>
              </ActiveMissionProvider>
            </PerceptionDraftProvider>
          </SituationDraftProvider>
        </CommunityProvider>
      </UserProfileProvider>
    </View>
  );
}

function ReadyApplication({ fontsReady }: { fontsReady: boolean }) {
  const theme = useForefeltTheme();
  const { ownerKey, status } = useEntrySession();
  const { clear: clearPerceptionDraft } = usePerceptionDraft();
  const { resetRehearsal } = useRehearsal();
  const { endCall } = useActiveVoiceCall();
  const { ready: activeMissionReady } = useActiveMissionState();
  const { localReady: userProfileLocalReady } = useUserProfileState();
  const { ready: localExperienceReady } = useSituationDraft();
  const previousOwner = useRef(ownerKey);

  useLayoutEffect(() => {
    if (previousOwner.current === ownerKey) return;
    previousOwner.current = ownerKey;
    void endCall({ navigateToResult: false });
    clearPerceptionDraft();
    resetRehearsal();
  }, [clearPerceptionDraft, endCall, ownerKey, resetRehearsal]);

  const appReady =
    fontsReady &&
    theme.ready &&
    status !== 'loading' &&
    localExperienceReady &&
    activeMissionReady &&
    userProfileLocalReady;

  return (
    <ForefeltPortalProvider>
      <AppUpdateProvider appReady={appReady}>
        <ForefeltNavigator />
        <FloatingVoiceCallBar />
        <ForefeltPortalHost />
        <ForefeltLaunchOverlay appReady={appReady} />
      </AppUpdateProvider>
    </ForefeltPortalProvider>
  );
}

const styles = StyleSheet.create({
  appCanvas: {
    flex: 1,
  },
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    InterTight_400Regular,
    InterTight_500Medium,
    InterTight_600SemiBold,
    InterTight_700Bold,
  });
  const fontsReady = fontsLoaded || Boolean(fontError);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider
        navigationBarTranslucent
        preload={false}
        preserveEdgeToEdge
        statusBarTranslucent>
        <ReducedMotionProvider>
          <ForefeltThemeProvider>
            <EntrySessionProvider>
              <AppShell fontsReady={fontsReady} />
            </EntrySessionProvider>
          </ForefeltThemeProvider>
        </ReducedMotionProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
