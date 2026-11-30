# Mobile field map contract v1

Two read-only routes that let the phone follow a field map after it sends it.
Both are additive: they do not change the report-status or assignment contracts.
Responses use `Cache-Control: private, no-store`.

## `GET /api/v1/mobile/field-surveys/office-status`

Bearer token with the `report:status` ability, for an active inspector. Answers,
for the signed-in inspector's own field maps (most recent 200) that are attached
to a case, what the office decided on **each case** that carries the map:

```json
{
  "data": [
    {
      "client_uuid": "90b2b84c-92c3-4cd6-b50f-cb0933e1a3aa",
      "verdict": "wrong_field",
      "mixed": true,
      "decisions": [
        { "case_uuid": "0b0f5c1e-7d1a-4f0e-9a52-2d1f6c3a9b10", "verdict": "wrong_field", "decided_at": "2026-11-30T02:15:00.000Z", "reason": null },
        { "case_uuid": "6c1d9a7e-3b44-4c0a-8f65-91e2a7d0c4b2", "verdict": "confirmed", "decided_at": "2026-11-30T03:40:12.000Z", "reason": null }
      ]
    }
  ]
}
```

Per-case `decisions[]` (ordered by case, oldest first), derived on every read and
never stored:

- `case_uuid`: the case's UUID (`reports.uuid`).
- `verdict`: `confirmed` when the case links this map as its field map (whether
  or not the phone attached it); `wrong_field` when the case the phone attached
  it to now links a different map and not this one; `pending` when that case
  links no map yet.
- `decided_at`: UTC ISO-8601 time of the link (`confirmed`) or of the latest
  replacement link (`wrong_field`); `null` while `pending`.
- `reason`: always `null` for now; the office records no reason for a link or a
  replacement. Reserved so a reason can be added without a contract change.

Survey-level fields (kept for older phones, which read only `verdict`):

- `verdict` is the **least-settled** verdict across the decisions:
  `wrong_field` if any case replaced the map, else `pending` if any case still
  waits, else `confirmed`. So `confirmed` means every case confirmed it, and a
  confirmation on one case can never hide a replacement on another. It stays within
  the three existing values, because an older phone drops a row whose verdict it
  does not know. (Before, the strongest verdict won, which hid the replacement.)
- `mixed` is `true` when the cases do not agree; read `decisions` then.

A map that no case carries is omitted, as is every map of another inspector. New
phones should read `decisions`; both new fields are additive.

## `GET /api/v1/mobile/assignments/{assignment}/field-map`

Bearer token with the `assignment:read` ability. Only the field reporter the
assignment belongs to can read it, for a case in their district; anyone else gets
**403**. It returns the one map of that case, read-only, so the plot outline can be
reused for the visit:

```json
{
  "data": {
    "field_survey_id": 123,
    "source": "confirmed",
    "label": "North lot",
    "geometry": { "type": "Polygon", "coordinates": [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]] },
    "area_sqm": 6075.12,
    "captured_at": "2026-10-04T02:30:12.123456Z",
    "inspector": { "name": "Ana Original" }
  }
}
```

`source` is `confirmed` when the office linked the map to the case, otherwise
`attached` for the map the original inspector attached on the phone. `data` is
`null` when the case has no map. Affected areas, the survey `client_uuid` and the
original inspector's identifiers are never returned, and there is no route that
lists other inspectors' maps. Access ends with the assignment.
