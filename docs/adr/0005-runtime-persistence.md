# ADR 0005: Runtime persistence

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Does not depend on a proof-of-concept experiment. It assumes one coordinator writes the journal, which [ADR 0003](0003-coordinator-process.md) and E12 establish.

## Context

PRD 24.3 lists the runtime metadata to persist (assignments, execution identifiers, task state, session identifiers, dependencies, approval decisions, handoffs, workspace references, history, knowledge proposals) and asks for a mechanism chosen on reliability, portability, query needs, concurrent access and recovery, with schema versioning and migrations, and without duplicating native session histories. PRD 17.4 requires recovery without repeating assignments or tool executions.

Three properties of co-team's runtime state shape the choice:

- **It is a set of state machines with an audit trail.** Approvals, provenance and handoffs must be recorded as they happen, not only as current values.
- **Recovery needs idempotent dispatch.** A dispatch is recorded as an intent, then the session is created and bound, then the turn is sent and recorded. Recovery reads these records to decide whether to adopt, create, record or send.
- **There is one writer.** Only the coordinator writes.

Two constraints rule out the obvious database: a native SQLite module would need per-platform builds in the VSIX, and the design report records Node's built-in SQLite module as still a release candidate.

## Decision

- **An append-only JSONL journal per organization** under `%LOCALAPPDATA%\co-team\state\orgs\<orgId>\`, with periodic snapshots and in-memory projections. No database is the source of truth.
- **Durability:** fsync on consequential events (dispatch intents, bindings, sends, reports, approvals); a torn tail is truncated on load; snapshots are written to a temporary file, fsynced and renamed, with retries when Windows returns `EPERM`.
- **Versioning:** every event type carries its own version and is upcast on read, never rewritten.
- **No transcripts.** The journal holds references, transitions, tool-call summaries, structured payloads, relayed messages and per-turn token counts as reported. The conversation stays in the harness (PRD 6.8). Secrets are redacted before an event is written.
- **If history queries outgrow the projections,** add a SQLite index that can be rebuilt from the journal, as a cache only.
- The event catalogue and file layout are owned by [05](../05-domain-and-persistence.md).

## Trade-off accepted

- Queries are code over projections; there is no ad hoc SQL for investigating history.
- Every change to an event needs an upcaster.
- The journal grows; snapshots and compaction are needed.
- Recovery code must handle torn tails and partial snapshots.

## Alternatives considered

- **SQLite in WAL mode** (a native module or Node's built-in one). Good queries and concurrent readers. But it adds a native dependency or relies on a release-candidate module, and with a single writer its concurrency buys nothing. The audit trail would have to be designed in separately.
- **One JSON file per entity, rewritten in place.** Simple, but no audit trail, and a crash mid-write corrupts the entity.
- **An embedded key-value store.** A native dependency with no gain over a journal for this volume.

## What would change this decision

- The single-writer assumption fails, for example a leader-hosted coordinator that hands over between windows with overlap: move to SQLite in WAL mode.
- History queries or journal replay become too slow (the replay threshold is in [13](../13-implementation-plan.md)): add the rebuildable index.
- Node's built-in SQLite becomes stable: reconsider it for the index.

## Related documents

[05-domain-and-persistence.md](../05-domain-and-persistence.md), [06-execution-and-orchestration.md](../06-execution-and-orchestration.md), [11-testing-strategy.md](../11-testing-strategy.md), [ADR 0003](0003-coordinator-process.md), [ADR 0006](0006-organization-repository.md), [ADR 0007](0007-task-completion-and-state.md).
