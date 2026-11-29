# Farmer-to-case link contract

The `farmer-case-link-v1` contract connects registered farmer accounts to cases, so a linked farmer is told when the office chose advice for a case or finished reviewing it. The link is a human decision made by the office. It is personal data, so it is audited and reversible.

The machine-readable twin is [`farmer-case-link-v1.json`](farmer-case-link-v1.json). The farmer-facing notification rules are in [`mobile-notifications-v1.md`](mobile-notifications-v1.md#farmer-audience).

## Rules

- Reviewers and admins only. Farmers, inspectors and the public cannot call these endpoints.
- A case may have several linked farmers (an owner and a tenant). Each gets their own notification.
- An eligible farmer is a `farmer` account that is enabled and has a verified email. Otherwise `422` with `NOT_A_FARMER`, `FARMER_DISABLED` or `FARMER_UNVERIFIED`.
- Nothing links automatically and there is no bulk link. Suggestions are a ranked hint a person confirms.
- A farmer whose home barangay differs from the case barangay can still be linked: the response carries a `BARANGAY_MISMATCH` warning, not an error.
- No hard delete. Unlinking sets `state = unlinked`; linking again reactivates the same row.
- Unlink is office-only. There is no farmer endpoint: a farmer asks the office to remove the connection.
- Linking sends nothing and replays nothing. Only events created after the link reach the farmer.
- Link and unlink are audited in the case history (`farmer_linked`, `farmer_unlinked`, with the actor, time and the unlink reason).
- Office results show only a name, a barangay and a masked email (`j***@example.com`).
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

## Farmer privacy notice

A farmer's account carries this short notice, so they know a link can happen and how to have it removed. The API ships it as `user.notices.case_link` (`{ en, tl, language }`) on the sign-in response and `GET /api/v1/mobile/auth/me` while the notification switch is on. The farmer screen that shows it is mobile work.

- English: "Your inspector or the office may connect your account to a visit. When they do, you get the office's advice and review updates for that visit. You can ask the office to remove the connection."
- Tagalog (draft, awaiting the product owner's approval): "Maaaring ikonekta ng inyong inspektor o ng opisina ang inyong account sa isang pagbisita. Kapag nagawa nila ito, matatanggap ninyo ang mga payo at update ng opisina para sa pagbisitang iyon. Maaari ninyong hilingin sa opisina na alisin ang koneksyon."

## Farmer notifications

Off by default behind `caneguard.farmer.notifications_enabled`. When on, a farmer holds `farmer:notification` and is served `advisory_available` and `office_review_completed` for the cases they are linked to, through the existing four mobile notification routes. See [`mobile-notifications-v1.md`](mobile-notifications-v1.md#farmer-audience) for the scope, the farmer-safe payload and the language rules.
