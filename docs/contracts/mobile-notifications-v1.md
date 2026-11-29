# Mobile notification feed contract

The `mobile-notifications-v1` contract is the owner-scoped REST feed for durable attention items on Mobile.

The API returns the authenticated field reporter's notifications only.
The `sync.before` checkpoint and cursor links describe one complete snapshot boundary.
The feed serves a bounded window anchored to that checkpoint: every unread item, plus read items created in the 60 days before `sync.before`, capped at the 500 newest rows of that window.
Every response carries `sync.version` (a digest of the served rows as the phone receives them plus the reported `total` and `truncated`, so a new, read or aged-out item moves it), `sync.total` (items in the window before the 500-row cap), `sync.truncated` and `sync.unchanged`. Sending `since=<version>` on the first request returns no rows and `sync.unchanged: true` when the window has not changed; `since` is ignored once a `cursor` is present. Every continuation page is bound to the version the download started with: `links.next` carries `sync_version`, and a window that changes mid-download answers `409 SYNC_RESTART` with the new `sync` envelope so the phone starts the feed again instead of acknowledging items it never received.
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

Both require the field-reporter role, the `mobile.token` middleware, and the `notification:read` ability.
Each item is loaded through the authenticated user's notifications relation, so another account's notification can never be read or acknowledged, and a cross-owner identifier answers `404`.
Marking an already-read item is idempotent and preserves the first `read_at` timestamp.
Acknowledging a notification never blocks opening its destination on Mobile: a failed mutation leaves the item unread and surfaces a recoverable message.

### Seen event

Opening an advisory item (`PATCH .../read`) or reading everything (`POST .../read-all`) is the Seen event: an owned `advisory_available` item matching the case's current advisory UUID moves still-`delivered` advice to `acknowledged` and stamps `advisory.acknowledged_at`, which the office shows as Seen at that time. Both actions can acknowledge a previously read item using its original read time; read-all uses the earliest read time among matching items. An item with a different advisory UUID, or one announcing an earlier selection of the same advisory (the advisory was replaced and selected again), acknowledges nothing: each selection is its own Seen event. Items carry the selection in an optional `selection_generation` data marker; items without it match only if their advisory UUID matches and their `advisory.selected_at` timestamp is at or after the current selection time at millisecond precision. An unknown or invalid timestamp cannot establish a match. Repeating the call does not change an already acknowledged time.

## Server taxonomy, actions and archive (additive)

Items carry optional top-level fields; an older server omits them and clients must treat each as absent, never as an error. `case` stays closed.

| Field | Meaning |
|---|---|
| `category` | `action_needed`, `advisory`, `update` or `reminder` |
| `priority` | `urgent`, `high`, `normal` or `low` |
| `title_key` | The `event_type`, usable to localise; `title` and `message` stay the fallback text |
| `params` | Non-sensitive values already shown today (`reference_code`, `target_visit_date`, `week`); never names or locations |
| `actions` | `[{ id, primary, target: { type: assignment|case|report, uuid } }]` |
| `group_key` | `case:<case uuid>`, otherwise `event:<event_type>` |
| `archived_at` | Always `null` in this feed |

**Clients must ignore an `actions[].id` they do not recognise** and fall back to opening the item. An unknown `event_type` is served as `update` / `normal` with no actions.

Known action ids: `open_assignment`, `answer_request`, `review_case`, `finish_review`, `read_answer`, `read_advisory`, `view_result`, `open_weekly_report`.

### Archive and sync

Archived items are excluded from the served window. Archiving or unarchiving therefore changes `sync.version`: a phone that refreshes with `since=<old version>` gets `unchanged: false` and the full window, and replaces its snapshot, which drops the archived item. Phones that predate these fields behave the same way. The 60-day / 500-row window is unchanged.

### Additional mutations

| Method | Path | Body | Result |
|---|---|---|---|
| `PATCH` | `/api/v1/mobile/notifications/{notification}` | `{ is_read?: bool, archived?: bool }` (at least one) | `{ data: <notification>, meta: { unread_count } }`; idempotent; an empty body or wrong types answers `422 VALIDATION_ERROR` |
| `POST` | `/api/v1/mobile/notifications/read-all` | `{ before?: ISO-8601, category?: string }` | with `before`, only items created before the whole second that holds it are marked (items stamped in that second stay unread); an unknown category answers `422`; archived items are never marked |

`PATCH .../{notification}/read` is unchanged. The web inbox serves the same routes under `/api/v1/notifications`.
