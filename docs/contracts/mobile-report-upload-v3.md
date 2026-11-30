# Mobile report upload contract v3

`mobile-report-upload-v3` is `mobile-report-upload-v2` plus one optional field: `field_survey_client_uuid`, the link from a report to the walked-field measure the phone uploaded through [`POST /api/v1/mobile/field-surveys`](../../api/docs/mobile-field-surveys-v1.md).

The machine-readable source of truth is [`mobile-report-upload-v3.json`](mobile-report-upload-v3.json). Every other field, bound, encoding, location rule, image rule and authority rule is identical to [v2](mobile-report-upload-v2.md). The v2 endpoint, artifact and behaviour are unchanged.

## Endpoint

`POST /api/v3/mobile/reports`, `multipart/form-data`, Sanctum bearer token with the `report:submit` ability. Laravel re-checks the current `report:submit` capability from active field-reporter membership before writing; the minted token ability alone is not current authority. A surviving session whose membership or capability is revoked receives HTTP 403 with `CAPABILITY_REVOKED`, without bearer-token deletion. Success is `201`; an idempotent retry is `200`.

## Added field

| Name | Wire | Type | Required | Nullable | Notes |
| --- | --- | --- | --- | --- | --- |
| `field_survey_client_uuid` | text part | UUID | no | yes | The `client_uuid` the phone used for the field survey. Omitted, or an empty text part, is stored as `null`. |

- The uuid is the link. The server does not require the survey to exist yet, so the survey and the report may be uploaded in either order, and it does not check the survey's owner at upload time.
- The link is stored with the report as client-owned immutable evidence. It does not create an office affected-field link and carries no loss rate.
- It does not change what counts as a confirmed location: `location_source`, coordinates and the unavailable-location rules are as in v2.
- An invalid (non-UUID) value is rejected with `422` on `field_survey_client_uuid`.

## Widened fields (same major)

These optional fields were added to v3 as backward-compatible widening, using the artifact's `same_major_compatible_widening` rules. A payload that omits them is accepted and persisted exactly as before; there is no v4.

| Name | Wire | Type | Required | Nullable | Notes |
| --- | --- | --- | --- | --- | --- |
| `plot_area_hectares` | text part | number `> 0`, at most `99999999.9999` | no | yes | Total plot area, kept separate from the affected ground area. An empty text part is stored as `null`. |
| `plot_area_measurement` | text part | `measured` or `not_measured` | no | no | Inferred as `measured` when `plot_area_hectares` is present, otherwise `not_measured`. `measured` requires the value; `not_measured` forbids it. |
| `farmer_user_uuid` | text part | UUID | no | yes | A registered farmer the inspector picked from `GET /api/v1/mobile/farmers/lookup` and confirmed in person. Omitted, or an empty text part, is stored as nothing. |

On persist the server checks that the uuid is an active farmer with a verified email. If so it links the farmer to the report with `method = inspector_confirmed` and `linked_by` set to the reporter, and writes the `farmer_linked` audit event. A farmer whose home barangay differs from `barangay` is still linked; the mismatch is kept in the audit notes. If the uuid is unknown or not an eligible farmer, the report is still accepted, no link is made, and the response gains `meta.warnings: [{ "code": "FARMER_LINK_REJECTED", "message": "..." }]`. The link never fails the upload. A malformed (non-UUID) value is still `422`. Details: [`farmer-case-link-v1.md`](farmer-case-link-v1.md).

`affected_area_hectares` now accepts `0` (`minimum: 0`, previously exclusive `0`). `0` is a **measured zero**: the inspector confirmed there is no affected area. An unmeasured area is omitted or null and pairs with `affected_area_measurement: not_measured`. `affected_portion_percent` already accepted `0`.

Plot area, affected ground area and the affected percentage are three separate values. Example: a 1.2 ha plot with 0.3 ha affected sends `plot_area_hectares=1.2`, `affected_area_hectares=0.3`, `affected_portion_percent=25`, and the report resources return them unchanged.

Affected area is stored to four decimals (`decimal(12,4)`), so a 40 m² patch is kept as `0.0040` ha rather than rounded to `0.00`. `affected_portion_percent` is stored to four decimals as well (`decimal(7,4)`): 1 m² in a 10 ha plot is `0.001` and is returned as `0.001`, never as `0`. Responses keep three states distinct: `null` (unmeasured), `0` (measured zero) and a positive value. Displays may show `<0.01%`, but the stored and API value is never rounded.

The upload response and `GET /api/v1/reports/{report}` expose `plot_area_hectares` and `plot_area_measurement` beside the existing `affected_*` fields.

## Idempotency

Idempotency is keyed on the reporter and `client_uuid`, exactly as in v2. A retry returns the original report (`200`) and writes nothing, including a different or missing `field_survey_client_uuid` or `farmer_user_uuid`; the first accepted link stands and a replay never adds a second farmer link. A replay carries the original farmer-link outcome (`data.farmer_link`, and the same `meta.warnings` when the link was rejected), stored with the report as the upload receipt, so a lost `201` loses nothing. A corrected submission needs a new `client_uuid`.

## Response

The response is the v2 upload resource with one addition, `data.identity.field_survey_client_uuid` (UUID string or `null`), `data.farmer_link`, and an optional top-level `meta.warnings`.

`data.farmer_link` is the upload receipt's link outcome, identical on the first `201` response and on every replay (`200`, including the minimal receipt a reporter who lost access gets, which also carries `replayed: true`):

| `status` | `reason_code` | `meta.warnings` |
|---|---|---|
| `linked` | `null` | absent |
| `rejected` | `NOT_A_FARMER`, `FARMER_DISABLED` or `FARMER_UNVERIFIED` | `[{ code: "FARMER_LINK_REJECTED", message }]` |
| `not_requested` | `null` | absent |

A report accepted before the receipt was recorded replays without `data.farmer_link`; read that as "unknown", not as "not requested". Older phones ignore the field. A replay never changes the outcome, whatever `farmer_user_uuid` the retry sends or however the farmer account changed since.

## Example

Multipart parts (all v2 required parts as before):

```text
client_uuid=3f1c2a4e-8b7d-4e55-9a10-6c2d5b9e7f01
field_survey_client_uuid=90b2b84c-92c3-4cd6-b50f-cb0933e1a3aa
image=<leaf.jpg>
image_source_type=camera
predicted_label=smut
confidence=0.97
class_scores[healthy]=0.01
class_scores[mosaic]=0.01
class_scores[rust]=0.01
class_scores[smut]=0.97
symptom_keys[]=smut
checklist_consistency=consistent
barangay=Mabini
model_version=v1.0-mobilenetv2
preprocess_ms=12.5
inference_ms=95.75
total_ms=122.25
captured_at=2026-09-13T10:00:00.000Z
```

Response excerpt:

```json
{
  "data": {
    "identity": {
      "uuid": "0192f0f4-5d0e-7a3c-8c2e-1d1d4e2f6a10",
      "reference_code": "CG-20260913-6C2D5B9E",
      "client_uuid": "3f1c2a4e-8b7d-4e55-9a10-6c2d5b9e7f01",
      "scan_record_client_uuid": null,
      "field_survey_client_uuid": "90b2b84c-92c3-4cd6-b50f-cb0933e1a3aa"
    }
  }
}
```

## Versioning

Future v3 widenings follow the rules in the artifact's `versioning` object. The mobile producer gate (`ci/mobile-report-upload-gate.json`) still pins v2 until the mobile lane publishes a v3 producer.
