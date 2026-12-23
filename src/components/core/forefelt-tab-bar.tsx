import type { Tabs } from 'expo-router';
import { memo, useEffect, useState, type ComponentProps } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { fonts, opacity, palette, space } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { selectionHaptic } from '@/lib/haptics';

export const FOREFELT_TAB_BAR_CONTENT_HEIGHT = 64;

export function getForefeltTabBarHeight(bottomInset: number): number {
  const bottomPadding = Math.max(bottomInset, Platform.OS === 'ios' ? 10 : 8);
  return FOREFELT_TAB_BAR_CONTENT_HEIGHT + bottomPadding;
}

export type ForefeltTabBarProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>['tabBar']>
>[0];

type TabRouteName = 'community' | 'judge' | 'index' | 'practice' | 'you';

const TAB_ORDER: {
  name: TabRouteName;
  label: string;
  icon: (typeof icons)[keyof typeof icons];
  isCenterHero?: boolean;
}[] = [
  { name: 'community', label: 'Community', icon: icons.people },
  { name: 'judge', label: 'Judge', icon: icons.scales },
  { name: 'index', label: 'Ask', icon: icons.plus, isCenterHero: true },
  { name: 'practice', label: 'Practice', icon: icons.waveform },
  { name: 'you', label: 'You', icon: icons.person },
];

export const ForefeltTabBar = memo(function ForefeltTabBar({
  state,
  navigation,
}: ForefeltTabBarProps) {
  const { colors, isDark } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const hiddenForKeyboard = Platform.OS === 'android' && keyboardOpen;
  const activeRouteName = state.routes[state.index]?.name;
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'ios' ? 10 : 8);

  return (
    <View
      accessibilityElementsHidden={hiddenForKeyboard}
      importantForAccessibility={hiddenForKeyboard ? 'no-hide-descendants' : 'auto'}
      pointerEvents={hiddenForKeyboard ? 'none' : 'auto'}
      style={[
        styles.bar,
        {
          backgroundColor: isDark ? 'rgba(8, 8, 8, 0.96)' : 'rgba(245, 243, 238, 0.96)',
          borderTopColor: colors.hairline,
          paddingBottom: bottomPadding,
        },
        hiddenForKeyboard && styles.hiddenForKeyboard,
      ]}>
      <View style={styles.inner}>
        {TAB_ORDER.map((tab) => {
          const targetRoute = state.routes.find((r) => r.name === tab.name);
          if (!targetRoute) return null;
          const isFocused = activeRouteName === tab.name;

          const onPress = () => {
            selectionHaptic();
            const event = navigation.emit({
              type: 'tabPress',
              target: targetRoute.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(targetRoute.name, targetRoute.params);
            }
          };

          const onLongPress = () => {
            navigation.emit({
              type: 'tabLongPress',
              target: targetRoute.key,
            });
          };

          if (tab.isCenterHero) {
            return (
              <Pressable
                key={tab.name}
                accessibilityLabel="Ask people"
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                onLongPress={onLongPress}
                onPress={onPress}
                style={({ pressed }) => [styles.tabItem, styles.askItem, pressed && styles.pressed]}>
                <View
                  style={[
                    styles.askCircle,
                    {
                      backgroundColor: isDark ? palette.paper : palette.ink,
                      borderColor: isFocused
                        ? colors.accent
                        : isDark
                          ? 'rgba(243, 241, 235, 0.25)'
                          : 'rgba(8, 8, 8, 0.2)',
                    },
                  ]}>
                  <ForefeltIcon
                    color={isDark ? palette.ink : palette.paper}
                    name={icons.plus}
                    size={21}
                    weight="semibold"
                  />
                </View>
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.label,
                    styles.askLabel,
                    {
                      color: isFocused ? colors.accent : colors.text,
                      fontFamily: fonts.semibold,
                    },
                  ]}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          }

          const tint = isFocused
            ? isDark
              ? '#EDE4D3'
              : colors.text
            : colors.textTertiary;

          return (
            <Pressable
              key={tab.name}
              accessibilityLabel={tab.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              onLongPress={onLongPress}
              onPress={onPress}
              style={({ pressed }) => [styles.tabItem, pressed && styles.pressed]}>
              <View style={styles.iconWrap}>
                <ForefeltIcon
                  color={tint}
                  name={tab.icon}
                  size={22}
                  weight={isFocused ? 'semibold' : 'regular'}
                />
              </View>
              <Text
                allowFontScaling={false}
                style={[
                  styles.label,
                  {
                    color: tint,
                    fontFamily: isFocused ? fonts.semibold : fonts.medium,
                  },
                ]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
  hiddenForKeyboard: {
    opacity: 0,
    transform: [{ translateY: 140 }],
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    paddingHorizontal: space.xs,
    height: 58,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingVertical: 2,
    gap: 3,
  },
  askItem: {
    marginTop: -6,
  },
  iconWrap: {
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  askCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 10.5,
    lineHeight: 13,
    letterSpacing: -0.05,
  },
  askLabel: {
    marginTop: 1,
  },
  pressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.94 }],
  },
});
