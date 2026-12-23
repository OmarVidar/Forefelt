import { BlurTargetView, BlurView } from 'expo-blur';
import { Redirect, Tabs } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useRef, type RefObject } from 'react';
import { Platform, Pressable, StyleSheet, View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, space } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';
import { useCommunityUnread } from '@/features/community/community-provider';

export default function TabLayout() {
  const { colors, isDark } = useForefeltTheme();
  const { status } = useEntrySession();
  const unreadTotal = useCommunityUnread();
  const isAndroid = Platform.OS === 'android';

  if (status === 'loading') return null;
  if (status === 'entry') return <Redirect href="/" />;
  if (isAndroid) return <AndroidTabLayout />;

  return (
    <NativeTabs
      backgroundColor={isDark ? 'rgba(5,5,5,0.54)' : 'rgba(248,247,243,0.52)'}
      blurEffect={isDark ? 'systemUltraThinMaterialDark' : 'systemUltraThinMaterialLight'}
      disableTransparentOnScrollEdge
      iconColor={{ default: colors.textTertiary, selected: colors.text }}
      labelStyle={{
        default: { color: colors.textTertiary, fontSize: 10, fontWeight: '500' },
        selected: { color: colors.text, fontSize: 10, fontWeight: '700' },
      }}
      minimizeBehavior="never"
      shadowColor={colors.hairline}
      tintColor={colors.text}>
      <NativeTabs.Trigger
        accessibilityLabel="Ask people"
        contentStyle={{ backgroundColor: colors.canvas }}
        disableAutomaticContentInsets
        name="index">
        <NativeTabs.Trigger.Icon
          md={{ default: 'group', selected: 'group' }}
          sf={{ default: 'person.2', selected: 'person.2.fill' }}
        />
        <NativeTabs.Trigger.Label>Ask</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        accessibilityLabel="Judge"
        contentStyle={{ backgroundColor: colors.canvas }}
        disableAutomaticContentInsets
        name="judge">
        <NativeTabs.Trigger.Icon
          md={{ default: 'how_to_vote', selected: 'how_to_vote' }}
          sf={{ default: 'hand.tap', selected: 'hand.tap.fill' }}
        />
        <NativeTabs.Trigger.Label>Judge</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        accessibilityLabel="Community"
        contentStyle={{ backgroundColor: colors.canvas }}
        disableAutomaticContentInsets
        name="community">
        <NativeTabs.Trigger.Icon
          md={{ default: 'forum', selected: 'forum' }}
          sf={{ default: 'bubble.left.and.bubble.right', selected: 'bubble.left.and.bubble.right.fill' }}
        />
        <NativeTabs.Trigger.Label>Community</NativeTabs.Trigger.Label>
        {unreadTotal > 0 ? (
          <NativeTabs.Trigger.Badge>
            {unreadTotal > 99 ? '99+' : String(unreadTotal)}
          </NativeTabs.Trigger.Badge>
        ) : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        accessibilityLabel="Practice"
        contentStyle={{ backgroundColor: colors.canvas }}
        disableAutomaticContentInsets
        name="practice">
        <NativeTabs.Trigger.Icon
          md={{ default: 'graphic_eq', selected: 'graphic_eq' }}
          sf={{ default: 'waveform.circle', selected: 'waveform.circle.fill' }}
        />
        <NativeTabs.Trigger.Label>Practice</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        accessibilityLabel="You"
        contentStyle={{ backgroundColor: colors.canvas }}
        disableAutomaticContentInsets
        name="you">
        <NativeTabs.Trigger.Icon
          md={{ default: 'account_circle', selected: 'account_circle' }}
          sf={{ default: 'person.crop.circle', selected: 'person.crop.circle.fill' }}
        />
        <NativeTabs.Trigger.Label>You</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger hidden name="activity" />
      <NativeTabs.Trigger hidden name="progress" />
    </NativeTabs>
  );
}

function AndroidTabLayout() {
  const { colors, isDark } = useForefeltTheme();
  const unreadTotal = useCommunityUnread();
  const insets = useSafeAreaInsets();
  const navigationClearance = Math.max(insets.bottom, space.xs);
  const blurTargetRef = useRef<View>(null);

  return (
    <BlurTargetView ref={blurTargetRef} style={styles.androidTabsRoot}>
      <Tabs
        backBehavior="history"
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.canvas },
          tabBarActiveBackgroundColor: 'transparent',
          tabBarActiveTintColor: colors.text,
          tabBarAllowFontScaling: false,
          tabBarBackground: () => (
            <AndroidLiquidTabBackground blurTarget={blurTargetRef} isDark={isDark} />
          ),
          tabBarButton: ({ ref: _navigationRef, ...props }) => (
            <Pressable
              {...props}
              android_ripple={null}
              style={({ pressed }) => [
                props.style,
                styles.androidTabButton,
                pressed && styles.androidTabButtonPressed,
              ]}
            />
          ),
          tabBarHideOnKeyboard: true,
          tabBarIconStyle: styles.androidTabIcon,
          tabBarInactiveBackgroundColor: 'transparent',
          tabBarInactiveTintColor: colors.textTertiary,
          tabBarItemStyle: styles.androidTabItem,
          tabBarLabelStyle: styles.androidTabLabel,
          tabBarStyle: [
            styles.androidTabBar,
            {
              backgroundColor: 'transparent',
              borderColor: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.90)',
              marginBottom: navigationClearance,
            },
          ],
        }}>
        <Tabs.Screen
          name="index"
          options={{
            title: 'Ask',
            tabBarAccessibilityLabel: 'Ask people',
            tabBarIcon: ({ color, focused }) => (
              <AndroidTabIcon color={color} focused={focused} name={icons.tabAsk} />
            ),
          }}
        />
        <Tabs.Screen
          name="judge"
          options={{
            title: 'Judge',
            tabBarAccessibilityLabel: 'Judge',
            tabBarIcon: ({ color, focused }) => (
              <AndroidTabIcon color={color} focused={focused} name={icons.tabJudge} />
            ),
          }}
        />
        <Tabs.Screen
          name="community"
          options={{
            title: 'Community',
            tabBarAccessibilityLabel: 'Community',
            tabBarBadge: unreadTotal > 0 ? (unreadTotal > 99 ? '99+' : unreadTotal) : undefined,
            tabBarBadgeStyle: styles.androidTabBadge,
            tabBarIcon: ({ color, focused }) => (
              <AndroidTabIcon color={color} focused={focused} name={icons.tabCommunity} />
            ),
          }}
        />
        <Tabs.Screen
          name="practice"
          options={{
            title: 'Practice',
            tabBarAccessibilityLabel: 'Practice',
            tabBarIcon: ({ color, focused }) => (
              <AndroidTabIcon color={color} focused={focused} name={icons.tabPractice} />
            ),
          }}
        />
        <Tabs.Screen
          name="you"
          options={{
            title: 'You',
            tabBarAccessibilityLabel: 'You',
            tabBarIcon: ({ color, focused }) => (
              <AndroidTabIcon color={color} focused={focused} name={icons.tabYou} />
            ),
          }}
        />
        <Tabs.Screen name="activity" options={{ href: null }} />
        <Tabs.Screen name="progress" options={{ href: null }} />
      </Tabs>
    </BlurTargetView>
  );
}

