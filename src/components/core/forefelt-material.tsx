import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassViewProps,
} from 'expo-glass-effect';
import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, View, type ViewProps } from 'react-native';

import { useForefeltTheme } from '@/design/theme-provider';
import { useReduceTransparency } from '@/hooks/use-reduce-transparency';

type ForefeltMaterialProps = PropsWithChildren<
  ViewProps & {
    interactive?: boolean;
    materialStyle?: 'clear' | 'regular';
  }
>;

function canUseLiquidGlass() {
  if (Platform.OS !== 'ios') return false;
  try {
    return isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

export function ForefeltMaterial({
  children,
  interactive = false,
  materialStyle = 'clear',
  style,
  ...viewProps
}: ForefeltMaterialProps) {
  const { colors, isDark } = useForefeltTheme();
  const reduceTransparency = useReduceTransparency();
  const glassAvailable = canUseLiquidGlass() && !reduceTransparency;

  if (glassAvailable) {
    const glassProps: GlassViewProps = {
      colorScheme: isDark ? 'dark' : 'light',
      glassEffectStyle: materialStyle,
      isInteractive: interactive,
      tintColor: isDark ? 'rgba(4, 4, 4, 0.16)' : 'rgba(255, 255, 255, 0.12)',
    };

    return (
      <GlassView {...glassProps} {...viewProps} style={[styles.material, style]}>
        {children}
      </GlassView>
    );
  }

  return (
    <View
      {...viewProps}
      style={[
        styles.material,
        {
          backgroundColor: reduceTransparency ? colors.elevated : colors.surface,
          borderColor: colors.border,
          borderWidth: StyleSheet.hairlineWidth,
        },
        style,
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  material: {
    overflow: 'hidden',
  },
});
