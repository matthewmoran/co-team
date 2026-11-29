# ADR 0002: Built-in host binding

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

**First on the owner's review list**: this is the one decision the PRD says needs explicit owner approval. Confirmed or revised by E1 and E2 repeated on the built-in host, and by E7 (native chat interoperability).

## Context

VS Code starts its own agent host for native Copilot chat. Besides the message port the editor uses internally, that host publishes a local endpoint for other processes of the same user: a WebSocket on a Windows named pipe, with one discovery file per host under `<userDataPath>\agent-host\local-endpoint\entries\`. Each file holds the pipe path, a connection token, the protocol version, the process id and an instance id. Publishing is on by default and no setting controls it (Documented in VS Code source, [LOCAL_ENDPOINT.md](https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md), checked 2026-11-28).

That design note in the VS Code repository is the only documentation. It says nothing about third-party clients or stability. The discovery format is already at schema version 2 and readers must ignore version 1 entries, so it has changed once. Whether third-party clients are supported against the editor's own host is not stated anywhere (Unverified, checked 2026-11-28). One third-party extension already connects this way (Documented, [AHP and landscape note, A.4](../research-notes/agent-host-protocol-and-landscape.md), checked 2026-11-28).

PRD 22.2 says: do not rely on undocumented internal commands, private implementation details or fragile UI automation without explicitly documenting the risks and obtaining approval. This binding relies on connection details documented only in that design note, so the PRD requires the owner's explicit approval. That is why this record leads the review list.

Why the binding is wanted at all, given [ADR 0001](0001-integration-route.md) chose a dedicated host:

- Its sessions are the native ones: a session co-team creates there is the same session native chat shows (PRD 14.2).
- co-team could adopt or observe a session the developer started in native chat.
- It inherits whatever enterprise policy the editor's host applies, which matters if a host co-team starts does not (E2).

## Decision

- The built-in host ships as a second binding of the AHP adapter: **opt-in per organization, off by default, and labelled experimental** everywhere it appears (organization settings, session header, log).
- Connection rules: resolve the user data path rather than assume it; read only entries with a supported schema version; drop entries whose process is dead; never reconstruct the pipe path; read the token from the file and never log it or put it on a command line; call `authenticate` with co-team's own token on every connection; probe capabilities on connect and stop if the protocol version is unsupported.
- The editor has one host, so at most one organization on the machine can use this binding at a time ([ADR 0014](0014-account-binding.md)).
- The risks are shown to the developer when the binding is turned on, in plain words: it may break with any weekly VS Code release; its sessions end when VS Code quits; the editor's own client may take the active-client role, which co-team treats as a takeover; any attached client can answer confirmations; and the discovery file is readable by any process of the same user, including an agent's shell ([10](../10-security-and-enterprise.md)).
- The proof of concept tests it: E1 and E2 repeated on the built-in host, and E7.
- If the owner rejects this record, the binding is removed from the product and the experiments drop their built-in-host runs.

## Trade-off accepted

- A second binding to maintain and test.
- Reliance on details Microsoft can change without notice, which has already happened once.
- An "experimental" concept in the UI.
- When enabled, co-team's sessions share a host with the developer's own sessions.

## Alternatives considered

- **Do not ship it.** Simpler and fully on documented ground. But it loses the fallback for organizations whose policy the dedicated host does not apply, and the only route to adopting native sessions.
- **Make it the default.** Native sessions from the start. But undocumented, tied to the application's lifetime, and competing with the editor for the active client.
- **Attach VS Code to the dedicated host instead**, through the experimental remote agent host settings (Experimental, [AI settings reference](https://code.visualstudio.com/docs/agents/reference/ai-settings), checked 2026-11-28). This is the native interoperability route for the dedicated host, and E7 tests it too. It does not help with inheriting editor policy or adopting native sessions.

## What would change this decision

- Microsoft documents the local endpoint for third parties: drop the experimental label.
- E1 or E2 fails on the built-in host, or the discovery format changes again during the proof of concept: remove the binding.
- E2 shows the dedicated host does not enforce managed settings that the editor's host enforces: make the built-in host the default for Enterprise-bound organizations. That would no longer be opt-in, so it needs the owner's approval again.
- The owner rejects this record: remove the binding.

## Related documents

[ADR 0001](0001-integration-route.md), [ADR 0010](0010-mediated-communication.md), [ADR 0014](0014-account-binding.md), [02-technical-research.md](../02-technical-research.md), [08-user-experience.md](../08-user-experience.md), [10-security-and-enterprise.md](../10-security-and-enterprise.md), [12-proof-of-concept-plan.md](../12-proof-of-concept-plan.md).
