# ADR 0014: Account binding

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by E2 (sign-in on both plans, including a second account) and E7 (which account a host uses after a VS Code window attaches). E9 affects whether organizations on one account could share a host.

## Context

PRD 6.1 asks for several organizations so a developer can separate personal work from corporate work, or work for different companies. PRD 21.1 asks to use existing Copilot authentication without separate model keys. PRD 21.2 asks for isolation of credentials and session discovery between organizations. The PRD does not mention that separate organizations usually mean separate GitHub identities and Copilot plans; the owner, for example, has an individual plan and an Enterprise seat.

What the protocol and host do (checked 2026-11-28):

- In AHP the client pushes a GitHub token to the host for the resource the agent declares, per connection (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/)). VS Code's host keeps a host-wide token map keyed by resource (Documented in VS Code source, [AHP client capabilities note, section 10](../research-notes/agent-host-protocol-client-capabilities.md)), so one host serving two accounts risks work running under the wrong identity and plan.
- Whether a token from VS Code's GitHub sign-in is accepted by a host co-team starts is Unverified (E2).
- The host's own session tools `list_sessions` and `get_session_context` need no confirmation (Documented in VS Code source, client capabilities note, section 7), so sessions that share a host can read each other unless those tools are denied ([ADR 0010](0010-mediated-communication.md), E9).
- GitHub's terms neither forbid nor explicitly permit third-party orchestrators ([Copilot SDK and CLI note, section 8](../research-notes/copilot-sdk-and-cli.md)).

## Decision

- **Each Organization has an AccountBinding:** one GitHub account (login and GitHub host), chosen through VS Code's GitHub sign-in. The binding is machine-local configuration, not part of the organization repository.
- **One dedicated agent host per AccountBinding.** A binding belongs to exactly one organization, so two organizations that use the same GitHub account still get separate hosts with separate data directories. Separate data directories use the host's `--user-data-dir` and `--server-data-dir` flags, which appear in the installed CLI's help but are not documented (Unverified for 1.148). In the common case of one organization per account this is one host per account.
- **Tokens** are obtained from VS Code's sign-in when needed and handed to the coordinator in memory. co-team never stores them. A consequence: a coordinator restarted while no VS Code window is connected cannot authenticate to the host until a window reconnects. Meanwhile it sets the binding to "sign-in needed", stops admission, shows the host's sessions as `unknown` and sends them nothing; the sessions keep running in the host, our tools lapse once the active-client grace period ends (agents fall back to the report file), and when a window supplies the token the coordinator authenticates, reconnects with replay and reconciles ([10](../10-security-and-enterprise.md#copilot-sign-in)).
- **Credentials pushed by an attached window.** When a VS Code window attaches to the organization's dedicated host for native chat, VS Code pushes the credentials of the account signed in to that window to the host (Documented in the setting's description, [AI settings](https://code.visualstudio.com/docs/agents/reference/ai-settings), checked 2026-11-28), and that account may not be the binding's. co-team writes the attach setting only from a window signed in with the bound account; a window found attached under another account sets the binding to "account mismatch" and dispatch is refused; and before its first turn after any change of active client the coordinator authenticates again with the bound account's token. Native turns typed in a mismatched window cannot be prevented and are shown with a warning (control C-66 in [10](../10-security-and-enterprise.md#copilot-sign-in)).
- **Dispatch is refused** when the binding's account is not signed in, the binding's host cannot be reached, or an attached window is signed in with another account. The UI names the account to sign in with.
- **The built-in host binding** ([ADR 0002](0002-built-in-host-binding.md)) uses the editor's single host, so at most one organization on a machine can use it at a time.

## Trade-off accepted

- More host processes, and more memory, for a developer with several organizations.
- Extra sign-in steps, and one more concept in the UI.
- With no window connected, a restarted coordinator cannot reach its sessions or serve their tools until a window supplies the token.
- A native turn typed in a window signed in with another account may run under that account and plan; co-team can only flag it.

## Alternatives considered

- **One host for everything.** Fewest processes. But it mixes identities and plans, and lets sessions of different organizations read each other through the host's tools.
- **One host per GitHub account, shared by every organization on that account.** Fewer processes, and the approved plan's wording. But keeping those organizations apart would rest on denying the host's session tools, which is unproven (E9).
- **No binding: use whichever account VS Code is signed in with.** No setup, but it silently bills the wrong plan and applies the wrong enterprise policy.

## What would change this decision

- E2 shows a host cannot use a token from VS Code's sign-in: the documented alternatives are the Copilot CLI's own sign-in or co-team's own OAuth app, both needing owner action.
- E9 shows the host's session tools can be reliably denied: organizations sharing an account could share a host to save memory.
- GitHub publishes terms that affect third-party reuse of the sign-in token.

## Related documents

[10-security-and-enterprise.md](../10-security-and-enterprise.md), [04-system-architecture.md](../04-system-architecture.md), [05-domain-and-persistence.md](../05-domain-and-persistence.md), [08-user-experience.md](../08-user-experience.md), [ADR 0001](0001-integration-route.md), [ADR 0002](0002-built-in-host-binding.md), [ADR 0010](0010-mediated-communication.md).
