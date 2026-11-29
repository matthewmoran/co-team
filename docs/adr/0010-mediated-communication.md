# ADR 0010: Mediated communication

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by E9 (mediated messaging, and whether the host's session tools can be denied).

## Context

PRD 15.1 asks for four communication modes: independent agents, communication through a designated lead, direct communication, and communication restricted to defined relationships. PRD 15.2 asks for a visible history of inter-agent messages. PRD 15.3 asks that unenforceable restrictions be labelled advisory and that unrestricted cross-session capabilities not be exposed. PRD 12.3 says to leverage native delegation and cross-session communication where possible, and that a lead must not override limits, gates or workspace restrictions.

What VS Code's agent host offers (checked 2026-11-28):

- Session tools for agents: `list_sessions`, `get_current_session`, `create_session`, `send_message`, `get_session_context` and others. They are specific to VS Code's host, not part of AHP (Documented in VS Code source, [AHP client capabilities note, section 7](../research-notes/agent-host-protocol-client-capabilities.md)).
- Sending a message to another session always asks the user to confirm, and an hourly limiter caps sessions created and messages sent (Documented, [VS Code extension APIs note, section 5](../research-notes/vscode-extension-apis.md)).
- `list_sessions` and `get_session_context` are not among the tools that need confirmation, and `get_session_context` can return a session's transcript (Documented in VS Code source, client capabilities note, section 7).
- The protocol has no parent/child relationship between sessions (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/)).

These tools bypass co-team's scheduler, concurrency limits and organization scope.

## Decision

- **Agents message teammates only through co-team's `message_teammate` tool.** The coordinator checks the team's messaging mode: Independent (tool not granted), Through a designated lead (members to the lead, the lead to any member), Direct between members (any pair in the execution), Restricted to defined relationships (only along the team's communication edges). The modes are defined in [06](../06-execution-and-orchestration.md).
- **Delivery** is a queued message co-team sends into the recipient's session with a provenance header. Messages are rate-limited per pair, broken out of loops, and every one is recorded and shown in the dashboard's activity (PRD 15.2).
- **The host's session tools are denied for team sessions:** by permission rules in the session configuration where the host accepts them, otherwise by tool name when the confirmation arrives (best-effort; each such call asks anyway), with the host's hourly limits as a backstop.
- **Native subagents inside one task** (Copilot's own `task` tool) remain available.
- **The lead never creates sessions.** Extra agents arrive only through plan proposals that co-team validates and the developer approves.
- **Enforcement classes:** who may message whom through co-team's tool is enforced by our code; denying the host's session tools is enforced by the harness if E9 confirms it, otherwise best-effort; shared files as a side channel are advisory.

## Trade-off accepted

- This declines PRD 12.3's suggestion to use native cross-session tools for team coordination. It is recorded as a challenged requirement.
- A relayed message costs a turn, and credits, in the recipient's session.
- Queued delivery waits for the recipient's current turn to end.
- co-team maintains relay logic, rate limits and loop breaking.

## Alternatives considered

- **Allow the host's session tools.** Native and free to build. But no co-team control over who talks to whom, no relationship record, limits bypassed, and on a shared host an agent could read other organizations' sessions without any confirmation.
- **Shared mailbox files in worktrees.** Simple, but unlogged, advisory, and racy.
- **An MCP server for messaging.** The same semantics as the client tool with an extra process. Kept as the fallback if client tools fail E8.

## What would change this decision

- The host offers scoped cross-session tools with relationship metadata and per-client policy: reconsider using them.
- E9 shows the host's session tools cannot be denied: label the denial advisory, rely on one host per binding for organization isolation ([ADR 0014](0014-account-binding.md)), and log every such call.

## Related documents

[06-execution-and-orchestration.md](../06-execution-and-orchestration.md), [10-security-and-enterprise.md](../10-security-and-enterprise.md), [08-user-experience.md](../08-user-experience.md), [ADR 0004](0004-provider-port.md), [ADR 0014](0014-account-binding.md).
