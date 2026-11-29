# ADR 0012: Milestone order

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Does not depend on a single experiment, but the proof-of-concept outcome ([12](../12-proof-of-concept-plan.md)) can move work between M1, M3 and M4.

## Context

PRD 28 defines seven milestones. It places worktree lifecycle management, dependency-aware artifact handoffs, execution recovery, native interoperability and implementation acceptance in Milestone 6. But:

- Milestone 3 must demonstrate parallel agent sessions with shared and isolated workspaces, which needs worktree creation.
- Milestone 4 must demonstrate a multi-agent assignment with dependent tasks, which needs code handoffs (PRD 16 requires code, not summaries).
- Idempotent dispatch and reconciliation determine the journal format, which Milestone 1 creates ([ADR 0005](0005-runtime-persistence.md)); adding them in Milestone 6 would mean reworking the journal.
- Organizational awareness is a foundational MVP capability (PRD 7), and the organization repository and knowledge store are the product's identity.

PRD 32 also asks for real session interaction and concurrency to be validated before substantial UI work.

## Decision

- Keep the PRD's seven milestones and their names, and **move mechanisms earlier**:

  | Mechanism | Milestone |
  |---|---|
  | Two-phase idempotent dispatch, journal with reconciliation, DeliveryReceipts | M1 |
  | Organization repository format and the knowledge store begin | M2 |
  | Worktree creation and basic lifecycle | M3 |
  | Commit handoffs, including merging several predecessors | M4 |
  | Hardening: cleanup edge cases, the recovery matrix, takeover, native interoperability, acceptance and integration UI, packaging | M6 |

- M2 and M3 run in parallel once M1's contracts are frozen.
- An internal first usable slice (one agent, one project, organization knowledge) exists at the end of M2 for the owner's own use. The external MVP remains all 35 capabilities of PRD 26.
- Tasks and acceptance criteria are owned by [13](../13-implementation-plan.md).

## Trade-off accepted

- M1, M3 and M4 carry more work, so visible UI arrives later.
- The order departs from the PRD as written.

## Alternatives considered

- **The PRD's order as written.** Keeps the document's sequence, but the M3 and M4 demonstrations would run on stubs, and the journal from M1 would be reworked in M6.
- **UI first.** Faster visible progress, but against PRD 32's instruction to validate real session interaction first.

## What would change this decision

- E10 fails: handoff redesign moves onto M4's critical path.
- E12 fails: M1's process work changes to a leader-hosted coordinator ([ADR 0003](0003-coordinator-process.md)).
- The owner decides to cut the MVP's scope.

## Related documents

[13-implementation-plan.md](../13-implementation-plan.md), [12-proof-of-concept-plan.md](../12-proof-of-concept-plan.md), [01-product-requirements.md](../01-product-requirements.md), [ADR 0005](0005-runtime-persistence.md), [ADR 0008](0008-worktrees-and-handoffs.md), [ADR 0011](0011-designer-scope.md).
