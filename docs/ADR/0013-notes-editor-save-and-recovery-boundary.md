# ADR 0013 — Notes editor save and recovery boundary

Status: Accepted for Phase 3D, 2026-11-19.

## Context

Phase 3B stores committed Page text only. Phase 3C supplies revision-guarded writes and retained soft deletes. Phase 3A recommends a plain-text editor with visible autosave state, bounded session undo, and retained drafts on failures. A recovery path for deleted Notebook or Section subtrees remains unresolved.

## Decision

- Connect the three existing Notes compositions to one Page-ID-based controller. Production Notes data comes from the shared Notes application, not title/path-keyed prototype records. The prototype samples are not migrated.
- Keep the draft in memory, separate from the last committed Page revision. Save after about 600 ms of idle editing, with a 3-second continuous-edit cap. Serialize writes, compare revisions, and coalesce edits made while a write is in flight. Undo/Redo keeps at most 50 text states per editor session.
- Say **Saved** only after a successful SQLite write or a readback that confirms an uncertain write committed. Show **Unsaved**, **Saving**, **Save failed**, or **Conflict** otherwise. A failed/conflicting draft stays in the editor. Navigation requests a flush and stays put if it fails. App background and browser visibility changes request a best-effort flush; process termination cannot guarantee it.
- On conflict, show the latest committed text and require a two-step user choice before replacing the local draft. A failed save offers Retry and a way to select the draft for the platform copy action. If recovery remains impossible, an explicit two-step close action lets the user discard the draft and return to notebooks. No automatic merge or silent overwrite occurs.
- Notebook, Section, and Page deletion requires an explicit confirmation and uses the repository's retained soft-delete operations. Deleted records and descendants disappear from normal Notes navigation. A restore UI and automatic purge remain deferred.
- Compose `expo-crypto`'s secure UUIDv4 provider for Notes on Android, iOS, and Web. Keep the existing shared feature database and root Web Lock.

## Consequences

Only confirmed commits are durable. Uncommitted keystrokes can be lost after an abrupt browser/process termination; the UI states this while a save is pending. Large-text performance, actual screen reader behavior, native SQLite/editor behavior, quota and eviction, backup/restore, and subtree recovery still need separate verification. Handwriting remains independent and deferred.
