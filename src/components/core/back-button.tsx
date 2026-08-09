import { Pressable, StyleSheet } from 'react-native';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { layout, opacity, radius } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { selectionHaptic } from '@/lib/haptics';

type BackButtonProps = {
  onPress: () => void;
};

export function BackButton({ onPress }: BackButtonProps) {
  const { colors } = useForefeltTheme();

  return (
    <Pressable
      accessibilityLabel="Go back"
      accessibilityRole="button"
      hitSlop={8}
      onPress={() => {
        selectionHaptic();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed ? colors.surface : 'transparent' },
        pressed && styles.pressed,
      ]}>
      <ForefeltIcon color={colors.text} name={icons.back} size={18} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: layout.minimumTouchTarget,
    height: layout.minimumTouchTarget,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: opacity.pressed,
    transform: [{ scale: 0.96 }],
  },
});
