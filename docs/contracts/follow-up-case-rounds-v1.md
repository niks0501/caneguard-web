# Follow-up case rounds v1

The Web-owned contract for the cyclical advisory follow-up loop: a reviewer sends an advisory or technical assistance and, in the same decision, schedules a check-back visit. The inspector relays the guidance, revisits, and the case returns to the Needs Review queue until the reviewer sends another round or closes the case.

Everything here is additive. A client that ignores the new fields and endpoints sees the same single-visit behavior as before, except where noted under [Behavior changes](#behavior-changes).

## Model

A case has zero or more **rounds**: `field_validation_assignments` rows numbered `round_number` 1, 2, 3 and so on. Rounds are sequential: **at most one round is active** (not completed and not closed) at a time. A completed round is permanent evidence and is never edited or removed.

| `purpose` | Meaning |
|---|---|
| `initial_validation` | Round 1 sent as a plain field validation. |
| `advisory_follow_up` | Sent with an advisory or technical assistance to relay and verify. |
| `field_check` | A later visit sent through the legacy "send someone" fields, without an advisory. |

| `status` | Meaning |
|---|---|
| `active` | Waiting for its visit. The only state the office can change. |
| `completed` | The inspector submitted the visit. |
| `withdrawn` | The office cancelled it (`closed_reason: withdrawn`). |
| `closed_with_case` | Retired when the case closed (`closed_reason: case_closed`). |

Round numbers are never reused or renumbered, so a withdrawn round leaves a gap (rounds 1 and 3).

Each review decision freezes the advisory wording it sent on its `report_review_events` row (`advisory_id`, `advisory_title_snapshot`, `advisory_content_snapshot`). A later advisory never rewrites an earlier round's context; `reports.advisory_*` keeps only the latest.

## Office priority and visit order

`PATCH /api/v1/reports/{report}/priority` accepts `priority` (boolean), `reason` (1–300 nonblank characters) and `expected_version`. The existing Web review policy applies. Only open original cases qualify. A different review claim returns 423; a stale version returns 409. A change saves one version and one attributed Priority history entry together. Repeating the current state at the current version is a no-op.

The office detail response includes `priority` (null or `actor`, `marked_at`, `reason`). This is not a review: review clocks, pending answers, evidence, dispatch and notifications are unchanged. The mark survives assignment, rescheduling and return. Closing or linking as a duplicate clears it with history; reopening or unlinking does not restore it.

Cases and CSV accept `sort=priority`. Within the filtered open cases, marked cases precede all unmarked cases. Within each group:

1. Active overdue visits by earliest target, then visits due today (Manila calendar).
2. Office work by oldest unreviewed visit receipt or, without one, submission time. This includes Needs Review, waiting for an inspector and unassigned visits.
3. Upcoming visits by target, then undated cases.

Ties use oldest submission then report ID. Included closed cases follow, newest first. List rows expose a boolean `priority` and, for this sort, an operational `priority_reason`, never the private explanation. Dashboard `attention.open_next` suggests the first scoped open case only if marked, overdue, due today or awaiting office action. It ignores the recent-reports date range. Direct Cases navigation still uses newest first.

This is a CaneGuard scheduling proposal, not an SRA severity rule. Neither field measurements nor model output sets priority. Deploy the nullable column and compatible history readers before enabling writes. For rollback, retire the write and sort controls together and keep the column and audit records.

## Schedule a follow-up with the decision

`PATCH /api/v1/reports/{report}/review` (existing). Additive body field:

```json
{
  "action_taken": "advisory_provided",
  "advisory_uuid": "…",
  "notes": "Confirm the border rows were cleared.",
  "follow_up": { "assignee_uuid": "…", "target_visit_date": "2026-12-15" },
  "expected_version": 12
}
```

- `follow_up` requires `action_taken` of `advisory_provided` or `technical_assistance_provided` in the same request. It cannot be combined with `status`, `field_validation_state`, `field_validation_assignee_uuid` or `field_validation_target_date`, and it needs an open case.
- `follow_up.assignee_uuid` must be an eligible field reporter in the district. The original reporter is the suggested default; the API does not impose it.
- `follow_up.target_visit_date` (`Y-m-d`) is optional, must not be before today in Asia/Manila, and drives the reminder and overdue alerts.
- The advisory, the review event, the round and the case lifecycle are saved in **one transaction**. A refused follow-up leaves nothing behind, including the advisory.
- Effect: creates round N+1 (`purpose: advisory_follow_up`, `triggered_by_review_event_id` set), `field_validation_state: assigned`, `scheduled_revisit: true`. `verification_outcome` and `authority_classified_condition` are preserved (the legacy assignment path still forces `not_determined`).
- `follow_up: null` or omitted: unchanged behavior.

Errors: `422` when a round is already active (`errors.follow_up`), when the action is not advisory or assistance, or on an ineligible assignee or past date; `409` on a stale `expected_version`; `423` while another reviewer holds the live claim. The response is the report detail (below) with `Cache-Control: private, no-store`.

The legacy fields keep working: `field_validation_state: assigned` with an assignee reassigns the active round, or, when every earlier round is completed, creates the next round (`purpose: field_check`). Removing the assignment deletes an uncompleted round; with only completed rounds it is still refused (`422`).

## Round sub-resource

All write endpoints need a reviewer or admin web session, require `expected_version` (the report's `version`), honor the review claim, and answer with `Cache-Control: private, no-store`. Success body:

```json
{ "data": { "…round…": "…" }, "meta": { "report_version": 13, "report_updated_at": "…" } }
```

### `PATCH /api/v1/reports/{report}/validation-rounds/{assignment}`

Reassign and/or reschedule the active round. Body: `expected_version` (required), `assignee_uuid`, `target_visit_date` (nullable); at least one of the last two. Repeating the same change is a `200` no-op that bumps nothing. A reassigned round notifies the new inspector (`field_validation_assigned`) and the old one (`field_validation_assignment_reassigned`); a date change notifies the assignee (`field_validation_assignment_changed`) and moves the reminder to the new date.

### `POST /api/v1/reports/{report}/validation-rounds/{assignment}/withdraw`

Cancel an uncompleted round. Body: `expected_version`. Sets `closed_at`/`closed_reason: withdrawn`, `scheduled_revisit: false`, and returns the case to `completed` (an earlier round exists) or `unassigned`. Safe to repeat: a withdrawn round answers `200` again. The inspector is told the visit was withdrawn; the round leaves their phone feed and a completion attempt answers `404 VISIT_REMOVED`.

### `GET /api/v1/reports/{report}/validation-rounds/{assignment}/photo`

The round's own fresh photo (`404` when none, or when the round belongs to another case). `GET /api/v1/reports/{report}/validation-photo` still serves the latest **completed** round's photo.

### Status codes

| Status | `code` | When |
|---|---|---|
| 200 / 201 | | Success. |
| 403 | `FORBIDDEN` | Not a reviewer or admin, or outside the district. |
| 404 | | The round does not belong to the case. |
| 409 | `VERSION_CONFLICT` | `expected_version` is stale. Body carries `report_version`. |
| 409 | `ROUND_COMPLETED` | The inspector completed the visit first and the client's version is stale. |
| 409 | `ROUND_CLOSED` | The round was withdrawn or closed with the case. Body carries `status`. |
| 422 | `ROUND_IMMUTABLE` | The client is current and still tries to change a completed round. |
| 422 | `VALIDATION_ERROR` | Invalid body. |
| 423 | `REVIEW_CLAIMED` | Another reviewer holds the live claim. |

## Case detail additions

`GET /api/v1/reports/{report}` and the review response gain:

- `field_validation_rounds`: every round oldest first, each `{ uuid, assignee, assigned_by, round_number, purpose, status, target_visit_date, activated_at, closed_at, closed_reason, updated_at, advisory, completion }`. `advisory` is `{ action_taken, title, content, reviewer_notes, sent_at }` frozen from the deciding review, or `null`. `completion.fresh_photo.round_url` is that round's own photo URL (`fresh_photo.url` still points at the latest completed visit).
- `follow_up_cycle`: `{ current_round, active_round_uuid, can_schedule_follow_up, follow_up_received, follow_up_outcome, follow_up_received_at, reminder_lead_hours }`. `reminder_lead_hours` lets reviewers show the active lead time without reading the admin settings.
- `field_validation_assignment` (existing) is now the current round (highest round not withdrawn) and gains `round_number`, `purpose`, `status`, `closed_at`, `closed_reason`, `advisory`.
- `case_history` gains per-round entries, withdrawn/closed entries, and an `Advisory sent` field on review entries.

## Queue and list additions

- **Needs Review** (`?queue=needs_review`) now also contains an open case whose latest visit was completed after the last saved review (**Follow-up received**), even when the case is verified or already advised. The next saved review clears it.
- Completion clears `scheduled_revisit` in the same transaction, so a returned case leaves "Follow-up planned" and `awaitingDecision` holds.
- A pending round keeps the case in **Needs Visit** (and Upcoming or Follow-up due by target date); an advised case with a pending round is not lost.
- Each list row's `follow_up` gains `round_number`, `purpose`, `received`, `outcome`, `received_at` beside `due_on` and `overdue`. `latest_validation` is the latest completed visit even while a newer round is pending.
- Closing the case retires the active round (`closed_reason: case_closed`) and clears `scheduled_revisit`; reopening reconciles `field_validation_state` so the case never claims a visit nobody holds.

## Reminder lead time

`GET /api/v1/settings/follow-up-reminders` and `PUT /api/v1/settings/follow-up-reminders`: admin web session only (`EnsureAccountsAccess` plus the district `update` policy; no bearer tokens). `PUT` body `{ "value": 2, "unit": "days" }`, `unit` in `hours|days`; the canonical lead must be 1 to 168 hours (`days` 1 to 7, `hours` 1 to 168), otherwise `422`. Each change is logged to the security audit as `follow_up_reminder_settings_changed` (previous and new hours).

```json
{ "data": { "value": 1, "unit": "days", "lead_hours": 24, "is_default": true,
  "default_lead_hours": 24, "min_lead_hours": 1, "max_lead_hours": 168,
  "reminder_time": "08:00", "timezone": "Asia/Manila", "can_manage": true } }
```

The reminder is due `lead_hours` before 8:00 AM Asia/Manila on the target date. It applies to open follow-up rounds across the district, and an already-sent reminder is never resent.

## Notifications

| Beat | Event | Recipient | Notes |
|---|---|---|---|
| 1 | `field_validation_assigned` | Assigned inspector | Immediately on save. Deduped per round (`assignment-created|{assignmentUuid}`). For `advisory_follow_up` the message asks the inspector to relay the advisory first. |
| 2 | `follow_up_reminder` (category `reminder`, priority `normal`, action `open_assignment`) | Assigned inspector | Derived by `notifications:derive-follow-up-due` (every 15 minutes, Asia/Manila). Dedupe key `follow-up-reminder|{assignmentUuid}|{targetVisitDate}`, so rescheduling reminds again for the new date and retries never duplicate. Never sent for a completed, withdrawn or closed round, or once overdue. |
| 3 | `follow_up_due` (existing) | Inspector and office | Only for the active round past its target date. |

`follow_up_reminder` can push; its lock-screen copy is the reference code only (`CG-…: a follow-up visit is coming up`). The `reminder` category is off by default for field reporters, so the push needs the user to enable it; the inbox item is always created.

Farmers and the original reporter hear only about a **new or updated advisory** (`advisory_available`) and **final case closure** (`office_review_completed`); scheduling, rescheduling and withdrawing a visit is inspector-only. On closure the notice also reaches every inspector who held a round.

## Access

- A round's inspector keeps read access to the case, its photos and its notifications after the round completes, even when a later round goes to someone else. An inspector reassigned away **before** completing loses access at once and receives only the reassignment notice. Write authority stays with the current round's assignee.
- `previous_visit` for a round above 1 is the closest earlier completed round on the same case, whichever inspector made it. A first round keeps the owner-scoped cross-report lookup.

## Behavior changes

1. `PATCH /review` no longer answers `422 Completed validation evidence cannot be reassigned` when a completed visit exists and a new assignee is sent; it starts the next round. The refusal remains for **removing** the assignment when only completed rounds exist.
2. `follow_up_outcome` is required (`422`) when completing a round above 1.
3. The mobile assignment feed drops withdrawn rounds and superseded completed rounds; see `mobile-field-validation-assignment-v2.md`.
4. The review response now carries `Cache-Control: private, no-store`.
5. Analytics read round 1 for time to first validation; the map's completed-validation flag and the follow-up outcome filter use completed rounds across the case.

See also: `mobile-field-validation-assignment-v1.md` and `-v2.md` (mobile feed fields), `mobile-field-validation-completion-v1.md`, `mobile-push-v1.md`.
