import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { palette } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';

type ForefeltMarkProps = {
  size?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export function ForefeltMark({
  size = 52,
  style,
  accessibilityLabel = 'Forefelt',
}: ForefeltMarkProps) {
  const { isDark } = useForefeltTheme();

  return (
    <View
      style={[
        styles.frame,
        {
          width: size,
          height: size,
        },
        style,
      ]}>
      <Image
        accessibilityLabel={accessibilityLabel}
        contentFit="contain"
        source={require('@/assets/brand/forefelt-mark.png')}
        style={[styles.image, { tintColor: isDark ? palette.paper : palette.ink }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
