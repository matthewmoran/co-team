# ADR 0007: Task completion and state

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by E8 (the report tool and the fallback report file) and E10 (a report-driven diamond with code handoff).

## Context

PRD 4.2 requires the product to distinguish execution completion, validation, developer acceptance and code integration: an agent finishing does not mean its work is accepted. PRD 17.1 forbids fabricated progress and forbids inferring completion from an agent's conversational response, and asks which states can be derived from harness events and which co-team must manage.

What the harness provides (checked 2026-11-28):

- Session status bits `Idle`, `InProgress`, `InputNeeded` and `Error`, and each turn's end state `complete`, `cancelled` or `error` (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/)). An idle session with a complete turn only means the agent stopped; it says nothing about whether the task is done.
- VS Code's own interface can merge an agent's worktree branch ("Merge Changes", Documented, [worktrees](https://code.visualstudio.com/docs/agents/run/worktrees)), so integration can happen outside co-team.
- The SDK has a task-complete event (Documented, [Copilot SDK](https://github.com/microsoft/copilot-sdk)); AHP has no equivalent, and neither carries a structured report.

## Decision

- **Six independent state dimensions per task**, never one enum:

  | Dimension | Source of truth |
  |---|---|
  | schedule | Coordinator |
  | work | Coordinator |
  | session (per Attempt) | Provider |
  | validation | Coordinator |
  | acceptance | Human |
  | integration | Git |

  Their values are the canonical ones in [docs/README.md](../README.md#canonical-names). An execution's state is derived from its tasks, except planning, plan approval, pause and cancel, which are recorded.
- **A task becomes reported only on a schema-valid report from its bound Attempt:** a `report_task_result` tool call, or the fallback file `.coteam/report.json` (excluded from Git) when the tool is unavailable. The report contains an outcome, the commits or "no changes", a checklist of the acceptance criteria with evidence, and open issues.
- **co-team then checks:** the turn has ended; HEAD descends from the task's start commit; the tree is clean or checkpoint-committed; the changed paths are within the modification scope. A failed check means the task is not reported.
- **Idle without a report** becomes `idle_unreported`, gets one bounded reminder, then goes to Needs attention. A human may mark it reported; that is recorded as an override.
- **Validation** is the exit codes of commands co-team runs. An optional reviewer-agent verdict is labelled as judgement, not as a check.
- **Acceptance** is a human decision. **Integration** is read from Git reachability, so a merge made outside co-team is still seen.
- Transitions are owned by [06](../06-execution-and-orchestration.md).

## Trade-off accepted

- Six dimensions are more to explain and to show than one status.
- The agent must be told to call the report tool, which is advisory; agents that forget leave work `idle_unreported` until reminded or a human steps in.
- Projects need validation commands configured to get real validation.

## Alternatives considered

- **A single status enum.** Simple to show, but it merges the four stages the PRD separates, and combinations such as "validated but not accepted" have no name.
- **Infer completion from an idle session and its last message.** Forbidden by PRD 17.1, and unreliable.
- **Harness completion signals.** The SDK's event exists only on the fallback route and carries no structured report; AHP has none.
- **A reviewer agent as the only validator.** A judgement, not a check; kept as an optional, labelled extra.

## What would change this decision

- The harness gains a structured completion signal with a payload: it could replace the report tool.
- E8 shows client-contributed tools are unreliable: the report file becomes the primary signal.
- E10 shows report-driven handoff does not work: redesign together with [ADR 0008](0008-worktrees-and-handoffs.md).

## Related documents

[06-execution-and-orchestration.md](../06-execution-and-orchestration.md), [08-user-experience.md](../08-user-experience.md), [09-git-and-workspaces.md](../09-git-and-workspaces.md), [ADR 0004](0004-provider-port.md), [ADR 0008](0008-worktrees-and-handoffs.md).
