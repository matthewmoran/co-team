# ADR 0014: Account binding

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Confirmed or revised by E2 (sign-in on the personal plan, with a second host for a second organization on the same account), E7 (which account a host uses after a VS Code window attaches) and, for a second account and a pooled plan, the [enterprise readiness check](../12-proof-of-concept-plan.md#enterprise-readiness-check). E9 affects whether organizations on one account could share a host.

## Context

PRD 6.1 asks for several organizations so a developer can separate personal work from corporate work, or work for different companies. PRD 21.1 asks to use existing Copilot authentication without separate model keys. PRD 21.2 asks for isolation of credentials and session discovery between organizations. The PRD does not mention that separate organizations usually mean separate GitHub identities and Copilot plans; the owner, for example, has an individual plan and an Enterprise seat. That is why the binding exists. The proof of concept, however, exercises it with one personal account and two organizations: the job's Enterprise seat is never used for testing (owner constraint, 2026-11-29, [README](../README.md#owner-constraints)), so a second account and a pooled plan stay untested until the enterprise readiness check.

What the protocol and host do (checked 2026-11-28):

- In AHP the client pushes a GitHub token to the host for the resource the agent declares, per connection (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/)). VS Code's host keeps a host-wide token map keyed by resource (Documented in VS Code source, [AHP client capabilities note, section 10](../research-notes/agent-host-protocol-client-capabilities.md)), so one host serving two accounts risks work running under the wrong identity and plan.
- Whether a token from VS Code's GitHub sign-in is accepted by a host co-team starts is Unverified (E2).
- The host's own session tools `list_sessions` and `get_session_context` need no confirmation (Documented in VS Code source, client capabilities note, section 7), so sessions that share a host can read each other unless those tools are denied ([ADR 0010](0010-mediated-communication.md), E9).
- GitHub's terms neither forbid nor explicitly permit third-party orchestrators ([Copilot SDK and CLI note, section 8](../research-notes/copilot-sdk-and-cli.md)).

## Decision

- **Each Organization has an AccountBinding:** one GitHub account (login and GitHub host), chosen through VS Code's GitHub sign-in. The binding is machine-local configuration, not part of the organization repository.
- **Both account kinds, never switched silently.** Both kinds of account are supported, an individual plan and an enterprise seat, so that the tool can be built against a personal plan and then used on an enterprise seat (the owner, 2026-11-29). A machine or an organization is bound to one account and is never switched silently: changing the account is an explicit act, journaled, and the UI names the account the binding expects. The proof of concept applies the same rule per computer: the personal account on the owner's computer, the work account only on the work computer (decision D67 in [00](../00-overview-and-decisions.md)).
- **One dedicated agent host per AccountBinding.** A binding belongs to exactly one organization, so two organizations that use the same GitHub account still get separate hosts with separate data directories. Separate data directories use the host's `--user-data-dir` and `--server-data-dir` flags, which appear in the installed CLI's help but are not documented; the first host start honoured them, and `--cli-data-dir` too, except that the supervisor's own log went under `%USERPROFILE%\.vscode-server` (Verified by run, 2026-11-29, run `20261129T145444Z-P0-4`, [02](../02-technical-research.md#running-a-host-code-agent-host)). In the common case of one organization per account this is one host per account.
- **The CLI data folder.** Each host's `--cli-data-dir` receives its own VS Code Server download (about 219 MB downloaded and 656 MB extracted, again for each new VS Code build). Whether hosts can share one is decided by E2: its second host, for a second organization on the same account, starts with the first host's CLI data folder and records whether the server is reused, what else lands there per host, and any conflict. If only the downloaded server and CLI metadata land there, with no per-host state and no conflict, the product shares one CLI data folder per user and keeps user data, server data and Copilot home per organization. Until then, one CLI data folder per host.
- **Tokens** are obtained from VS Code's sign-in when needed and handed to the coordinator in memory. co-team never stores them. A consequence: a coordinator restarted while no VS Code window is connected cannot authenticate to the host until a window reconnects. Meanwhile it sets the binding to "sign-in needed", stops admission, shows the host's sessions as `unknown` and sends them nothing; the sessions keep running in the host, our tools lapse once the active-client grace period ends (agents fall back to the report file), and when a window supplies the token the coordinator authenticates, reconnects with replay and reconciles ([10](../10-security-and-enterprise.md#copilot-sign-in)).
- **Credentials pushed by an attached window.** When a VS Code window attaches to the organization's dedicated host for native chat, VS Code pushes the credentials of the account signed in to that window to the host (Documented in the setting's description, [AI settings](https://code.visualstudio.com/docs/agents/reference/ai-settings), checked 2026-11-28), and that account may not be the binding's. co-team writes the attach setting only from a window signed in with the bound account; a window found attached under another account sets the binding to "account mismatch" and dispatch is refused; and before its first turn after any change of active client the coordinator authenticates again with the bound account's token. Native turns typed in a mismatched window cannot be prevented and are shown with a warning (control C-66 in [10](../10-security-and-enterprise.md#copilot-sign-in)).
- **Dispatch is refused** when the binding's account is not signed in, the binding's host cannot be reached, or an attached window is signed in with another account. The UI names the account to sign in with.
- **The built-in host binding** ([ADR 0002](0002-built-in-host-binding.md)) uses the editor's single host, so at most one organization on a machine can use it at a time.

## Trade-off accepted

- More host processes, and more memory, for a developer with several organizations; and more disk, a VS Code Server download per organization, until E2 shows whether hosts can share the CLI data folder.
- Extra sign-in steps, and one more concept in the UI.
- The proof of concept tests the binding with one account only; how it behaves with a second account and a pooled plan is unknown until the enterprise readiness check.
- With no window connected, a restarted coordinator cannot reach its sessions or serve their tools until a window supplies the token.
- A native turn typed in a window signed in with another account may run under that account and plan; co-team can only flag it.

## Alternatives considered

- **One host for everything.** Fewest processes. But it mixes identities and plans, and lets sessions of different organizations read each other through the host's tools.
- **One host per GitHub account, shared by every organization on that account.** Fewer processes, and the approved plan's wording. But keeping those organizations apart would rest on denying the host's session tools, which is unproven (E9).
- **No binding: use whichever account VS Code is signed in with.** No setup, but it silently bills the wrong plan and applies the wrong enterprise policy.
- **A quick account switch per organization.** Convenient for a developer with a personal and a work account, but work could then run under the wrong identity and plan after a switch nobody noticed (D76).
- **For the CLI data folder: share one per user now, or always keep one per organization.** Sharing now saves disk but it is unknown whether the folder holds per-host state; always one per organization costs a server download per organization.

## What would change this decision

- E2 shows a host cannot use a token from VS Code's sign-in: the documented alternatives are the Copilot CLI's own sign-in or co-team's own OAuth app, both needing owner action.
- E9 shows the host's session tools can be reliably denied: organizations sharing an account could share a host to save memory.
- E2's second host finds per-host state or a conflict in a shared CLI data folder: one CLI data folder per organization stays.
- The enterprise readiness check shows the binding mishandles a second account or a pooled plan.
- GitHub publishes terms that affect third-party reuse of the sign-in token.

## Related documents

[10-security-and-enterprise.md](../10-security-and-enterprise.md), [04-system-architecture.md](../04-system-architecture.md), [05-domain-and-persistence.md](../05-domain-and-persistence.md), [08-user-experience.md](../08-user-experience.md), [ADR 0001](0001-integration-route.md), [ADR 0002](0002-built-in-host-binding.md), [ADR 0010](0010-mediated-communication.md).
