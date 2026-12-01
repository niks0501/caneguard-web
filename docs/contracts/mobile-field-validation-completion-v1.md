# Mobile field-validation completion contract v1

The machine-readable source of truth is [`mobile-field-validation-completion-v1.json`](mobile-field-validation-completion-v1.json).

The contract applies to `POST /api/v1/mobile/assignments/{assignment}/completion`.

The endpoint requires an authenticated `field_reporter` bearer token with the `assignment:complete` ability. Laravel re-checks the current `assignment:complete` capability from active field-reporter membership before writing; the minted token ability alone is not current authority. A surviving session whose membership or capability is revoked receives HTTP 403 with `CAPABILITY_REVOKED`, without bearer-token deletion.

The authenticated reporter must own the assignment. If the visit was reassigned, the old assignee receives HTTP 403 with `ASSIGNMENT_REASSIGNED`; a reassignment race under the write lock returns HTTP 409 with the same code.

Other refusals carry their own `code`: `CASE_CLOSED` (409, case no longer open), `COMPLETED_ELSEWHERE` (409, the case is marked completed or the assignment already has a completion with a different client UUID), and `VISIT_REMOVED` (404, the office removed the visit). When a completion record exists, `COMPLETED_ELSEWHERE` includes `completed_at`, its creation time in ISO 8601 UTC; otherwise that field is absent. Retrying the same client UUID remains idempotent. `CONFLICT` is reserved for other conflicting completion actions. See `report-lifecycle-v1`.

The request requires fresh field observation, field finding evidence, action taken, visit time, and a recorded GPS attempt. Newer Mobile builds may also send the optional `follow_up_outcome` value: `improved`, `unchanged`, `worsened`, or `unable_to_determine`. It is required (HTTP 422, `errors.follow_up_outcome`) when the assignment's `round_number` is above 1, because a follow-up round exists to record whether the office guidance worked. A withdrawn round answers `404 VISIT_REMOVED`; a round retired by closing the case answers `409 CASE_CLOSED`. Completing a round clears the case's scheduled revisit and returns the case to the office queue as a received follow-up.

GPS coordinates are optional because insufficient GPS must not block a valid completion.

A fresh field photo is optional, but the Mobile workflow strongly encourages capturing one.

The API marks the assignment `completed` only after it has stored the completion evidence.

Completion leaves the case open and preserves its existing verification outcome.

The completion client UUID makes retries idempotent for the assigned case.
