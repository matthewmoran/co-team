# ADR 0003: Coordinator process

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by E12 (detached coordinator on Windows). E6 supplies the reconnect timings it depends on.

## Context

PRD 23 prefers a local modular application and asks that any additional local process be justified with its benefits, complexity, security implications and alternatives. Five facts make a separate process worth its cost:

1. **Sessions outlive windows.** An active turn continues after its window closes while the agent host runs (Documented, [agent host](https://code.visualstudio.com/docs/agents/concepts/agent-host), checked 2026-11-28). Whatever receives task reports, answers confirmations and starts dependent tasks has to outlive windows too.
2. **Tools belong to one client.** Tools a client contributes are routed to that client; when it disconnects, the host should remove it after a grace period and fail its in-flight tool calls (Documented, [AHP client capabilities note, section 2](../research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28). A client living in a window would lose its tools on every reload.
3. **Authentication is per connection** in AHP (Documented, AHP authentication specification, which also contains a conflicting note; checked 2026-11-28), so one process should hold the connection and the token.
4. **Several windows run the extension.** Opening an agent's worktree opens another VS Code window with the same extension. They need one scheduler and one journal writer.
5. **Future clients.** A Visual Studio extension or a standalone app would need the same core.

## Decision

- **One coordinator process per OS user**, started on demand by the first VS Code window. All windows are thin clients.
- **Single instance** through an exclusive bind of a randomly suffixed named pipe, whose name is recorded under `%LOCALAPPDATA%\co-team\run\`.
- **Protocol:** JSON-RPC over the named pipe, in AHP's style: subscribe, then a snapshot followed by sequenced actions applied by shared reducers. No TCP listener.
- **Channel security:** challenge-response at the application layer on a secret the spawning window keeps in VS Code's secret storage. Two roles: UI client, and session tool identity (bound to one session and one organization, ending with the attempt). Human-only actions (approve a plan, accept, integrate, approve knowledge) require the UI role. This is a guarantee against other OS users; against a process of the same user, including an agent's shell, it only raises the bar ([10](../10-security-and-enterprise.md)).
- **Versions:** the handshake carries protocol and core versions; a newer client asks an older coordinator to drain and restarts it.
- **Lifetime:** exits after 10 minutes with no clients and no execution in a non-terminal state.
- **Runtime:** Node 22.12 or later from PATH through M5; a `node.exe` bundled in a win32-x64 VSIX at M6. It does not run on VS Code's own executable as Node until the proof of concept shows that does not block VS Code's updater on Windows.
- **Attached mode:** the same coordinator as a child of the extension host, with the same protocol, for M0 and M1, and as the fallback.
- **Stays in the extension host:** views and webviews, commands, native diff, VS Code sign-in (the token is handed to the coordinator in memory), settings writes the user consents to, opening windows, Workspace Trust.

## Trade-off accepted

- A background process to manage: lifecycle, version skew between windows and coordinator, harder debugging.
- A background Node process may draw attention from endpoint protection software.
- Node must be on PATH until M6 bundles it.
- A new local attack surface, the pipe, which must be defended.

## Alternatives considered

- **Everything in each window's extension host.** Simplest. But tools drop on every reload, sessions have no owner once windows close, and several windows run several schedulers against one journal.
- **Leader election among windows.** One window hosts the core and hands it over when it closes. Hand-over fails in more ways than a daemon does. Kept only as the fallback if E12 fails ("leader-hosted coordinator").
- **A Windows service.** Needs administrator rights and an installer; out of proportion for a personal tool.
- **Running inside the agent host.** The host is not co-team's to extend.

## What would change this decision

- E12 shows the detached process is unsafe on Windows (it blocks VS Code's updater, dies with the windows, or cannot serve a tool call with no window open): run the coordinator inside one leader window, with the same protocol.
- E6 shows the host's grace period is shorter than a coordinator restart: keep the process but move co-team's tools to an MCP server declared in the worktree, so they no longer depend on the client connection ([04](../04-system-architecture.md)).

## Related documents

[04-system-architecture.md](../04-system-architecture.md), [05-domain-and-persistence.md](../05-domain-and-persistence.md), [10-security-and-enterprise.md](../10-security-and-enterprise.md), [12-proof-of-concept-plan.md](../12-proof-of-concept-plan.md), [13-implementation-plan.md](../13-implementation-plan.md), [ADR 0001](0001-integration-route.md), [ADR 0005](0005-runtime-persistence.md).
