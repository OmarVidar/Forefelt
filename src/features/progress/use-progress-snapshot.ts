import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import type { LocalOwnerKey } from '@/features/auth/local-experience-repository';
import { aggregateProgress, type ProgressSnapshot } from '@/features/progress/progress-aggregator';
import {
  readTrainingHistory,
  subscribeToTrainingHistory,
} from '@/features/rehearsal/training-repository';

const cache = new Map<LocalOwnerKey, ProgressSnapshot>();

export function useProgressSnapshot(ownerKey: LocalOwnerKey | null) {
  const [snapshot, setSnapshot] = useState<ProgressSnapshot | null>(
    ownerKey ? cache.get(ownerKey) ?? null : null,
  );

  const refresh = useCallback(async () => {
    if (!ownerKey) return;
    const next = aggregateProgress(await readTrainingHistory(ownerKey));
    cache.set(ownerKey, next);
    setSnapshot(next);
  }, [ownerKey]);

  useFocusEffect(useCallback(() => {
    void refresh();
  }, [refresh]));

  useEffect(() => subscribeToTrainingHistory((changedOwner) => {
    if (changedOwner === ownerKey) void refresh();
  }), [ownerKey, refresh]);

  return { snapshot, refresh };
}
