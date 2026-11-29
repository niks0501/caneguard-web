import type {
  NotificationPreferences,
  NotificationPreferencesPatch,
} from "../../domain/notificationPreferences.types";

export interface NotificationPreferencesRepository {
  getPreferences(): Promise<NotificationPreferences>;
  /** Partial; resolves with the full effective preferences. */
  updatePreferences(patch: NotificationPreferencesPatch): Promise<NotificationPreferences>;
}
