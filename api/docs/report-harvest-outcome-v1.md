# Report harvest outcome contract v1

What a confirmed field actually yielded at harvest. It is a record about the **field**, not the
case: two cases on one field share one harvest, a second case corrects the existing record
(it cannot add another), and a closed case accepts it without reopening. The case version (`lock_version`) and case state
are never touched.

The office reads it as **shortfall against estimate**. Weather, variety and ratoon age also affect
harvest, so it is never called a disease loss and no loss is modelled. Nothing here reaches a
farmer or a phone.

## Endpoints

`POST /api/v1/reports/{report}/harvest-outcome` **creates only**. When that field already has a
harvest in the crop year of `harvest_date` it never overwrites: an identical replay of the create
answers `200` with the existing record (see Idempotent create), anything else answers `409`.
`PUT /api/v1/reports/{report}/harvest-outcome` **corrects** an existing record. It needs `crop_year`,
sends `expected_version`, and answers 422 when no harvest is recorded for that field and year.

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
  "request_id": "0b9f7f4e-5c2a-4c44-9a55-7f1e6a1d2b10"
}
```

A correction (`PUT`) sends `crop_year`, `expected_version` and an optional `correction_reason`
instead of `request_id`.

| Field | Rule |
|---|---|
| `field_survey_id` | Optional when the case has one confirmed field; required when it has several. Any survey of the plot lineage names the field. 422 if it is not a confirmed field of this case. |
| `unit` | `tonnes` or `truckloads`. |
| `amount` | Number greater than 0; at most 20,000 t or 2,000 truckloads. |
| `harvest_date` | `YYYY-MM-DD`, from 2000-01-01, not later than today (Asia/Manila). It sets the crop year. |
| `source` | `weight_ticket`, `mill_record` or `farmer_reported`. Only the first two count as weighed. |
| `note` | Optional, at most 500 characters. |
| `request_id` | `POST` only, optional. Client idempotency key, 8 to 64 characters of `A-Z a-z 0-9 _ -`. `PUT` rejects it. |
| `correction_reason` | Optional, at most 200 characters; recorded in the audit. |
| `crop_year` | `PUT` only, required. The record to correct. `harvest_date` must fall inside it. `POST` rejects it. |
| `expected_version` | `PUT` only, integer from 1: the `version` of the record the writer was looking at. `POST` rejects it. See Versioned correction. |

**Crop year** is the SRA year, September to August, named by its start year: `2026` is September
2026 to August 2027 (`crop_year_label` `2026–2027`).

**Truckloads** are converted with the truckload value in force at that moment, and that value is
stored on the record (`truckload_t`). A later reference change never alters a recorded harvest
(`tonnes` is fixed). If no truckload value is set, truckloads are refused with a message to enter tonnes.

### Response

`201` when created. `200` when an existing record was corrected, or when a create was recognised as a replay (`created: false`, nothing written).

```json
{
  "data": {
    "created": true,
    "harvest_outcome": {
      "id": 9,
      "version": 1,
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

### Idempotent create

The key is stored with the row (`create_request_id`). A `POST` on an existing field and crop year is
a **replay** when:

- it sends a `request_id` equal to the one that created the row. The record is returned as it is
  now, even if it was corrected since, so a delayed copy of the original request cannot undo a
  correction; or
- it sends **no** `request_id` and every attribute (`unit`, `amount`, `harvest_date`, `source`,
  `note`) matches a record that has not been corrected (`version` 1). Without a key, an exact match
  is the only evidence of a replay.

A replay changes nothing and writes no audit row. Any other `POST` on an existing row is a
`409`. The web dialog always sends a key and reuses it when the same submission is retried.

### Versioned correction

`version` starts at 1 and rises by 1 with every correction. A `PUT` whose `expected_version` differs
from the stored one is refused with `409` and writes nothing. The case's own `lock_version` is not
involved and never moves.

**Compatibility window:** for one release a `PUT` without `expected_version` is still accepted
(it then applies to whatever the current version is) and logs a deprecation warning. The web dialog,
the only client, always sends it. After that release `expected_version` becomes required. This keeps
an old browser tab working through the deploy; every current client is protected.

### Conflicts

`409` carries the current record so the client can offer "correct it instead" or reload:

```json
{
  "message": "A harvest is already recorded for this field in 2025–2026. Correct it instead.",
  "code": "HARVEST_EXISTS",
  "data": { "harvest_outcome": { "...": "the current record, with its version" } }
}
```

`code` is `HARVEST_EXISTS` (a `POST` on an existing row that is not a replay) or
`HARVEST_VERSION_MISMATCH` (a stale `PUT`). Neither writes or audits anything.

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
