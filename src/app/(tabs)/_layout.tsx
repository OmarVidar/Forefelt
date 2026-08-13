import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { useForefeltTheme } from '@/design/theme-provider';
import { useEntrySession } from '@/features/auth/entry-session-provider';

export default function TabLayout() {
  const { colors, isDark } = useForefeltTheme();
  const { status } = useEntrySession();

  if (status === 'loading') return null;
  if (status === 'entry') return <Redirect href="/" />;

  return (
    <NativeTabs
      backgroundColor={isDark ? 'rgba(5,5,5,0.82)' : 'rgba(243,241,236,0.84)'}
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
