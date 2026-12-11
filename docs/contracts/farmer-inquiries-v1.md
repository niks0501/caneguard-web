# Farmer inquiries v1

A farmer may ask the office to look at a plant. This is an opt-in early look, never a surveillance record: the tables are separate from `reports`, and no dashboard, map, weekly-report or analytics query reads them. Only a future, explicit office action could ever cross into a case.

## Switches and abilities

- `CANEGUARD_FARMER_INQUIRIES_ENABLED` (default on) pauses the farmer endpoints and the office queue with `503 FEATURE_PAUSED`. Inspector and office flows never read it.
- `CANEGUARD_FARMER_INQUIRY_OPEN_CAP` (default 5): requests a farmer may have waiting for a reply within a rolling week; beyond it `429 INQUIRY_LIMIT`.
- A farmer Mobile token carries `account:security`, `farmer:inquiry` and `farmer:advisory` (the last is used by the separate barangay-broadcast feature and does nothing here). It never carries `report:submit`, `survey:submit`, `report:status`, `assignment:*` or `notification:read`. Existing farmer tokens gain the ability on their next request and are never narrowed. `user.capabilities` on the Mobile session lists `farmer:inquiry` and `farmer:advisory` while their switches are on.

## Farmer (Mobile bearer, `farmer:inquiry`)

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/v1/mobile/farmer/inquiries` | multipart: `client_uuid` (idempotency key), `barangay`, optional `landmark` (120), `concern` (`spreading`, `changed_since_last`, `new_leaves`, `want_to_be_sure`), `note` (500), `scan_chain_uuid`, `ai_label` (`healthy`, `mosaic`, `rust`, `smut`, `rssi`, `uncertain`), `ai_confidence_percent`, `photos[]` (1 to 2). `201` created; `200` for a replay of the same `client_uuid`; `409 INQUIRY_ALREADY_OPEN` when that plant already has a live request; `429 INQUIRY_LIMIT` (body below). |
| POST | `/api/v1/mobile/farmer/inquiries/{uuid}/photos` | `photo`: the Check Again photo; optional `client_uuid` (UUID idempotency key, `422` if malformed). At most two photos in total (`409 PHOTO_LIMIT`); `409 INQUIRY_CLOSED` once replied. A resend of a `client_uuid` already saved on this request returns `200` with the same body, stores no new file and leaves `lock_version` unchanged; this check runs before the `INQUIRY_CLOSED` and `PHOTO_LIMIT` checks, so a replay still succeeds after the office replied or the request holds two photos. Keys are per request and per farmer. |
| GET | `/api/v1/mobile/farmer/inquiries`, `/{uuid}` | Own requests only; another farmer's uuid answers `404`. Replies come from "the office": no reviewer identity is exposed. |
| GET | `/api/v1/mobile/farmer/inquiries/{uuid}/photos/{n}` | Own photo, `nosniff`, private cache. |

`429 INQUIRY_LIMIT` body: `{ "message": string, "code": "INQUIRY_LIMIT", "open_cap": int, "waiting": int, "retry_after_seconds": int }` plus a `Retry-After` header carrying the same seconds. `waiting` is the farmer's requests without a reply inside the rolling week; `retry_after_seconds` is the time until the oldest of them leaves that week (minimum 60). A reply from the office lifts the limit sooner.

`ai_label` and `ai_confidence_percent` are the phone's own on-device result. The office sees them as an unverified hint.

## Photos

Accepted: JPEG, PNG or WebP, 5 MiB or less, at most 8000 px a side and 40 megapixels. The bytes are sniffed (not the filename or declared type), decoded and **re-encoded to a fresh JPEG**, which drops EXIF including GPS and any data appended after the image. Camera rotation is applied first. Files live on the private `local` disk and are only streamed through the controllers above. Requires the PHP `gd` extension; without it uploads answer `503`.

## Office (Web cookie, reviewer or admin)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/farmer-inquiries` | `status`, `barangay`, `search` (farmer name or landmark, case-insensitive, 160), `sort`, `page`. `sort` is `waiting` (default: waiting requests first, oldest first, replied last) or `-created_at` (newest first); any other value is `422`. `meta.waiting` counts all unanswered requests. `meta.counts` gives `new`, `reviewing` and `replied`: they honor `barangay` and `search` but not `status`, so the status pills always add up to the filtered list. |
| GET | `/api/v1/farmer-inquiries/export` | CSV of **every** request matching `status`, `barangay`, `search` and `sort` (same rules, same `422`s as the list; no `page`). Same office access as the list. Streamed as `text/csv`, `Cache-Control: no-store, private`, file `caneguard-farmer-requests-YYYY-MM-DD.csv`. Columns: `submitted_at`, `farmer_name`, `barangay`, `landmark`, `concern`, `status`, `notes`, `replied_at`, `reply_summary`; `concern` is the same wording the page shows (for example `Spreading to other leaves`), and `reply_summary` is the advisory title and the officer's note, never the long advisory text; times are 12-hour Asia/Manila with AM/PM (`2026-03-04 02:05 PM`). Cells starting with `=`, `+`, `-`, `@`, tab, CR or LF are prefixed with `'`. No account emails, photos or AI hints. Throttled to 10 per minute per user (`429`). Each export writes a `farmer_requests_export` security audit with the actor and `status`, `barangay`, `sort`, `rows` and `searched` (a boolean: the search text is never stored). |
| GET | `/api/v1/farmer-inquiries/{uuid}` | Detail with `ai_hint.verified = false`. |
| POST | `/api/v1/farmer-inquiries/{uuid}/review` | `expected_lock_version`. `new` becomes `reviewing`. |
| POST | `/api/v1/farmer-inquiries/{uuid}/replies` | `expected_lock_version`, then `advisory_uuid` (a **validated** advisory only; `422` for a draft, retired or archived one, the last with "This advisory was removed from the office library. Pick another one.") and/or `body` (1000). Closes the request as `replied`. A stale version or a second reply answers `409`. The advisory title and wording are frozen onto the reply as `advisory_title` and `advisory_content_snapshot`; the optional note is stored apart as `officer_note`, so a note never replaces the advisory text. |
| GET | `/api/v1/farmer-inquiries/{uuid}/photos/{n}` | Private stream. |

## Follow-up rounds

`CANEGUARD_FARMER_INQUIRY_FOLLOWUPS_ENABLED` defaults to false and controls creation of new asks only.
Existing rounds remain readable, answerable and withdrawable when it is off.
The original status, `photos`, and `replies` are unchanged.

List representations have a bounded `followup_state` (`waiting`, `answered`, `withdrawn`, or null) for the latest round.
Detail and mutation representations have an ordered `followups` array; the office representation also has `followups_enabled`.
Each round has `uuid`, 1-based `round`, `requested` (`information`, `photo`, or `both`), `prompt`, `state` (`waiting`, `answered`, or `withdrawn`), `created_at`, `answered_at`, `withdrawn_at`, `answer`, `missing_information`, `missing_photo`, and `photo` (null or an object with `url`, `content_type`, and `bytes`).
Missing flags are meaningful after an answer.
Photo URLs are private authenticated routes, not public storage URLs.

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/v1/farmer-inquiries/{uuid}/followups` | Office: `expected_lock_version`, `client_uuid`, `requested`, `prompt` (1,000). Reviewing only; at most one waiting round. |
| POST | `/api/v1/farmer-inquiries/{uuid}/followups/{round}/withdraw` | Office: `expected_lock_version`. Leaves the inquiry open and the round in history. |
| POST | `/api/v1/mobile/farmer/inquiries/{uuid}/followups/{round}/answer` | Owner: multipart `client_uuid`, optional `body` (500) and optional `photo`. At least one must be present. A partial answer is accepted and missing requested items are flagged. |
| GET | `/api/v1/farmer-inquiries/{uuid}/followups/{round}/photo` | Authorized office photo stream. |
| GET | `/api/v1/mobile/farmer/inquiries/{uuid}/followups/{round}/photo` | Owner photo stream. |

