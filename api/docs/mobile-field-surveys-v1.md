# Mobile field survey receive contract v1

`POST /api/v1/mobile/field-surveys` accepts JSON. Send `Accept: application/json`
and a real Sanctum bearer token obtained from the existing mobile login.
The existing verified identity, inspector access, mobile-token freshness,
`report:submit` ability middleware and current server-side `report:submit`
capability lookup apply, with the existing 30 requests/minute submission limit.
The dedicated `survey:submit` grant authorizes the phone's survey screen; the
server authority for this endpoint remains `report:submit`, and it is not
accepted here. A verified inspector session is also supported by Sanctum.
Farmers, reviewers and administrators cannot ingest surveys, even with wildcard
tokens.

## Request

```json
{
  "client_uuid": "90b2b84c-92c3-4cd6-b50f-cb0933e1a3aa",
  "polygon": {
    "type": "Polygon",
    "coordinates": [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]]
  },
  "area_sqm": 6075.123,
  "affected_area_polygons": [
    {
      "type": "Polygon",
      "coordinates": [[[122.95, 10.7], [122.9502, 10.7], [122.95, 10.7002], [122.95, 10.7]]]
    }
  ],
  "affected_area_sqm": 4860.5,
  "measurement_provenance": {
    "method": "wgs84-ellipsoid-geodesic",
    "plot_area_sqm": 29160,
    "affected_area_sqm": 4860.5,
    "source_polygon_count": 1,
    "overlap_removed": false,
    "affected_area_waypoint_provenance": [
      [
        {
          "latitude": 10.7,
          "longitude": 122.9501,
          "source": "gps",
          "accuracy_meters": 4.5,
          "captured_at": "2026-10-04T10:30:10.123456+08:00"
        }
      ]
    ]
  },
  "affected_area_waypoints": [
    [
      {
        "latitude": 10.700078,
        "longitude": 122.950193,
        "source": "gps",
        "accuracy_meters": 4.5,
        "captured_at": "2026-10-04T10:30:10.123456+08:00"
      }
    ]
  ],
  "captured_at": "2026-10-04T10:30:12.123456+08:00",
  "district_code": "test-pilot"
}
```

Five fields are required and the affected-area evidence is optional:

- `client_uuid`: UUID idempotency key, normalized to lowercase.
- `polygon`: GeoJSON Polygon with only `type` and `coordinates`. Coordinates are
  WGS84 numeric `[longitude, latitude]` pairs in [-180, 180] / [-90, 90].
  Every ring (including holes) is closed and has at least three distinct points
  plus its closing position. At most 10,000 positions total.
- `area_sqm`: finite JSON number greater than zero; square metres measured by the
  phone. Stored as supplied, not independently recalculated by the server.
- `captured_at`: ISO8601 timestamp with seconds, explicit `Z` or `±HH:MM`
  timezone and optional 1–6 fractional second digits; persisted in UTC within
  the database's supported years 1000–9999.
- `district_code`: must equal the configured pilot district code. The inspector
  must have an active membership in that district. Missing/unknown pilot
  configuration fails closed. The phone should not ask for it by hand: the
  mobile login, refresh and `GET /api/v1/mobile/auth/me` responses carry
  `user.district_code` (with `user.district_id`) for an inspector with an
  active membership, and `null` otherwise. Prefill the field from there.

The synthetic district code above is only an example, not a production default.
Inspector and district database IDs are derived by the server; client-supplied
attribution fields have no authority.

## Optional name and reused outline

Two more optional fields describe the map itself; payloads without them stay valid:

- `label`: a name the inspector typed, at most 60 characters. Surrounding
  whitespace is trimmed and a blank name is stored as no name. The office shows it
  as the map's name; without it the office uses the case reference.
- `outline_from_survey_id`: the server id of an earlier map whose plot outline this
  one reused. It must be an existing survey in the pilot district, otherwise
  **422**. The new map always carries its own copy of `polygon`, so the source can
  change or disappear without altering it; the id only records where the outline
  came from. Affected areas are never reused: they are drawn for each case.

The office learns what happened to a map through
[Mobile field map contract v1](mobile-field-map-v1.md).

## Affected-area evidence

Four optional, nullable fields carry the phone's affected-area survey:

- `affected_area_polygons`: a JSON array of 0–100 GeoJSON `Polygon` objects,
  each held to the same structural rules as `polygon` (closed rings, three
  distinct points, WGS84 ranges, at most 10,000 positions across the whole
  array). An empty array means no affected area was drawn.
- `affected_area_sqm`: the phone's combined affected size in square metres, a
  finite number greater than or equal to zero and less than 10,000,000,000,000,000
  (the widest figure the four-decimal column stores); `0` is valid when nothing
  was drawn. It is stored as supplied, as a decimal to four places, and never
  independently recalculated by the server.
- `measurement_provenance`: a JSON object describing how the figures were
  derived. It is stored as supplied, so unknown keys are preserved. When the
  optional `affected_area_waypoint_provenance` key is present it must be one
  list of waypoints per affected area.
- `affected_area_waypoints`: the phone's per-area point history, a JSON array
  holding one list of waypoints per affected area. It is stored as supplied, so
  `latitude`, `longitude` and unknown keys are kept.

