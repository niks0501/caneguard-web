import { env, mockDataAvailable } from "../config/env";
import { ApiNotificationPreferencesRepository } from "../data/api/ApiNotificationPreferencesRepository";
import type { NotificationPreferencesRepository } from "../data/contracts/NotificationPreferencesRepository";
import { MockNotificationPreferencesRepository } from "../data/mock/MockNotificationPreferencesRepository";

export function createNotificationPreferencesRepository(
  dataSource: "api" | "mock" = env.dataSource,
): NotificationPreferencesRepository {
  return mockDataAvailable && dataSource === "mock"
    ? new MockNotificationPreferencesRepository()
    : new ApiNotificationPreferencesRepository();
}

export const notificationPreferencesRepository = createNotificationPreferencesRepository();