Stable `client_uuid` keys make ask and answer retries idempotent after input validation and authorization.
An accepted ask replay is recognized before the follow-up pause and office version checks; an accepted answer replay is recognized before the round-state checks.
A stale office version or a new answer to a withdrawn, answered or closed round returns `409`.
An accepted response changes the round, not the inquiry's v1 status; only a final reply closes the inquiry.
Withdraw a waiting ask before sending the final reply.
The independently controlled farmer notifications switch must be enabled when the ask is accepted to create the promised Office Updates item.
When enabled, an accepted ask commits its owner-only `farmer_inquiry_followup` inbox item with the round; asks accepted while disabled are not backfilled.
Optional push is queued after commit, with the existing `open_inquiry` action and no prompt or photo.
See the [rollout runbook](../farmer-notifications-runbook.md) before enabling new asks.
The [waiting-round fixture](fixtures/farmer-inquiry-followup-waiting.json) and [answered-round fixture](fixtures/farmer-inquiry-followup-answered.json) are Laravel responses from the same inquiry using disposable test data.
The answer has two original photos, an extra follow-up photo, and a missing requested information item.

## Reply payload

Each entry of `replies[]`, on the office and farmer reads alike:

| Field | Type | Meaning |
|---|---|---|
| `uuid`, `kind` (`advice` \| `note`), `created_at` | | as before |
| `advisory_title` | string \| null | Frozen advisory title. |
| `advisory_content_snapshot` | string \| null | Frozen advisory wording at send time. Null for a note-only reply and for replies sent before this field existed. |
| `officer_note` | string \| null | The officer's own note. Null when none was written and for replies sent before this field existed. |
| `body` | string | Backward-compatible combined text for older clients: advisory wording, a blank line, then the note (whichever exist). Legacy replies keep their original `body`. A client that knows the structured fields renders those and treats `body` as a fallback only when both are null. |

## Not included

Escalating a request into an office-born case and dispatching an inspector is **not** part of this contract.
