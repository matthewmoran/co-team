# ADR 0001: Integration route

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by the proof of concept: E1, E2, E3, E4, E6 and E8 (the go/no-go set) on the dedicated host, and E11 for the fallback.

## Context

co-team must manage Copilot coding sessions while preserving Copilot's own harness, sign-in and tools. PRD 22.2 ranks the routes to investigate: (1) supported integration with native Copilot sessions, (2) the Agent Host Protocol (AHP), (3) the Copilot SDK using the native harness, (4) other documented mechanisms that preserve the harness. It forbids silently falling back to a raw model API, and forbids relying on undocumented internals without documenting the risk and getting approval.

What the research found (all checked 2026-11-28):

- **No supported route of rank 1 exists.** VS Code has no stable extension API that creates, lists, observes or steers Copilot sessions. The session APIs are proposed and allowlisted, and proposed APIs cannot be used by Marketplace-published extensions (Documented, [using proposed API](https://code.visualstudio.com/api/advanced-topics/using-proposed-api)). Chat participants are deprecated and not supported in the Copilot harness (Documented, [chat extension guide](https://code.visualstudio.com/api/extension-guides/ai/chat)).
- **AHP is the documented control surface.** Since VS Code 1.143 new Copilot sessions run in a separate agent host process that speaks AHP (Documented, [agent host architecture](https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture)). AHP is open (MIT), at spec 1.1.0, has an official TypeScript client (`@microsoft/agent-host-protocol`), and invites third-party clients (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/)). `code agent host` starts a standalone host protected by a connection token (Documented, [agent host](https://code.visualstudio.com/docs/agents/concepts/agent-host)).
- **An AHP client can do nearly everything co-team needs:** create sessions with a chosen harness, working directory and configuration (approval mode, per-tool rules); contribute its own tools; choose model and custom agent per message; answer confirmations and typed questions; queue, steer, cancel and resume turns; read status, token usage and changes; reconnect with replay. There is no system-prompt field (Documented, AHP specification).
- **The Copilot SDK v2** is generally available, embeds the same runtime, and gives more enforceable control: structured permission requests, pre-tool hooks, per-session credit budgets (Documented, [Copilot SDK](https://github.com/microsoft/copilot-sdk)). Version 2 shipped on 2026-11-17 with heavy churn, its native runtime package is about 217 MB per platform, and its sessions are not known to appear in native chat (Unverified).
- **AHP is young:** 1.0 was released on 2026-10-02 (Documented, TypeScript client changelog in the [AHP repository](https://github.com/microsoft/agent-host-protocol)).

Three bindings were compared: VS Code's built-in host, a dedicated host co-team starts, and the SDK with a spawned runtime.

## Decision

- co-team is an **AHP client**, using the official TypeScript client, against a **dedicated agent host** it starts with `code agent host` in new-instance mode. The `--new-instance` flag appears in the CLI source and in the CLI help of the installed 1.142.0 and of the staged, not installed 1.148.0 build (same text, read 2026-11-28, not run as a host), but not in the documentation. Per that help, such a host binds a loopback TCP port with a connection token, not a named pipe, and its supervisor detaches unless `--foreground` is passed ([04](../04-system-architecture.md#agent-host-processes)).
- One dedicated host per AccountBinding ([ADR 0014](0014-account-binding.md)). The coordinator ([ADR 0003](0003-coordinator-process.md)) is the only client co-team runs, and it is each session's active client.
- VS Code's **built-in host** is a second binding of the same adapter: opt-in, off by default, experimental ([ADR 0002](0002-built-in-host-binding.md)).
- The **Copilot SDK**, with its runtime spawned as a child process rather than loaded in-process, is the **fallback** behind the same provider port ([ADR 0004](0004-provider-port.md)). It keeps passing the contract suite but is not shipped in the VSIX until it is needed.
- If a host refuses co-team because of policy, the refusal is shown. co-team never silently falls back to the SDK for that organization.
- Not used: internal VS Code chat commands, UI automation, chat participants, any raw model API.

Why a dedicated host rather than the built-in one: sessions and the tools co-team contributes must outlive windows and weekly VS Code updates; a session's tools belong to one active client, so that client must be stable; a host per organization keeps a personal and a corporate Copilot seat apart, and keeps two organizations on the same account apart as well; and the way to start and reach it is documented. Why AHP before the SDK: it is the harness native chat uses, the client is about 2 MB of pure JavaScript, Claude and Codex later arrive through the same host, and native interoperability stays possible.

## Trade-off accepted

- A protocol under two months past 1.0, with breaking changes still possible.
- A dependency on the `code` CLI being installed and recent.
- Whether a host co-team starts enforces the same enterprise managed settings as the editor's host is unverified and not testable in the proof of concept: the job's Enterprise seat is never used for testing (owner constraint, 2026-11-29, [README](../README.md#owner-constraints)). The [enterprise readiness check](../12-proof-of-concept-plan.md#enterprise-readiness-check), run when the owner brings the tool to the job, is its first test; a changed policy needs policy administration rights even then.
- **The VS Code Server licence (critical risk; the owner decides).** `code agent host` downloads and runs the VS Code Server, and the CLI passes `--accept-server-license-terms` to it by itself (Verified by run, 2026-11-29, run `20261129T145444Z-P0-4`). The licence text neither expressly permits nor expressly forbids a third-party client driving the server, and one of its clauses could matter once co-team is given to other people, although co-team never distributes the server: each user's own CLI downloads it ([02](../02-technical-research.md#software-licences)). The two fallbacks differ here. The built-in host is VS Code's own agent host, inside the installation the user already runs under VS Code's own licence, and co-team starts no VS Code Server for it; what VS Code's product licence says about third-party clients driving it is Unverified: not researched. The Copilot SDK is MIT and brings its own runtime as platform packages, whose npm metadata says MIT but whose binaries' licence is Unverified; no VS Code Server is involved. The route stays as decided. The owner accepted the terms on 2026-11-29 for the proof of concept on the owner's own machine; for a tool other people use, the owner still chooses between asking Microsoft or seeking advice before distributing and switching route ([00](../00-overview-and-decisions.md#needs-you)).
- Role instructions can travel only as custom agent and rules files ([ADR 0009](0009-instruction-delivery.md)).
- Confirmations arrive as raw tool input, so automated scope decisions are best-effort.
- co-team's sessions do not appear in the developer's native chat list unless VS Code is attached to the host through experimental settings.

## Alternatives considered

- **Built-in host as primary.** Its sessions are the native ones and it inherits the editor's policy. But its connection details are documented only in a design note, its sessions end when VS Code quits, and the editor's own client competes for the active-client role. Kept as an opt-in binding.
- **Copilot SDK as primary.** The most control and structured permission requests. But a large native runtime per platform, breaking changes eleven days before this decision, enterprise managed settings applied only if the host opts in, and sessions not known to be visible in native chat. Kept as the fallback.
- **co-team's own AHP host wrapping the SDK** (the SDK's experimental `startAhpHost`). More code to own, and VS Code would hand the user's GitHub credentials to it. Rejected for now.
- **Internal VS Code commands** such as `workbench.action.chat.open`. Not a contract, no working directory, and they drive one focused chat widget. Rejected.

## What would change this decision

- **To the built-in host as primary:** E1 or E2 fails on the dedicated host for a reason specific to standalone hosts. A restriction the editor's host enforces on an Enterprise seat and the dedicated host ignores moves only Enterprise-bound organizations, to the built-in host after round R2 (rule F1); it can be found only by the [enterprise readiness check](../12-proof-of-concept-plan.md#enterprise-readiness-check), not in the proof of concept. If only E7 favours the built-in host (native continuation works there and not on the dedicated host), the route does not flip: durability outweighs native continuation, and the open-worktree alternative covers the dedicated host (rule F3 in [12](../12-proof-of-concept-plan.md#what-flips-the-integration-route)).
- **To the SDK:** no instruction path survives several turns and a change of client (E8), confirmations cannot be answered without a window (E3), or AHP breaks compatibility twice during the proof of concept.
- **To the built-in host or the SDK, by the owner:** the owner finds the VS Code Server's terms unacceptable (option 3 under [Needs you](../00-overview-and-decisions.md#needs-you)); each fallback brings its trade-offs above.
- **Go/no-go:** E1 to E4, E6 and E8 must pass on one host binding or on the SDK before product code is written.

## Related documents

[02-technical-research.md](../02-technical-research.md), [03-capability-feasibility-matrix.md](../03-capability-feasibility-matrix.md), [04-system-architecture.md](../04-system-architecture.md), [12-proof-of-concept-plan.md](../12-proof-of-concept-plan.md), [ADR 0002](0002-built-in-host-binding.md), [ADR 0003](0003-coordinator-process.md), [ADR 0004](0004-provider-port.md), [ADR 0009](0009-instruction-delivery.md), [ADR 0014](0014-account-binding.md).
