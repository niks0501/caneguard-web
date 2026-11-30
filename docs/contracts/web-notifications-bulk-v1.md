# Web notifications bulk update

`PATCH /api/v1/notifications` changes the read or archive state of up to 50 of the signed-in office user's own notifications in one call. It belongs to the web inbox only. The mobile routes under `/api/v1/mobile/notifications` and the [mobile feed contract](mobile-notifications-v1.md) are unchanged, and there is no mobile bulk route.

Requires a web session (`isWebUser`), and is throttled to 30 requests per minute.

## Request

```json
{ "action": "archive", "ids": ["<uuid>", "<uuid>"] }
```

| Field | Rule |
|---|---|
| `action` | `read`, `unread`, `archive` or `unarchive` |
| `ids` | 1 to 50 distinct notification UUIDs |

`unread` and `unarchive` are the inverses of `read` and `archive`, used by the Undo toast. Like the single-row `PATCH /notifications/{id}`, each change is idempotent: an already-satisfied change keeps its first timestamp.

A body that breaks a rule (no ids, more than 50, a duplicate or malformed id, an unknown action) answers `422` with `code: VALIDATION_ERROR` and changes nothing.

## Response

`200` with one result per requested id, in request order:

```json
{
  "data": [
    { "id": "<uuid>", "status": "ok" },
    { "id": "<uuid>", "status": "failed", "reason": "not_found" }
  ],
  "meta": {
    "ok_count": 1,
    "failed_count": 1,
    "unread_counts": { "total": 0, "action_needed": 0, "advisory": 0, "update": 0, "reminder": 0 }
  }
}
```

Partial failure is still `200`; clients read `data[].status`. The only failure reason is `not_found`, returned for an id that does not exist, belongs to another user or is outside the caller's scope. The three cases are indistinguishable, so the endpoint never reveals whether another user's notification exists, and it never acts on such an id.

Notification changes are not audited or broadcast today (the single-row update does neither), so the bulk endpoint matches that behavior.
