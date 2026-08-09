import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, opacity, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { selectionHaptic } from '@/lib/haptics';

type SettingsRowProps = {
  label: string;
  description?: string;
  value?: string;
  icon: React.ComponentProps<typeof ForefeltIcon>['name'];
  onPress: () => void;
};

export function SettingsRow({ label, description, value, icon, onPress }: SettingsRowProps) {
  const { colors } = useForefeltTheme();

  return (
    <Pressable
      accessibilityHint={description}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityValue={value ? { text: value } : undefined}
      onPress={() => {
        selectionHaptic();
        onPress();
      }}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.hairline },
        pressed && styles.pressed,
      ]}>
      <View style={styles.leading}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ForefeltIcon color={colors.textSecondary} name={icon} size={19} />
        </View>
        <View style={styles.copy}>
          <Text maxFontSizeMultiplier={1.3} style={[styles.label, { color: colors.text }]}>
            {label}
          </Text>
          {description ? (
            <Text maxFontSizeMultiplier={1.3} style={[styles.description, { color: colors.textTertiary }]}>
              {description}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.end}>
        {value ? <Text style={[styles.value, { color: colors.textSecondary }]}>{value}</Text> : null}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ForefeltIcon color={colors.textTertiary} name={icons.chevronRight} size={13} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 68,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  leading: {
    minHeight: layout.minimumTouchTarget,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  copy: {
    flex: 1,
    paddingVertical: space.sm,
  },
  label: {
    ...type.bodyStrong,
    fontSize: 16,
  },
  description: {
    ...type.caption,
    marginTop: 2,
  },
  end: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  value: {
    ...type.caption,
  },
  pressed: {
    opacity: opacity.pressed,
  },
});
