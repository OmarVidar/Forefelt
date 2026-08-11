import { useCallback, useEffect, useMemo } from 'react';
import {
  cancelAnimation,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import type { RehearsalTurn } from '@/features/rehearsal/model';
import type {
  HumanAnimationState,
  HumanBehaviorState,
  SimulationEvent,
} from '@/features/visual-rehearsal/types';

type LiveVisualState = 'connecting' | 'listening' | 'speaking' | 'ended';

function clamp(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function useVisualBehavior(
  baseline: HumanBehaviorState,
  seed: number,
) {
  const mouth = useSharedValue(0);
  const blink = useSharedValue(1);
  const breath = useSharedValue(0);
  const gazeX = useSharedValue(0);
  const headTilt = useSharedValue(0);
  const warmth = useSharedValue(baseline.warmth);
  const skepticism = useSharedValue(baseline.skepticism);

  useEffect(() => {
    breath.set(withRepeat(withTiming(1, { duration: 2_900 + (seed % 700) }), -1, true));
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleBlink = (iteration: number) => {
      const wait = 2_400 + ((seed + iteration * 1_741) % 3_500);
      timer = setTimeout(() => {
        if (cancelled) return;
        blink.set(
          withSequence(
            withTiming(0.08, { duration: 75 }),
            withTiming(1, { duration: 105 }),
          ),
        );
        scheduleBlink(iteration + 1);
      }, wait);
    };

    scheduleBlink(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      cancelAnimation(breath);
      cancelAnimation(blink);
    };
  }, [blink, breath, seed]);

  const onActorAudioLevel = useCallback(
    (level: number) => {
      mouth.set(
        withSequence(
          withTiming(clamp(0.14 + level * 0.86), { duration: 55 }),
          withTiming(0.06, { duration: 115 }),
        ),
      );
    },
    [mouth],
  );

  const onSessionState = useCallback(
    (state: LiveVisualState) => {
      if (state === 'speaking') {
        gazeX.set(withTiming(0, { duration: 260 }));
        headTilt.set(withTiming(0.5, { duration: 400 }));
      } else if (state === 'listening') {
        mouth.set(withTiming(0, { duration: 120 }));
        gazeX.set(withTiming((seed % 3) - 1, { duration: 420 }));
        headTilt.set(withTiming(-0.8, { duration: 520 }));
      } else if (state === 'ended') {
        mouth.set(withTiming(0, { duration: 100 }));
        gazeX.set(withTiming(0, { duration: 220 }));
      }
    },
    [gazeX, headTilt, mouth, seed],
  );

  const onTurns = useCallback(
    (turns: RehearsalTurn[]) => {
      const latestActor = [...turns].reverse().find((turn) => turn.speaker === 'actor')?.text ?? '';
      const normalized = latestActor.toLowerCase();
      const skeptical = /\b(?:really|why|not sure|wait|but|however)\b|\?/u.test(normalized);
      const amused = /\b(?:haha|funny|love|great|nice)\b|!/u.test(normalized);
      skepticism.set(withTiming(skeptical ? 0.7 : baseline.skepticism, { duration: 520 }));
      warmth.set(withTiming(amused ? 0.82 : baseline.warmth, { duration: 620 }));
      headTilt.set(withTiming(skeptical ? 3.2 : amused ? -1.8 : 0, { duration: 520 }));
    },
    [baseline.skepticism, baseline.warmth, headTilt, skepticism, warmth],
  );

  const onSimulationEvent = useCallback(
    (event: SimulationEvent) => {
      if (event.type === 'attention_shift' || event.type === 'ambient_distraction') {
        gazeX.set(
          withSequence(
            withTiming(seed % 2 === 0 ? -5 : 5, { duration: 360 }),
            withDelay(event.durationMs, withTiming(0, { duration: 440 })),
          ),
        );
      } else if (event.type === 'check_notes') {
        gazeX.set(
          withSequence(
            withTiming(-3, { duration: 320 }),
            withDelay(event.durationMs, withTiming(0, { duration: 420 })),
          ),
        );
        headTilt.set(
          withSequence(
            withTiming(3.5, { duration: 350 }),
            withDelay(event.durationMs, withTiming(0, { duration: 480 })),
          ),
        );
      } else {
        headTilt.set(
          withSequence(
            withTiming(-2.2, { duration: 400 }),
            withTiming(0.8, { duration: 620 }),
          ),
        );
      }
    },
    [gazeX, headTilt, seed],
  );

  const animation = useMemo<HumanAnimationState>(
    () => ({ mouth, blink, breath, gazeX, headTilt, warmth, skepticism }),
    [blink, breath, gazeX, headTilt, mouth, skepticism, warmth],
  );

  return {
    animation,
    onActorAudioLevel,
    onSessionState,
    onTurns,
    onSimulationEvent,
  };
}
