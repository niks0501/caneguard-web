# Report cane value contract v1

`GET /api/v1/reports/{report}` (and every other response built by `ReportResource` that loads the
case's confirmed field maps) carries a `data.cane_value` block for **reviewers and admins only**.
It is absent for field reporters, farmers and every `/api/v1/mobile/*` resource, which are unchanged.
Nothing farmer-facing contains pesos or exposure.

It estimates the cane on the office-confirmed field and the value of cane growing on the measured
affected ground. That value is **what is at stake, not a loss**. The estimator reads only hectare
figures and a reference set. It never reads AI confidence, the predicted label or the phone's
percent affected, and it never infers loss: `actual_loss` is `not_recorded` until a harvest is recorded.

## Shape

```json
"cane_value": {
  "area_source": "confirmed_field_maps",
  "field_survey_ids": [115],
  "estimated_yield": {
    "status": "estimated",
    "reason": null,
    "plot_hectares": 1.2,
    "tonnes": 48.0,
    "truckloads": 4.0
  },
  "exposure": {
    "status": "estimated",
    "reason": null,
    "affected_hectares": 0.25,
    "tonnes": 10.0,
    "php_low": 26666.67,
    "php_high": 33333.33
  },
  "actual_loss": { "status": "not_recorded" },
  "reference_set": { "version": 1, "recorded_at": "2026-11-30T01:14:00.000Z" },
  "missing_keys": []
}
```

- `field_survey_ids`: the survey that supplied each plot lineage (the one with the largest measured
  affected area). Empty when no field map is confirmed.
- Values are unrounded server figures (hectares and tonnes to 4 decimals, pesos to centavos). The web
  app rounds for display: 3 significant figures for pesos, 1 decimal for tonnes (2 below 1 t,
  `<0.01 t` for anything smaller but positive).
- `reference_set`: the set version in force when the response was built. Cases use the live set.
  Sealed weekly reports keep their own snapshot.
- `fields`: one entry per confirmed plot lineage (`lineage_root_id`, `field_survey_id`,
  `plot_hectares`) and `farmer_reported`: `null`, or `{truckloads, tonnes, field_survey_id}` when an
  inspector recorded what the farmer says the plot usually fills (newest survey of the lineage that
  has one). `tonnes` converts with the truckload size of the reference version the phone showed
  (`cane_reference_version`). `conversion` says how: `captured` (that version resolved),
  `approximate` (an older phone sent no version, so the current size was used) or `unavailable`
  (the version cannot be found, or has no valid size: `tonnes` is `null`, `truckloads` stays, and the
  current size is never substituted). It is a stated figure, never
  weighed, and is not an input to the estimate. See [harvest outcome](report-harvest-outcome-v1.md).
- `actual_loss`: `not_recorded`, or the recorded shortfall against estimate from
  [harvest outcome](report-harvest-outcome-v1.md).
- `missing_keys`: reference keys the estimate cannot run without. Non-empty only with
  `reference_incomplete`. This field is an addition to the plan's section 11 shape; it supplies the
  names for the "Estimates are off until an admin sets …" message.

## Not-estimated states

When `status` is `not_estimated`, the numeric fields are `null` and `reason` is one of:

| `reason` | Applies to | Meaning |
|---|---|---|
| `field_not_confirmed` | both | The inspector attached a map; the office has not confirmed it. |
| `no_field_map` | both | No map is linked to the case. |
| `plot_not_measured` | `estimated_yield` | A confirmed plot has no usable area. Exposure is judged on its own. |
| `affected_not_measured` | `exposure` | A confirmed plot's affected area was not measured. Never `0`. |
| `reference_incomplete` | both | A required reference value is missing or invalid (`missing_keys`). |

A **measured** zero is an estimate, not a missing value: `exposure.status` is `estimated` with
`affected_hectares`, `tonnes`, `php_low` and `php_high` all `0`.

## Rules

- Only office-confirmed field maps count (rows in `report_affected_field_surveys`). A map attached by
  the phone but not confirmed is never used, and phone report figures never fill a gap.
- Ground is held in integer 0.0001 ha units (1 unit = 1 m²). Affected area above the plot is clamped
  to the plot.
- Surveys linked to the case that share a plot lineage (`outline_from_survey_id`, followed to its root)
  count once at the lineage's largest measured affected area. Distinct plots add. If any confirmed
  plot's affected area is not measured, exposure is `affected_not_measured` rather than a partial total.
- Rate per tonne is derived: `truck_payment_php ÷ truckload_t`, giving a low and a high. It is never
  stored. `php_low`/`php_high` are `affected tonnes × rate`.
- Estimates are shown once the field is confirmed, whatever the diagnosis (decision Q2).

Reference values and their sources live in `cane_reference_values`, managed through
`GET/POST /api/v1/settings/yield-reference` (admin, step-up password, office reference, audited).
