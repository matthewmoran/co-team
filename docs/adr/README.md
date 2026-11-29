# Architecture decision records

One record per significant decision in the co-team planning set. Each record stands on its own: the problem, what was chosen, what was given up, the realistic alternative, and what evidence would change the choice. The reasoning comes from the design report and the approved plan in [research-notes](../research-notes/README.md), with the refinements and rulings in [docs/README.md](../README.md#refinements-since-the-approved-plan) applied where they differ.

**Status of every record:** accepted under owner delegation on 2026-11-28 and open to owner review. The owner delegated the design decisions after approving the plan, so nothing here is pending; any record can still be reversed. Records whose final form depends on a proof-of-concept experiment name it in their Status section; the experiments are defined in [12-proof-of-concept-plan.md](../12-proof-of-concept-plan.md).

## Index

| Number | Title | Status | Review first | Decision |
|---|---|---|---|---|
| [0001](0001-integration-route.md) | Integration route | Accepted, delegated; confirmed or revised by E1, E2, E3, E4, E6, E8, E11 | Yes | AHP client on a dedicated agent host started with `code agent host`; Copilot SDK as fallback behind the same port |
| [0002](0002-built-in-host-binding.md) | Built-in host binding | Accepted, delegated; confirmed or revised by E1 and E2 on the built-in host, and E7 | Yes, first | VS Code's own agent host only as an opt-in, off-by-default, experimental binding |
| [0003](0003-coordinator-process.md) | Coordinator process | Accepted, delegated; confirmed or revised by E12 | Yes | One local coordinator process per user; VS Code windows are thin clients over a named pipe |
| [0004](0004-provider-port.md) | Provider port | Accepted, delegated; shapes confirmed or revised by E3, E8, E11 | | A small provider port with capability levels and a DeliveryReceipt per session |
| [0005](0005-runtime-persistence.md) | Runtime persistence | Accepted, delegated | Yes | Append-only journal files with snapshots per organization; no database as the source of truth |
| [0006](0006-organization-repository.md) | Organization repository | Accepted, delegated | | Shared configuration and knowledge in one Git repository per organization, one entity per file |
| [0007](0007-task-completion-and-state.md) | Task completion and state | Accepted, delegated; confirmed or revised by E8, E10 | | Completion needs an explicit report plus co-team's checks; six independent state dimensions |
| [0008](0008-worktrees-and-handoffs.md) | Worktrees and handoffs | Accepted, delegated; confirmed or revised by E5, E10 | | co-team owns Git worktrees; handoffs are commits merged before the dependent starts |
| [0009](0009-instruction-delivery.md) | Instruction delivery | Accepted, delegated; confirmed or revised by E8 and the E1 canary | | Role instructions as generated native custom agents, organization rules as an instructions file; enforcement class on every control |
| [0010](0010-mediated-communication.md) | Mediated communication | Accepted, delegated; confirmed or revised by E9 | Yes | Agents message teammates only through co-team's tool; the host's cross-session tools are excluded for teams |
| [0011](0011-designer-scope.md) | Designer scope | Accepted, delegated | Yes | Full node-based team designer and a plan editor on the same canvas; no general-purpose workflow editor in the MVP |
| [0012](0012-milestone-order.md) | Milestone order | Accepted, delegated | Yes | Move handoff, worktree and recovery mechanisms into earlier milestones; keep hardening in M6 |
| [0013](0013-platform-policy.md) | Platform policy | Accepted, delegated | | Windows designed for and fully tested; cross-platform by default; no macOS- or Linux-specific design |
| [0014](0014-account-binding.md) | Account binding | Accepted, delegated; confirmed or revised by E2, and by the enterprise readiness check for a second account and a pooled plan | Yes | Each organization binds one GitHub account and gets its own agent host; dispatch refused on mismatch |

## Suggested review order

1. [ADR 0002](0002-built-in-host-binding.md) first. It relies on connection details documented only in a design note in the VS Code repository, and PRD 22.2 requires explicit owner approval for that kind of reliance.
2. The other records marked "Review first", in number order: 0001, 0003, 0005, 0010, 0011, 0012, 0014.
3. The rest.

## Format

Each record uses the same headings: Status; Context; Decision; Trade-off accepted; Alternatives considered; What would change this decision; Related documents. Claims about VS Code, AHP, the Copilot SDK or GitHub carry a label from [docs/README.md](../README.md#labels-on-claims-about-external-technology) and the date they were checked.
