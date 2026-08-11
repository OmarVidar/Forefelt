/*
 * The Worker independently authorizes this behavior only when its private
 * ENVIRONMENT is "development". The __DEV__ check prevents release clients
 * from requesting or triggering it even if they are pointed at a dev Worker.
 */
export function creatorIntroOpeningPrompt(
  serverEnabled: boolean | undefined,
): string | undefined {
  if (!__DEV__ || serverEnabled !== true) {
    return undefined;
  }

  return [
    'Begin the development-only creator intro now.',
    'Keep it spontaneous and very short, then move naturally into the assigned rehearsal role exactly as instructed.',
  ].join(' ');
}
