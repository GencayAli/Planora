# Calendar time strategy — Phase 2A final architecture

**Phase:** 2A design only. No date library, resolver, production query, or stored record is introduced here.

## One timed appointment, four distinct concepts

| Concept          | Representation                               | Purpose                                                                             |
| ---------------- | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Local civil date | Exact `YYYY-MM-DD` Gregorian text            | The date the person entered in the appointment's named zone                         |
| Local wall time  | Exact `HH:mm` text, 24-hour minute precision | The clock reading the person entered                                                |
| Named time zone  | IANA identifier such as `Europe/Berlin`      | Rules needed to turn wall time into an instant; no abbreviations such as CET or PST |
| Instant          | Signed integer Unix milliseconds in UTC      | Ordering, interval queries, and elapsed duration                                    |

Both start and end retain their local date, local time, resolved offset in **seconds**, and UTC instant. The appointment retains one IANA `timeZoneId` used for both endpoints. Seconds in the offset preserve historical zone rules even though the entry UI has minute precision. Creation and modification timestamps are UTC instants only. No `Date.parse` or environment-dependent interpretation of a bare date or time is permitted. The [IANA time-zone database](https://data.iana.org/time-zones/) supplies zone rules; an instant and a zone are both needed to derive a local clock reading, as described by the [Temporal specification documentation](https://tc39.es/proposal-temporal/docs/instant.html).

The entered local fields and chosen offset are the **intent snapshot**. Stored UTC instants are the **operational schedule** for ordering and queries. At creation or an explicit time edit, the application validates agreement under its current zone rules. On every read and import it checks the rule-independent arithmetic between local components, offset, and instant, but does not reject an otherwise valid saved record merely because current zone rules changed. A mismatch with current rules is a visible conflict, not a background repair. The original zone ID remains with the record even if the device zone changes or the runtime no longer recognizes that ID. Such a record retains its saved instant and original local fields until a reviewed resolution flow exists.

## Strict entry and daylight-saving resolution

1. Parse `YYYY-MM-DD` and `HH:mm` with exact component checks and Gregorian leap-year rules. A 1970-01-01 through 2100-12-31 initial release limit remains a product proposal, outside the permanent storage identity. Reject invalid dates, `24:00`, seconds, numeric-offset-only strings, and locale-formatted dates.
2. Read the device's current IANA zone as the initial selection when creating an appointment. Confirm that the selected zone is recognized by the chosen resolver. If the device cannot supply a recognized IANA ID, require an explicit zone choice; never silently substitute UTC or an offset. The selected zone is an appointment field, not a live pointer to the device setting.
3. Ask the resolver for possible instants for each newly entered or changed local endpoint. **One** means unique. **Zero** means a skipped wall time during a forward clock change: reject it and ask for a different time. **Two** means a repeated wall time during a backward change: ask the user to choose the earlier or later occurrence, and retain its chosen offset and instant. Never silently apply the resolver's default disambiguation. An unexpected number of candidates is an error until tested. A title or profile edit does not re-resolve saved endpoints.
4. Require `end.instantUtcMs > start.instantUtcMs`. Compare instants, not local text. A repeated-hour appointment can have an end clock reading that looks earlier than its start while still having a positive elapsed duration. Crossing midnight is valid because start and end have separate local dates.

The [Temporal time-zone documentation](https://tc39.es/proposal-temporal/docs/timezone.html) explains why local time can map to zero, one, or multiple instants. The [Temporal disambiguation reference](https://tc39.es/proposal-temporal/docs/zoneddatetime.html) documents automatic earlier/later policies; Planora proposes an explicit choice for appointment entry instead. This is a product policy, not a claim that every platform already exposes the necessary API.

Presentation may suggest an end 60 **elapsed** minutes after a resolved start, then display that resulting instant in the same selected zone. This handles an intervening DST change without pretending that adding one wall-clock hour is always equivalent. The user can choose a different end; the domain requires only positive elapsed duration. An endpoint with minute-precision local fields and a seconds-precision offset must resolve to the exact integer UTC second implied by those fields; arbitrary UTC milliseconds are invalid. No resolver library or native/web implementation has been selected. A shared synthetic conformance suite must establish identical gap, overlap, offset, midnight-transition, and historical behavior on each runtime. If platform time-zone data differs, implementation must use one verified rule source and version or block release; it must not silently produce platform-dependent appointments.

## Calendar day queries and device-zone changes

The default **viewing zone** is the device's current IANA zone. For a selected Day, Week, Month, or Year, the application computes local start and exclusive end calendar dates, then asks the resolver for the corresponding UTC interval `[rangeStart, rangeEnd)`. It does not add a fixed number of milliseconds to construct the next day or month: civil periods can be shorter, longer, or skipped. The repository returns active appointments satisfying `startUtcMs < rangeEnd AND endUtcMs > rangeStart`. Thus an overnight appointment appears in every intersected view range; one ending exactly at the start boundary is excluded. A skipped whole local date yields an empty interval. The resolver must define boundaries at midnight gaps and overlaps and prove that one UTC interval exactly represents each supported local date range. If a rule transition makes that false, revise the repository query contract before implementation. Week start and presentation grouping are UI decisions, not part of appointment identity.

Changing the device zone recomputes display and day boundaries without updating appointment rows. An appointment may appear under a different viewed date, but its stored instant, original local fields, named zone, profile, and ID remain intact. The details view should identify the appointment's original zone and entered wall time even if the calendar grid uses the device zone. There is no persisted calendar viewing-zone preference in this proposal.

## Rule changes after an appointment is created

Governments can change future zone rules; the IANA database is updated over time. On read, a future implementation can compare the stored instant and offset with current resolution of the saved local fields and zone. A mismatch or an unrecognized saved zone ID is reported as a **time-zone rule conflict**, not repaired by a background write or rejected solely for that reason during restore. Until the person reviews it, the saved instant remains the operational schedule and the original local fields remain visible as entered. An explicit time edit must resolve under the current rules and require a new gap/overlap decision as needed. No reminder or synchronization behavior is defined yet. The product decision to keep the instant or re-resolve to the wall time requires a later review before reminders ship. [IANA's database notes](https://data.iana.org/time-zones/tzdb-2026e/theory.html) describe the changing civil-time rules.

## Synthetic acceptance cases for later implementation

| Case                                  | Required result                                                               |
| ------------------------------------- | ----------------------------------------------------------------------------- |
| Ordinary local time in a named zone   | One resolved instant and matching offset                                      |
| Spring-forward missing wall time      | Validation error; no appointment written                                      |
| Fall-back repeated wall time          | Earlier/later choice required; each choice yields a distinct instant          |
| Appointment spanning midnight         | Accepted when end instant is later; visible on both intersected viewing dates |
| Appointment spanning a DST change     | Duration follows elapsed UTC time, not clock-label subtraction                |
| Device zone changes                   | Record bytes and ID unchanged; day grouping recomputed                        |
| Invalid leap date, time, or zone      | Validation error; no permissive parsing or write                              |
| Time-zone rules change after creation | Original intent and stored instant preserved; conflict surfaced for review    |

Before coding, verify one resolver implementation against the native and web runtimes used by Planora, including ambiguous, skipped, historical, and midnight-transition times. Verify range bounds for all four views and device-zone changes. The domain must receive resolved values and stay independent of React, Expo, SQLite, `Intl`, and platform date APIs. The resolver choice and platform parity remain a critical implementation gate, not an assumed compatibility claim.
