# Mobile cane reference contract v1

`GET /api/v1/mobile/cane-reference` gives the inspector's phone what it needs for the truckload
cross-check on the field survey screen: the yield per hectare and the truckload size, in tonnes.
Same authority as `POST /api/v1/mobile/field-surveys`: a verified inspector session with the
`report:submit` ability. Farmers, reviewers and administrators get **403**, signed-out requests
**401**. Limit 60 requests/minute.

```json
{ "version": 1, "yield_t_per_ha": 40, "truckload_t": 12 }
```

- `version`: the reference set version (0 when none exists). The phone caches the whole object, shows
  "About X t of cane (≈ N truckloads) at Y t/ha" from it, and sends `version` back as
  `cane_reference_version` on the survey (see [Mobile field surveys](mobile-field-surveys-v1.md)). The office converts with that exact version, never with a newer one.
- `yield_t_per_ha`, `truckload_t`: positive numbers, or `null` when the office has not set a valid
  value. The phone hides the line while either is `null` or nothing is cached, and clears a cached
  copy when it receives nulls.

**No payment keys, ever.** The response carries only these three keys: no truck payment, rate per
tonne, production cost, exposure or any peso value (AC-W4, AC-W6). A contract test asserts the exact
key set. Pesos stay in the office; nothing a phone or a farmer receives contains them.

The values are the live reference set from Settings › Yield reference values. It is a convenience for
a sanity check while standing in the plot, not an estimate of record: the office's case estimate is
computed on the server from the confirmed map.
