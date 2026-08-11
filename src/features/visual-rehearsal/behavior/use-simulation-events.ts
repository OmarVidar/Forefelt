import { useEffect } from 'react';

import type { SimulationEvent } from '@/features/visual-rehearsal/types';

export function useSimulationEvents({
  enabled,
  events,
  onEvent,
}: {
  enabled: boolean;
  events: readonly SimulationEvent[];
  onEvent: (event: SimulationEvent) => void;
}) {
  useEffect(() => {
    if (!enabled) return;
    const timers = events.map((event) =>
      setTimeout(() => onEvent(event), event.triggerAfterMs),
    );
    return () => timers.forEach(clearTimeout);
  }, [enabled, events, onEvent]);
}