Both waypoint shapes share one rule: every waypoint is a JSON object recording
`source` (`map` or `gps`), `accuracy_meters` (a non-negative number of metres or
`null`) and `captured_at` (an ISO8601 date-time naming a real calendar instant,
with a timezone offset kept when supplied). At most 100 waypoint lists and
1,500 waypoints are accepted, and `measurement_provenance` is limited to 262,144
bytes of JSON; a full-precision GPS track (six decimal places on every
coordinate) at that waypoint budget still fits inside the cap. Waypoint sets are
stored in the order the phone sends them and are never re-paired with
`affected_area_polygons` by the server.

All four may be omitted; a plot-only payload stores `null` for each, so older
clients keep working without a backfill. Top-level fields this contract does
not declare are ignored rather than stored.

### Measured, not measured, and measured zero

A fifth optional field, `affected_area_measurement` (`measured` or
`not_measured`), says whether the affected area was actually measured. It keeps
three different situations apart that a bare number cannot:

| State | `affected_area_measurement` | `affected_area_sqm` | Meaning |
| --- | --- | --- | --- |
| Not measured | `not_measured` | `null` | Plot-only survey; the affected area is unknown, never zero. |
| Measured zero | `measured` | `0` | The inspector explicitly confirmed there is no affected area. |
| Measured | `measured` | `> 0` | One or more affected polygons were measured. |

Rules, all returned as **422** field errors on `affected_area_measurement` or
`affected_area_sqm`:

- `not_measured` requires `affected_area_sqm` to be `null` or omitted.
- `measured` requires a number greater than or equal to zero; `0` is accepted
  only when sent with an explicit `measured`.
- `affected_area_sqm` must not exceed `area_sqm` by more than 1% (the tolerance
  absorbs geodesic rounding). The phone only measures affected areas inside the
  plot, so this never rejects a genuine survey.

Older phones do not send `affected_area_measurement`. The server fills it in so
those payloads keep being accepted and are never mistaken for a confirmed zero:

- `affected_area_polygons` missing or `[]` **and** `affected_area_sqm` of `0`
  (what older phones forced onto every plot-only survey) is stored as
  `not_measured` with `affected_area_sqm` of `null`. No build before this field
  could confirm a zero, and zero is never inferred from empty polygons.
- A missing `affected_area_sqm` is stored as `not_measured`.
- Any other figure is stored as `measured`.

An explicit but invalid `affected_area_measurement` is rejected, not corrected.
Replays keep the original record, including its measurement state.

## Farmer truckload cross-check

Two more optional fields let the phone record what the farmer said while the inspector stood in the
plot. Payloads without them stay valid, so older phones keep working:

- `farmer_reported_truckloads`: whole number from **0 to 500**, or `null`. How many truckloads the
  farmer says this plot usually fills. Anything else (501, negative, fractional, text) is **422**.
  It is a stated figure, never weighed.
- `cane_reference_version`: the `version` of the [cane reference](mobile-cane-reference-v1.md) the
  phone showed when it asked, so the office converts the farmer's truckloads with the truckload size
  the farmer was shown. Whole number, or `null`.
  A version the server does not know is still **accepted and stored** (an offline survey may carry a
  version later pruned, and rejecting it would drop the survey): the office then shows the truckload
  count with the tonnes withheld. `null` (older phones) is converted with the current size and shown as
  approximate.

Both are stored on the survey and follow the replay rule above: a replay keeps the original values.
The office shows the figure beside the estimate; it never reaches a farmer.

## Receipt and retries

Create and valid replay both return HTTP **201**, with exactly:

```json
{ "id": "123", "status": "kept" }
```

`id` is deliberately always a JSON string, never a number, because the phone
rejects any other type. Keep the same UUID for retries. It is globally unique,
enforced in the database. A replay from the same inspector in the same district
returns the original ID without altering the polygon, measurements,
affected-area evidence or timestamps, even if the supplied valid measurement
differs. Normal validation and current authorization still apply to replays.
Another inspector's UUID (or an original record in another district) yields a
`client_uuid` field error; its ID is never disclosed.

## Rejection

Invalid fields return HTTP **422**, using the existing API error envelope:

```json
{
  "message": "The given data was invalid.",
  "code": "VALIDATION_ERROR",
  "errors": {
    "district_code": ["The district code must match the configured pilot district."]
  }
}
```

The phone can display each `errors[field]` string array. Geometry errors use the
`polygon` key; the affected-area evidence reports under
`affected_area_polygons`, `affected_area_polygons.N`, `affected_area_sqm`,
`measurement_provenance`, `affected_area_measurement` and `affected_area_waypoints`.
Missing, expired or deleted bearer credentials return **401** with
`UNAUTHENTICATED`; a field-reporter bearer session that loses current
membership or capability returns **403** with `CAPABILITY_REVOKED`, and so does
a Mobile session whose role moved to an office role. A bearer that never carried
inspector authority, such as an office token or a farmer's Mobile session,
returns **403** with `FORBIDDEN`.
Rate limiting returns **429**. None of these failures creates a survey.

## Scope and persistence

This contract is receive-only pilot storage; it never creates or mutates disease
reports. Office reviewers can separately link stored surveys to disease cases as
affected field boundaries, which stores only the link and never
changes the survey geometry, affected areas or phone-measured areas. District
scope uses the existing district/membership model, not a spatial district
boundary test (that model contains no boundary geometry). Structural ring
validation is not a topology, self-intersection or area-accuracy certification.
No reporting, email, exports or production rollout are enabled here.
The additive migration retains survey data on rollback; deleting walked
boundaries requires a separate explicit data-removal decision.

Office read: see [Field surveys read contract v1](field-surveys-read-v1.md).
Office case linkage: see [Report affected fields contract v1](report-affected-fields-v1.md).
