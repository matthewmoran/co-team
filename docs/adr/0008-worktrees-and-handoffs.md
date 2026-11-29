# ADR 0008: Worktrees and handoffs

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by E5 (workspace isolation) and E10 (diamond handoff).

## Context

PRD 18 asks for configurable workspace strategies, isolated worktrees for concurrent implementation, and controlled handoffs of implementation changes between dependent tasks, never merging without developer approval. PRD 16 requires dependent agents to receive the actual code changes, not summaries, with provenance. PRD 18.3 warns that Git worktrees are not security sandboxes.

What exists already (checked 2026-11-28):

- The agent host can create a worktree itself when a session is created with `isolation: 'worktree'`, but it creates it on the first message, and archiving a worktree session commits and removes it (Documented in VS Code source, [AHP client capabilities note, sections 1 and 11](../research-notes/agent-host-protocol-client-capabilities.md)). Worktree path and branch naming are not documented (Documented as undocumented, [worktrees](https://code.visualstudio.com/docs/agents/run/worktrees)).
- The Copilot SDK has no worktree API (Documented, [Copilot SDK and CLI note, section 3](../research-notes/copilot-sdk-and-cli.md)).
- On the development machine, Windows long paths are off.

A dependent task with several predecessors needs their changes merged into its workspace before its session starts. A host-created worktree does not exist until the first message, so co-team could not prepare it.

## Decision

- **co-team owns worktrees** through the Git CLI and creates sessions with `isolation: 'folder'`, pointing at a worktree it has already prepared.
- **Locations and names:** worktrees outside the repository at a short configurable root, `%USERPROFILE%\.ct\w\<repo6>\<exec6>\<task>`; task branches `coteam/<exec6>/<taskKey>-<slug>`; one integration branch per execution, `coteam/<exec6>/integration`.
- **A handoff is a commit plus a manifest** recorded in the journal: from, to, commit, diff summary, report, validation result.
- **One predecessor:** the dependent branches from its commit. **Several:** co-team orders the predecessors deterministically (topological rank, then task key), creates the dependent's worktree at the first predecessor's handoff commit, and merges the other predecessors' handoff commits into it, all before its session starts. The dependent sees exactly its predecessors' work on top of the base, not unrelated work integrated meanwhile, and its preparation does not depend on when the developer approves integrations. A conflict blocks the task (`handoff_conflict`) until the developer resolves it, adds a visible conflict-resolution task, or re-sequences. Conflicts between sibling branches are predicted early with `git merge-tree --write-tree`.
- **Always commits, never patches.** Non-code artifacts are committed, or stored as attempt artifacts served by `get_handoff`.
- **Integration** is a merge into the execution's integration branch that the developer approves. The developer's own branches are never touched. Integration state is read from Git reachability.
- **Cleanup** only when the session is disposed, the worktree is clean including untracked files, and its tip is reachable from the integration branch or archived under `refs/coteam/archive/...`; otherwise an itemized confirmation.
- Mechanics are owned by [09](../09-git-and-workspaces.md).

## Trade-off accepted

- co-team maintains the worktree lifecycle, environment setup per worktree, and the Windows hazards (long paths, file locks, case-insensitive branch names).
- VS Code's native worktree features (Merge Changes, cleanup) are partly duplicated, and a native merge must be detected rather than prevented.
- Disk use and dependency installs per worktree.
- A dependent with several predecessors does not see other work integrated meanwhile; conflicts with it surface only at the dependent's own integration.
- Worktrees isolate edits from each other by convention only; a shell can write anywhere the user can.

## Alternatives considered

- **Host-created worktrees** (`isolation: 'worktree'`). Native review in VS Code. But co-team cannot merge predecessors in before the session starts, the naming is undocumented, and archiving removes worktrees outside co-team's cleanup rules.
- **Start a dependent with several predecessors from the integration tip** and merge their commits onto it, as the design report proposed. Rejected because the dependent would pick up unrelated work integrated meanwhile, and what it starts from would depend on when the developer approves integrations.
- **Patches or text summaries as handoffs.** Lighter, but patches drift on line endings and lose history, and summaries alone fail PRD 16.
- **One shared workspace for everyone.** Conflicting edits between concurrent agents. Still available per member for read-only work.
- **One worktree per group as the default.** Available per team; per-task worktrees are the default for parallel implementers.

## What would change this decision

- E5 shows host-created worktrees give control over base branch and path, and native review works markedly better with them.
- E10 fails: the handoff design is redone.

## Related documents

[09-git-and-workspaces.md](../09-git-and-workspaces.md), [06-execution-and-orchestration.md](../06-execution-and-orchestration.md), [10-security-and-enterprise.md](../10-security-and-enterprise.md), [ADR 0007](0007-task-completion-and-state.md), [ADR 0012](0012-milestone-order.md).
