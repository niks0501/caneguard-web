# Report harvest outcome contract v1

What a confirmed field actually yielded at harvest. It is a record about the **field**, not the
case: two cases on one field share one harvest, a second recording corrects the existing record,
and a closed case accepts it without reopening. The case version (`lock_version`) and case state
are never touched.

The office reads it as **shortfall against estimate**. Weather, variety and ratoon age also affect
harvest, so it is never called a disease loss and no loss is modelled. Nothing here reaches a
farmer or a phone.

## Endpoints

`POST /api/v1/reports/{report}/harvest-outcome` records a harvest. When that field already has a
harvest in the crop year of `harvest_date`, the record is **corrected** instead of a second one being added.
`PUT /api/v1/reports/{report}/harvest-outcome` corrects only: it needs `crop_year` and answers 422
when no harvest is recorded for that field and year.

`{report}` is the case UUID. Reviewer or admin only (field reporters and farmers get 403, signed-out
requests 401). The field must be one of the case's **office-confirmed** field maps. Each write is
audited in the case history (`ReportAudit`, field `harvest_outcome`, old and new value, reason).
Rate limit 30 requests/minute.

### Request

```json
{
  "field_survey_id": 115,
  "unit": "truckloads",
  "amount": 3.3,
  "harvest_date": "2026-03-14",
  "source": "weight_ticket",
  "note": "Mill ticket batch 4",
  "correction_reason": "Ticket re-read",
  "crop_year": 2025
}
```

| Field | Rule |
|---|---|
| `field_survey_id` | Optional when the case has one confirmed field; required when it has several. Any survey of the plot lineage names the field. 422 if it is not a confirmed field of this case. |
| `unit` | `tonnes` or `truckloads`. |
| `amount` | Number greater than 0; at most 20,000 t or 2,000 truckloads. |
| `harvest_date` | `YYYY-MM-DD`, from 2000-01-01, not later than today (Asia/Manila). It sets the crop year. |
| `source` | `weight_ticket`, `mill_record` or `farmer_reported`. Only the first two count as weighed. |
| `note` | Optional, at most 500 characters. |
| `correction_reason` | Optional, at most 200 characters; recorded in the audit. |
| `crop_year` | `PUT` only, required. The record to correct. `harvest_date` must fall inside it. `POST` rejects it. |

**Crop year** is the SRA year, September to August, named by its start year: `2026` is September
2026 to August 2027 (`crop_year_label` `2026–2027`).

**Truckloads** are converted with the truckload value in force at that moment, and that value is
stored on the record (`truckload_t`). A later reference change never alters a recorded harvest
(`tonnes` is fixed). If no truckload value is set, truckloads are refused with a message to enter tonnes.

### Response

`201` when created, `200` when an existing record was corrected.

```json
{
  "data": {
    "created": true,
    "harvest_outcome": {
      "id": 9,
      "field_survey_id": 115,
      "lineage_root_id": 115,
      "crop_year": 2025,
      "crop_year_label": "2025–2026",
      "tonnes": 39.6,
      "tonnes_per_hectare": 33.0,
      "entered_unit": "truckloads",
      "entered_amount": 3.3,
      "truckload_t": 12.0,
      "harvest_date": "2026-03-14",
      "source": "weight_ticket",
      "note": null,
      "plot_hectares": 1.2,
      "estimated_tonnes": 48.0,
      "shortfall_tonnes": 8.4,
      "recorded_by": { "name": "M. Santos" },
      "recorded_at": "2026-03-15T06:10:00.000Z"
    }
  }
}
```

- `plot_hectares` and `tonnes_per_hectare` come from the plot as measured when the harvest was
  recorded (stored with it), so the yield per hectare and the local-evidence split stay stable. A
  correction refreshes them.
- `estimated_tonnes` is that plot times the **live** reference yield; `shortfall_tonnes` is
  `estimated_tonnes - tonnes`. **Negative means the harvest came in above the estimate.** Both are
  `null` when the plot or the reference yield is missing.
- Validation errors use the standard `422` envelope, keyed by `field_survey_id`, `unit`, `amount`,
  `harvest_date`, `source`, `note` or `crop_year`.

## On the case

`GET /api/v1/reports/{report}` carries, inside `data.cane_value` (reviewers and admins only):

```json
"fields": [{ "lineage_root_id": 115, "field_survey_id": 115, "plot_hectares": 1.2 }],
"actual_loss": {
  "status": "recorded",
  "measure": "shortfall_against_estimate",
  "caption": "Weather, variety and ratoon age also affect harvest",
  "harvests": [ { "...": "the harvest_outcome object above" } ]
}
```

- `fields`: one entry per confirmed plot lineage; where a harvest can be recorded. Empty when no
  field map is confirmed.
- `actual_loss` is `{ "status": "not_recorded" }` until any of the case's fields has a harvest.
  `harvests` holds the **latest crop year's** harvest of each field. Every case on that field shows
  the same one, so the shortfall is computed once per field and crop year.

## Local evidence (Settings)

`GET /api/v1/settings/yield-reference` (admin) gains `data.local_evidence`:

```json
"local_evidence": {
  "weighed": {
    "unaffected": { "n": 12, "median_t_per_ha": 35.5 },
    "affected": { "n": 4, "median_t_per_ha": 24.0 },
    "unclassified": 2
  },
  "farmer_stated": { "harvests": { "n": 3, "median_t_per_ha": 60.0 } },
  "suggestion": {
    "available": true, "minimum": 10, "n": 12, "yield_t_per_ha": 35.5,
    "source_kind": "office_record", "source_year": 2026,
    "citation": "Median of 12 weighed harvests (weight tickets and mill records) from fields with no affected area found, crop years 2025–2026, recorded in CaneGuard.",
    "sample_note": "12 weighed harvests"
  }
}
```

- `weighed` counts only `weight_ticket` and `mill_record` harvests. `unaffected` is a **measured
  zero** affected area ("no affected area found"); `affected` is a measured area above zero;
  `unclassified` counts weighed harvests whose affected area was not measured (left out of both).
- `farmer_stated.harvests` (harvests with source `farmer_reported`) and `farmer_stated.survey_truckloads`
  (what farmers told inspectors, as t/ha: truckloads × the truckload size shown ÷ plot hectares, one
  value per plot lineage, zero left out) are listed apart from weighed harvests.
  `survey_truckloads` also carries `approximate` (plots from older phones with no reference version,
  converted with the current size) and `withheld` (plots whose named version cannot be found: left
  out of `n` and the median, never converted with the current size).
- `farmer_stated` is kept apart and **never** counts toward the suggestion.
- `suggestion.available` is true once `minimum` (10) weighed harvests from unaffected fields exist
  and the median is inside the reference-yield bounds. It is a prefill only: nothing changes until an
  admin applies it through `POST /api/v1/settings/yield-reference` (step-up password, office
  reference, audited), which appends a new reference set version.
