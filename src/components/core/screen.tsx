import type { PropsWithChildren } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { type Edge, useSafeAreaInsets } from 'react-native-safe-area-context';

import { layout } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';

type ScreenProps = PropsWithChildren<{
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}>;

export function Screen({
  children,
  edges = ['top', 'right', 'bottom', 'left'],
  style,
  contentStyle,
}: ScreenProps) {
  const { colors } = useForefeltTheme();
  const insets = useSafeAreaInsets();
  const contentInsets = {
    paddingTop: edges.includes('top') ? insets.top : 0,
    paddingRight: edges.includes('right') ? insets.right : 0,
    paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
    paddingLeft: edges.includes('left') ? insets.left : 0,
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }, style]}>
      <View style={[styles.contentLayer, contentInsets]}>
        <View style={[styles.content, contentStyle]}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  contentLayer: {
    flex: 1,
    width: '100%',
  },
  content: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    flex: 1,
    alignSelf: 'center',
  },
});
