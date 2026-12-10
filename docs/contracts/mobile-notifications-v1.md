# Mobile notification feed contract

Changelog (stays v1, additive): `sync.mode` (`unchanged`, `partial`, `full_snapshot`) added so an empty window is explicitly authoritative.

The `mobile-notifications-v1` contract is the owner-scoped REST feed for durable attention items on Mobile.

The API returns the authenticated user's own notifications only: a field reporter's, or, while `caneguard.farmer.notifications_enabled` is on, an eligible farmer's linked-case and owned-request items (see [Farmer audience](#farmer-audience)).
The `sync.before` checkpoint and cursor links describe one complete snapshot boundary.
The feed serves a bounded window anchored to that checkpoint: every unread item, plus read items created in the 60 days before `sync.before`, capped at the 500 newest rows of that window.
Every response carries `sync.version` (a digest of the served rows as the phone receives them plus the reported `total` and `truncated`, so a new, read or aged-out item moves it), `sync.total` (items in the window before the 500-row cap), `sync.truncated` and `sync.unchanged`. Sending `since=<version>` on the first request returns no rows and `sync.unchanged: true` when the window has not changed; `since` is ignored once a `cursor` is present. Every continuation page is bound to the version the download started with: `links.next` carries `sync_version`, and a window that changes mid-download answers `409 SYNC_RESTART` with the new `sync` envelope so the phone starts the feed again instead of acknowledging items it never received.
Every response also carries `sync.mode`, which says whether the phone may treat the download as the authoritative window (additive; an older server omits it, and a client then falls back to its previous behaviour):

| `sync.mode` | Meaning | Rows |
|---|---|---|
| `unchanged` | `since` matched `sync.version`. Keep the local snapshot. | none |
| `partial` | A page with more to come (`links.next` is set). Buffer it; the snapshot is not complete. | a slice |
| `full_snapshot` | This response completes the window (`links.next` is `null`). Together with the earlier `partial` pages of the same download it is the whole window, so replace the local snapshot with exactly those rows. | the last slice, **possibly zero** |

A download is the first request and its continuation pages, so the final page is `full_snapshot` even when it holds no rows: a window emptied by archiving, aging out or reading everything arrives as `full_snapshot` with `data: []` and `sync.total: 0`, and the phone must drop every local item. Do not infer authority from a row field such as `archived_at`; an empty feed has no row to carry it. A `409 SYNC_RESTART` carries no `mode`; start the feed again.

Read history older than the window is never served, so a long-lived account refreshes in a bounded number of pages instead of paging through every item it was ever sent.
Advisory notifications include the validated office content in both `content`
and the structured `advisory` payload; clients may render either representation.
The client replaces its local snapshot only after every page validates successfully.

Mobile does not connect to Reverb or any WebSocket service.
Refresh is lifecycle-driven by the Mobile application and failed refreshes leave the last successful local snapshot visible.

Reading the feed never writes.
Follow-up due items are derived by the scheduled `notifications:derive-follow-up-due` command, which runs every 15 minutes on the Laravel scheduler; an install whose scheduler does not run never creates them.
The derivation requires a target visit date, a date before the API's current date, and incomplete field validation.
No service-level deadline is invented for assignments without a target date.

## Farmer request replies

A reviewer reply creates one `farmer_inquiry_reply` item for the request owner.
An accepted follow-up ask creates one owner-only `farmer_inquiry_followup` item with the same `open_inquiry` action and the original inquiry UUID.
Its localized copy is generic; prompt, response and photo are available only from authorized inquiry detail.
Clients that do not recognize the event retain the item and use fallback copy and the known action when supported.
The owner sees it while farmer notifications are enabled and the request still belongs to them.
The feed item has category `advisory`, priority `normal`, and an `actions` entry with `id: open_inquiry` and `target: { type: inquiry, uuid: <inquiry UUID> }`.
The item does not include the reply text; the app loads the owner's request through the farmer inquiry API.

For an eligible device with advisory push enabled, a single Expo push has `data.kind: single`, `data.event_type: farmer_inquiry_reply`, `data.notification_id`, `data.category: advisory`, `data.action_id: open_inquiry`, and `data.inquiry_uuid`.
Lock-screen text does not include the reply.
Grouped or quiet-hours summary pushes do not identify one inquiry; refresh the feed instead.
Pushes follow the existing preference, quiet-hours, device and owner-access checks.
Older clients may show the notification's fallback text without opening the request.
A reply still closes the request; this event does not add an information or photo request workflow.

