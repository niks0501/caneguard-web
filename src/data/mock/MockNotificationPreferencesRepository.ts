import {
  applyPreferencesPatch,
  type NotificationPreferences,
  type NotificationPreferencesPatch,
} from "../../domain/notificationPreferences.types";
import type { NotificationPreferencesRepository } from "../contracts/NotificationPreferencesRepository";

export const officeDefaultPreferences = (): NotificationPreferences => ({
  categories: {
    action_needed: { inApp: true, push: false },
    advisory: { inApp: true, push: false },
    update: { inApp: true, push: false },
    reminder: { inApp: true, push: false },
  },
  quietHours: { enabled: true, start: "21:00", end: "06:00", timezone: "Asia/Manila" },
});

export class MockNotificationPreferencesRepository implements NotificationPreferencesRepository {
  private preferences: NotificationPreferences;

  constructor(preferences: NotificationPreferences = officeDefaultPreferences()) {
    this.preferences = preferences;
  }

  async getPreferences() {
    return structuredClone(this.preferences);
  }

  async updatePreferences(patch: NotificationPreferencesPatch) {
    this.preferences = applyPreferencesPatch(this.preferences, patch);
    return structuredClone(this.preferences);
  }
}
