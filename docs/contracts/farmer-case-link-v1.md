# Farmer-to-case link contract

The `farmer-case-link-v1` contract connects registered farmer accounts to cases, so a linked farmer is told when the office chose advice for a case or finished reviewing it. The link is a human decision made by the office. It is personal data, so it is audited and reversible.

The machine-readable twin is [`farmer-case-link-v1.json`](farmer-case-link-v1.json). The farmer-facing notification rules are in [`mobile-notifications-v1.md`](mobile-notifications-v1.md#farmer-audience).

## Rules

- Reviewers and admins only for the office endpoints below. Farmers, inspectors and the public cannot call them. Inspectors have two separate, narrower paths: the [lookup](#inspector-lookup-and-upload-link) and the upload field.
- A case may have several linked farmers (an owner and a tenant). Each gets their own notification.
- An eligible farmer is a `farmer` account that is enabled and has a verified email. Otherwise `422` with `NOT_A_FARMER`, `FARMER_DISABLED` or `FARMER_UNVERIFIED`.
- Nothing links automatically and there is no bulk link. Suggestions are a ranked hint a person confirms.
- A farmer whose home barangay differs from the case barangay can still be linked: the response carries a `BARANGAY_MISMATCH` warning, not an error.
- No hard delete. Unlinking sets `state = unlinked`; linking again reactivates the same row.
- Unlink is office-only. There is no farmer endpoint: a farmer asks the office to remove the connection.
- Linking sends nothing and replays nothing. Only events created after the link reach the farmer.
- Link and unlink are audited in the case history (`farmer_linked`, `farmer_unlinked`, with the actor, time and the unlink reason).
- Office results show only a name, a barangay and a masked email (`j***@example.com`). Inspector lookup results show only a uuid, a name and a barangay.
- Errors use `{ message, code }`; validation errors add `errors`.

## Endpoints

All are under `/api/v1/reports/{report}` and need an office session.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/farmers` | Active links: `{ data: [{ uuid, name, barangay, masked_email, method, linked_at }] }` |
| `POST` | `/farmers` | Body `{ farmer_uuid }`. `201` when created or reactivated, `200` when already linked. Returns `{ data, warnings: [{ code, message }] }`. Throttled 30 per minute |
| `DELETE` | `/farmers/{farmer}` | Body `{ reason }`, required, at most 200 characters. `200` with `meta.changed`; unlinking someone who is not linked answers `200` with `changed: false`. Throttled 30 per minute |
| `GET` | `/farmer-suggestions` | At most 5, ranked by name-token overlap with the typed `farmer_or_farm_owner_name`, then exact barangay match. Needs a typed name. Skips farmers already linked. Items: `{ uuid, name, barangay, masked_email, barangay_match }` |
| `GET` | `/farmer-search?q=&barangay=` | `q` is 3 to 80 characters (a name fragment or an exact email); `barangay` filters on home barangay. At most 15 results. Adds `linked`. Throttled 30 per minute |

The office report resource gains `farmers: [{ uuid, name, barangay, masked_email, method, linked_at }]` (additive). The case list accepts `farmer_link=none`: cases that name a farmer and have no linked farmer, which is the backfill queue; its `meta.total` is the number still to do. The case history gains entries of type `farmer_link`.

## Inspector lookup and upload link

An inspector who is with the farmer can attach a registered farmer to a report while uploading it. This is `method = inspector_confirmed`: a person confirmed it in person, so it is not a guess. The mobile picker needs a lookup endpoint and one optional upload field.

### `GET /api/v1/mobile/farmers/lookup?barangay=<name>&q=<text>`

- Field reporter sessions with current inspector access and the `report:submit` ability. A farmer, an office user, an unverified account or a session whose inspector access was revoked is refused (`403`, `CAPABILITY_REVOKED` for a revoked session).
- Throttled 30 per minute per session (`429` after that).
- `barangay` is required, at most 120 characters, matched case-insensitively against the farmer's home barangay.
- `q` is trimmed first and must have at least 3 characters (at most 80). A shorter or missing `q` is `422` with `{ "message": "...", "code": "QUERY_TOO_SHORT" }`. A missing `barangay` is `422 VALIDATION_ERROR`.
- Matches enabled farmers with a verified email whose name starts with `q` or has a word that starts with `q`. `%` and `_` are literal. At most 20 results, ordered by name.

```json
{ "data": [ { "uuid": "0f9c4a52-6a3e-4b2d-9d0f-3d2f6a1c7b10", "name": "Juan dela Cruz", "barangay": "Aga" } ] }
```

Nothing else is returned: no email, phone or database id. Because the list is small and barangay-scoped, cache it on the phone for offline use and treat it as a hint: the server checks the farmer again on upload.

### `farmer_user_uuid` on `POST /api/v3/mobile/reports`

Optional nullable UUID text part, added to `mobile-report-upload-v3` under `same_major_compatible_widening` (no v4; v1 and v2 ignore it). Omitted or empty means no link.

- Valid, enabled farmer with a verified email: the farmer is linked with `method = inspector_confirmed` and `linked_by` = the reporter, and the `farmer_linked` audit event is written. Nothing is sent to the farmer at link time.
- Home barangay differs from the report's barangay: still linked. The mismatch is recorded as a warning in the audit notes; it is not an error and not in the response.
- Unknown uuid, a disabled or unverified account, or an account that is not a farmer: **the report is still accepted** (`201`), no link is made, and the response gains a top-level `meta`:

```json
{ "data": { "...": "..." }, "meta": { "warnings": [ { "code": "FARMER_LINK_REJECTED", "message": "The report was saved, but the Farmer account could not be linked: ... The office can link a Farmer account later." } ] } }
```

  `meta` is additive and present only when there is a warning. The link never fails the upload. A value that is not a UUID is still a normal `422` on `farmer_user_uuid`.
- Receipt: every v3 upload response carries `data.farmer_link`: `{ "status": "linked" | "rejected" | "not_requested", "reason_code": null | "NOT_A_FARMER" | "FARMER_DISABLED" | "FARMER_UNVERIFIED" }`. The outcome is stored with the report when it is accepted.
- Replay (same `client_uuid`): returns the original report with `200`, creates no second link and returns the **original** `data.farmer_link` and the same `meta.warnings`, whatever `farmer_user_uuid` the retry sends and whatever happened to the farmer account since. A reporter who lost inspector access still gets the outcome in the minimal receipt. A report accepted before the receipt existed replays without `data.farmer_link` (unknown).

### Farmer capability

Nothing changes for inspectors. A farmer detects the notification feature from `user.capabilities` in the sign-in response (`POST /api/v1/mobile/auth/login`) and in `GET /api/v1/mobile/auth/me`: it includes `farmer:notification` only while `caneguard.farmer.notifications_enabled` is on. Gate the farmer inbox on that value, not on the role. While it is off the list is `["farmer:inquiry", "farmer:advisory"]` (each only while its own switch is on). Re-read `/auth/me` on launch: an existing token gains the ability when the switch is turned on, with no sign-out.

## Farmer privacy notice

A farmer's account carries this short notice, so they know a link can happen and how to have it removed. The API ships it as `user.notices.case_link` (`{ en, tl, language }`) on the sign-in response and `GET /api/v1/mobile/auth/me` while the notification switch is on. The farmer screen that shows it is mobile work.

- English: "Your inspector or the office may connect your account to a visit. When they do, you get the office's advice and review updates for that visit. You can ask the office to remove the connection."
- Tagalog (draft, awaiting the product owner's approval): "Maaaring ikonekta ng inyong inspektor o ng opisina ang inyong account sa isang pagbisita. Kapag nagawa nila ito, matatanggap ninyo ang mga payo at update ng opisina para sa pagbisitang iyon. Maaari ninyong hilingin sa opisina na alisin ang koneksyon."

## Farmer notifications

Off by default behind `caneguard.farmer.notifications_enabled`. When on, a farmer holds `farmer:notification` and is served `advisory_available` and `office_review_completed` for the cases they are linked to, through the existing four mobile notification routes. See [`mobile-notifications-v1.md`](mobile-notifications-v1.md#farmer-audience) for the scope, the farmer-safe payload and the language rules.
