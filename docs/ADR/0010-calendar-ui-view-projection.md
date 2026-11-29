# ADR 0010: Calendar UI composition and viewing-zone projection

**Status:** Accepted for Phase 2B-2C Expo Web verification, 2026-11-17.

The app route composes one Calendar repository, resolver, view projection, clock, and secure ID generator. A shared Calendar presentation controller calls the application use cases. The three designs render that controller in their existing layouts, including Today schedule previews. SQL remains confined to infrastructure, and root storage ownership precedes any Calendar operation.

The visible month is queried as a broad UTC overlap range. The infrastructure view adapter projects local dates in the device IANA zone into UTC intervals, so an overnight appointment can appear on each intersected date. It scans date labels at 15-minute steps and refines observed transitions to the millisecond. This handles tested 23-hour and 25-hour Berlin days and the skipped 2011-12-30 Apia date. Other historical or shorter transitions remain unverified; native parity remains a separate gate. A live device-zone change needs navigation or reload to refresh the view.

The form preserves user input on failed writes and conflicts. A repeated local time requires an explicit earlier/later selection; a gap is rejected. Edits preserve saved endpoints unless their time or zone is explicitly changed. Work/Personal/All are read filters and never rewrite records. Delete is a soft-delete use case behind inline confirmation.
