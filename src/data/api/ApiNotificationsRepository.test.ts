import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createAxiosClient } from "../../api/axiosClient";
import { server } from "../../test/server";
import { ApiNotificationsRepository } from "./ApiNotificationsRepository";

const notification = {
  id: "notification-1",
  event_type: "new_case_submitted",
  title: "New case ready for review",
  message: "CG-20260817-ABCD was submitted and is ready for review.",
  case: {
    uuid: "report-1",
    reference_code: "CG-20260817-ABCD",
  },
  is_read: false,
  read_at: null,
  created_at: "2026-08-17T10:00:00.000Z",
};

describe("ApiNotificationsRepository", () => {
  it("maps the durable notification feed and read mutations", async () => {
    const baseUrl = "https://api.caneguard.test";
    server.use(
      http.get(`${baseUrl}/api/v1/notifications`, () =>
        HttpResponse.json({
          data: [notification],
          meta: { unread_count: 1, returned_count: 1 },
        }),
      ),
      http.patch(`${baseUrl}/api/v1/notifications/notification-1/read`, () =>
        HttpResponse.json({
          data: {
            ...notification,
            is_read: true,
            read_at: "2026-08-17T10:01:00.000Z",
          },
        }),
      ),
      http.post(`${baseUrl}/api/v1/notifications/read-all`, () =>
        HttpResponse.json({
          data: [],
          meta: { marked_count: 1, unread_count: 0 },
        }),
      ),
    );
    const repository = new ApiNotificationsRepository(
      createAxiosClient({ apiBaseUrl: baseUrl }),
    );

    await expect(repository.listNotifications()).resolves.toEqual({
      notifications: [
        expect.objectContaining({
          id: "notification-1",
          eventType: "new_case_submitted",
          caseUuid: "report-1",
          isRead: false,
        }),
      ],
      unreadCount: 1,
      unreadCounts: undefined,
      generatedAt: null,
      nextCursor: null,
    });
    await expect(
      repository.markNotificationRead("notification-1"),
    ).resolves.toMatchObject({ isRead: true });
    await expect(repository.markAllNotificationsRead()).resolves.toBeUndefined();
  });

  it("sends the filters, reads the cursor and maps the server fields", async () => {
    const baseUrl = "https://api.caneguard.test";
    let seen: URL | null = null;
    server.use(
      http.get(`${baseUrl}/api/v1/notifications`, ({ request }) => {
        seen = new URL(request.url);
        return HttpResponse.json({
          data: [
            {
              ...notification,
              category: "action_needed",
              priority: "urgent",
              group_key: "case:report-1",
              archived_at: null,
              actions: [
                { id: "review_case", primary: true, target: { type: "case", uuid: "report-1" } },
              ],
            },
            { ...notification, id: "notification-2", category: "mystery", priority: "huge" },
          ],
          links: { next: `${baseUrl}/api/v1/notifications?cursor=abc123&per_page=20` },
          meta: {
            unread_count: 2,
            returned_count: 2,
            unread_counts: { total: 2, action_needed: 1, advisory: 0, update: 1, reminder: 0 },
            generated_at: "2026-11-29T06:48:48.272901Z",
          },
        });
      }),
    );
    const repository = new ApiNotificationsRepository(
      createAxiosClient({ apiBaseUrl: baseUrl }),
    );

    const feed = await repository.listNotificationsPage({
      perPage: 20,
      cursor: "prev",
      category: "action_needed",
      unread: true,
      archived: true,
      caseQuery: "CG-2026",
    });

    expect(Object.fromEntries(seen!.searchParams)).toEqual({
      per_page: "20",
      cursor: "prev",
      category: "action_needed",
      unread: "1",
      archived: "1",
      case: "CG-2026",
    });
    expect(feed.nextCursor).toBe("abc123");
    expect(feed.generatedAt).toBe("2026-11-29T06:48:48.272901Z");
    expect(feed.unreadCounts?.action_needed).toBe(1);
    expect(feed.notifications[0]).toMatchObject({
      category: "action_needed",
      priority: "urgent",
      groupKey: "case:report-1",
      actions: [expect.objectContaining({ id: "review_case" })],
    });
    // An unrecognised value falls back to the client map instead of failing.
    expect(feed.notifications[1].category).toBeUndefined();
    expect(feed.notifications[1].priority).toBeUndefined();
  });

  it("patches read and archive state and sends the read-all watermark", async () => {
    const baseUrl = "https://api.caneguard.test";
    const bodies: unknown[] = [];
    server.use(
      http.patch(`${baseUrl}/api/v1/notifications/notification-1`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          data: { ...notification, archived_at: "2026-11-29T00:00:00.000Z" },
        });
      }),
      http.post(`${baseUrl}/api/v1/notifications/read-all`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ data: [], meta: { marked_count: 1, unread_count: 2 } });
      }),
    );
    const repository = new ApiNotificationsRepository(
      createAxiosClient({ apiBaseUrl: baseUrl }),
    );

    await expect(
      repository.updateNotification("notification-1", { archived: true }),
    ).resolves.toMatchObject({ archivedAt: "2026-11-29T00:00:00.000Z" });
    await repository.markAllNotificationsRead({ before: "2026-11-29T06:48:48.272901Z" });
    await repository.markAllNotificationsRead();

    expect(bodies).toEqual([
      { archived: true },
      { before: "2026-11-29T06:48:48.272901Z" },
      {},
    ]);
  });
});
