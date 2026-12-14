# Mobile report detail request contract v1

The machine-readable source of truth is [`mobile-report-detail-request-v1.json`](mobile-report-detail-request-v1.json); the sanitized fixture is [`examples/mobile-report-detail-request-v1.json`](examples/mobile-report-detail-request-v1.json).

Inspectors may skip `sugarcane_variety`, `crop_age` and `cane_class`. After the case is synced an office reviewer can ask the field reporter for the missing ones, and the phone's answer comes back to the case with provenance. Only those three fields are requestable.

## How a request reaches the phone

- **Status feed:** `GET /api/v3/mobile/reports/statuses` carries the nullable `detail_request` object (the open request, else the most recent). It also carries, additively, `active_request` (the only open request, or `null`) and `detail_requests` (every request the case has had, with its status), so the phone can retire every other cached request even when it missed intermediate states (A, then B, then B closed while offline). It is the durable source of truth. See [`mobile-report-status-v3.md`](mobile-report-status-v3.md).
- **Notification feed:** `details_requested` and `details_request_withdrawn` items. See [`mobile-notifications-v1.md`](mobile-notifications-v1.md).

Request states: `open`, then exactly one of `answered`, `withdrawn` or `closed_with_case`. All three end states are final; to ask again the office creates a new request.

## Phone answer

`POST /api/v1/mobile/reports/{report_uuid}/detail-requests/{uuid}/response`

Requires a field-reporter bearer token with the `report:submit` ability, the same stack as report intake (`mobile.token`, `intake.replay`, `inspector.access`, throttle). The role, membership and `report:submit` capability are re-checked at write time; a surviving session that lost them gets `403 CAPABILITY_REVOKED`. The caller must be the report's own reporter; any other report looks like a missing one (`404`).

Body:

```json
{
  "client_uuid": "<uuid>",
  "answers": {
    "crop_age": { "value": "7 months" },
    "sugarcane_variety": { "unknown": true }
  }
}
```

- `answers` must contain exactly the request's `fields`. A missing or extra key is `422`.
- Each entry is `{ "value": "<1-100 characters, trimmed>" }` or `{ "unknown": true }` (the planter doesn't know). `unknown` counts as an answer and leaves the report column empty.

In one transaction the API writes each answered value to its report column, records one `report_audits` row per written field (reason `Supplied by reporter on office request`, actor the reporter), bumps the report's `lock_version`, and sets the request to `answered`. A field the office corrected after `requested_at` is **not** overwritten; it is listed in `ignored_fields` instead. The answer is kept on the request either way.

`200`:

```json
{
  "data": {
    "detail_request": { "uuid": "…", "fields": ["…"], "message": null, "status": "answered", "answers": { "…": {} }, "requested_at": "…", "answered_at": "…" },
    "ignored_fields": [],
    "outcomes": { "crop_age": { "status": "accepted", "value": "7 months" } },
    "case": { "uuid": "…", "version": 3 }
  }
}
```

### Per-field outcomes (additive)

`data.outcomes` is new and additive: phones that do not read it keep working from `ignored_fields` exactly as before. It has one entry per requested field:

| `status` | Fields | Meaning |
|---|---|---|
| `accepted` | `value` | The answer is on the case. `value` is the string the phone sent, or `null` for `{ "unknown": true }`. |
| `ignored` | `value`, `reason` | The office corrected this field after the request, so the answer was not applied. `value` is **the office's current value** (string or `null`) and `reason` is `office_corrected`. |

The phone applies `accepted` values and, for `ignored` fields, replaces its local value with the office `value` instead of keeping its own. `ignored_fields` stays the list of `ignored` keys. The outcomes are frozen when the answer is accepted, so a replay returns the same `outcomes`, including the office value as it was then. Requests answered before this field existed return outcomes derived from `ignored_fields` and the case's current values.

### Idempotency

The first accepted `client_uuid` is stored. Sending it again for the same request returns the stored body with `"replayed": true` and `"received_at"`, even if the account lost its capability or the case closed in between. The same `client_uuid` on a different request or by a different user is `409 CLIENT_UUID_CONFLICT`.

### Errors

| Status | `code` | Meaning |
|---|---|---|
| 403 | `CAPABILITY_REVOKED` | The reporter no longer holds `report:submit` or district access. |
| 404 | `NOT_FOUND` | No such report for this reporter, or no such request on it. |
| 409 | `REQUEST_CLOSED` | The request is not open. The body carries the current `status` (`withdrawn`, `closed_with_case`, or `answered` with a different `client_uuid`) and, additively, `active_request`: `{ "uuid", "status": "open", "revision" }` for the case's request that is still open (a superseded request's replacement), or `null` when none is. The phone keeps its local values, retires this request, and moves to `active_request` when present. |
| 409 | `CLIENT_UUID_CONFLICT` | The `client_uuid` belongs to another request or user. |
| 422 | `VALIDATION_ERROR` | Malformed answers, unanswered or unrequested fields. |

## Office endpoints (web)

Both sit in the `office.access` group and follow the report write rules (district access, review claim).

`POST /api/v1/reports/{report}/detail-requests` with `{ "fields": [...], "message"?: "<=500", "expected_version": <int> }`:

| Status | `code` | Meaning |
|---|---|---|
| 201 | | `{ "data": <request>, "meta": { "report_version", "report_updated_at" } }` |
| 409 | `OPEN_REQUEST_EXISTS` | The report already has an open request (`detail_request_uuid` is returned). |
| 409 | `CONFLICT` | `expected_version` is stale. |
| 422 | `FIELD_ALREADY_PROVIDED` | A requested field already has a value (`fields` lists them). |
| 422 | `CASE_CLOSED` | Only open cases can ask. |
| 422 | `NO_REPORTER` | An office-born case, or the reporter is not a field reporter. |
| 423 | | Another reviewer holds the review claim. |

Creating a request does **not** bump `lock_version`; it touches `reports.updated_at` so the status feed picks it up, and notifies the reporter (`details_requested`).

`POST /api/v1/reports/{report}/detail-requests/{uuid}/withdraw` moves `open` to `withdrawn` (`200`; repeating it is also `200`). An answered request is `409 ALREADY_ANSWERED`; one closed with the case is `409 REQUEST_CLOSED`. It touches the report and notifies the reporter (`details_request_withdrawn`).

Saving a review that closes or resolves the case moves any open request to `closed_with_case` in the same transaction. Closing is never blocked by an open request.

When the reporter answers, the requesting reviewer gets a `details_received` notification and the office attention badges refresh.

`GET /api/v1/reports/{report}` adds `detail_requests[]` (latest first): `uuid`, `fields`, `message`, `status`, `answers`, `ignored_fields`, `requested_by {uuid, name}`, `answered_by {uuid, name}`, `requested_at`, `answered_at`, `closed_at`. The case history gains "Details requested" and "Details received" entries (`type: "detail_request"`).

## Versioning

Adding optional request or response fields stays within v1. Removing or renaming a field, changing a type or nullability, adding a requestable field the phone cannot render, or changing idempotency or state semantics needs a new major version.
