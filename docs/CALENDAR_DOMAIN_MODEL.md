# Calendar domain model — Phase 2A final architecture

**Phase:** 2A model review. Its saved-record validator and initial SQLite schema are implemented under the limited Phase 2B-2A approval; Calendar repository CRUD and UI wiring remain deferred. See [Phase 2B-2A acceptance](PHASE2B2A_SQLITE_FOUNDATION_ACCEPTANCE.md).

## Scope and vocabulary

An **Appointment** is one timed commitment with a start and end. It belongs to exactly one profile: `work` or `personal`. `all` is a query filter and is never an appointment value. Reminders, recurrence, all-day events, task links, invitations, and attendees are outside the first model.

The stable ID is a lowercase canonical UUID version 4 generated offline from a platform CSPRNG through an application ID-generator contract. It is assigned once and retained through edits, export, and restore. Neither `Math.random()` nor a timestamp is sufficient. A plain insert rejects a collision; an import must report an existing-ID conflict rather than overwrite the record. The CSPRNG implementation on web and native remains to be verified. [RFC 9562](https://www.rfc-editor.org/rfc/rfc9562.html) defines UUIDv4 and recommends a secure random source.

| Field             | Domain meaning                            | Rule                                                                                                                                         |
| ----------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`              | Stable appointment identity               | Unique UUIDv4; immutable                                                                                                                     |
| `title`           | User-visible name                         | NFC normalized, ECMAScript `trim()` at the edges; 1–200 Unicode code points; no control characters or unpaired surrogates                    |
| `start`, `end`    | Resolved zoned endpoints                  | Each has a local date, local time, selected UTC offset, and UTC instant; `end.instant > start.instant`                                       |
| `timeZoneId`      | Named zone used to resolve both endpoints | Recognized IANA zone when newly selected; preserve a saved ID if a later runtime cannot recognize it; change only with an explicit time edit |
| `description`     | Optional plain text                       | `null` or at most 10,000 Unicode code points; NFC and LF normalized; preserve meaningful whitespace; reject NUL and unpaired surrogates      |
| `profileKey`      | Ownership/classification                  | Exactly `work` or `personal`; changing a filter never changes this field                                                                     |
| `createdAtUtcMs`  | Creation instant                          | Integer Unix milliseconds; immutable                                                                                                         |
| `modifiedAtUtcMs` | Last successful change instant            | Integer Unix milliseconds; at least `createdAtUtcMs`                                                                                         |
| `revision`        | Optimistic update token                   | Positive integer; incremented on each successful edit or delete                                                                              |
| `deletedAtUtcMs`  | Optional deletion marker                  | `null` while active; set only by an explicit delete command; no automatic purge in the initial design                                        |

Illustrative types, **not implementation code**:

```ts
type ProfileKey = 'work' | 'personal';
type ProfileFilter = ProfileKey | 'all'; // application query only

type ZonedEndpoint = {
  localDate: string; // exact YYYY-MM-DD
  localTime: string; // exact HH:mm, minute precision
  offsetSeconds: number; // selected offset for a repeated clock time
  instantUtcMs: number; // exact resolved instant
};

type Appointment = {
  id: string;
  title: string;
  start: ZonedEndpoint;
  end: ZonedEndpoint;
  timeZoneId: string;
  description: string | null;
  profileKey: ProfileKey;
  createdAtUtcMs: number;
  modifiedAtUtcMs: number;
  revision: number;
  deletedAtUtcMs: number | null;
};
```

## Validation and lifecycle

The domain validates the canonical ID shape, normalized text, profile key, safe integer timestamps and offsets, positive safe-integer revision, and `end.instantUtcMs > start.instantUtcMs`. Every endpoint must satisfy the rule-independent arithmetic `instantUtcMs = Gregorian local date/time at second 00, millisecond 000 − offsetSeconds × 1000`; otherwise it is corrupt. The domain can check this arithmetic without consulting today's time-zone rules. On reads, imports, and edits that leave the time unchanged, retain the saved endpoint if this arithmetic holds even when current IANA rules differ; report the rule conflict separately. Newly entered or explicitly changed times must additionally pass current resolver validation. Reject an unsafe integer or revision increment overflow before binding or returning a row to JavaScript. It accepts an end local date on the following day or later; crossing midnight is valid. It rejects zero or negative elapsed duration. It does **not** enforce a 60-minute duration or any other default. The presentation may suggest an end 60 elapsed minutes after a resolved start; the person can change it. No arbitrary maximum duration is proposed; unusually long spans need query-cost tests before implementation.

Text normalization is part of the write and import boundary, before length checks and before SQLite binding. For titles: normalize to NFC, apply ECMAScript `trim()` to the edges, reject empty results and C0/C1 controls, and count Unicode code points rather than UTF-16 code units or bytes. Keep internal whitespace unchanged. For descriptions: normalize CRLF/CR to LF and NFC, keep other whitespace, map only the empty string to `null`, and reject NUL and unpaired surrogates. No UI, SQL adapter, or import path may bypass this same domain validation. SQLite length and trim checks are coarse safeguards, not the definition of valid user text. [SQLite built-in functions](https://sqlite.org/lang_corefunc.html) document code-point `length()` and space-only default `trim()`.

The application validates local date and time syntax and real Gregorian dates without permissive `Date.parse` behavior. Initial support of 1970-01-01 through 2100-12-31 remains a proposed release limit, not a permanent identity rule or SQLite constraint; it needs product approval. Local time is `00:00`–`23:59`, with no `24:00`, leap second, or implicit seconds. A zone resolver confirms the IANA ID and resolves newly entered or changed wall times; skipped times are rejected and repeated times require an explicit candidate choice. A saved zone ID that a newer runtime cannot recognize must be preserved as stored and surfaced as a conflict, rather than replaced or silently discarded. The domain then validates the fully resolved entity or preserved saved record as appropriate. See [Calendar time strategy](CALENDAR_TIME_STRATEGY.md).

Creation receives a new ID and UTC creation time. Updates keep `id` and `createdAtUtcMs`, increment `revision`, and set `modifiedAtUtcMs` to at least its previous value even if the device clock moves backward. Set the deletion marker to the same logical modification time on a successful delete. A soft-deleted record retains its ID and revision and cannot be edited by the ordinary update command. The revision, rather than the device clock, determines edit order. Ordinary reads exclude deleted records. Undelete and permanent purge are separate future decisions, and no automatic purge is authorized. A conflict never causes an automatic overwrite or merge.

## Profile behavior

The profile association is stored on each appointment. `work` and `personal` are stable lowercase keys, independent of the three visual designs. `all` means omit the profile predicate in a read query. Switching between Work, Personal, and All never duplicates, reassigns, or writes appointment rows. The first Calendar model owns these two values locally; it does not import a Profiles feature. A later shared Profile model or custom profiles would require an architectural and migration review.

## Application contracts and boundaries

The Calendar application layer owns the use cases and these narrow contracts. They are examples to review before code is added:

```ts
interface AppointmentRepository {
  getActive(id: string): Promise<Appointment | null>;
  listOverlapping(query: {
    startUtcMs: number; // inclusive
    endUtcMs: number; // exclusive
    profileKey?: ProfileKey; // omitted for All
  }): Promise<readonly Appointment[]>;
  create(appointment: Appointment): Promise<void>; // duplicate ID is an error
  update(
    appointment: Appointment,
    expectedRevision: number,
  ): Promise<'updated' | 'missing' | 'deleted' | 'conflict'>;
  markDeleted(
    id: string,
    expectedRevision: number,
    deletedAtUtcMs: number,
  ): Promise<'deleted' | 'missing' | 'alreadyDeleted' | 'conflict'>;
}

interface AppointmentIdGenerator {
  newId(): Promise<string>; // UUIDv4 from a platform CSPRNG
}

interface TimeZoneResolver {
  resolve(
    localDate: string,
    localTime: string,
    timeZoneId: string,
  ):
    | { kind: 'unique'; instantUtcMs: number; offsetSeconds: number }
    | { kind: 'gap' }
    | { kind: 'overlap'; earlier: ZonedEndpoint; later: ZonedEndpoint };
  rangeBounds(
    startLocalDateInclusive: string,
    endLocalDateExclusive: string,
    viewingTimeZoneId: string,
  ): { startUtcMs: number; endUtcMs: number }; // provisional; prove contiguous on supported dates
}
```

The same half-open range contract serves Day, Week, Month, and Year views without changing appointment identity. The application calculates local calendar boundaries and passes a zone-resolved UTC interval to the repository; presentation groups returned appointments for the chosen view. The single-interval `rangeBounds` shape is provisional until synthetic tests prove it covers every supported midnight transition, skipped date, and repeated date; otherwise revise the query contract before production code. A repository conflict result tells presentation to offer reload and an intentional retry. The exact result type may be adjusted before implementation, but missing, already deleted, and stale revision must remain distinguishable.

The domain is platform free. The application orchestrates validation, time resolution, repository calls, and profile filtering. Infrastructure implements IANA zone resolution and SQLite mapping. Presentation calls application use cases and never imports infrastructure. `src/app` remains route registration and dependency composition. No Calendar-to-Settings, Calendar-to-Profiles, or Calendar-to-Tasks import is proposed. [ADR 0001](ADR/0001-architecture.md) remains the boundary rule.

## Future extension seams, not current fields or behavior

- **Reminders:** an appointment-ID keyed schedule record and a platform notification adapter, after permission and delivery semantics are reviewed.
- **Recurrence:** a separate rule and exception model based on local wall time and zone; never copy a single appointment into repeated rows by default.
- **All-day events:** a distinct event kind with a half-open range of local dates, not a timed appointment at midnight.
- **Calendar/task integration:** stable-ID links or an application read composition after the Tasks model is approved; no direct feature import now.

The proposed date limit and a user-facing time-zone rule conflict flow still need review. Platform resolver, CSPRNG, SQLite, transaction, and backup behavior require synthetic verification before a production schema or CRUD is ready. See [final Phase 2A decisions](PHASE2A_FINAL_DECISIONS.md).
