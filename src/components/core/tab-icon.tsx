import { ForefeltIcon } from '@/components/core/forefelt-icon';
import { StyleSheet, View, type ColorValue } from 'react-native';

type TabIconProps = {
  color: ColorValue;
  focused: boolean;
  kind: 'home' | 'progress' | 'you';
};

const iconNames = {
  home: {
    selected: { ios: 'circle.inset.filled', android: 'circle', web: 'circle' },
    idle: { ios: 'circle', android: 'circle', web: 'circle' },
  },
  progress: {
    selected: { ios: 'waveform.path.ecg.rectangle.fill', android: 'monitoring', web: 'monitoring' },
    idle: { ios: 'waveform.path.ecg.rectangle', android: 'monitoring', web: 'monitoring' },
  },
  you: {
    selected: { ios: 'person.crop.circle.fill', android: 'account_circle', web: 'account_circle' },
    idle: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' },
  },
} as const;

export function TabIcon({ color, focused, kind }: TabIconProps) {
  return (
    <View style={styles.frame}>
      <ForefeltIcon color={color} name={iconNames[kind][focused ? 'selected' : 'idle']} size={22} />
      <View style={[styles.marker, { backgroundColor: color, opacity: focused ? 1 : 0 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: 32,
    height: 28,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  marker: {
    width: 3,
    height: 3,
    borderRadius: 2,
    marginTop: 3,
  },
});