function AndroidLiquidTabBackground({
  blurTarget,
  isDark,
}: {
  blurTarget: RefObject<View | null>;
  isDark: boolean;
}) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <BlurView
        blurMethod="dimezisBlurViewSdk31Plus"
        blurReductionFactor={2.5}
        blurTarget={blurTarget}
        intensity={70}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        tint={isDark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: isDark ? 'rgba(12,12,12,0.38)' : 'rgba(250,249,246,0.34)',
          },
        ]}
      />
      <View
        style={[
          styles.androidGlassHighlight,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.95)',
          },
        ]}
      />
    </View>
  );
}

function AndroidTabIcon({
  color,
  focused,
  name,
}: {
  color: ColorValue;
  focused: boolean;
  name: React.ComponentProps<typeof ForefeltIcon>['name'];
}) {
  const { isDark } = useForefeltTheme();

  return (
    <View
      style={[
        styles.androidIconFrame,
        focused && styles.androidIconFrameFocused,
        focused && {
          backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.72)',
          borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.94)',
        },
      ]}>
      <ForefeltIcon color={color} name={name} size={focused ? 26 : 25} />
    </View>
  );
}

const styles = StyleSheet.create({
  androidTabsRoot: {
    flex: 1,
  },
  androidTabBar: {
    position: 'absolute',
    height: layout.androidFloatingTabBarHeight,
    marginHorizontal: 12,
    borderWidth: 1,
    borderRadius: 28,
    paddingTop: 6,
    paddingBottom: 6,
    overflow: 'hidden',
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  androidTabItem: {
    minHeight: 58,
    marginHorizontal: 1,
    marginVertical: 1,
    borderRadius: 22,
    paddingTop: 3,
    overflow: 'visible',
  },
  androidTabButton: {
    borderRadius: 22,
    overflow: 'visible',
  },
  androidTabButtonPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.965 }],
  },
  androidTabLabel: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
    marginTop: 0,
    marginBottom: 3,
  },
  androidTabIcon: {
    height: 30,
  },
  androidTabBadge: {
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    fontSize: 9,
    lineHeight: 13,
    top: 1,
  },
  androidIconFrame: {
    width: 42,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  androidIconFrameFocused: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  androidGlassHighlight: {
    position: 'absolute',
    top: 0,
    right: 24,
    left: 24,
    height: StyleSheet.hairlineWidth,
    borderRadius: 1,
  },
});
