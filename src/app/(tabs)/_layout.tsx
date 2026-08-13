import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';

export default function TabLayout() {
  const { colors } = useForefeltTheme();
  const { status } = useEntrySession();

  if (status === 'loading') return null;
  if (status === 'entry') return <Redirect href="/" />;

  return (
    <NativeTabs
      backgroundColor={colors.canvas}
      blurEffect="none"
      disableTransparentOnScrollEdge
      iconColor={{ default: colors.textTertiary, selected: colors.text }}
      labelStyle={{
        default: { color: colors.textTertiary, fontSize: 10, fontWeight: '500' },
        selected: { color: colors.text, fontSize: 10, fontWeight: '600' },
      }}
      minimizeBehavior="never"
      shadowColor={colors.hairline}
      tintColor={colors.text}>
      <NativeTabs.Trigger
        accessibilityLabel="Home"
        contentStyle={{ backgroundColor: colors.canvas }}
        disableAutomaticContentInsets
        name="index">
        <NativeTabs.Trigger.Icon
          md={{ default: 'radio_button_unchecked', selected: 'adjust' }}
          sf={{ default: 'circle', selected: 'circle.inset.filled' }}
        />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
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
        accessibilityLabel="Progress"
        contentStyle={{ backgroundColor: colors.canvas }}
        disableAutomaticContentInsets
        name="progress">
        <NativeTabs.Trigger.Icon
          md={{ default: 'monitoring', selected: 'monitoring' }}
          sf={{
            default: 'waveform.path.ecg.rectangle',
            selected: 'waveform.path.ecg.rectangle.fill',
          }}
        />
        <NativeTabs.Trigger.Label>Progress</NativeTabs.Trigger.Label>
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
    </NativeTabs>
  );
}
