import type { SymbolViewProps } from 'expo-symbols';
import androidMedium from 'expo-symbols/androidWeights/medium';

export function resolveForefeltSymbolWeight(
  weight: SymbolViewProps['weight'],
): SymbolViewProps['weight'] {
  return typeof weight === 'string'
    ? { ios: weight, android: androidMedium }
    : weight;
}
