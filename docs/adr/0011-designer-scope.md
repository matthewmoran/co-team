# ADR 0011: Designer scope

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Does not depend on a proof-of-concept experiment. This record follows the designer-scope ruling in [docs/README.md](../README.md#refinements-since-the-approved-plan), which replaces the approved plan's earlier wording.

## Context

PRD 11 asks for a graphical, node-based team designer in which developers can add existing agent profiles, create new agents, configure members, move and arrange nodes, designate a lead, define communication relationships, execution dependencies and context-sharing relationships, identify parallel opportunities, add human approval gates, represent human-performed tasks, configure workspace strategies, and save and reuse teams. The three relationship kinds must be separate in the model and clearly distinguished in the interface. Execution graphs must not contain cycles; communication may be bidirectional and cyclic. A reusable team must not require a fully specified workflow graph. PRD 4.3 says developers should not have to build complicated graphs to get work done. PRD 22.1 suggests React Flow.

Earlier proposals were narrower. The design report proposed a form-based team editor with a read-only relationship graph and a read-only plan graph, leaving graph editing until after the MVP. The approved plan proposed a team canvas, a plan editor and "save this plan as a workflow", deferring a free-form workflow designer. On 2026-11-28 the owner's delegation produced the ruling recorded in docs/README.md.

## Decision

- **The node-based team designer is in the MVP in full:**
  - nodes for agent members, human participants and approval gates;
  - three separately styled edge kinds, for execution dependencies, communication and context sharing, kept as separate arrays in the model;
  - cycles refused on execution edges only; communication may be bidirectional and cyclic;
  - lead designation;
  - workspace strategy per member;
  - save and reuse.
- **A simple team needs no workflow graph.** Members and a lead are enough for lead-agent and assisted coordination.
- **The plan editor reuses the same canvas component.** For a specific execution, dependencies are edited on the graph and task details in a side form.
- **Left out of the MVP:** a third, general-purpose workflow editor (conditions, loops, branching). A reusable workflow is a team's saved dependency layer or a saved plan.
- Built with `@xyflow/react` (React Flow). A keyboard-accessible list view edits the same model.
- Screens and wireframes are in [08](../08-user-experience.md).

## Trade-off accepted

- The canvas is the most expensive UI in M3 for a solo developer, and accessible graph editing is hard; the list view twin is extra work.
- No conditional or looping workflows; workflows are dependency graphs of tasks for member slots and the developer.

## Alternatives considered

- **Form-based editor with read-only graphs** (the design report). Cheaper and accessible by default, but PRD 11 asks for node-based editing explicitly.
- **Team canvas with a separate, non-graphical plan editor.** Plan review would need a second editor, and dependencies are easier to edit where they are seen.
- **A full workflow designer with conditions and loops.** Large, overlaps first-party tools, and nothing in PRD 12.2's list (sequential, parallel, hybrid, dependency-based, gates, human tasks, validation steps) requires it.

## What would change this decision

- M3 shows the canvas cannot be finished within its budget: falling back to the form-based editor is an owner decision, because it changes the PRD 11 experience.
- Users need conditional workflows after the MVP: a workflow editor would build on the same canvas.

## Related documents

[08-user-experience.md](../08-user-experience.md), [05-domain-and-persistence.md](../05-domain-and-persistence.md), [06-execution-and-orchestration.md](../06-execution-and-orchestration.md), [13-implementation-plan.md](../13-implementation-plan.md), [ADR 0012](0012-milestone-order.md).
