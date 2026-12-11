# Farmer notifications runbook

Farmers can receive a reply (`farmer_inquiry_reply`) or follow-up ask (`farmer_inquiry_followup`) for their own request, as well as advice (`advisory_available`) and review completion (`office_review_completed`) for cases linked to them. The feature ships off. This runbook turns it on, checks it, and turns it off. The rules are in [`contracts/farmer-case-link-v1.md`](contracts/farmer-case-link-v1.md) and [`contracts/mobile-notifications-v1.md`](contracts/mobile-notifications-v1.md#farmer-audience).

## Before you turn it on

Do all of these first. Turning the switch on is a production change that reaches farmers' phones.

1. **The product owner approves the Tagalog copy.** Every Tagalog string a farmer reads lives in `api/app/Support/FarmerNotificationCopy.php` (inbox titles and messages, lock-screen push, the grouped and summary lines, and the privacy notice). They are drafts until approved. Change them in that file only, and print the full list with `FarmerNotificationCopy::approvalList()` to review them beside the English. Farmers default to Tagalog when they have not chosen a language, so unapproved copy is what most farmers would see.
2. **A farmer app is released** that reads `farmer:notification` from `user.capabilities` and shows the inbox. Without it, turning the switch on does nothing visible, and farmers' tokens only gain a new ability.
3. **Push is ready** if you want lock-screen alerts. Production runs no queue worker today, so push needs one first: a supervised worker, the scheduler running (see the scheduler section of [`production-deployment.md`](production-deployment.md#scheduler-for-reminders-follow-up-due-notifications-and-pruning)), and `EXPO_PUSH_ENABLED=true` with FCM/APNs credentials uploaded to Expo. Without push the in-app inbox still works.
4. **Linking has started** for linked-case alerts. A reply to a farmer's own request does not require a case link. Linking never replays older events.
5. The privacy question for the link (Data Privacy Act notice or consent) is answered by the owner. The farmer account shows a short notice (`user.notices.case_link`) while the switch is on.

## Turn it on

1. Set in the server's shared `.env` (`api/.env.example` documents the key):

   ```
   CANEGUARD_FARMER_NOTIFICATIONS_ENABLED=true
   ```

2. Make the release pick it up. Each deploy runs `config:cache` in the new release, so the value applies with the next deploy. To apply it sooner, run `php artisan config:cache` from `/var/www/caneguard/current/api` as `deploy` (see [`production-deployment.md`](production-deployment.md) on editing the shared `.env`). If a queue worker is running, restart it so it reads the new config.

No migration, redeploy or token reset is needed. Existing farmer sessions gain the ability the next time the app calls the API.

## Verify it is on

1. Print the effective value: `php artisan tinker --execute="var_dump(config('caneguard.farmer.notifications_enabled'));"` should print `bool(true)`.
2. Sign in as a test farmer on the farmer app, or call `GET /api/v1/mobile/auth/me` with a farmer token. `user.capabilities` must include `farmer:notification` and `user.notices.case_link` must be present.
3. Link that test farmer to a case from the case review screen, then choose an advisory for the case. The farmer's `GET /api/v1/mobile/notifications` returns one `advisory_available` item. Check that the item has no inspector name and `assignment_uuid: null`.
4. An unlinked or other farmer gets an empty list, and a field reporter's list is unchanged.

## Turn it off

1. Set `CANEGUARD_FARMER_NOTIFICATIONS_ENABLED=false` (or remove the line) and apply it as in the last step of turning it on: the next deploy, or `php artisan config:cache` (and a queue worker restart if one runs).
2. Check that a farmer token no longer lists `farmer:notification` in `/auth/me` and that `GET /api/v1/mobile/notifications` answers `403`.

Off means: farmers get no new items, no pushes (queued pushes are dropped at send time), no feed and no privacy notice. Links stay in the database, so turning it on again resumes for the linked cases without replaying what was missed. Inspector and office notifications never read this switch.

To stop one farmer, unlink them from the case (office) or disable the account.

## What farmers see

- An inbox with linked-case advice and review updates, plus replies to requests the farmer currently owns. Unlinking a farmer removes the linked-case items from the feed.
- `advisory_available`: "May payo mula sa opisina" with the case reference code, and the advice text on a read-only page. English: "Advice from the office".
- `office_review_completed`: "Tapos na ang pagsusuri ng opisina". English: "The office finished checking". It states that the review is done and makes no claim about the outcome.
- `farmer_inquiry_reply`: "Sagot mula sa opisina". English: "Reply from the office". The Tagalog copy is draft and requires the product owner's approval before enabling the switch.
- Push is on by default for advice and request replies and off for review updates. Quiet hours are 21:00 to 06:00 Asia/Manila. The lock screen shows generic text and, for a case, its reference code; a request reply carries no reply text.
- Language follows `preferred_language`, Tagalog when unset.
- Never shown: the inspector, the reviewer, notes, coordinates, the farmer name typed on the report, other farmers, or any case detail.

## Barangay broadcast push (`farmer_broadcast`)

Publishing a farmer broadcast (`POST /api/v1/farmer-broadcasts`) also queues an Expo push for active, verified farmers in the targeted barangay scope who have a registered `notification_devices` row and `advisory` push enabled.

### Mobile push payload

- `channelId`: `advisory`
- `title` / `body`: privacy-safe lock-screen copy in the farmer's `preferred_language` (`tl` default or `en`), with no barangay or farmer names.
- `data`:
  - `kind`: `"single"`
  - `type`: `"farmer_broadcast"`
  - `event_type`: `"farmer_broadcast"`
  - `notification_id`: UUID of the `UserNotification` row
  - `category`: `"advisory"`
  - `broadcast_uuid`: UUID of the `FarmerAdvisoryBroadcast` row
  - `action_id`: `"read_advisory"`

### Production settings required

- `EXPO_PUSH_ENABLED=true` (and `EXPO_ACCESS_TOKEN` if Expo enhanced push security is enabled)
- `CANEGUARD_FARMER_ADVISORIES_ENABLED=true` (default `true`)
- FCM v1 credentials uploaded to the Expo project (`b30b22ff-63d8-49e6-ac3c-db27facef0b9`)
- A supervised `php artisan queue:work` worker (alongside the 1-minute `notifications:flush-pushes` scheduler)

## Farmer request follow-up rollout

Keep `CANEGUARD_FARMER_INQUIRY_FOLLOWUPS_ENABLED=false` until the paired Web and Android changes are merged, the migration and API are deployed, participating farmers have a compatible Android build, and the product owner approves the Tagalog follow-up copy in `FarmerNotificationCopy::approvalList()`.
Enable `CANEGUARD_FARMER_NOTIFICATIONS_ENABLED` independently before accepting asks that promise an Office Updates item; enabling it later does not backfill missed items.
Use a test farmer without a case link to verify the follow-up item opens the original inquiry, a partial response returns to the same Web row, and a final reply closes it.
Push is optional and separately requires Expo configuration, credentials, a worker and scheduler.

To pause new asks, set only the follow-up switch to false, refresh the configuration cache, and restart workers where present.
Verify a new ask returns 503, a same-key accepted retry succeeds, and existing rounds remain readable, answerable and withdrawable without changing the original photos or replies.
The broader inquiries switch also gates those routes and is not a follow-up-only rollback.
The farmer notifications switch independently controls the inbox and push eligibility; pausing asks does not hide existing alerts or cancel queued pushes.
Asks accepted while farmer notifications are disabled are not backfilled when notifications resume.