## Details-request events

Three additive `event_type` values report the office's request for skipped optional details (`sugarcane_variety`, `crop_age`, `cane_class`). They use the standard item shape, route through `case`, and carry plain-English `title` and `message` so an app that does not know the event still shows something sensible. `assignment_uuid` is `null`.

| `event_type` | Recipient | Title / message example |
|---|---|---|
| `details_requested` | The case's field reporter | "Office needs details for CG-2026-0001" / "The office asked for: crop age, sugarcane variety." |
| `details_request_withdrawn` | The case's field reporter | "Details request withdrawn for CG-2026-0001" / "The office no longer needs: crop age." |
| `details_received` | The requesting office reviewer | "Details received for CG-2026-0001" / "The reporter supplied: crop age." |

Each item is created once per request (idempotency keys `details-requested|<request uuid>`, `details-request-withdrawn|<request uuid>`, `details-received|<request uuid>`). The structured request, including its state, travels in the v3 status feed's `detail_request`; the notification is the nudge. See [`mobile-report-detail-request-v1.md`](mobile-report-detail-request-v1.md).

## Read-state actions

The feed is retrieval-oriented, so Mobile acknowledges items through two owner-scoped mutations on the same contract generation:

| Method | Path | Result |
|---|---|---|
| `PATCH` | `/api/v1/mobile/notifications/{notification}/read` | `{ data: <notification>, meta: { unread_count } }` |
| `POST` | `/api/v1/mobile/notifications/read-all` | `{ data: [], meta: { marked_count, unread_count } }` |

