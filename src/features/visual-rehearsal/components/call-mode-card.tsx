import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { ForefeltIcon, icons } from '@/components/core/forefelt-icon';
import { motion, opacity, radius, space, type } from '@/design/tokens';
import { useForefeltTheme } from '@/design/theme-provider';
import { RehearsalPersonVisual } from '@/features/visual-rehearsal/renderer/rehearsal-person-visual';
import type {
  EnvironmentConfig,
  GenderPresentation,
  RehearsalMode,
} from '@/features/visual-rehearsal/types';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { transitionHaptic } from '@/lib/haptics';

type CallModeCardProps = {
  mode: RehearsalMode;
  presentation: GenderPresentation;
  palette: EnvironmentConfig['palette'];
  seed: number;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  onPress: () => void;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function CallModeCard({
  mode,
  presentation,
  palette,
  seed,
  disabled = false,
  loading = false,
  compact = false,
  onPress,
}: CallModeCardProps) {
  const { colors } = useForefeltTheme();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const isVideo = mode === 'video';
  const unavailable = disabled || loading;
  const title = isVideo ? 'Video Call' : 'Voice Call';
  const detail = isVideo ? 'Practice face-to-face' : 'Keep it voice-only';

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reducedMotion ? 1 : scale.value }],
  }));

  return (
    <AnimatedPressable
      accessibilityHint={isVideo ? 'Starts an immersive video rehearsal' : 'Starts an audio rehearsal'}
      accessibilityLabel={title}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: unavailable }}
      disabled={unavailable}
      onPress={onPress}
      onPressIn={() => scale.set(withSpring(0.985, motion.spring.press))}
      onPressOut={() => scale.set(withSpring(1, motion.spring.press))}
      onTouchEnd={() => {
        if (!unavailable) transitionHaptic();
      }}
      style={[
        styles.card,
        isVideo ? styles.videoCard : styles.voiceCard,
        compact && (isVideo ? styles.videoCardCompact : styles.voiceCardCompact),
        {
          backgroundColor: isVideo ? palette.background : colors.surfaceStrong,
          borderColor: isVideo ? alpha(palette.light, 0.24) : colors.border,
          opacity: unavailable ? opacity.disabled : 1,
        },
        animatedStyle,
      ]}>
      <View
        style={[
          styles.visualField,
          !isVideo && styles.voiceVisualField,
          {
            backgroundColor: isVideo ? palette.shadow : palette.background,
          },
        ]}>
        <View style={[styles.ambientDisc, { backgroundColor: alpha(palette.midground, isVideo ? 0.58 : 0.36) }]} />
        <RehearsalPersonVisual
          compact={!isVideo || compact}
          mode={mode}
          palette={palette}
          presentation={presentation}
          seed={seed}
        />
      </View>

      <View style={[styles.copy, !isVideo && styles.voiceCopy]}>
        <Text style={[styles.eyebrow, { color: isVideo ? alpha(palette.light, 0.72) : colors.textTertiary }]}>
          {isVideo ? 'PRIMARY' : 'AUDIO ONLY'}
        </Text>
        <Text style={[styles.title, !isVideo && styles.voiceTitle, { color: isVideo ? '#FFFFFF' : colors.text }]}>
          {title}
        </Text>
        <Text style={[styles.detail, { color: isVideo ? alpha('#FFFFFF', 0.66) : colors.textSecondary }]}>
          {detail}
        </Text>
      </View>

      <View
        style={[
          styles.action,
          !isVideo && styles.voiceAction,
          {
            backgroundColor: isVideo ? alpha('#FFFFFF', 0.14) : colors.surface,
            borderColor: isVideo ? alpha('#FFFFFF', 0.16) : colors.border,
          },
        ]}>
        {loading ? (
          <ActivityIndicator color={isVideo ? '#FFFFFF' : colors.text} size="small" />
        ) : (
          <ForefeltIcon color={isVideo ? '#FFFFFF' : colors.text} name={icons.arrowRight} size={16} />
        )}
      </View>
    </AnimatedPressable>
  );
}

function alpha(hex: string, opacityValue: number) {
  const normalized = hex.replace('#', '');
  if (normalized.length !== 6) return `rgba(255,255,255,${opacityValue})`;
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${red},${green},${blue},${opacityValue})`;
}

const styles = StyleSheet.create({
  card: {
    position: 'relative',
    width: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  videoCard: { height: 244 },
  videoCardCompact: { height: 196 },
  voiceCard: {
    height: 126,
    flexDirection: 'row',
    alignItems: 'center',
  },
  voiceCardCompact: { height: 108 },
  visualField: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: '61%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  voiceVisualField: {
    width: '42%',
    opacity: 0.88,
  },
  ambientDisc: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 105,
    right: -38,
    top: -32,
  },
  copy: {
    position: 'absolute',
    left: space.lg,
    bottom: space.lg,
    maxWidth: '52%',
  },
  voiceCopy: {
    position: 'relative',
    left: 0,
    bottom: 0,
    maxWidth: '58%',
    marginLeft: space.lg,
  },
  eyebrow: { ...type.eyebrow, fontSize: 9 },
  title: {
    marginTop: space.xxs,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.8,
    fontWeight: '600',
  },
  voiceTitle: {
    fontSize: 22,
    lineHeight: 25,
    letterSpacing: -0.45,
  },
  detail: { ...type.caption, marginTop: 3 },
  action: {
    position: 'absolute',
    right: space.md,
    bottom: space.md,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceAction: {
    top: '50%',
    bottom: undefined,
    marginTop: -20,
  },
});
