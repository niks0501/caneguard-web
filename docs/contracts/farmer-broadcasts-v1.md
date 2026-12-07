# Farmer barangay broadcasts v1

Office guidance published to farmers by coarse home barangay. Switch: `CANEGUARD_FARMER_ADVISORIES_ENABLED` (default on; `503 FEATURE_PAUSED` on both sides). Farmer tokens carry `farmer:advisory` alongside `account:security` (and `farmer:inquiry` where that feature is deployed). They never carry an inspector ability. `user.capabilities` lists the farmer abilities whose switches are on.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/farmer-broadcasts` | Web staff. Latest 50 with `live` and `reach` (active, verified farmers whose home barangay is addressed), plus `meta` (`total_verified_farmers`, `unhomed_farmers` (verified farmers with no home barangay, who only an all-barangays broadcast reaches) and `barangay_counts` map) for pre-publish reach previews. |
| POST | `/api/v1/farmer-broadcasts` | Web staff. `advisory_uuid` (must be **validated** and not archived, else `422`), `headline_tl`, `headline_en` (160), `body_tl`, `body_en` (2000), optional `machine_translated` (`tl`, `en`, `both`, or `null`), then either `all_barangays: true` or a non-empty `barangays[]` of Nasugbu names (neither or both is `422`), optional `expires_in_days` 1 to 60 (default 14). |
| POST | `/api/v1/farmer-broadcasts/translate` | Web staff, throttled (20/min). Translates `headline` (160) and `body` (2000) between `source_lang` and `target_lang` (`en` or `tl`) via Google Cloud Translation when `CANEGUARD_BROADCAST_TRANSLATION_ENABLED` is on; returns `503 TRANSLATION_UNAVAILABLE` when off or on provider failure. |
| POST | `/api/v1/farmer-broadcasts/{uuid}/retire` | Withdraws it from phones. Idempotent. |
| GET | `/api/v1/mobile/farmer/advisories` | Farmer, `farmer:advisory`. Up to 50 live broadcasts filtered in SQL for the farmer's home barangay (via `farmer_advisory_broadcast_barangays`) plus all-barangay ones; with no home barangay set, only all-barangay ones. |
| PATCH | `/api/v1/mobile/farmer/profile` | Farmer, `account:security`. `barangay` (Nasugbu name or null) and `preferred_language` (`tl` or `en`). Role and every other field are refused. |

A broadcast is live while it is not withdrawn, not expired and its advisory is still `validated`: retiring or archiving (deleting) the advisory hides every broadcast built on it immediately. An advisory a broadcast uses is archived rather than removed, and the office list still returns the broadcast with its advisory. The phone payload carries the headline and message in both languages only: no target list, no farmer names, no coordinates. Nothing here writes to `reports`.
