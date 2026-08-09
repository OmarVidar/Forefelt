export type AnalyticsEventName =
  | 'onboarding_complete'
  | 'situation_created'
  | 'rehearsal_started'
  | 'rehearsal_completed'
  | 'feedback_viewed'
  | 'retry_started'
  | 'mission_accepted'
  | 'mission_attempted'
  | 'mission_completed'
  | 'debrief_completed'
  | 'shared_scenario_opened'
  | 'subscription_started';

export type SafeAnalyticsProperties = Record<string, boolean | number | string | undefined>;

export interface AnalyticsClient {
  track(name: AnalyticsEventName, properties?: SafeAnalyticsProperties): void;
}

class DevelopmentAnalyticsClient implements AnalyticsClient {
  track(name: AnalyticsEventName, properties?: SafeAnalyticsProperties) {
    if (__DEV__) {
      // Deliberately never accepts transcripts, situation text, names, or audio.
      console.info(`[analytics] ${name}`, properties ?? {});
    }
  }
}

export const analytics: AnalyticsClient = new DevelopmentAnalyticsClient();
