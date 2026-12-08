# Mobile report status API contract v3

`mobile-report-status-v3` is the owner-scoped field-reporter status feed for
Phase 3 office advisories. It keeps the v2 snapshot fields and adds the
nullable `advisory` object. A `null` advisory means that no office guidance has
been selected for the case.

## Endpoint

`GET /api/v3/mobile/reports/statuses`

Authentication, field-reporter ownership, cursor ordering, and checkpoint
semantics are the same as [`mobile-report-status-v2.md`](mobile-report-status-v2.md).
The v3 checkpoint remains `sync.before`; clients must follow `links.next` and
retain the original checkpoint for all pages.
The `sync` block also carries `version`, `total`, `truncated` and `unchanged` as described in v2, including the `sync_version` binding on continuation pages; the v3 version digest covers the lifecycle and advisory fields.

## Lifecycle and workflow status

Each item also carries the lifecycle dimensions beside the legacy
`review_status`, which is unchanged. A completed visit therefore no longer has
to read as "field validation needed" on the client.

| Field | Type | Description |
| --- | --- | --- |
| `lifecycle` | Object | `case_state`, `verification_outcome`, `field_validation_state` and `referral_state`, as in [`report-lifecycle-v1.md`](report-lifecycle-v1.md). Never null; legacy rows fall back to the projection of `review_status`. |
| `workflow_status` | String enum | Server-derived reviewer-facing status: `resolved`, `follow_up`, `field_validation`, `under_review` or `needs_review`, in that precedence (`referred` is retired and no longer emitted, though kept in the JSON schema enum for backward compatibility). It mirrors `deriveWorkflowStatus` in `src/domain/workflowStatus.ts`. |

These are additive v3 fields; v2 keeps its exact shape.

## Advisory payload

The `advisory` payload is delivered only after office validation. A later retirement remains visible for an already selected case so the reporter retains the guidance they received:

| Field | Type | Description |
| --- | --- | --- |
| `uuid` | UUID | Stable advisory identity. |
| `code` | String | Office guidance code. |
| `title` | String | Short guidance title, as it read when the office selected it for this case. |
| `content` | String | Content the field reporter should follow, as it read when the office selected it for this case. |
| `status` | `validated` or `retired` | Selection requires validation; a later retirement remains visible on an already selected case. |
| `selected_at` | ISO-8601 date-time | Time the office selected the guidance for this case. |
| `delivery_state` | `pending`, `delivered`, `acknowledged` | Server delivery state across the feed and notification channels. |
| `delivered_at` | ISO-8601 date-time or null | Time the durable notification was recorded. |
| `validated_at` | ISO-8601 date-time or null | Time the office validated the guidance. |

`title` and `content` are frozen on the report at selection time (`advisory_title_snapshot` and `advisory_content_snapshot`), so a later edit to the library entry never rewrites guidance a reporter already received. Reports selected before this was introduced were backfilled from the then-current wording. If a report has no snapshot, the live advisory wording is served. All other keys and types are unchanged. An advisory that is later archived (deleted from the library) still resolves for cases that used it.

## Detail request payload

`detail_request` is an additive, nullable object (allowed within v3 by the `versioning` rules; older apps ignore it). It carries the case's open details request, or the most recent one when none is open. `null` means the office never asked. The version digest covers it, so any change to the request moves `sync.version`.

| Field | Type | Description |
| --- | --- | --- |
| `uuid` | UUID | Request identity, used in the answer path. |
| `fields` | Array of `sugarcane_variety`, `crop_age`, `cane_class` | What the office is asking for. Never empty. |
| `message` | String or null | Optional office note, up to 500 characters. |
| `status` | `open`, `answered`, `withdrawn`, `closed_with_case` | Only `open` can still be answered. |
| `requested_at` | ISO-8601 date-time | When the office asked. |
| `answered_at` | ISO-8601 date-time or null | When the reporter's answer was accepted. |

### Authoritative active request (additive)

Each row also carries two additive keys so the phone can retire cached requests it never saw change (A replaced by B, then B closed, all while offline):

- `active_request`: `{ "uuid", "status": "open", "revision" }` or `null`. The only request the phone may still answer. `null` means no request is open, so **every** cached request of this case is retired.
- `detail_requests`: every request the case has had, newest first, as `{ "uuid", "status", "revision" }`. Use it to set the terminal status of a cached request (`answered`, `withdrawn`, `closed_with_case`).

`revision` is the request's 1-based order within its case (the first request is 1, its replacement 2). Rule for the phone: after reading a row, retire every cached request of that case whose `uuid` is not `active_request.uuid`. A cached request missing from `detail_requests` is also retired. Both keys are always present; older apps ignore them. `detail_request` is unchanged.

Creating or withdrawing a request touches the report's `updated_at` without changing the review version, so the feed row is re-served. The answer endpoint is specified in [`mobile-report-detail-request-v1.md`](mobile-report-detail-request-v1.md).

Validation provenance is retained in the office guidance library and printable
summary; it is not a field-reporter identity field in the mobile feed.

## Office advisory library API

One shared pool, co-managed by every office reviewer and admin. Every route needs an office user; anyone else gets `403`. Topics cover diseases, pests and general field operations through the optional `category` (`rust`, `smut`, `mosaic`, `rssi`, `general`, or `null`).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/advisories` | Lists the library, validated first. Archived advisories are excluded. Each row adds `category`. |
| POST | `/api/v1/advisories` | `title` (160) and `content` (10000) required; `category` and `code` (64, `[A-Za-z0-9._-]`) optional. Created active at once (`status: validated`, validated by the creator). A blank `code` becomes `ADV-<CATEGORY>-NNN` (`ADV-GENERAL-NNN` without a category), the next free number. `201` with the advisory. |
| PATCH | `/api/v1/advisories/{uuid}` | Edits `title`, `content`, `category` or `code` in place for draft and validated advisories. Never alters wording already sent to a case. A retired or archived advisory answers `422` on `status`. |
| DELETE | `/api/v1/advisories/{uuid}` | `200` with `{"data": {"uuid": "...", "deleted": "hard" or "archived"}}`. `hard` when no report, farmer-request reply or barangay broadcast uses it; otherwise `archived` (soft delete, repeatable). |
| POST | `/api/v1/advisories/{uuid}/validate`, `/retire`, `/status` | Unchanged. |

Selecting a retired or archived advisory for a case, a farmer-request reply or a barangay broadcast answers `422` with `errors.advisory_uuid` = "This advisory was removed from the office library. Pick another one." An archived advisory also hides any broadcast built on it from farmers, and the office list still shows that broadcast with `live: false`.

The sanitized fixture is
[`examples/mobile-report-status-v3.json`](examples/mobile-report-status-v3.json).
