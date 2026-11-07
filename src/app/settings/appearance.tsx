import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { Screen } from '@/components/core/screen';
import type { AppearancePreference } from '@/design/theme';
import { layout, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { selectionHaptic } from '@/lib/haptics';
import { Reveal } from '@/motion/reveal';

const options: { value: AppearancePreference; label: string; description: string }[] = [
  { value: 'system', label: 'System', description: 'Follow this device' },
  { value: 'light', label: 'Light', description: 'Warm paper and deep ink' },
  { value: 'dark', label: 'Dark', description: 'Forefelt’s strongest expression' },
];

export default function AppearanceScreen() {
  const { appearance, colors, setAppearance } = useForefeltTheme();

  const choose = async (next: AppearancePreference) => {
    selectionHaptic();
    await setAppearance(next);
  };

  return (
    <Screen
      edges={Platform.OS === 'android' ? ['top', 'left', 'right', 'bottom'] : ['left', 'right', 'bottom']}
      contentStyle={styles.screen}>
      <View style={styles.topBar}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.textTertiary }]}>APPEARANCE</Text>
          <Text style={[styles.title, { color: colors.text }]}>Choose the room.</Text>
        </View>
        <Pressable
          accessibilityLabel="Close appearance settings"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.back()}
          style={({ pressed }) => [
            styles.close,
            { backgroundColor: colors.surface },
            pressed && styles.pressed,
          ]}>
          <ForefeltIcon color={colors.text} name={icons.close} size={16} />
        </Pressable>
      </View>

      <Reveal delay={60} style={styles.options}>
        {options.map((option) => {
          const selected = appearance === option.value;
          return (
            <Pressable
              accessibilityHint={option.description}
              accessibilityLabel={option.label}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              key={option.value}
              onPress={() => void choose(option.value)}
              style={({ pressed }) => [
                styles.option,
                { borderBottomColor: colors.hairline },
                pressed && styles.pressed,
              ]}>
              <View>
                <Text style={[styles.optionLabel, { color: colors.text }]}>{option.label}</Text>
                <Text style={[styles.optionDescription, { color: colors.textTertiary }]}>{option.description}</Text>
              </View>
              <View
                style={[
                  styles.selection,
                  {
                    backgroundColor: selected ? colors.inverse : 'transparent',
                    borderColor: selected ? colors.inverse : colors.border,
                  },
                ]}>
                {selected ? <ForefeltIcon color={colors.inverseText} name={icons.check} size={13} /> : null}
              </View>
            </Pressable>
          );
        })}
      </Reveal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.lg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space.lg,
    paddingBottom: space.xl,
  },
  eyebrow: {
    ...type.eyebrow,
    marginBottom: space.xs,
  },
  title: {
    fontSize: 27,
    lineHeight: 32,
    letterSpacing: -0.65,
    fontWeight: '600',
  },
  close: {
    width: layout.minimumTouchTarget,
    height: layout.minimumTouchTarget,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  options: {
    flex: 1,
  },
  option: {
    minHeight: 74,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.lg,
  },
  optionLabel: {
    ...type.bodyStrong,
    fontSize: 16,
  },
  optionDescription: {
    ...type.caption,
    marginTop: 2,
  },
  selection: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
