export type AnalyticsEventName =
  | 'onboarding_complete'
  | 'situation_created'
  | 'rehearsal_started'
  | 'rehearsal_completed'
  | 'rehearsal_mode_selected'
  | 'video_rehearsal_started'
  | 'video_rehearsal_completed'
  | 'video_rehearsal_abandoned'
  | 'camera_permission_denied'
  | 'video_fallback_to_voice'
  | 'visual_provider_session_started'
  | 'visual_provider_session_failed'
  | 'feedback_viewed'
  | 'retry_started'
  | 'mission_accepted'
  | 'mission_attempted'
  | 'mission_completed'
  | 'debrief_completed'
  | 'progress_viewed'
  | 'report_highlight_opened'
  | 'real_world_debrief_started'
  | 'real_world_debrief_completed'
  | 'real_world_debrief_abandoned'
  | 'quick_note_added'
  | 'real_world_rep_logged'
  | 'perception_submission_started'
  | 'interpretation_completed'
  | 'clarification_requested'
  | 'test_launched'
  | 'judge_opened'
  | 'response_submitted'
  | 'result_viewed'
  | 'test_revised'
  | 'rehearsal_started_from_result'
  | 'real_world_action_completed'
  | 'shared_scenario_opened'
  | 'subscription_started'
  | 'community_opened'
  | 'community_channel_changed'
  | 'community_message_sent'
  | 'community_reaction_added'
  | 'community_report_submitted';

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
