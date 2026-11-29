import type { AxiosInstance } from "axios";
import { z } from "zod";
import { axiosClient } from "../../api/axiosClient";
import type {
  NotificationPreferences,
  NotificationPreferencesPatch,
} from "../../domain/notificationPreferences.types";
import type { NotificationPreferencesRepository } from "../contracts/NotificationPreferencesRepository";

const category = z.object({ in_app: z.boolean(), push: z.boolean() });
const responseSchema = z.object({
  data: z.object({
    categories: z.object({
      action_needed: category,
      advisory: category,
      update: category,
      reminder: category,
    }),
    quiet_hours: z.object({
      enabled: z.boolean(),
      start: z.string(),
      end: z.string(),
      timezone: z.string(),
    }),
  }),
});

const PATH = "/api/v1/me/notification-preferences";

function map(data: z.infer<typeof responseSchema>["data"]): NotificationPreferences {
  const categories = Object.fromEntries(
    Object.entries(data.categories).map(([key, value]) => [key, { inApp: true, push: value.push }]),
  ) as NotificationPreferences["categories"];
  return { categories, quietHours: data.quiet_hours };
}

export class ApiNotificationPreferencesRepository implements NotificationPreferencesRepository {
  private readonly client: AxiosInstance;

  constructor(client: AxiosInstance = axiosClient) {
    this.client = client;
  }

  async getPreferences(): Promise<NotificationPreferences> {
    const response = await this.client.get(PATH);
    return map(responseSchema.parse(response.data).data);
  }

  async updatePreferences(patch: NotificationPreferencesPatch): Promise<NotificationPreferences> {
    const response = await this.client.patch(PATH, {
      ...(patch.categories ? { categories: patch.categories } : {}),
      ...(patch.quietHours ? { quiet_hours: patch.quietHours } : {}),
    });
    return map(responseSchema.parse(response.data).data);
  }
}
