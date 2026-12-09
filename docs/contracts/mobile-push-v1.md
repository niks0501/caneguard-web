# Mobile push contract

The `mobile-push-v1` contract covers push registration, push preferences and the shape of a push for the CaneGuard phone app. The machine-readable form is [`mobile-push-v1.json`](mobile-push-v1.json), checked by `npm run contract:push-artifact` against the API sources. Push is delivered through Expo. A push is only a nudge: the durable record is still the notification inbox ([`mobile-notifications-v1.md`](mobile-notifications-v1.md)), which is always on and unaffected by anything here.

Errors use the existing `{ "message": string, "code": string }` shape. Validation failures add `errors`.

## Authorization

Every endpoint below needs a mobile bearer token carrying the **`device:write`** ability. Farmers and field reporters both hold it; office accounts have no phone app and are refused (`403 FORBIDDEN`).

* Tokens issued at sign-in from this release carry `device:write`.
* **Sessions issued earlier do not need a new sign-in.** The `mobile.token` middleware already re-derives a current session's abilities on each request and never narrows them, so the first request after deploy adds `device:write` to a current field reporter's or farmer's token. A reporter who no longer holds inspector access keeps `account:security` only and cannot register a phone (no push without access).
* `device:write` is not reported in `/auth/me` `capabilities`; it grants no case authority. Treat a `403` on these endpoints as "push unavailable for this session".

## Devices

`installation_id` is a UUID the app generates once per install and keeps. It is the identity of the phone for push; it is not the sign-in `device_id`.

### `PUT /api/v1/mobile/devices/{installation_id}`

```json
{ "expo_push_token": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", "platform": "android", "app_version": "1.4.0" }
```

* `expo_push_token`: `ExponentPushToken[...]` or `ExpoPushToken[...]`. `platform`: `ios` or `android`. `app_version`: optional, at most 32 characters.
* **Idempotent upsert** → `200`:

```json
{ "data": { "installation_id": "…", "platform": "android", "app_version": "1.4.0", "last_registered_at": "2026-12-01T02:00:00.000Z" } }
```

The token is never returned. Call it after every sign-in, after the token changes and on app start (a cheap way to refresh `last_registered_at`).
* If the installation, or the token under another installation, belonged to another account, it **moves to the caller**. A reinstall (new `installation_id`, same token) replaces the old row.
* Invalid uuid, token or platform → `422 VALIDATION_ERROR`. Missing ability or an office account → `403`. Throttled at 20 requests a minute → `429`.
* The token travels only in the body, never in a URL or a log.

### `DELETE /api/v1/mobile/devices/{installation_id}`

`204`, empty, **idempotent**: the same answer whether or not the device was registered, and it only ever removes the caller's own device. Call it on logout, before discarding the bearer token.

The server also removes a phone's registration when its session is signed out or revoked, when the account's role changes, and when the account is deactivated. The app should simply register again after signing in.

## Preferences

`GET` and `PATCH` `/api/v1/mobile/me/notification-preferences` (same ability). The web mirror is `/api/v1/me/notification-preferences`.

```json
{
  "data": {
    "categories": {
      "action_needed": { "in_app": true, "push": true },
      "advisory":      { "in_app": true, "push": true },
      "update":        { "in_app": true, "push": false },
      "reminder":      { "in_app": true, "push": false }
    },
    "quiet_hours": { "enabled": true, "start": "21:00", "end": "06:00", "timezone": "Asia/Manila" }
  }
}
```

* `in_app` is always `true`. Sending `"in_app": false` answers `422 IN_APP_ALWAYS_ON`.
* **Defaults by role**: field reporters and farmers have push on for `action_needed` and `advisory`, off for `update` and `reminder`. Office roles have every category off. Quiet hours default to enabled, 21:00–06:00 Asia/Manila. The server stores only what differs from the defaults and resets a user's stored choices when their role changes.
* **`PATCH` is partial** and returns the full effective preferences (`200`), for example `{ "categories": { "update": { "push": true } }, "quiet_hours": { "enabled": false } }`. Keys not sent do not change; an empty body changes nothing.
* `quiet_hours` accepts `enabled`, `start`, `end` (`HH:MM`, 24-hour, zero-padded) and `timezone` (an IANA identifier). A window that crosses midnight is normal; `start == end` means no quiet period.
* Errors, all `422`: `UNKNOWN_CATEGORY`, `IN_APP_ALWAYS_ON`, `INVALID_TIME` (a bad `start` or `end`), otherwise `VALIDATION_ERROR` (wrong types, unknown setting names, bad timezone).

## What is pushed

Push events include `follow_up_due`, `follow_up_reminder`, `field_validation_assigned`, `details_requested`, `advisory_available`, `farmer_inquiry_reply`, `farmer_inquiry_followup`, and, only when the user turned `update` push on, `office_review_completed` and `field_validation_assignment_changed`. A push is sent only if the user's category preference allows it, they have a registered phone, the case or inquiry is still visible to them when the push is released, and the item is still unread and not archived. Pushes that fall in quiet hours are **held and released when quiet hours end**; several held pushes become one summary. Several pushes of the same type inside a short window (30 seconds by default) become one grouped push.

### Message

Lock-screen text is privacy-safe: generic wording and, for a case, its reference code, never farmer names, locations or free text.
A single follow-up push uses `kind: single`, `event_type: farmer_inquiry_followup`, `category: advisory`, `action_id: open_inquiry`, the notification ID and original inquiry UUID.
Its Android channel is `advisory`, priority is default, and thread is `event:farmer_inquiry_followup`.
Grouped and quiet-hours summaries open the inbox without an inquiry locator.
Push never contains the follow-up prompt, answer, photo or URL.

| Field | Value |
|---|---|
| `title` / `body` | e.g. `New field visit` / `CG-2026-0001: a field visit was assigned to you`. A group: `CaneGuard` / `2 new field visits assigned`. A summary: `CaneGuard` / `3 updates while you were away` |
| `priority` | `high` for `urgent` and `high` items, otherwise `default` |
| `channelId` (Android) | `action_needed`, `advisory`, `update` or `reminder`: create one Android channel per id. A summary uses the most pressing category held |
| `threadId` | `case:<case uuid>` for a case push; `event:<event_type>` for other single pushes and groups; `summary` for a summary |

### `data`

Always includes `kind`. The keys of each kind are exact:

| `kind` | Keys | Where it goes |
|---|---|---|
| `single` | `notification_id`, `event_type`, `category`, `case_uuid`, `assignment_uuid` or `inquiry_uuid` (when the event has one), `action_id` (the item's primary action, when it has one) | Resolve it exactly like the inbox item with that `notification_id`: `action_id` and the target pick the destination. If the item cannot be resolved, open the inbox |
| `group` | `count`, `event_type`, `category` | Open the inbox. No single case |
| `summary` | `count`, `category` | Open the inbox. No single case |

`action_id` uses the ids in [`mobile-notifications-v1.md`](mobile-notifications-v1.md) (`open_assignment`, `answer_request`, `read_advisory`, `view_result`, …); ignore ids you do not recognise and open the item. Treat `data` as untrusted input: look the item up in the inbox rather than trusting `case_uuid` to authorise anything. After a tap, refresh the inbox feed.

## Server setup (not part of the app)

Push needs `EXPO_PUSH_ENABLED=true`, a running queue worker and scheduler, and FCM/APNs credentials uploaded to the Expo project. With the switch off the server records and sends nothing.
