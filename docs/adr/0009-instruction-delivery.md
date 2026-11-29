# ADR 0009: Instruction delivery

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by E8 (tools and instructions delivery) and the instruction canary in E1.

## Context

PRD 7.2 defines six instruction layers (organization, team, agent, project, assignment, runtime follow-up) with explicit precedence; mandatory organizational security and governance requirements must not be overridable; a prompt telling an agent not to do something must not be presented as an enforced restriction. PRD 7.3 prefers native instruction mechanisms and warns against competing ones. PRD 9.2 prefers native custom agents.

What the harness offers (checked 2026-11-28):

- AHP has no system-prompt or instructions field. A custom agent's Markdown body is its system prompt, and the agent and model are chosen per message (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/)). A follow-up typed in native chat may therefore run without co-team's role agent.
- Copilot reads `.github/copilot-instructions.md`, `AGENTS.md` and `.github/instructions/**/*.instructions.md`, and custom agents from `.github/agents` (Documented, [custom agent file reference](https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference)).
- A VS Code setting, `github.copilot.chat.cli.customAgents.enabled`, off by default, is described as enabling custom agents in Copilot-harness sessions (Documented setting; its effect on a host co-team starts is Unverified).
- A client can publish plugins in its active-client record, but how the host fetches their content is not specified (Unverified, [AHP client capabilities note, section 1](../research-notes/agent-host-protocol-client-capabilities.md)).

## Decision

- **A deterministic resolver** merges the six layers into ordered sections with provenance and a conflict report. Conflicts are detected only on declared topic keys; a lower layer overriding a mandatory key is dropped and shown. The resolver is owned by [07](../07-organizational-knowledge.md).
- **Baseline delivery on AHP: generated files in the worktree,** excluded from Git through its `info/exclude`:
  - `.github/agents/coteam-<member>.agent.md`: the team and agent layers as a role agent, selected on every turn co-team sends;
  - `.github/instructions/coteam-org.instructions.md`: the mandatory organization rules, which load on every turn, including turns typed in native chat.

  Files survive a change of active client and a coordinator restart, and the role agent appears in the native agent picker.
- **A client-published plugin replaces the files** once E8 proves the host loads it. The approved plan listed these the other way round; the revised design report reversed them (refinement 1 in [docs/README.md](../README.md#refinements-since-the-approved-plan)).
- **Organization rules are separate from the role agent** (refinement 2), because the agent is per message and the rules must not depend on it.
- Project layer: the repository's own native files, untouched. Assignment layer: the first-turn brief. Follow-ups: queued or steering messages.
- Model and role agent are set on every turn co-team sends.
- Nothing organization-specific is written under `~/.copilot` or into tracked files.
- On the SDK route: organization text and system message, plus agent definitions.
- **Every control in the product shows its enforcement class.** Following instructions, at every layer, is Advisory. The DeliveryReceipt records whether each layer was delivered ([ADR 0004](0004-provider-port.md)).

## Trade-off accepted

- The generated files are visible in the worktree and an agent with edit tools can change them; adherence is advisory either way.
- Delivery of role agents may depend on a setting that is off by default.
- On a shared-workspace strategy the files are written into the developer's own working copy, excluded from Git but visible.
- Instructions remain advisory; the product says so on every screen that shows them.

## Alternatives considered

- **Plugin first** (the approved plan's order). No files in the worktree. But the fetch path is unproven, and the plugin belongs to the active client, so it may disappear on a change of client.
- **First-turn brief only.** No files and no setting. But it can be lost after context compaction and is absent from native follow-ups. Kept as the last resort, labelled advisory.
- **Writing under `~/.copilot`.** Loads everywhere, which is the problem: it leaks one organization's rules into every other.
- **Editing tracked repository files.** Pollutes the project and its history.
- **One combined agent file holding the organization rules too.** A native follow-up without the agent would lose the rules.

## What would change this decision

- E8 proves the host loads client-published plugins: the plugin replaces the files.
- Neither files nor plugins load on a host co-team starts: fall back to the first-turn brief (advisory, labelled) or move to the SDK route ([ADR 0001](0001-integration-route.md)).
- The custom-agent setting gates role agents on a host co-team starts: carry the role in the rules file, or move to the SDK route.

## Related documents

[07-organizational-knowledge.md](../07-organizational-knowledge.md), [04-system-architecture.md](../04-system-architecture.md), [08-user-experience.md](../08-user-experience.md), [10-security-and-enterprise.md](../10-security-and-enterprise.md), [ADR 0001](0001-integration-route.md), [ADR 0004](0004-provider-port.md).