Both require the `mobile.token` middleware and either the field-reporter role with the `notification:read` ability, or a farmer holding `farmer:notification` (see [Farmer audience](#farmer-audience)).
Each item is loaded through the authenticated user's notifications relation, so another account's notification can never be read or acknowledged, and a cross-owner identifier answers `404`.
Marking an already-read item is idempotent and preserves the first `read_at` timestamp.
Acknowledging a notification never blocks opening its destination on Mobile: a failed mutation leaves the item unread and surfaces a recoverable message.

### Seen event

The Seen event belongs to the inspector. A farmer reading the same advice never changes `advisory.delivery_state`, `delivered_at` or `acknowledged_at`; the server skips acknowledgement for farmers.

Opening an advisory item (`PATCH .../read`) or reading everything (`POST .../read-all`) is the Seen event: an owned `advisory_available` item matching the case's current advisory UUID moves still-`delivered` advice to `acknowledged` and stamps `advisory.acknowledged_at`, which the office shows as Seen at that time. Both actions can acknowledge a previously read item using its original read time; read-all uses the earliest read time among matching items. An item with a different advisory UUID, or one announcing an earlier selection of the same advisory (the advisory was replaced and selected again), acknowledges nothing: each selection is its own Seen event. Items carry the selection in an optional `selection_generation` data marker; items without it match only if their advisory UUID matches and their `advisory.selected_at` timestamp is at or after the current selection time at millisecond precision. An unknown or invalid timestamp cannot establish a match. Repeating the call does not change an already acknowledged time.

## Server taxonomy, actions and archive (additive)

Items carry optional top-level fields; an older server omits them and clients must treat each as absent, never as an error. `case` stays closed.

| Field | Meaning |
|---|---|
| `category` | `action_needed`, `advisory`, `update` or `reminder` |
| `priority` | `urgent`, `high`, `normal` or `low` |
| `title_key` | The `event_type`, usable to localise; `title` and `message` stay the fallback text |
| `params` | Non-sensitive values already shown today (`reference_code`, `target_visit_date`, `week`); never names or locations |
| `actions` | `[{ id, primary, target: { type: assignment|case|report|inquiry, uuid } }]` |
| `group_key` | `case:<case uuid>`, otherwise `event:<event_type>` |
| `archived_at` | Always `null` in this feed |

**Clients must ignore an `actions[].id` they do not recognise** and fall back to opening the item. An unknown `event_type` is served as `update` / `normal` with no actions.

Known action ids: `open_assignment`, `answer_request`, `review_case`, `finish_review`, `read_answer`, `read_advisory`, `view_result`, `open_weekly_report`, `open_inquiry`.

### Archive and sync

Archived items are excluded from the served window. Archiving or unarchiving therefore changes `sync.version`: a phone that refreshes with `since=<old version>` gets `unchanged: false` and the full window, and replaces its snapshot, which drops the archived item. Phones that predate these fields behave the same way. When the archived item was the last one, the window is empty and the response is `full_snapshot` with no rows (see `sync.mode`). The 60-day / 500-row window is unchanged.

### Additional mutations

| Method | Path | Body | Result |
|---|---|---|---|
| `PATCH` | `/api/v1/mobile/notifications/{notification}` | `{ is_read?: bool, archived?: bool }` (at least one) | `{ data: <notification>, meta: { unread_count } }`; idempotent; an empty body or wrong types answers `422 VALIDATION_ERROR` |
| `POST` | `/api/v1/mobile/notifications/read-all` | `{ before?: ISO-8601, category?: string }` | with `before`, only items created before the whole second that holds it are marked (items stamped in that second stay unread); an unknown category answers `422`; archived items are never marked |

`PATCH .../{notification}/read` is unchanged. The web inbox serves the same routes under `/api/v1/notifications`.

## Farmer audience

Additive and off by default (`caneguard.farmer.notifications_enabled`, default `false`). The feed shape does not change. While the switch is off a farmer is refused on every route below with the same `403` as before.

A farmer holding the `farmer:notification` ability (granted only while the switch is on; reported in `user.capabilities`) may use the four routes `GET /api/v1/mobile/notifications`, `PATCH .../{notification}/read`, `PATCH .../{notification}` and `POST .../read-all`. A farmer never passes `inspector.access`, and every other mobile route stays refused.

What a farmer is served:

- Only their own items for cases the office has linked them to **right now** (see [`farmer-case-link-v1.md`](farmer-case-link-v1.md)), or replies and follow-up asks for their own farmer requests. Unlinking a case removes its items; an id the farmer can no longer see answers `404`.
- Case items are limited to `advisory_available` and `office_review_completed`. Request events use `farmer_inquiry_reply` or `farmer_inquiry_followup` and require current ownership of the request.
- Linked-case items are created after the link only. Linking an existing case sends no catch-up.
- Farmer-safe payload: `assignment_uuid` is `null`, `actions` never target an `assignment`, and `advisory` carries only `uuid`, `title` and `content` (no `code`, `status` or `selected_at`). Never present: inspector or reviewer identity, assignment, notes, coordinates, the typed farmer name, other farmers.
- Copy is chosen by `preferred_language` (`tl` or `en`), `tl` when unset. Case pushes may carry the reference code; request reply pushes use generic text without the reply.
- `PATCH .../read` and `read-all` mark the farmer's own items read and nothing else. They never change the inspector's Seen state.

### Detecting the farmer feed

A farmer app does not infer the feature from the role. It turns the inbox on when `user.capabilities` contains `farmer:notification`, in the sign-in response and in `GET /api/v1/mobile/auth/me`. The list is `["farmer:inquiry", "farmer:advisory", "farmer:notification"]` while all three switches are on; the third is absent while `caneguard.farmer.notifications_enabled` is off. Re-read `/auth/me` on launch: an existing farmer token gains the ability when the switch is turned on, and loses it when it is turned off (the routes answer `403` again, so the app should hide the inbox). Inspector sessions never carry this ability.

### What a farmer item looks like

The standard item shape, with the farmer-safe differences above. For example:

```json
{
  "id": "...", "is_read": false, "created_at": "...", "category": "advisory", "priority": "normal", "group_key": "case:...",
  "event_type": "advisory_available",
  "title": "May payo mula sa opisina",
  "message": "May payo ang opisina para sa inyong bukid (CG-20261202-AB12CD34). I-tap para basahin.",
  "case": { "uuid": "...", "reference_code": "CG-20261202-AB12CD34" },
  "assignment_uuid": null,
  "advisory": { "uuid": "...", "title": "Cut and burn infected stalks", "content": "Remove infected stalks and keep tools clean." },
  "actions": [ { "id": "read_advisory", "primary": true, "target": { "type": "case", "uuid": "..." } } ]
}
```

A farmer has no case screen: `case` targets open a read-only advice page showing the advisory text and the reference code. Do not call any report, assignment or status route for a farmer.

`GET /api/v1/mobile/auth/me` and the sign-in response add `user.notices.case_link` for a farmer while the switch is on: `{ en, tl, language }`. It is the privacy notice the farmer app shows (the screen is mobile work); the text is in [`farmer-case-link-v1.md`](farmer-case-link-v1.md).
