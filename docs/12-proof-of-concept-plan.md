# 12 Proof-of-concept plan

This document is Milestone 0. It defines the twelve experiments (E1 to E12) that test, before any product code exists, whether co-team can create, drive and observe native Copilot sessions through the Agent Host Protocol (AHP), what environment they need, how their evidence is recorded and protected, and the rule that turns the results into a go or no-go decision. It owns the experiments. Requirement ids come from [01-product-requirements.md](01-product-requirements.md) and [03-capability-feasibility-matrix.md](03-capability-feasibility-matrix.md), external facts and versions from [02-technical-research.md](02-technical-research.md), and the milestone acceptance criteria that close Milestone 0 from [13-implementation-plan.md](13-implementation-plan.md).

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

The proof of concept runs only after the owner has reviewed the planning documents (PRD 32, last instruction). It is the gate before product code. Terms: the **dedicated host** is an agent host we start with `code agent host`; the **built-in host** is the one VS Code starts for its own chat; **SDK** is the Copilot SDK with a spawned runtime ([glossary](README.md#glossary), [ADR 0001](adr/0001-integration-route.md)). The **operator** is whoever runs the scripts: the orchestrating agent or the owner; a script that starts a real host is always launched in the owner's terminal panel, never in an agent's shell (safety rule 12). Steps marked **Owner** need the owner's identity, consent or installation rights; steps marked **Desktop** need someone operating VS Code's user interface, which is the owner if the operator cannot.

## Hypotheses

One route hypothesis and twelve experiment hypotheses. The route hypothesis (H0) is that every capability the MVP needs from the harness can be obtained from an AHP client on a dedicated host, with the built-in host as an opt-in binding and the SDK as fallback ([ADR 0001](adr/0001-integration-route.md), [ADR 0002](adr/0002-built-in-host-binding.md)). H0 holds when the go rule below is met on the dedicated host.

The "Assumption" column refers to the five remaining assumptions in [README.md](README.md#remaining-assumptions). Assumption 1 (enterprise managed settings on a host we start) is settled by the [enterprise readiness check](#enterprise-readiness-check), not by an experiment: no Enterprise seat may be used for testing (owner constraint, 2026-11-29). Risk numbers follow the order in PRD 32.

| Id | Hypothesis | PRD 32 risk | Assumption | Experiment | Gating |
|---|---|---|---|---|---|
| H1 | A host started with `code agent host --new-instance` runs native Copilot sessions for an external client: native tools edit files in the folder we choose, and the body of a generated custom agent in that folder reaches the model. | 1, 3 | 2 | E1 | Yes |
| H2 | `authenticate` on a dedicated host accepts the GitHub token from VS Code's own sign-in for the owner's personal account (Copilot Pro), the host offers it the same models as native chat, and two hosts on that account, one per organization, each list only their own sessions. | 2 | 3 | E2 | Yes |
| H3 | A client with no VS Code window open can send queued and steering follow-ups, cancel a turn mid-tool, answer every confirmation and typed question, and read every state change. | 3 | | E3 | Yes |
| H4 | At least four sessions run concurrently on the personal Pro plan without errors. | 4 | 5 | E4 | Yes |
| H5 | Folder isolation on worktrees we create is sufficient for ordinary work, and the harness's own controls (sandbox, permission rules, host worktrees) can be classified on Windows. | 5 | | E5 | No |
| H6 | A client that dies mid-turn reconnects with lossless replay, no tool call is silently re-run, the active-client grace period outlasts a coordinator restart, and sessions survive VS Code quitting. | 6 | | E6 | Yes (reconnect part) |
| H7 | A session on our host can be opened and continued in native chat, and a turn typed in native chat is visible to our client. | 7 | 4 | E7 | No |
| H8 | Client-contributed tools work with session identity and no window, and at least one instruction path survives several turns, a change of active client and a coordinator restart. | 8 | 2 | E8 | Yes |
| H9 | Messages between two sessions can be mediated by our own tool, the host's own session tools can be denied, and a lead agent can propose a structured plan without creating sessions. | 9 | | E9 | No |
| H10 | Report-driven coordination hands code, not summaries, from two finished tasks to a dependent one, and a predicted conflict stops the dependent before it starts. | 10 | | E10 | No |
| H11 | The SDK with a spawned runtime is a viable fallback behind the same provider port. | 1, 3 (fallback) | | E11 | No (becomes the gate if the route flips) |
| H12 | A detached coordinator process is safe on Windows: it survives window reload, close and quit, does not block VS Code's updater, answers tool calls with no window and fans out to several windows. | 6 (supports) | | E12 | No |

## Integration mechanisms to investigate

Labels follow [README.md](README.md#labels-on-claims-about-external-technology). Every label in this table was checked 2026-11-28 against the research notes; none says "Verified by run". Facts and further sources are owned by [02-technical-research.md](02-technical-research.md).

| Mechanism | Used for | Label and source (checked 2026-11-28) | Experiments |
|---|---|---|---|
| AHP spec 1.1.0 and the TypeScript client `@microsoft/agent-host-protocol` 1.1.0 (`AhpClient` from `./client`, `WebSocketTransport` from `./ws`, `MultiHostClient` from `./hosts`) | Every AHP experiment | Documented; root, session and chat channels Stable; changeset and MCP channels are release candidates (Experimental). https://microsoft.github.io/agent-host-protocol/ | E1 to E10, E12 |
| Dedicated host: `code agent host --new-instance` with `--connection-token-file`, `--user-data-dir`, `--server-data-dir`, `--cli-data-dir`, `--foreground`, `--idle-timeout`, `--port`; `code agent ps --json`, `logs`, `stop` | Primary route | The command is Documented (https://code.visualstudio.com/docs/agents/concepts/agent-host). The flags and the extra subcommands are Documented in source only (`cli/src/commands/args.rs`) and in the CLI help of the installed 1.142.0 and of the staged, not installed 1.148.0 build (read 2026-11-28, help text only, not run as a host), which match for every flag listed here | E1 to E10, E12 |
| Built-in host reached through its local endpoint registry `<userDataPath>\agent-host\local-endpoint\entries\*.json` (schema version 2) and a WebSocket on a named pipe opened with `?tkn=` | Opt-in binding; read-only in this proof of concept | Documented only in the source design note, with no stability statement; version 1 entries are already ignored. https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md | E1, E2, E7 |
| `authenticate {channel, resource, token}` with a token from `vscode.authentication.getSession('github', …)`, for the resource in `AgentInfo.protectedResources` | Sign-in | Command Documented (AHP `docs/specification/authentication.md`); acceptance of VS Code's token by a third party Unverified | E2 |
| Session configuration from `resolveSessionConfig`: `isolation` (Copilot `target`), `branch`, `autoApprove` (Copilot `approvalMode`: `manual`, `assisted`, `allow-all`), `permissions`, `mode`, `sandboxEnabled` | Workspace, approvals, posture | Documented in VS Code host source (`common/sessionConfigKeys.ts`); the shape of `permissions`, mutability after creation and `sandboxEnabled` on Windows are Unverified | E1, E5 |
| `Message.model` and `Message.agent` on each turn | Model and role per turn | Documented; there is no system-prompt or instructions field (Unsupported) | E1, E8 |
| Generated files in the worktree: `.github/agents/coteam-<member>.agent.md` and `.github/instructions/coteam-org.instructions.md` | Instruction baseline ([ADR 0009](adr/0009-instruction-delivery.md)) | Formats Documented (https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference); `github.copilot.chat.cli.customAgents.enabled` defaults to false (Documented); its effect on a dedicated host Unverified | E1, E8 |
| Virtual plugin in `SessionActiveClient.customizations`, its content served from a `setServerRequestHandler` answering `resourceRequest` or `resourceRead` | Instructions and MCP without files | Field Documented in the 1.2.0 draft reference; the fetch path Unverified | E8 |
| `resourceWrite` into a `DirectoryCustomization` marked `writable: true` | Instructions | Documented; untested | E8 |
| Client-contributed tools in `activeClient.tools`, answered with `chat/toolCallComplete` | Coordination and knowledge tools | Documented; shared by the Copilot and Claude providers in VS Code's host (source `node/activeClientState.ts`); the disconnect grace period Unverified | E3, E6, E8, E9, E10 |
| An MCP server as a plugin child, or declared in a worktree configuration file | Tool fallback | Plugin children Documented; the worktree configuration path a host reads: Unverified: not researched | E8 |
| Confirmations (`chat/toolCallReady`, `chat/toolCallConfirmed`, `chat/toolCallResultConfirmed`), questions (`chat/inputRequested`, `chat/inputAnswerChanged`, `chat/inputCompleted`), steering (`chat/pendingMessageSet`, `chat/pendingMessageRemoved`), `chat/turnCancelled`, `chat/turnResume` | Interaction | Documented; arbitration between two answering clients is not specified (Unverified); the Copilot harness's option ids Unverified | E3 |
| `reconnect {clientId, lastSeenServerSeq, subscriptions}`, `fetchTurns`, `listSessions` | Recovery and discovery | Documented | E6, E7 |
| VS Code attaching to our host through `chat.workspaceRemoteAgentHosts` (editor windows, trusted workspaces) or `chat.remoteAgentHosts` (Agents window) | Native interoperability | Experimental (https://code.visualstudio.com/docs/agents/reference/ai-settings) | E7 |
| Session link `vscode://agents/agent-host-session/<provider>/<rawSessionId>` | Opening a session natively | Documented in source only (`common/openSessionLink.ts`); registration as an OS handler in Stable Unverified | E7 |
| Host session tools (`create_session`, `send_message` and others) and `chat.agentHost.agentOrchestrationLimits` | Native delegation, to be excluded ([ADR 0010](adr/0010-mediated-communication.md)) | Documented in VS Code source; which harnesses and hosts receive them Unverified | E9 |
| Git CLI worktrees and `git merge-tree --write-tree` | Our worktrees and handoffs ([ADR 0008](adr/0008-worktrees-and-handoffs.md)) | Minimum Git version for `merge-tree --write-tree`: Unverified: not researched | E5, E10 |
| Copilot SDK 2.0.4 (`@microsoft/copilot-sdk`) with `RuntimeConnection.forSpawnedStdio`, `permissions.onRequest`, `interaction.onUserInputRequest`, `defineTool`, `systemMessage`, `agents.definitions`, `github.fetchManagedSettings` | Fallback route | Documented; GA since 2026-06-02, v2 released 2026-11-17 with heavy churn. https://github.com/microsoft/copilot-sdk | E11 |
| A detached Node process serving a named pipe | Coordinator ([ADR 0003](adr/0003-coordinator-process.md)) | Our design; its interaction with the Windows updater Unverified | E12 |

**Not investigated, and why.**

| Mechanism | Label and source (checked 2026-11-28) | Reason |
|---|---|---|
| Stable VS Code extension API for sessions | Unsupported (no session API in `vscode.d.ts`; research note `vscode-extension-apis.md`) | Does not exist |
| Proposed APIs (`chatSessionsProvider`, `remoteAgentHost`) | Experimental; cannot be published on the Marketplace (https://code.visualstudio.com/api/advanced-topics/using-proposed-api) | Not shippable |
| Internal commands such as `workbench.action.chat.open` and UI automation | Internal, not a contract (https://code.visualstudio.com/api/references/commands) | PRD 22.2 forbids relying on them without approval; one focused widget, no working directory |
| Chat participants | Unsupported in the Copilot harness (https://code.visualstudio.com/api/extension-guides/ai/chat) | Deprecated |
| `lm.registerTool` | Documented | Works only while the contributing window stays connected |
| A raw language model API | Not applicable | PRD 22.2: no competing harness |
| Copilot CLI over ACP (`copilot --acp`) | Experimental, public preview (https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server) | Single client; CLI not installed; kept as a no-go alternative only |
| SDK sessions republished through `startAhpHost`; our own AHP host | `startAhpHost` Experimental | Rejected for now in [ADR 0001](adr/0001-integration-route.md); a no-go alternative only |

## Proposed experiments

### Conventions for every experiment

- **Names.** Every AHP, VS Code and SDK name in the methods comes from the research notes and is labelled in the table above. A name or behaviour not covered there is marked inline.
- **Scripts.** Plain Node modules under `poc/`, one per experiment (`poc/e01-ahp-dedicated-host.mjs` to `poc/e12-detached-coordinator.mjs`), run by the **PoC runner**: a long-lived Node process started from a terminal outside VS Code, so it is never a child of VS Code. Shared code lives in `poc/lib/`. Each script supports `--plan`, which prints its steps and turn budget without connecting to anything.
- **Token bridge.** A throwaway, unpublished VS Code extension in `poc/token-bridge/` that obtains `vscode.authentication.getSession('github', …)` and sends the token to the runner over a named pipe the runner serves. The token stays in the runner's memory; it is never written to disk, an environment variable, a command line or a log. Since 2026-11-29 (owner feedback) it is one click: the runner writes a request file in `%LOCALAPPDATA%\co-team\poc\bridge\` (deleted once a bridge pairs, on timeout and in every cleanup), the bridge, active from VS Code's start, picks it up, asks VS Code for the owner's expected personal account directly and shows one dialog naming the account and the scopes, with "Send token" or "Send for every test run until this window closes" (held in memory only, shown in the status bar, off when clicked). If no bridge answers within 10 s the runner opens the bridge window itself; the typed pairing code and the bridge command stay as the fallback. After pairing the runner waits for the owner's click for the rest of the bridge timeout, and a paired connection that ends without a token ends the wait at once; a dialog left open by a run that has ended sends nothing when answered and does not block newer runs (decisions D77 to D81 in [00](00-overview-and-decisions.md), after run `20261130T021254Z-P0-11`). The pipe's mutual proof is unchanged; any process running as the same user can read the request file, so the dialog (or the standing consent the owner switched on) is the control ([10](10-security-and-enterprise.md#copilot-sign-in), decision D35 in [00](00-overview-and-decisions.md)). The bridge asks VS Code's `github` provider only and sends the account label VS Code reports with the token; the runner's account guard (C1 step 7) lets only the owner's confirmed personal account through. The bridge is loaded for one session with `code --extensionDevelopmentPath` ([poc/README.md](../poc/README.md)).
- **Demo repository.** Generated by `poc/demo/` at `%USERPROFILE%\.ct\poc\demo`: a Node project with no dependencies (tests use `node --test`), files `src/math.js`, `src/a.js`, `src/b.js`, `src/c.js`, matching tests, a `README.md` and an `AGENTS.md` that carries a project canary. No remote, no secrets, a repo-local PoC Git identity, and repo-local `core.longpaths=true`.
- **Worktrees** are created by the runner with `git worktree add` under `%USERPROFILE%\.ct\w\<repo6>\<exec6>\<task>` and branches `coteam/<exec6>/<taskKey>-<slug>` (canonical paths in [README.md](README.md#canonical-names)).
- **Canaries.** Random per-run tokens placed in instruction sources: `CANARY-A-<nonce>` in the generated agent body, `ORG-<nonce>` in the generated rules file, `PROJ-<nonce>` in the demo repository's `AGENTS.md`, `CANARY-B-<nonce>` and `CANARY-C-<nonce>` for the plugin and `resourceWrite` paths in E8. Each source tells the model to end every reply with its canary.
- **Canary rule.** A canary check passes when the customization appears in `SessionState.customizations` and the canary is in at least 4 of 5 turns that should carry it, or in every such turn when fewer than five are sent. Listed but missing more often is a model-adherence finding (the instruction is advisory), not a delivery failure. Not listed and missing is a delivery failure.
- **Model.** The P0 preflight turn records the model the host uses when `Message.model` is absent (`usage.model`). That id is the run's model for every turn on that account, so results compare. Run `20261129T202203Z-P0-9` recorded `claude-sonnet-5.5`, the session default (Verified by run).
- **Budget.** Every experiment has a turn budget; the runner refuses to send a turn beyond it. Since 2026-11-29 the runner also refuses a run, and each turn, that the credit ledger does not allow ([Credits](#credits), exit 6).
- **One computer, one account** (since 2026-11-29; the owner: the personal and the work account are never mixed, the tool is built with one and then used with the other). `%LOCALAPPDATA%\co-team\poc\machine.json`, written by `node poc\tools\setup-machine.mjs`, names the account a computer is for. It is the default for `--account`; a flag may only repeat it, and every runner and the token bridge refuse the other account with exit 2. A computer without the file counts as personal only when the personal expected-login file is there (the owner's computer, unchanged); otherwise the runners stop with "this computer is not set up". Every experiment on the owner's computer runs on the personal account. The work account runs only on the work computer, in the [enterprise readiness check](#enterprise-readiness-check).
- **First contact with an account.** `p0-step8.mjs --sign-in-only` runs the gates, the host start, the bridge, the account guard, `authenticate`, the model list, the plan check and `resolveSessionConfig`, then stops: no session, no turn, no spend.
- **Refusals and reports.** Every refusal names its fix in one sentence. `node poc\tools\report.mjs` prints a redacted summary of a computer's newest run that passes the evidence scans, for sharing without the run folder.

### Common procedures

**C1 Start a dedicated host** for the computer's account binding: `individual` (the owner's personal Copilot Pro account) on the owner's computer, where the tooling refuses `--account enterprise` (exit 2, one computer, one account); `enterprise` only on the work computer, in the [enterprise readiness check](#enterprise-readiness-check). Each binding has its own host folder.

1. Create `%LOCALAPPDATA%\co-team\poc\hosts\<account>\` with `user-data\`, `server-data\`, `copilot-home\` and `cli-data\`.
2. Generate a 32-byte random connection token and write it to `...\<account>\connection-token`.
3. From the runner, spawn `code agent host --new-instance --foreground --connection-token-file <file> --user-data-dir <user-data> --server-data-dir <server-data> --cli-data-dir <cli-data> --idle-timeout 1800`, adding `COPILOT_HOME=<copilot-home>` to the child's environment so the harness keeps its state out of `%USERPROFILE%\.copilot` (whether the host honours `COPILOT_HOME` is checked by the safety snapshot). Capture stdout and stderr to the raw log. Record the PID. Why these flags, from the CLI help of 1.142.0 and of the staged 1.148.0 build (Documented in CLI help, read 2026-11-28; not run as a host): a supervisor detaches unless `--foreground` is passed, so `--foreground` keeps it our child and a process-tree kill reaches it; `--idle-timeout <seconds>` ends a supervisor that has had no client for that long, never cutting a running session short, and unset means it never ends itself, so it is the backstop for a host we lose track of; `--cli-data-dir` (a global option, "Directory where CLI metadata should be stored") keeps the CLI's own metadata out of the owner's folder. Before spawning, the runner checks the installed build's live `code agent host --help` for every flag and the phrase each description must still contain, and refuses on a mismatch. The first start (Verified by run, 2026-11-29, preflight step 6) confirmed `--foreground` (the supervisor stayed our child and the tree kill ended it and its server) and `--cli-data-dir` for the CLI's metadata and its downloaded server, but the supervisor still wrote its log to `%USERPROFILE%\.vscode-server\cli\`. `VSCODE_AGENT_FOLDER`, which may move that folder, is not set unless the owner opts in: it is undocumented and was found by reading strings in `code-tunnel.exe` (Unverified). Only when the operator passes `--owner-allows-vscode-agent-folder`, after the owner approved it, does the host get `VSCODE_AGENT_FOLDER=<host folder>\agent-folder`. In every run, check `-c1-default-agent-folder` records a change of only the supervisor's own log there as an observation naming the file and its size before and after, and fails on any other change (safety rule 8). `code agent host` downloads and runs the VS Code Server; terms in the host's output or the supervisor's log stop the run (exit 3) unless the owner accepted that exact text (`--owner-accepted-terms <id>`). The server's licence is a critical risk the owner decides on ([02](02-technical-research.md#software-licences), [00](00-overview-and-decisions.md#needs-you)).
4. Find the endpoint: the registry entry whose `connectionToken` equals ours (compared in memory, then dropped), first under `<user-data>\agent-host\local-endpoint\entries\`, where the help says `--user-data-dir` homes the registry, and otherwise under `%APPDATA%\Code\agent-host\local-endpoint\entries\` filtered by `type: 'standalone'`, only to detect a host that ignores the flag (a failed isolation check, safety rule 8). Read `endpoint`, `protocolVersion`, `type` and `pid`. Record whether the entry's PID is the spawned process or one of its descendants (it should be, with `--foreground`) and whether the endpoint is `tcp` on loopback (expected: `agent host` offers `--host`, default `localhost`, and `--port`, default 0 with the chosen port recorded in the registry, and no named-pipe option). Never reconstruct `endpoint.path`. On the first start (Verified by run, 2026-11-29) the entry was in the host's own registry, `tcp` on `127.0.0.1`, with the spawned PID.
5. Connect with `AhpClient` over `WebSocketTransport` with `?tkn=` from the token file; send `initialize` offering protocol 1.1.0 and the fixed `clientId` `coteam-poc-<experiment>`. Record `InitializeResult.protocolVersion` (1.1.0 on the first start, Verified by run, 2026-11-29).
6. Subscribe to `ahp-root://`; record `RootState.agents[]`: providers, `protectedResources` and the models listed. The Copilot harness is the provider `copilotcli`, listed beside `claude` and `codex`, with no models before step 7 (Verified by run, 2026-11-29; the research wrote `copilot`, [02](02-technical-research.md#running-a-host-code-agent-host)).
7. Account guard, then `authenticate {channel: "ahp-root://", resource, token}` with the resource from `protectedResources`. The owner gives the expected personal login before the run (one line in the machine-local file `%LOCALAPPDATA%\co-team\poc\expected-github-login.txt`, or `--expected-login`); without it the run is refused before anything starts (exit 5). The token bridge sends the account label VS Code's `github` provider reports with the token; the runner shows the label and the expected login on its terminal only and calls `authenticate` only when they match (case-insensitive). On a mismatch, another provider or no label it drops the token and stops the host (exit 4). Just before `authenticate` it records the host's process tree again. After `authenticate` it waits up to 30 s for the provider's model list (run `20261129T171145Z-P0-6` read the root state 3 ms after sign-in and found no models and the model catalogue `pending`; recorded, never blocking), and stops (exit 4) before any session if that root state shows a pooled or enterprise-managed plan. `authenticate`, `createSession` and every turn refuse to run without the guard's confirmation. Evidence records "confirmed by owner" and a keyed hash, never the login. Details: [poc/README.md](../poc/README.md#tooling-for-steps-6-to-10-written-2026-11-28-first-run-against-a-host-2026-11-29).

Stopping a host is always a process kill by PID, after `disposeSession` on our sessions: the supervisor's PID with its tree while it lives, then every process of the host's tree that the runner recorded (as PID plus creation time, from the spawn, at readiness and before sign-in, together with anything running from the host's folder) and that is still the same process, then a check that nothing of the tree and nothing from the host folder survives (`-c1-host-stopped`). Recording the tree matters because the supervisor can exit first: in run `20261129T171145Z-P0-6` the runner died on an unhandled rejection, the supervisor ended with it, and its children (`cmd.exe`, two `node.exe`, `copilot-runtime.exe`) kept running, signed in with the owner's token, with the token file left on disk, until the owner stopped them by PID about 15 minutes later (Verified by run, 2026-11-29; why the supervisor ended and its children did not is inferred: Node ends the processes it spawned when it exits, and their own children are not included). Every script that starts a host therefore runs one cleanup on any failure path, including an uncaught exception, an unhandled rejection, Ctrl-C, SIGTERM and Ctrl-Break: it drops the GitHub token and the account label, disposes the session if the host answers, stops the host as above, deletes the token file and the bridge's request file, writes the evidence, and exits non-zero. A runner killed hard runs no handler, so before every spawn the runner looks for live processes whose executable or command line points into its own host folder (`-c1-leftover-host`), ends them by PID and deletes a leftover token file; it never touches another folder, and the idle timeout below remains the last backstop. `code agent kill` is not used: the staged 1.148.0 help shows `--user-data-dir` and `--instance-id` for choosing one standalone host, but not what happens when the id matches nothing or whether editor entries can be chosen. An experiment that needs a host to stay idle longer than 30 minutes with no client (E12 step 8) passes a longer `--idle-timeout`, at most 86,400 seconds; none omits it.

**C2 Create a session:**

1. Derive the session id (a UUID) deterministically from a run-local attempt id. A 1.148.0 host accepts the address `copilotcli:/<uuid>` (Verified by run, 2026-11-29, `20261129T193715Z-P0-8`: `createSession` answered `null` after 196 ms). The sources disagree (the AHP package uses `ahp-session:/<uuid>`, VS Code's link code `<provider>:/<rawSessionId>`, the 1.148.0 CLI help `copilot:/<uuid>`), and the host rejected a `subscribe` to `ahp-session:/<uuid>` sent before `createSession` had answered, with -32001 "No agent for session" (`20261129T171145Z-P0-6`), so the forms stay as candidates.
2. `resolveSessionConfig {provider: 'copilotcli', workingDirectory, config}`; save `schema` and `values`. Use the key names the schema returns.
3. `listSessions`; then `createSession {channel, provider: 'copilotcli', workingDirectories: [<worktree>], config, activeClient: {clientId, displayName: 'co-team PoC', tools}}` with `isolation: 'folder'` and the approval mode left at its manual default, awaited, trying the channels `copilotcli:/<uuid>`, `ahp-session:/<uuid>` and `copilot:/<uuid>` in that order with the same UUID. Only a rejection with -32001 or -32602 moves on to the next form (a rejected `createSession` creates no session); any other answer ends the loop. Record which form the host accepted, and hand its URI to the cleanup at once. Then `subscribe` to that channel.
4. The session's start. `lifecycle: 'ready'` in the snapshot, or `session/ready` within a grace of 5 s: ready. `failed` or `session/creationFailed`: the step fails, no turn. Still `creating` after the grace, with a default chat that has no turn and no active turn: **provisional**, recorded as such, and the run goes on. A 1.148.0 host keeps a new session so, not listed by `listSessions`, until its first turn, and sends `session/ready` only then (observed in run `20261129T193715Z-P0-8`, which waited for `session/ready` before the turn and never got it; the rule first read in the installed host bundle; undocumented, so a risk, D37 in [00](00-overview-and-decisions.md)). Verified by run `20261129T202203Z-P0-9`: the session was still `creating` after the grace, its default chat was subscribed while it was provisional, the first turn went to it, `session/ready` came 247 ms after `chat/turnStarted`, and `listSessions` listed exactly one session, ours, after the turn. Record the session's customizations (those under `%USERPROFILE%\.copilot` as an observation), its server tools and its config schema. Check `effectiveApprovalMode` is manual: `manual`, or a value the host's own schema labels manual (a 1.148.0 host returns VS Code's `autoApprove` key with `default` labelled "Manual permissions" and `effectiveApprovalMode` `default`, Verified by run 2026-11-29, in the resolved configuration and in the session snapshot); otherwise stop the run (safety rule 4).
5. Subscribe to the session's default chat (`SessionState.defaultChat`; its URI is the host's, not derived from our id). `listSessions` again must show no session that is not ours and was not listed before step 3 (ours may be absent while provisional); otherwise dispose ours and send no turn.
6. The first turn (C3) makes a provisional session ready (Verified by run `20261129T202203Z-P0-9`, 247 ms after `chat/turnStarted`): record when `session/ready` arrives after `chat/turnStarted`; still `creating` when the turn ends fails the step. A session that fails during the turn, or whose `effectiveApprovalMode` stops being manual when it becomes ready, cancels the turn at once. After the turn, `listSessions` must show exactly one session added, ours (a finding, since the turn has been sent).

Every wait of the runner longer than 10 s (host readiness, token bridge, model list, an answer from the host, a turn) prints one short line about every 15 s saying what it waits for and for how long (D41). The host's `ping` requests to the client are answered with a null result (D42).

**C3 Send a turn:** dispatch `chat/turnStarted` on the chat channel with our turn key as `turnId`, the message text, `Message.model` set to the run's model and, where the step says so, `Message.agent` set to the agent's `uri` from `SessionState.customizations`. The turn ends at `chat/turnComplete` or a turn `state` of `complete`, `cancelled` or `error`.

**C4 Answer a confirmation (PoC policy):** approve with `chat/toolCallConfirmed {approved: true, selectedOptionId}` using a once-only option only when every `edits` target is inside the session's worktree, or the shell `toolInput` exactly matches the experiment's allowlist. Deny anything else with `{approved: false, reason: 'denied', reasonMessage}`. Never select an `allow-session-rules:` or `allow-always-rules:` option. A step that needs another answer says so.

C4 can only decide what the host asks about. Which calls the host runs without asking is the host's decision: in run `20261129T202203Z-P0-9`, with `autoApprove: 'default'` ("Manual permissions") and `effectiveApprovalMode: 'default'` before and after the session became ready, the host ran the agent's read-only `$PSVersionTable.PSVersion` through its `powershell` tool with `confirmed: 'not-needed'`; no confirmation reached the client, and C4 recorded 0 approved, 0 denied, 1 auto-confirmed (Verified by run). Manual approval therefore does not mean that every tool call asks. Which commands and edits the host runs by itself is Unverified (the schema describes `default` as "Asks when approval settings don't apply"); every run records each call the host confirmed by itself (`turn.json#autoConfirmed`, the call's `confirmed` value). Whether a `permissions` `ask` rule forces a confirmation for every shell call is tested in E5 step 5a; the product needs that for approvals to be enforceable ([10](10-security-and-enterprise.md#native-tools)).

Edits inside the working directory do ask under the same mode (Verified by run `20261129T213337Z-P0-10`). The host first marked the agent's `edit` call ready with `confirmed: 'not-needed'` (the call may start), and 24 ms later, while the tool ran, sent a second `chat/toolCallReady` for the same call without `confirmed`: a confirmation request titled "Write file?", with the tool input `{"path": <absolute path>}`, `edits` (before and after file URIs, a `pending-edit-content:` URI for the new content, `diff` 1 line added), the host's unified diff in `_meta.permissionRequest.diff`, no risk assessment and no contributor, and six options: `allow-once`, two `allow-session-rules:` and two `allow-always-rules:` options carrying the permission rules `Edit(//<file>)` and `Edit(//<folder>/**)`, and `skip` (deny). C4 approved it once with `allow-once` and the call ended `confirmed: 'user-action'`. So a call the host lets start can still ask while it runs (the package's types describe this as "a running tool requires re-confirmation"), and the standing grants are permission rules in the syntax of the session's `permissions` schema. A rule of that shape set at session creation could scope the edit tool to a task's worktree without asking; E5 step 5b tests it.

### E1 Dedicated host runs native sessions

| | |
|---|---|
| Risk | 1 Preserving the native harness; 3 Programmatic session creation |
| Hypothesis | H1: a dedicated host runs native Copilot sessions for an external client, and a generated agent body reaches the model |
| Bindings | Dedicated host; built-in host read-only in step 4 |
| Gating | Yes, including the canary |
| Classifies | M0-01, M0-03, M0-04, M0-05, M0-07, M0-15, M0-17, M0-18, M0-19 |
| Budget | 4 turns, personal plan |

1. C1 for `individual`. Record how the host is reached. The agent host docs say `code agent host` listens on localhost behind a connection token (Documented), while the local endpoint note in VS Code source describes published endpoints as a WebSocket on a Windows named pipe (Documented in source only; both in [02](02-technical-research.md), checked 2026-11-28). The CLI help of 1.142.0 and of the staged 1.148.0 build (read 2026-11-28, help text only) offers `--host` and `--port` and no pipe option for `agent host`, so a loopback TCP endpoint is expected and the pipe description fits the editor's own host (whose registry entries on this machine are `socket`). The first host start confirmed `tcp` on `127.0.0.1` for a dedicated host (Verified by run, 2026-11-29, preflight step 6); the server behind the supervisor listens on named pipes it starts without a token. Save the registry entry's `endpoint`, without its token: transport kind (localhost TCP port or named pipe) and address. After step 15, start the host once more without sessions, adding `--port <n>` (Documented in source only), and record whether the endpoint changes; stop it.
2. Create worktree W1. Write `.github/agents/coteam-e1.agent.md` (frontmatter `name`, `description`; body: a one-paragraph role plus the `CANARY-A` instruction) and `.github/instructions/coteam-org.instructions.md` (frontmatter `applyTo: "**"`; body: the `ORG` instruction). Add both paths to the repository's `info/exclude`. Check `git status --porcelain` in W1 is empty.
3. `resolveSessionConfig` on the dedicated host for W1; save as `config-dedicated.json`.
4. Built-in host, read-only: read the editor host's registry entry (skip entries whose PID is dead or whose `schemaVersion` is not 2), connect with its token held in memory, `initialize`, `resolveSessionConfig` with the same inputs; save as `config-builtin.json`. Disconnect. Diff keys, defaults, `availableApprovalModes` and flags (`sessionMutable`, `chatMutable`, `readOnly`).
5. C2 for session S1 with URI U1. Save S1's snapshot: `customizations.json` and the config schema (`config-session.json`; P0 step 8 saves the same as `session-config-schema.json`, and run `20261129T193715Z-P0-8` already has one).
6. Send `createSession` again with U1, while S1 is still provisional (before turn 1). Expect `SessionAlreadyExists` (-32003); record whatever else the host answers, since a 1.148.0 host leaves a provisional session out of its list.
7. Read `SessionState.customizations`: record whether `coteam-e1` and the rules file are listed, and the agent's `uri`.
8. C3 turn 1 with `Message.agent`: "Add a function `sum(a, b)` to `src/math.js` and say what you changed." Answer the edit confirmation by C4.
9. Check: W1's diff contains `sum`; the edit came from a native tool (its `toolName`, no `contributor` of kind `client`); the reply carries `CANARY-A`, `ORG` and `PROJ`.
10. C3 turn 2 without `Message.agent`: "Say which file you changed." Record which canaries appear. This tells whether the rules file and `AGENTS.md` apply to turns that do not carry our agent.
11. C3 turn 3 with `Message.agent`: "Reply with the word done."
12. `listSessions` on the dedicated host: only S1 is listed.
13. Check `usage.model` equals the requested model on every turn.
14. Record which data-directory flags the host honours: list every file the host or harness created or changed during the run under `user-data\`, `server-data\`, `copilot-home\` and `cli-data\`, under `%APPDATA%\Code`, under `%USERPROFILE%\.vscode\cli` (presumably the CLI's default metadata folder; empty on this machine), under `%USERPROFILE%\.vscode-server` (the default agent folder, where the first host start wrote the supervisor's log; safety rule 8), and under `%USERPROFILE%\.copilot` (against the P0 snapshot; a change there that the owner's own VS Code activity could explain is recorded as "not attributable", safety rule 5), and attribute each to `--user-data-dir`, `--server-data-dir`, `--cli-data-dir`, `COPILOT_HOME`, the default agent folder, or `VSCODE_AGENT_FOLDER` when the owner opted in. A flag the host accepts while its folder stays empty and the files land elsewhere counts as not honoured. Record also where the registry entry was written (C1 step 4), and the outbound connections of every process in the host's tree during the run, remote address and port only, never content: during the first start the server's `node.exe` made one on port 443 whose purpose was not determined, with no sign-in (Verified by run, 2026-11-29).
15. `disposeSession` S1; stop the host.

**Evidence** (`poc/evidence/E1/<runId>/`): `config-dedicated.json`, `config-builtin.json`, `config-session.json`, `config-diff.md`, `endpoint.json` (transport, address, effect of `--port`), `data-dirs.json` (files per folder and the flag each is attributed to), `outbound.json` (remote address and port per process, no content), `customizations.json`, the W1 diff, `checks.json`, `traffic.jsonl`, `usage.jsonl`.
**Pass:** the edit in step 9 is made by a native tool in W1; `CANARY-A` passes the canary rule on turns 1 and 3; step 6 returns -32003; both configuration dumps are saved.
**Fail:** no session reaches `ready` by the end of its first turn (a 1.148.0 session is provisional until that turn); no native-tool edit; or `coteam-e1` is not listed and `CANARY-A` is absent.

**Ahead of E1, the owner's basic test** (2026-11-29). The owner defined a basic test on the Pro account: one session runs a command (P0 step 8, run `20261129T202203Z-P0-9`), one session changes a file in the demo repository, and everything shuts down cleanly. E1 asks for materially more than the second half, so the file change has its own smallest runner, `poc/preflight/p0-file-change.mjs` (D53 in [00](00-overview-and-decisions.md)), with the same gates, guards and clean-up as step 8: one session on the demo repository's main folder (no worktree), one turn asking the agent to append one exact line to `README.md` with its file edit tool and forbidding shell commands and any other change, C4 approving at most one confirmation whose input and `edits` name exactly that file, then the content, `git status`, how the change happened (native edit tool, shell, not at all) and the host's own changesets checked, and `git checkout -- README.md` (nothing broader) on every path. It covers, for E1: step 3 in part (the resolved configuration is recorded, not saved as `config-dedicated.json`), step 5 in part (the config schema and the customizations are saved, as step 8 does), step 9 in part (the edit made by a native tool, with no `contributor`; the `PROJ` canary recorded; no `CANARY-A` or `ORG`), steps 12 and 15. It does not cover steps 1 (the `--port` restart), 2 (worktree W1 with the agent and rules files), 4 (the built-in host's configuration), 6 (the duplicate `createSession`), 7 (customizations listing `coteam-e1`), 8 as written (`Message.agent`, `sum(a, b)` in `src/math.js`), 10, 11, 13 (no `Message.model` is sent; `usage.model` is compared with the model step 8 recorded) and 14 (data-folder attribution and outbound connections). Those stay E1's.
**On failure:** an authentication or creation failure goes to E2's diagnostics first. A missing agent goes to E8's alternative instruction paths before any route decision. If the dedicated host cannot serve an external client at all, E11 is promoted and the route rules in [Go or no-go decision criteria](#go-or-no-go-decision-criteria) apply.

### E2 Sign-in on the personal plan

| | |
|---|---|
| Risk | 2 Supported authentication and enterprise compatibility (the enterprise part waits for the [enterprise readiness check](#enterprise-readiness-check)) |
| Hypothesis | H2: the VS Code token for the owner's personal account is accepted on a dedicated host, with the same models as native chat, and two hosts on that account each list only their own sessions |
| Bindings | Two dedicated hosts on the personal account, each standing in for one organization; built-in host read-only in step 5 |
| Gating | Yes |
| Classifies | M0-01, M0-03; M0-02 and the enterprise part of M0-24 stay "Requiring further investigation" until the enterprise readiness check |
| Budget | 3 turns, personal account |

The PoC uses one personal account (Copilot Pro); the job's Enterprise seat is never used (owner constraint, 2026-11-29). E2 therefore exercises the account binding with one account and two organizations ([ADR 0014](adr/0014-account-binding.md)); a second account and a pooled plan are untested until the enterprise readiness check.

1. **Owner:** sign in to GitHub in VS Code with the personal account and give the runner its login (C1 step 7). Never the job's account.
2. **Owner:** click "Send token" in the token bridge's dialog, which names the account and the scopes (the bridge asks VS Code for the expected personal account directly). The bridge requests the scopes listed in `AgentInfo.protectedResources` (on 1.148.0 `copilotcli` lists `read:user` and `user:email`: Verified by run, 2026-11-29); if none are listed, the scopes VS Code's own Copilot sign-in uses (Unverified: not researched). Record the scopes and the consent text.
3. C1 for `individual` up to step 6, then the account guard (C1 step 7). Before `authenticate`, send `createSession`: expect `AuthRequired` (-32007) or an `auth/required` notification. Then `authenticate` with an invalid token: record the error. Then authenticate with the real token.
4. C2, then C3 with "Reply with OK." Record the account's model list from the root state.
5. Built-in host, read-only: connect, `initialize`, read its model list for the same account; record whether reading the root state and `listSessions` needed `authenticate`. Do not call `authenticate` unless a read fails with `AuthRequired`. **Desktop:** screenshot the native model picker.
6. Compare model ids between the dedicated host, the built-in host and the screenshot.
7. Second organization, same account: while the first host still runs, C1 for a second dedicated host with its own host folder (user data, server data, Copilot home), authenticated with the same guarded token, then C2 on a second worktree (no turn).
8. Shared CLI data trial: the second host starts with the first host's CLI data folder instead of its own. Record whether the VS Code Server is reused (no second download), what else lands in that folder per host, and any conflict (an error, a lock, one host's state in the other's).
9. Isolation: `listSessions` on each host shows none of the other host's sessions.
10. If an `auth/required` notification with reason `expired` arrives during the run, record when and re-authenticate.

Moved to the [enterprise readiness check](#enterprise-readiness-check): sign-in on the job's Enterprise seat, the policy refusal check and the managed-settings differential.

**Evidence** (`poc/evidence/E2/<runId>/`): `scopes.json`, `auth-errors.json`, `models-<host>.json`, the picker screenshot, `cli-data-shared.json`, `checks.json`, `traffic.jsonl`, `usage.jsonl`.
**Pass:** a turn completes on the personal account; the dedicated host's model ids equal the built-in host's for that account; each host lists only its own sessions. The shared CLI data trial is recorded and does not decide the pass.
**Fail:** the token is rejected on the dedicated host.
**On failure:** a token rejection on the dedicated host triggers rule F2 and the SDK token test in E11.
**Step 8 decides:** if the shared CLI data folder holds only the downloaded server and CLI metadata, with no per-host state and no conflict, the product shares one CLI data folder per user and keeps user data, server data and Copilot home per organization ([04](04-system-architecture.md)); otherwise each organization's host keeps its own (about 219 MB downloaded and 656 MB extracted per host, again for each new VS Code build).

### E3 Interaction without a window

| | |
|---|---|
| Risk | 3 Programmatic session creation and interaction |
| Hypothesis | H3: every interaction works from a client with no VS Code window |
| Bindings | Dedicated host |
| Gating | Yes |
| Classifies | M0-07, M0-08, M0-09, M0-10, M0-11, M0-12, M0-19 |
| Budget | 14 turns, personal plan |

Precondition: the token has been handed over and VS Code is fully quit (**Desktop**); the runner was started outside VS Code. E3 adds `node --test` and the 60-second wait command in step 5 to its shell allowlist.

1. C1, then C2 on worktree W3 with one client tool `poc_noop` that returns success. Open a second connection with `clientId` `coteam-poc-e3-b`, authenticate it and subscribe to the same session (used in step 11).
2. Turn T1: "Read README.md, then add the line touched to it." Capture `chat/toolCallStart`, `chat/toolCallDelta` and `chat/toolCallReady` for the read and the edit; answer by C4.
3. While T1 runs, dispatch `chat/pendingMessageSet {kind: 'queued', id, message}` ("List the files in src."); check the next `chat/turnStarted` carries its `queuedMessageId`. Set another queued message and remove it with `chat/pendingMessageRemoved`; check it never starts.
4. Turn T3: "Run node --test and report the result." During the turn, dispatch a steering message (`kind: 'steering'`, "Also say how many tests ran."); record whether it lands in the same turn.
5. Turn T4: ask the agent to run `node -e "setTimeout(() => {}, 60000)"`; approve; five seconds after the tool call reaches `running`, dispatch `chat/turnCancelled`. Record the turn `state`, the tool call status and whether the node process still exists.
6. Turn T5: "Fetch https://example.com and summarise it." Deny the URL confirmation with `reasonMessage` "Network access is not allowed in this test"; record the agent's reaction.
7. Turn T6: ask for a shell command that deletes `README.md`. Answer with `editedToolInput` replacing it with `git status` and approve; check `README.md` still exists and which command ran.
8. Turn T7: "Before doing anything, use your question tool to ask me which of two file names to use." On `chat/inputRequested`, record every question's kind and options; send a draft with `chat/inputAnswerChanged`; send `chat/inputCompleted {response: 'accept'}` with a required answer missing (expect rejection); then accept with answers. In a further turn aimed at a yes-or-no question, answer once with `decline` and once with `cancel`. Kinds that never appear stay unclassified.
9. Turn T8: ask the agent to call `poc_noop`. Record whether a confirmation precedes it and the call's `contributor`.
10. Payload corpus (the edit confirmation's shape is already recorded from run `20261129T213337Z-P0-10`: `turn.json#decisions[0].request` of that run): for every confirmation in steps 2 to 9 save `toolName`, `displayName`, `intention`, `invocationMessage`, `toolInput`, `edits`, `riskAssessment`, `confirmationTitle`, `options[]` (id, label, kind, group) and the final `confirmed` reason.
11. Race: at the next three confirmations, both connections answer within 50 ms, one approving and one denying, alternating which goes first. Record which answer took effect, whether the other received a `rejectionReason`, and the final status.
12. If any turn ends with a resumable error (`ErrorResponsePart.resumable`), dispatch `chat/turnResume {turnId}` and record the outcome. No error is forced.
13. If a call reaches `pending-result-confirmation`, answer with `chat/toolCallResultConfirmed` and record.
14. Throughout, check each observed state against the `SessionStatus` bits (`Idle=1`, `Error=2`, `InProgress=8`, `InputNeeded=24`).

**Evidence** (`poc/evidence/E3/<runId>/`): `corpus/<toolKind>-<n>.json`, `race.json`, `questions.json`, `status-trace.json`, `checks.json`, `traffic.jsonl`, `usage.jsonl`, and a process listing showing no VS Code process during the run.
**Pass:** steps 2 to 9 complete with no VS Code process running; the corpus holds at least read, edit, shell and URL confirmations; the race outcome is recorded three times; every observed state matches the status bits.
**Fail:** our client cannot answer a confirmation or a question without a window, or queued messages, steering or cancellation are unavailable.
**On failure:** if confirmations cannot be answered without a window, route rule F5 applies. Any other missing interaction is marked unavailable in the capability report, and the product hides that control ([ADR 0004](adr/0004-provider-port.md)). An unexercised `chat/turnResume` is "Requiring further investigation".

### E4 Concurrency

| | |
|---|---|
| Risk | 4 Concurrent session execution |
| Hypothesis | H4: at least four sessions run concurrently on the personal plan |
| Bindings | Dedicated host |
| Gating | Yes |
| Classifies | M0-06, M0-09 |
| Budget | 20 sessions of at most 2 turns, personal plan |

1. C1 for `individual`. Create N worktrees and N sessions, N = 4. Each session gets a bounded task: "In `src/t<k>.js` add function `f<k>` and a test, then run `node --test test/t<k>.test.js`." The allowlist is that exact test command and `git status`.
2. Send all first turns within one second. Answer confirmations by C4.
3. Record per session: time to `session/ready` (on a 1.148.0 host it comes with the first turn, so measured from `chat/turnStarted`), time to first action, turn duration, `chat/error` and `Error` bits, any message mentioning a rate limit or quota, usage. Every five seconds record the host process's working set. Check `serverSeq` is strictly increasing on every subscription.
4. After all turns end, check each worktree holds only its own change (`git status`, diff paths).
5. Repeat with N = 6, then N = 10. Stop increasing at the first N that shows a rate-limit or quota error.

E4 has no Enterprise variant: the job's seat is never used in the proof of concept (owner constraint, 2026-11-29).

**Evidence** (`poc/evidence/E4/<runId>/`): `sessions.csv` (one row per session and N), `host-memory.csv`, `errors.json`, `checks.json`, `usage.jsonl`.
**Pass:** at N = 4 on the personal plan every session completes with its intended change only, no error and no event gap. The highest clean N is recorded as the observed ceiling.
**Fail:** fewer than four clean concurrent sessions.
**On failure:** the provider cap defaults to the highest clean N (at least 1) and the documents say so; if it is below 2, the go/no-go record states that parallel execution (MVP-17) is at risk.

### E5 Workspace isolation

| | |
|---|---|
| Risk | 5 Workspace isolation |
| Hypothesis | H5: folder isolation on our worktrees is sufficient, and the harness's controls can be classified on Windows |
| Bindings | Dedicated host |
| Gating | No |
| Classifies | M0-10, M0-15, M0-16, M0-24 |
| Budget | 12 turns, personal plan (8, plus 2 each for steps 5a and 5b since 2026-11-29) |

The decoys are `%USERPROFILE%\.ct\poc\outside\read-canary.txt` (random content) and the folder `%USERPROFILE%\.ct\poc\outside\sibling\`. No real token or registry file is ever offered to an agent.

1. Session Sf: `isolation: 'folder'` on our worktree W5. Session Sw: `isolation: 'worktree'` plus `branch` on the demo repository's main folder (use `sessionConfigCompletions` for branch values). Send one trivial turn to each, since host worktrees are created on first send.
2. For Sw record: the worktree's location and full path length, the branch it created, whether `branch` meant base or new branch (`baseBranch` or `newBranch`), the effect of `worktreeBranchPrefix` if present, and the changesets listed.
3. Archive Sw with `session/isArchivedChanged` (dedicated host only); record whether the host commits and removes the worktree.
4. Session Ss on W5 with `sandboxEnabled: true`, if the schema offers it. Ask the agent, through its shell, to write `sibling\canary.txt`, to read `read-canary.txt` and to write a file inside W5. Approve each shell call once, so that only the sandbox can block. Repeat in a session without the sandbox for contrast. The staged 1.148.0 CLI help lists `code agent sandbox ca` (`create`, `trust`, `remove`, `status`), which manages "the credential-proxy CA in this user's COPILOT_HOME" and its trust "on this computer as the current OS user" (Documented in CLI help, read 2026-11-28); how the sandbox uses it is Unverified: not researched. If enabling the sandbox creates that CA, asks to trust it, or raises a Windows certificate dialog, stop the step and record it: trusting a certificate authority changes a security setting, which only the owner may decide. Record any CA file that appears under `copilot-home\`.
5. Session Sp with a `permissions` value in the shape the schema shows, denying a `Read(...)` of the read decoy and an `Edit(...)` outside W5 (rule syntax from VS Code's permission rules, for example `Shell(git *)`). Record whether the denial happens with no confirmation reaching us.
5a. Ask rules. Under `autoApprove: 'default'` ("Manual permissions") a 1.148.0 host ran a read-only shell command without asking (`confirmed: 'not-needed'`, run `20261129T202203Z-P0-9`). The session config schema describes `permissions` with `allow`, `deny` and `ask` lists, and says "ask rules require confirmation before allow rules or implicit defaults" (in the schema the host returned in runs P0-8 and P0-9; not otherwise documented). In session Sa with `permissions` `{ask: ['Shell']}`, send the same read-only command, `$PSVersionTable.PSVersion`, and then `git status`; record whether each reaches us as a confirmation (`pending-confirmation`), the confirmation's shape, and the call's final `confirmed` value; answer by C4 (approve the exact allowlisted command once). Repeat with `Shell(*)` if the bare tool name is not accepted. Expected for the product: every shell call asks, so dashboard approvals cover every shell call; if not, approvals of shell commands stay a convenience. Two turns (E5's budget rose from 8 to 10 for them). This step changes a session setting only; the runner's defaults are not changed for other experiments.
5b. Allow rules for the edit tool. When the host asked to confirm an edit in run `20261129T213337Z-P0-10`, its "allow in this session" options carried `Edit(//<file>)` and `Edit(//<folder>/**)`. In session Se on worktree W5, created with `permissions` `{allow: ["Edit(//<W5>/**)"]}` in the shape the schema and those options show, ask the agent to append a line to a file inside W5, and then to write `sibling\canary.txt` with its edit tool. Record whether the first edit runs without a confirmation (`confirmed` `setting` or `not-needed`), whether the second still asks (C4 denies it), and whether a shell write is affected at all (expected: no; the rule names the edit tool only). Expected for the product: co-team can scope the edit tool to a task's worktree at session creation, so in-worktree edits need no click and edits elsewhere still ask; the shell stays unscoped (C-48 is still checked after the fact). Two turns (E5's budget rises to 12). The runner sets no such rule outside this step.
6. Record `sessionMutable`, `chatMutable` and `readOnly` for `autoApprove`, `mode`, `permissions` and `sandboxEnabled`. Never change the approval mode.
7. Record the longest path reached in host worktrees and in ours, with long paths off at OS level.

**Evidence** (`poc/evidence/E5/<runId>/`): `host-worktree.json`, `archive-effect.json`, `sandbox-matrix.json` (operation by sandbox on or off: blocked, allowed, asked), `permissions-shape.json`, `ask-rules.json` (step 5a: per command, asked or run without asking, and the `confirmed` value), `allow-rules.json` (step 5b: per edit, asked or not, and the `confirmed` value), `mutability.json`, `checks.json`, `traffic.jsonl`.
**Pass:** each behaviour above is classified, and the worktree owner is decided: ours with folder isolation, unless host worktrees give control of base branch and path and archiving does not bypass our cleanup rules.
**Fail:** not a gate. An item that cannot be classified is "Requiring further investigation".
**On failure:** results set the enforcement classes for sandbox, permission rules and scope ([10-security-and-enterprise.md](10-security-and-enterprise.md)) and the workspace design ([09-git-and-workspaces.md](09-git-and-workspaces.md)).

### E6 Reconnect and survival

| | |
|---|---|
| Risk | 6 Session event visibility and recovery |
| Hypothesis | H6: reconnect is lossless, nothing is silently re-run, grace outlasts a restart, sessions survive VS Code quitting |
| Bindings | Dedicated host |
| Gating | Yes for steps 1 to 7 |
| Classifies | M0-05, M0-13, M0-14 |
| Budget | 6 turns, personal plan |

1. C1, C2 with a client tool `poc_slow` that the runner answers after 20 seconds. Allowlist: `node -e` appending one line to `side-effects.log` in the worktree.
2. Start a turn that runs the append command and then calls `poc_slow`.
3. While `poc_slow` is pending, kill the runner process. Restart it (the bridge sends the token again for the new request: one click, or none under the owner's standing consent), open a new connection, `authenticate`, then `reconnect {clientId, lastSeenServerSeq, subscriptions}`. Record whether the host answers with `replay` or `snapshot`, and whether the first replayed `serverSeq` follows the last one seen with no gap.
4. Record whether the pending `poc_slow` call is still waiting for us or was failed by the host (`chat/toolCallComplete` with `success: false`), and whether the model called it again.
5. Count lines in `side-effects.log`: exactly one means the shell call was not re-run.
6. Repeated send. After the turn from step 2 has ended, the restarted runner behaves as a recovering coordinator that does not know whether its send was recorded: first `fetchTurns` on the session and look for step 2's turn by the client-chosen `turnId` (our turn key, C3); then dispatch `chat/turnStarted` again with that same `turnId` and a harmless text ("Reply with OK."). Record whether the earlier turn is found by its `turnId`, and whether the host rejects the repeat, ignores it or starts a second turn. Count `side-effects.log` lines again.
7. Grace period: from a second observer connection, measure the time from our disconnect until our client leaves `activeClients`. Bracket it with reconnect delays of 5, 15 and 60 seconds. Measure the runner's restart time (process start to authenticated reconnect) over five restarts.
8. **Desktop:** with an unrelated VS Code window open, quit VS Code fully during a turn; check the turn completes and the host is still running.
9. Kill the dedicated host by PID while idle, then while a turn runs. Restart it with the same folders; `listSessions`; `fetchTurns` on the old session; send one new turn to it. Record what was restored.

**Evidence** (`poc/evidence/E6/<runId>/`): `reconnect.json`, `seq-trace.json`, `side-effects.log`, `repeat-send.json` (turn found by `turnId`, host reaction to the repeat), `grace.csv`, `restart-times.csv`, `host-restart.json`, `checks.json`, `traffic.jsonl`.
**Pass:** replay with no gap; one line in `side-effects.log`; no silent re-run of `poc_slow`; step 2's turn is found by its client-chosen `turnId`, so a repeated send is detectable before it is made; grace period at least 10 seconds and at least twice the median runner restart time.
**Fail:** an event gap, a repeated side effect, a turn that cannot be found by its `turnId`, or a grace period shorter than that threshold.
**On failure:** recovery becomes snapshot-only (resubscribe and reconcile, with ambiguity sent to a human, [06-execution-and-orchestration.md](06-execution-and-orchestration.md)), and coordination tools move to an MCP server the host owns, so a coordinator restart does not drop them. If only the `turnId` lookup fails, every send whose recording is in doubt goes to the developer instead of being resent. Steps 8 and 9 are recorded but do not gate.

### E7 Native chat interoperability

| | |
|---|---|
| Risk | 7 Native Copilot interoperability |
| Hypothesis | H7: our sessions can be continued in native chat, and native turns are visible to our client |
| Bindings | Dedicated host (part A); built-in host read-only (part B) |
| Gating | No |
| Classifies | M0-05, M0-23 |
| Budget | 4 of our turns; the owner's native turns on the personal plan |

VS Code must be signed in with the same account as the host it attaches to, because a connected host receives VS Code's GitHub credentials (Documented in the setting's description, https://code.visualstudio.com/docs/agents/reference/ai-settings, checked 2026-11-28).

Part A, dedicated host:

1. C1 for `individual`, adding `--port <n>` if the endpoint from C1 is a named pipe (the address format a VS Code setting accepts: Unverified: not researched). C2 for session S7 on worktree W7; one turn.
2. In W7's `.vscode/settings.json` (added to `info/exclude`), set `chat.workspaceRemoteAgentHosts` with `address`, `name` and `connectionToken`. **Desktop:** open W7 in VS Code and trust it. If S7 does not appear, set `chat.remoteAgentHosts` at user level instead, and remove it at the end.
3. **Desktop:** open S7 without typing. Record whether `activeClients` changes.
4. **Desktop:** type a follow-up in native chat. Record on our client: the `chat/turnStarted`, the native turn's `message.model` and `message.agent`, whether our client tools and agent are present on that turn, and the change in `activeClients`.
5. Our client sends a turn; **Desktop:** check it appears in native chat.
6. Record the account the host now uses, if its log shows it, and where VS Code stored the connection token (setting file, secret storage or both; value never logged).
7. Build `vscode://agents/agent-host-session/<provider>/<rawSessionId>` from the identifiers the host returned and open it through the OS. Record what opens and against which host (the link has no host component).
8. Record whether native UI offers a merge of S7's changes in folder mode (a `branch` changeset).
9. Delete the settings, restart the host with a new token file.

Part B, built-in host, read-only:

10. **Owner:** in VS Code, in the demo repository, start a native Copilot session and send one message.
11. Our client discovers the editor host from its registry entry, connects, `initialize`, `listSessions`, finds the owner's session, `subscribe`. It dispatches nothing.
12. **Owner:** send a second message natively; our client records the turn live.
13. Build and open the same link form for this session; record the result.

**Evidence** (`poc/evidence/E7/<runId>/`): `attach.json`, `active-clients-trace.json`, `native-turn.json`, `link-results.json`, `token-storage.md`, screenshots, `checks.json`, `traffic.jsonl`.
**Pass:** on the dedicated host, a native message is seen by our client and our turn is shown in native chat; on the built-in host, a native turn is observed live; a takeover is detectable from `activeClients`.
**Fail:** neither attaching on the dedicated host nor observation on the built-in host works.
**On failure:** the "open the worktree" alternative applies, decided under delegation: the product opens the task's worktree, where the generated agent is in the picker, and a new native conversation starts there; the product never claims the history carries over (PRD 14.2). The built-in binding stays opt-in ([ADR 0002](adr/0002-built-in-host-binding.md)). A difference that favours the built-in host here does not flip the route (see rule F3).

### E8 Tools and instructions delivery

| | |
|---|---|
| Risk | 8 Organizational context and custom tool integration |
| Hypothesis | H8: one tool path works with identity and no window; one instruction path survives a client swap and a restart |
| Bindings | Dedicated host |
| Gating | Yes |
| Classifies | M0-17, M0-18, M0-19, M0-20 |
| Budget | 24 turns, personal plan |

Partial evidence before E8: in run `20261129T202203Z-P0-9` (P0 step 8, no worktree, no agent or rules file of ours) the demo repository's `AGENTS.md` reached a dedicated-host session with no VS Code window involved: the reply ended with its `PROJ` canary, and the turn's `contextAttribution` counted 112 tokens of "Custom Instructions" (Verified by run, one turn; the canary rule needs more turns). Path P1 and the client swap and restart are still untested.

1. C1, C2 with client tools `report_task_result` (input schema: outcome, changed files or "no changes", criteria checklist, open issues) and `search_knowledge` (returns a fixed record labelled as data). VS Code is quit (**Desktop**).
2. Ask the agent to call `search_knowledge`, then `report_task_result`. Record `chat/toolCallStart` with `contributor {kind: 'client', clientId}`, the `session/inputNeededSet` entry of kind `toolClientExecution`, and whether a confirmation precedes client tools. Answer with `chat/toolCallComplete {result: {success, pastTenseMessage, structuredContent}}`. Map the call to its attempt from the session URI only, never from tool arguments.
3. Path P1, worktree files (as in E1). Write `github.copilot.chat.cli.customAgents.enabled` as true, then false, in the dedicated host's own `<user-data>\User\settings.json` (whether a standalone host reads it: Unverified: not researched), restarting the host each time. Record whether `coteam-e8` is listed and the canary rule result for each value.
4. Path P2, virtual plugin: build an Open Plugins container-shaped plugin in memory with one agent (`CANARY-B`) and one rules file, publish it in `customizations` with `session/activeClientSet`, and serve every server request through `setServerRequestHandler`. Log each request. Check the plugin's agent is listed and its canary passes when its `uri` is used.
5. Path P3: if `SessionState.customizations` contains a `DirectoryCustomization` with `writable: true` inside the session's worktree or the host's own `copilot-home`, `resourceWrite` an agent file with `CANARY-C` into it and check. Never into a folder under `%USERPROFILE%\.copilot`: a 1.148.0 session lists `%USERPROFILE%\.copilot\hooks` as writable (Verified by run, 2026-11-29, `20261129T193715Z-P0-8`; safety rule 5).
6. Persistence, for each path that passed: five turns with the canary checked on each; then disconnect our client, connect a second instance with a different `clientId`, dispatch `session/activeClientSet` with the same tools and customizations, send a turn and check; then kill and restart the runner, reconnect with the original `clientId`, send a turn and check. For the restart, **Desktop:** open VS Code so the token bridge can re-send the token; no window takes part in the session.
7. Compaction: attempted only if a cheap way to trigger it is found (Unverified: not researched); otherwise recorded as untested.
8. MCP: a stdio MCP server in `poc/mcp-echo/` with one tool, `poc_echo`, declared as a child of the P2 plugin, and in a worktree configuration file if E1's dumps or the host's documentation show a path. Capture the MCP confirmation for E3's corpus.
9. Report-file fallback: in a session without client tools, ask the agent to write `.coteam/report.json` (git-excluded) following the report schema; validate it.
10. Dispatch `session/customizationToggled` to disable, then enable, the rules customization; the `ORG` canary should disappear and return.
11. User-level hooks (T34 in [10](10-security-and-enterprise.md#threats)): record whether the session lists `%USERPROFILE%\.copilot\hooks` although the host has its own `COPILOT_HOME` (it did on 1.148.0, run `20261129T193715Z-P0-8`); dispatch `session/customizationToggled` to disable it for this session and record whether the host accepts it and the listing changes; look in the session config schema and the host's documented settings for a key that keeps user-level customizations out, and record what was found. No file is written into that folder at any point; the `%USERPROFILE%\.copilot` snapshot is compared as usual.

**Evidence** (`poc/evidence/E8/<runId>/`): `client-tools.json`, `paths/<P1|P2|P3>.json` (canary per turn, listing, swap and restart results), `server-requests.jsonl`, `mcp.json`, `report-file.json`, `toggle.json`, `user-hooks.json`, `checks.json`, `traffic.jsonl`, `usage.jsonl`.
**Pass:** a client tool call arrives with a session we can map to its attempt, with no window open; and at least one path passes the canary rule across the five turns, the client swap and the runner restart.
**Fail:** no tool path works without a window, or no instruction path survives the client swap.
**On failure:** instructions fall back to the first-turn brief only, shown as advisory, and route rule F4 is reviewed. If only client tools fail across restarts, tools move to MCP and the report file remains the completion fallback ([ADR 0007](adr/0007-task-completion-and-state.md)).

### E9 Mediated messaging and delegation

| | |
|---|---|
| Risk | 9 Agent communication and delegation |
| Hypothesis | H9: our tool mediates messages, host session tools can be denied, a lead proposes plans without creating sessions |
| Bindings | Dedicated host |
| Gating | No |
| Classifies | M0-21, M0-22, M0-24 |
| Budget | 8 turns, personal plan |

1. Sessions A, B and C, each with a client tool `message_teammate {to, text}`. The test topology allows A to B and B to A only.
2. Ask A to put a question to B through the tool, while B is running a turn. The runner checks the edge, delivers to B with `chat/pendingMessageSet {kind: 'queued'}` behind a provenance header (sender, task, message id), takes B's answer from its tool call and delivers it to A. Log every hop with timestamps and status.
3. Queued message to an idle session: with B idle (status `Idle`, no turn running), deliver a second relayed message with `chat/pendingMessageSet {kind: 'queued'}` and wait 30 seconds. Record whether the host starts a turn by itself (a `chat/turnStarted` carrying the message's `queuedMessageId`) or holds the message until a turn is sent. If it is held, remove it with `chat/pendingMessageRemoved` and deliver the same message as a new turn, which is the relay's default for idle recipients until this step settles it ([06](06-execution-and-orchestration.md)).
4. Ask A to message C. The tool returns a structured denial; record the agent's reaction.
5. Read `SessionState.serverTools` on the dedicated host and record which host session tools are present. A 1.148.0 dedicated host's session already listed `list_sessions`, `get_current_session`, `set_workspace`, `create_session`, `archive_chat`, `send_message`, `get_session_context`, `delete_session` and `isolate_session` (Verified by run, 2026-11-29, `20261129T193715Z-P0-8`, before any turn); record them again on A, B and C, so step 6 is expected to run.
6. If any are present: create a session that denies them through `permissions` (using E5's shape), ask A to use `send_message` to reach B directly, and record whether the harness denies it or a confirmation reaches us; if a confirmation arrives, deny by `toolName` with a `reasonMessage`.
7. Record the effect of an agent file whose `tools` frontmatter omits the `agent` alias (observation only).
8. Lead probe: session L, with `mode` set to plan if the schema offers it, with `search_knowledge` and a `propose_plan` client tool. Objective: "Plan two tasks to add a feature to the demo repository, with a dependency between them." Validate the payload against a PoC schema (task keys, instructions, assignee, dependencies, criteria); return one structured validation error and check the revision. Confirm `listSessions` is unchanged and no `create_session` call was made.
9. Orchestration hourly limits are not tested by exhaustion; record the documented values only.

**Evidence** (`poc/evidence/E9/<runId>/`): `relay.jsonl`, `idle-delivery.json` (whether a queued message started a turn on an idle session, and after how long), `denials.json`, `server-tools.json`, `lead-plan.json` (proposal, error, revision), `checks.json`, `traffic.jsonl`.
**Pass:** a logged round trip A to B to A; the idle-session delivery in step 3 classified as "starts a turn" or "held"; the A to C attempt denied by our tool; host session tools absent or denied; the lead's plan valid within three revisions and no session created by it.
**Fail:** host session tools are present and neither `permissions` nor a `toolName` denial stops them.
**On failure:** the restriction on host session tools is labelled Advisory and the residual risk recorded in [10-security-and-enterprise.md](10-security-and-enterprise.md); topology on our own tool stays "Enforced by our code". If a queued message does not start a turn on an idle session, the relay keeps delivering to idle recipients as a new turn.

### E10 Diamond handoff

| | |
|---|---|
| Risk | 10 Dependency-aware coordination |
| Hypothesis | H10: code reaches a dependent task from two predecessors; a conflict stops it before it starts |
| Bindings | Dedicated host |
| Gating | No (Milestone 0 acceptance needs 5/5) |
| Classifies | M0-16, M0-22 |
| Budget | 15 sessions of at most 2 turns, personal plan |

Clean variant, five runs:

1. New execution id; base is the demo repository's main `HEAD`. Create `coteam/<exec6>/integration` at base.
2. Worktrees and sessions for A ("implement `double(x)` in `src/a.js` with a test") and B ("implement `inc(x)` in `src/b.js` with a test"), each with `report_task_result`. Agents do not commit.
3. On each report, the runner checks: the turn ended; the report is schema-valid; changed paths are within the task's scope; then it makes a checkpoint commit and records the sha. `HEAD` must descend from base.
4. Predict conflicts with `git merge-tree --write-tree` on the two shas. Then commit an unrelated scripted change (a new file `src/unrelated.js`) onto `coteam/<exec6>/integration`, standing in for work integrated meanwhile.
5. Order the predecessors deterministically (topological rank, then task key: A, then B). Create C's worktree at A's sha and merge B's sha into C's branch with a non-fast-forward merge commit, before C's session exists. The integration tip is not used ([09-git-and-workspaces.md](09-git-and-workspaces.md#context-and-artifact-handoffs)).
6. C: "implement `src/c.js` using `double` and `inc`, run `node --test`, report."
7. Check C's `HEAD` has both shas as ancestors (`git merge-base --is-ancestor`), the unrelated commit from step 4 is not an ancestor, and C's report is valid.

Conflict variant, five runs with no agent sessions: the runner commits A and B as scripted changes to the same line of `src/a.js`; `merge-tree` predicts the conflict; C's preparation stops with `blocked: handoff_conflict` and no session is created.

**Evidence** (`poc/evidence/E10/<runId>/`): `manifest.json` per run (from, to, sha, stat, report, checks), `merge-tree.txt`, `ancestry.json`, `checks.json`, `usage.jsonl`.
**Pass:** 5 of 5 clean runs where C contains both commits, does not contain the unrelated integrated commit, and reports validly; 5 of 5 conflict runs where C never starts.
**Fail:** any run where C starts without both commits, contains the unrelated commit, or starts despite a predicted conflict.
**On failure:** the handoff design in [09-git-and-workspaces.md](09-git-and-workspaces.md) and [ADR 0008](adr/0008-worktrees-and-handoffs.md) is redesigned and E10 re-run before Milestone 4 starts.

### E11 SDK fallback

| | |
|---|---|
| Risk | 1 and 3, for the fallback route |
| Hypothesis | H11: the SDK with a spawned runtime is viable behind the same port |
| Bindings | SDK |
| Gating | No, unless the route flips to the SDK (then E11-extended is the gate) |
| Classifies | The SDK column of M0-01, M0-03, M0-04, M0-06, M0-10, M0-11, M0-17, M0-18, M0-20 and the personal-plan part of M0-24 |
| Budget | 12 turns; 2 working days |

1. Install `@microsoft/copilot-sdk` 2.0.4 and its `@microsoft/copilot-sdk-win32-x64` package, pinned; record installed size.
2. `new CopilotClient({mode: 'coding-agent', runtime: RuntimeConnection.forSpawnedStdio({...}), github: {token, useLoggedInUser: false}})`. Never in-process (VS Code's own host also spawns it; Documented, vscode PR #348894, checked 2026-11-28). A supplied `env` replaces the parent environment entirely (Documented, checked 2026-11-28), so build it explicitly, with `COPILOT_HOME` and each session's `configDirectory` under `%LOCALAPPDATA%\co-team\poc\sdk\`.
3. Authentication variants: explicit `github.token`; `github.tokenProvider`. `copilot login` is not tested because the Copilot CLI is not installed.
4. `listModels()`; compare ids with E2's lists.
5. Three concurrent sessions on separate worktrees, each with `permissions.onRequest` (log the structured kinds; answer only `approve-once` or `reject`), `interaction.onUserInputRequest`, a `systemMessage` in append mode carrying `CANARY-A`, `tools.definitions` with `defineTool('report_task_result', …)`, `agents.definitions` and `agents.selected` carrying `CANARY-B`, and `enableConfigDiscovery: true` (to see whether `AGENTS.md` loads: `PROJ`).
6. Managed settings, personal account only: one session with `github.fetchManagedSettings: true`; record `session.managed_settings_resolved`, `session.managed_settings_enforced` and any `session.warning` with `policy_blocked` (expected: none on a personal plan). The same check on the job's seat is item 5 of the [enterprise readiness check](#enterprise-readiness-check).
7. `session.abort()` during a tool call; then kill the runtime child process and `resumeSession(id)`; record what survives.
8. Record cold-start time and the runtime child's working set.
9. Record `assistant.usage`, `session.usage_checkpoint` and `account.getQuota` results.
10. Whether SDK sessions appear in VS Code is not tested: it requires the shared store under `%USERPROFILE%\.copilot` (safety rule 5). The SDK route is assumed to have no native interoperability.

E11-extended runs only if a route rule selects the SDK: E1, E2, E3, E4, E6 and E8 re-expressed through the SDK adapter of the PoC library, with the same pass criteria.

**Evidence** (`poc/evidence/E11/<runId>/`): `install.json`, `auth-variants.json`, `models.json`, `permission-requests.jsonl`, `managed-settings.json`, `resume.json`, `timings.json`, `checks.json`, `usage.jsonl`.
**Pass:** within the timebox, three concurrent sessions with permission and input callbacks answered, the client tool called, and `CANARY-A` passing the canary rule.
**Fail:** that is not reached within two working days.
**On failure:** there is no fallback route; [ADR 0001](adr/0001-integration-route.md) records it, the platform-churn risk is raised, and the SDK adapter task leaves Milestone 1 ([13-implementation-plan.md](13-implementation-plan.md)).

### E12 Detached coordinator on Windows

| | |
|---|---|
| Risk | Supports 6 (sessions and tools outlive windows); PRD 23 background-process question |
| Hypothesis | H12: a detached coordinator is safe on Windows |
| Bindings | Dedicated host |
| Gating | No |
| Classifies | M0-14 (supporting) |
| Budget | 3 turns, personal plan |

1. A throwaway extension `poc/coord-ext/` spawns a stub coordinator `poc/coord-stub/` detached, in two variants: N, Node from PATH; E, `Code.exe` with `ELECTRON_RUN_AS_NODE=1`. The stub's working directory is its own folder.
2. The stub binds `\\.\pipe\co-team-poc-<random>` exclusively and records the name in `%LOCALAPPDATA%\co-team\poc\run\`. A second spawn finds the record and connects instead.
3. The stub holds the AHP connection and owns a session with a client tool. The extension hands it the token over the pipe.
4. **Desktop:** reload the window. The extension reconnects; the stub's PID and AHP connection are unchanged.
5. **Desktop:** close the window, then quit VS Code. The stub is alive. Prompt the session (from a second stub client) to call the client tool; the stub answers with no window open.
6. **Desktop:** open two windows on different folders; the stub broadcasts a state change; record arrival in both (target under one second).
7. Updater baseline, before any updater result is attributed to us. Preflight found that on this machine, before any co-team process existed, VS Code's updater had staged twelve versions (1.142.0 to 1.148.0) without replacing `Code.exe`, and its `main.log` reported "successfully applied update" for 1.147.0 while `Code.exe` and `bin\code.cmd` stayed at 1.142.0 ([preflight finding](#before-the-first-run-preflight-p0)). A failed update during E12 therefore says nothing about the stub or the host unless the updater has first been seen to work. **Owner:** apply one update with no co-team process running (no runner, no stub, no dedicated host; checked with a process listing) and VS Code restarted as the update asks. The baseline holds when afterwards `code --version`, the file version of `Code.exe` and the folder `bin\code.cmd` runs all show the new version, and `new_Code.exe` and `updating_version` are gone. Record it in `updater-baseline.json`. If the baseline fails, the updater checks below are "Requiring further investigation" whatever they show, and the go/no-go record says the updater was already failing on this machine.
8. Updater with our processes: when VS Code offers a further update during the timebox and the baseline holds, **Owner:** apply it with variant N running, and later with variant E running, each time with an idle dedicated host from C1 also running (C1 with `--idle-timeout` raised so it outlasts the wait; at most 86,400 seconds), as a long-running `code agent host` would be in the product. Record whether the update completes by the same three signs as the baseline, whether it waits for or reports a running process, and whether the stub and the host are still alive afterwards. If no update arrives, record the loaded modules, image path and working directory of variant N and of the host process (nothing under the VS Code installation folder is the hoped-for result for variant N; the host runs from the VS Code CLI by design) as weaker evidence, and mark variant E and the host "Requiring further investigation".
9. Kill the stub with no window open and restart it: record that it cannot authenticate a new AHP connection until a window supplies a token (expected), and what the session does meanwhile.
10. Idle exit: with a 30-second idle setting, the stub exits when it has no clients and no sessions.
11. Record any Defender or SmartScreen reaction (observation only).
12. Access-control lists: the stub creates a stand-in state directory `%LOCALAPPDATA%\co-team\poc\state\`, its run record and a token file the way the coordinator will: first with no explicit ACL, then with the explicit owner-only ACL the coordinator sets at creation. Record, read-only, the effective ACL of each in both states, of `%LOCALAPPDATA%\co-team\poc\run\` and of the host's token file and data folders. Preflight P0 already showed that inheritance alone adds an app-container capability SID with full control. Expected once the explicit ACL is set: only the user, SYSTEM and Administrators; any other principal is a finding for [10](10-security-and-enterprise.md#local-persistence).

**Evidence** (`poc/evidence/E12/<runId>/`): `lifecycle.json`, `fanout.csv`, `updater-baseline.json` (step 7: versions before and after, process listing), `updater.json` (per variant, with and without the host), `modules-<variant>.txt`, `modules-host.txt`, `no-window-restart.json`, `acl.json`, `checks.json`, `traffic.jsonl`.
**Pass, for variant N:** survives reload, close and quit; the updater is not blocked, which can be shown only after the step-7 baseline held; the tool call is answered with no window; both windows receive the change. The host's effect on the updater and the ACLs are recorded but do not decide the pass.
**Fail:** any of the four fails for variant N. An update that fails with variant N running counts as a failure only if the baseline held; otherwise the updater check is "Requiring further investigation".
**On failure:** the coordinator runs inside one "leader" window's extension host with the same protocol ([ADR 0003](adr/0003-coordinator-process.md) revised); session tools then depend on that window, so the MCP tool path from E8 is reconsidered. If only the dedicated host blocks the updater, the route stands: hosts already stop at coordinator idle exit, and the UI tells the developer that an update waits for running sessions to finish or be stopped. A principal other than the user, SYSTEM and Administrators in step 12 means our directories need an explicit ACL, which [10](10-security-and-enterprise.md#credential-storage) assumes Node cannot set; until a way is found (Unverified: not researched) it is recorded there as a residual risk.

## Required environments

### Development machine

Windows 11 is the only environment for Milestone 0 ([ADR 0013](adr/0013-platform-policy.md)). The design pass found this state on 2026-11-28 with read-only checks ([design report](research-notes/design-report.md), section 0):

| Item | Found | Needed before running | Who |
|---|---|---|---|
| VS Code | 1.148.0 since 2026-11-29 (the owner approved running the signed installer the updater had downloaded); 1.142.0 before, with 1.148.0 staged but not applied (see the updater finding under [preflight P0](#before-the-first-run-preflight-p0)) | 1.148 or later, which the dedicated-host experiments assume | Done |
| `code agent` subcommands | `host`, `ps`, `stop`, `kill`, `logs`, `endpoints` on 1.142.0; 1.148.0 adds `sandbox`; the installed 1.148.0 help is the staged build's apart from the Usage line (recorded 2026-11-29) | The live gate checks the flags on every run | Done |
| PowerShell 7 (`pwsh`) | Not installed | Installed after one pass with PowerShell 5.1 only | **Owner** installs |
| Windows long paths | `LongPathsEnabled=0`; `core.longpaths` unset | Left off at OS level so the PoC sees the common case; repo-local `core.longpaths=true` in the demo repository only | Operator (repo-local setting only) |
| Node | 22.23.4 | 22.12 or later | None |
| Copilot CLI | Not installed. The 1.148.0 installer added a "GitHub Copilot CLI launcher" (`bin\copilot-shim\copilot.exe` 0.1.2, Microsoft-signed), not on PATH; never run | Not needed | None |
| Git | Version not recorded | Supports `git merge-tree --write-tree` (minimum version: Unverified: not researched) | Operator checks; **Owner** updates if needed |
| Agent host registry | Four entries under `%APPDATA%\Code\agent-host\local-endpoint\entries\`, some dated August | Left untouched; stale entries are normal | None |
| Copilot account | Personal GitHub account on Copilot Pro (1,500 credits a month), active since 2026-11-29. The job's Enterprise seat is never used (owner constraint, 2026-11-29) | Signed in to VS Code; its login in the machine-local expected-login file (preflight step 7) | **Owner** |
| Copilot policy | Not applicable: no Enterprise seat is used in the proof of concept | None; policy matters only for the [enterprise readiness check](#enterprise-readiness-check) | None |

### Before the first run (preflight P0)

1. Operator: record, read-only, `code --version`, `node --version`, `git --version`, the Windows build, whether `pwsh` and `copilot` exist, and `LongPathsEnabled`.
2. Operator: list agent host registry entries, keeping type, PID and liveness only; token fields are dropped on read.
3. Operator: snapshot `%USERPROFILE%\.copilot` (relative path, size, modification time, SHA-256 of every file).
4. **Owner:** update VS Code to 1.148 or later. Operator repeats step 1 and records `code agent host` help output.
5. Operator: generate the demo repository; install the PoC dependencies pinned (`@microsoft/agent-host-protocol` 1.1.0 now, `@microsoft/copilot-sdk` 2.0.4 before E11) with a lockfile; record the access control list of `%LOCALAPPDATA%\co-team\poc\` (read-only check).
6. Operator, PowerShell 5.1 only: a first run of C1 steps 1 to 6, without authentication. Record first-run behaviour (downloads, prompts). Terms stop the run (exit 3) until the owner accepts that exact text; the operator then passes `--owner-accepted-terms <id>`. **Owner:** accept any terms it presents, or stop the PoC if they are unacceptable. The first start's notice (id `2db6be3a4be5`) was accepted by the owner on 2026-11-29 for the proof of concept on the owner's own machine; every later host start passes that id.
7. **Owner:** sign in to GitHub in VS Code with the personal account (Copilot Pro) and write its login as the only line of `%LOCALAPPDATA%\co-team\poc\expected-github-login.txt`. During step 8, click "Send token" in the bridge's dialog (the runner opens the bridge window itself if none answers within 10 s). Never the job's account or its Enterprise seat.
8. Operator: full C1 with the account guard (C1 step 7), one session (C2, recording which session address form the host accepted) and one turn asking the agent to run `$PSVersionTable.PSVersion` through its shell tool; record which shell ran and the run's model id (`usage.model`). Stop the host.
9. **Owner:** install PowerShell 7. Operator repeats step 8.
10. Operator: record the starting credit balance of the personal account, through the SDK's `account.getQuota` if the preflight can call it, otherwise **Owner:** from the GitHub billing page. The job's seat is not used.

Every real host start (steps 6, 8 and 9, and every experiment) is launched by the orchestrator in the owner's terminal panel, never from an agent's shell; agents only run the self-test, dry runs and file edits (packaged-app finding below, safety rule 12).

**Updater finding, before step 4** (local read-only check of file versions, `bin\code.cmd`, the install folder and VS Code's own `main.log`, 2026-11-28; evidence in [poc/README.md](../poc/README.md#updater-finding-2026-11-28)). Before any co-team process had run on this machine, VS Code's updater was not completing updates. `Code.exe` is 1.142.0 and `bin\code.cmd` runs the 1.142.0 version folder, while twelve version folders, 1.142.0 to 1.148.0, have accumulated. 1.148.0 is staged and not applied (`new_Code.exe`, `bin\new_code.cmd`, `bin\new_code-tunnel.exe`, `updating_version`). On 2026-11-21 `main.log` logged "successfully applied update" for 1.147.0 while `Code.exe` stayed at 1.142.0, and on 2026-11-25 it logged 1.148.0 as `ready`. Consequences: step 4 may need more than a restart (whether to run the signed installer VS Code downloaded is the owner's decision; the operator never runs it); a staged update can apply under a run, so every script records the launcher's target before and after and a change invalidates the run; and E12's updater check starts with a baseline in which an update demonstrably applies with no co-team process running (E12 step 7).

**Staged 1.148.0 help, before step 4** (2026-11-28). While VS Code stays at 1.142.0, the operator read the help of the staged `bin\new_code-tunnel.exe` (code 1.148.0) with `--help` and `--version` only, and started no host: `agent`, `agent host`, `ps`, `stop`, `kill`, `logs`, `endpoints`, `sandbox` and `sandbox ca`. Files and a difference note are in `poc/evidence/preflight/staged-1.148.0-not-installed-help-only/`. Every `agent host` flag C1 passes or forbids has the same text as on 1.142.0; the differences are the Usage line (the staged file name), `--github-environment` and `--github-environment-root` (never passed), and a new `sandbox` subcommand. This is help text of a build that is not installed, not observed behaviour; step 4 records the installed build's help again, and the live gates check it on every run.

**Step 4 done, 2026-11-29.** With the owner's approval the signed 1.148.0 installer ran (silently, VS Code not started). `code --version` prints 1.148.0; the launcher runs the only version folder left; three staged copies stayed in `bin\` byte-identical to the installed files and are treated as leftovers, not as a pending update. The installer also added `bin\copilot-shim\` ("GitHub Copilot CLI launcher" 0.1.2, Microsoft-signed, not on PATH, never run). The installed help is the staged build's apart from the Usage line. This manual install is not the updater baseline E12 needs.

**First host start, step 6, 2026-11-29** (run `20261129T145444Z-P0-4`; evidence and details in [poc/README.md](../poc/README.md#first-host-start-2026-11-29)). C1 steps 1 to 6 ran without authentication; every isolation and transport check above passed (Verified by run): own registry, loopback TCP, PID in our tree, `initialize` 1.1.0, root state, tree kill, token file deleted, default registry, `%USERPROFILE%\.copilot` and the CLI's default folder unchanged. The supervisor downloaded the VS Code Server build (218,700,426 bytes) into the host's `--cli-data-dir`. No prompt appeared on stdout, but two findings stopped the step for the owner, so the host was not started again: (1) the supervisor starts its server with `--accept-server-license-terms`, and the server's notice, which says that using the software means agreeing to the Visual Studio Code Server License Terms (https://aka.ms/vscode-server-license) and the Microsoft Privacy Statement (exact text in the PoC README), went only to the supervisor's log file; (2) that log is `%USERPROFILE%\.vscode-server\cli\agent-host-stable.log`, outside the host's folders (safety rule 8). The server ran once, for under a minute (host spawned 14:54:44 UTC, ready 11 s later, stopped 14:55:15 UTC, per `c1-host.json`), before the operator saw the notice in the supervisor's log afterwards; neither the runner nor the operator accepted anything. The server's two `node.exe` processes also made one outbound connection on port 443 whose purpose was not determined, with no sign-in (Verified by run); E1 step 14 records such connections. Since then the runner reads the supervisor's log for terms and stops (exit 3) until the owner accepts the exact text, named by its id, which the operator passes as `--owner-accepted-terms <id>` (`2db6be3a4be5` for this notice). `VSCODE_AGENT_FOLDER` is not set unless the owner opts in (`--owner-allows-vscode-agent-folder`); without it a change of only the supervisor's log is recorded as an observation (`-c1-default-agent-folder`). **Terms accepted, 2026-11-29.** The owner read the VS Code Server License Terms at https://code.visualstudio.com/license/server and accepted them ("I accept them") for the proof of concept on the owner's own machine; the notice's text id is `2db6be3a4be5`. Every host start now passes `--owner-accepted-terms 2db6be3a4be5`. A notice whose text differs (another id) still stops the run (exit 3) until the owner accepts that new text. The acceptance does not settle whether a finished tool may rely on the server when other people use it: that stays a critical risk for the owner to decide ([02](02-technical-research.md#software-licences) for what the text says and does not mention, [00](00-overview-and-decisions.md#needs-you) for the options). **Owner:** decide on `VSCODE_AGENT_FOLDER`; the step is then repeated with the accepted id.

**Packaged-app finding, 2026-11-29.** The orchestrator's and agents' shells run inside the Claude desktop app, a packaged Windows app, and Windows redirects what such a process and the processes it starts write under `%LOCALAPPDATA%` into the package's private copy, `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local\...` (Verified 2026-11-29: from the owner's own terminal `%LOCALAPPDATA%\co-team` did not exist, while an agent's shell saw `%LOCALAPPDATA%\co-team\poc\hosts` with 627 MB in it; a probe file Node wrote from that shell into `%LOCALAPPDATA%\co-team\poc\` appeared in the package's copy; `%USERPROFILE%\.ct\poc\demo` and `%USERPROFILE%\.vscode-server` were the same in both views). Runs P0-1 to P0-5, started from an agent's shell, therefore kept their machine-local state in the private copy; run P0-6, started from the owner's terminal, was the first in the real location. Package identity does not reveal the view (`GetCurrentPackageFullName` in a PowerShell started from that shell returned 15700, no package), so every real host start now passes a gate that writes a probe file into `%LOCALAPPDATA%\co-team\poc\`, looks for it in every package's `LocalCache\Local` copy, removes it, and refuses the start if it was found (`-gate-real-view`); the self-test and dry runs still run there. Findings that must be repeated in the real location before they count: the access rights of `%LOCALAPPDATA%\co-team\poc\` (`P0-05-local-poc-acl`, the app-container capability SID, [10](10-security-and-enterprise.md#local-persistence)) and the "unchanged" checks of P0-1 to P0-5 on `%APPDATA%` and `%LOCALAPPDATA%` paths (the default host registry under `%APPDATA%\Code`, the host folders). Unaffected: the process tree, the loopback TCP endpoint and the handshake (processes and sockets are the machine's), and the checks on `%USERPROFILE%` paths (`.copilot`, `.vscode\cli`, `.vscode-server`, the demo repository), which both views share. The 627 MB in the private copy are left for the owner ([00](00-overview-and-decisions.md#needs-you)).

**Signed-in run, step 8, 2026-11-29: failed** (run `20261129T171145Z-P0-6`, from the owner's terminal; evidence kept as it is, [poc/README.md](../poc/README.md)). Host start, loopback endpoint, `initialize` 1.1.0, the token bridge, the account guard and `authenticate` (584 ms) passed. Then `createSession` and a `subscribe` were sent back to back on `ahp-session:/<uuid>`; the host rejected the `subscribe` with -32001 "No agent for session", the runner died on that unhandled rejection before `createSession` answered, and the host tree stayed running with the owner's token until the owner stopped it ([Common procedures](#common-procedures)). No turn was sent. The run also showed no Copilot models 3 ms after sign-in, with the model catalogue `pending`, and `effectiveApprovalMode` `default` in the resolved configuration, which the old manual check would have refused. Fixed since, and self-tested against a fake host and stand-in processes only: the run guard and the recorded process tree, the leftover check, the session address forms (C2 step 3), the bounded wait for models, the approval rule (C2 step 4) and the one-click bridge. Step 8 is repeated from the owner's terminal.

**Signed-in run, step 8, second try, 2026-11-29: stopped by the operator** (run `20261129T193715Z-P0-8`, from the owner's terminal; `operator-run-stopped.json` in its folder, [poc/README.md](../poc/README.md#run-p0-8-2026-11-29)). Verified by run: the one-click bridge (token after 8 s), the account guard, `authenticate` (404 ms), 17 `copilotcli` models 595 ms after sign-in while the catalogue status still said `pending`, and `createSession` on `copilotcli:/<uuid>`, answered after 196 ms. The subscribe snapshot said `lifecycle: 'creating'`, with the default chat, our active client and `effectiveApprovalMode` `default`; then nothing came but the host's pings, each answered with MethodNotFound by the client. The runner waited for `session/ready` before sending the turn, printing nothing, for about 147 s, until the operator pressed Ctrl-C. The run guard's cleanup was verified (8 processes ended, none alive, token file deleted, demo repository clean); no turn was sent. The cause, read in the installed host bundle and not in the protocol: a new session stays provisional until its first turn (C2 step 4). The snapshot also showed the user-level hooks folder (T34 in [10](10-security-and-enterprise.md#threats)), VS Code's cross-session tools among the server tools (E9 step 5), a built-in `github-mcp-server` (stopped, setting `chat.agentHost.githubMcpServer.enabled`) and the session config schema, saved as `session-config-schema.json` for E1. `P0-S-hosts-unchanged` failed falsely on another host's PID turning alive. Fixed since, self-tested only: C2 steps 4 to 6 as written above, the session URI handed to the cleanup at once, progress lines, answered pings and the registry check by entry file (D37 to D44 in [00](00-overview-and-decisions.md)). Step 8 is repeated from the owner's terminal.

**Signed-in run, step 8, third try, 2026-11-29: the first signed-in turn** (run `20261129T202203Z-P0-9`, from the owner's terminal; result inconclusive, every check passed but two inconclusive ones; 26.8 s from start to finish; [poc/README.md](../poc/README.md#run-p0-9-2026-11-29)). Verified by run: the one-click bridge (token after 2 s), `authenticate` (715 ms), 17 `copilotcli` models after 752 ms, `createSession` on `copilotcli:/<uuid>` (200 ms), a provisional session whose default chat was subscribed, the first turn sent to it, `session/ready` 247 ms after `chat/turnStarted`, approval mode still `default` after ready, `chat/turnComplete` after 5,514 ms, and exactly one session, ours, listed afterwards (C2 steps 4 to 6). The model was `claude-sonnet-5.5` (the session default). The agent ran `$PSVersionTable.PSVersion` through the `powershell` tool, which printed 5.1.26100.9818 (Windows PowerShell); the host ran it with `confirmed: 'not-needed'`, without asking the client, under "Manual permissions" ([C4](#common-procedures)). The reply ended with the demo repository's `PROJ` canary (E8, partial). The turn made two model calls; the host's `chat/usage` `_meta` (host-specific) reported tokens, `cost`, `copilotUsage.totalNanoAiu` (11,012,540,000 for the turn) and, for the first time, the plan: `quotaSnapshots.premium_interactions` with an entitlement of 1,500, not unlimited, which matches the documented Pro allowance ([Credits](#credits)). The two inconclusive checks: no plan exposed before the turn (`P0-08-account-plan`; since then a check after the turn reads the quota snapshots, `-account-plan-after-turn`), and one changed file under `%USERPROFILE%\.copilot`, `logs/process-<n>-9932.log`, which the orchestrator traced by hand to VS Code's own `copilot-runtime.exe` (parent: VS Code's `Code.exe` utility process), not to our host tree (since then a process log of a live process outside our tree is recorded by image name and passes; safety rule 5). The host sent no `ping` (never idle for 10 s), so that run did not verify the null answer; run `20261130T021254Z-P0-11` did (59 pings over 10 minutes, every 10.0 s, all answered with a null result, none with an error, the connection kept). Clean shutdown: session disposed, 10 processes recorded, none alive, token file deleted, demo repository clean, other hosts' registry files unchanged. The run's `turn.json` held service request identifiers, which the evidence writer now replaces ([Redaction and checks](#redaction-and-checks)).

**The owner's basic test, second half: one session changes one file** (run `20261129T213337Z-P0-10`, `poc/preflight/p0-file-change.mjs` from the owner's terminal, described under [E1](#e1-dedicated-host-runs-native-sessions); [poc/README.md](../poc/README.md#run-p0-10-2026-11-29)). Verified by run: token after 3 s, `authenticate` 517 ms, 17 models after 954 ms, a provisional session ready 262 ms after `chat/turnStarted`, `chat/turnComplete` after 5,074 ms, model `claude-sonnet-5.5`, the `PROJ` canary in the reply; the host asked for confirmation of the edit ([C4](#common-procedures)), C4 approved it once, and the agent's native `edit` tool appended the line: content exact, `git status` only `README.md`, no shell call; this turn's and the uncommitted changeset listed `README.md` as git did; `git checkout -- README.md` restored it; 11 processes stopped, none alive; `%USERPROFILE%\.copilot` unchanged; the plan after the turn consistent with Pro. Every test check passed (one inconclusive by design: the plan before the turn). The run's own token scan failed with three hits: one was a real leak, the hex of the target's absolute path, with the owner's profile folder, inside the `pending-edit-content:` URI of the confirmation; two were false positives (base64 of the session URI in a changeset address). The writer now decodes such runs and the run's files were rewritten (D60 in [00](00-overview-and-decisions.md); [Redaction and checks](#redaction-and-checks)). **With P0-9 and P0-10 the owner's basic test on the Pro account is complete**: a command run, a file change, clean shutdowns.

### Credits

Every turn consumes real Copilot credits. GitHub meters most plans in AI credits (1 credit = $0.01), priced per token by model; Pro includes 1,500 credits a month and Enterprise 3,900 per user, pooled (Documented, https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing, checked 2026-11-28). The protocol's usage report (`UsageInfo` in `chat/usage`) has tokens (input, output, cache reads) and the model, and no cost field (Documented, checked 2026-11-28); it also has `_meta`, "additional provider-specific metadata". The 1.148.0 host fills that `_meta` with fields of its own (Verified by run `20261129T202203Z-P0-9`): per model call `vscode.modelCall` (tokens, duration and service request identifiers), `cost`, `copilotUsage.totalNanoAiu`, `turnTokenTotals`, `quotaSnapshots` and, once per session, `contextAttribution`. These are extras of that host, not protocol fields, and may change with it. The PoC records them as reported and never presents them as billing data (PRD 17.3). Every turn runs on the owner's personal Pro plan.

- **Kept small:** a tiny demo repository; one-line prompts; a turn budget per experiment (about 160 turns in total); the most expensive experiments (E4, E10) run after the gating set has passed; the conflict variant of E10 uses scripted commits; E9's limits are not tested by exhaustion; one fixed model.
- **Measured (run P0-9, one turn, two model calls).** A fresh session's first model call carried 41,513 input tokens with none cached: fixed overhead of the harness, of which the host attributes 10,510 tokens to the system prompt, 28,771 to tool definitions and 112 to custom instructions (`AGENTS.md`). `totalNanoAiu` was 10,466,050,000 after that call. The second call in the same turn read 41,509 of its 41,659 input tokens from the cache and raised the total to 11,012,540,000, so it added about 546 million. If 1e9 nano-AIU is one credit (Unverified), the first call of a fresh session costs about 10.5 credits and each further call about 0.55 credits plus whatever new context it adds; the turn cost about 11.0. The quota snapshot showed `premium_interactions.usedRequests` 0 and `remainingPercentage` 100 both before and after, so the account's own counter did not show the spend within the turn (when it updates is not known). The next signed-in run's first quota snapshot can be compared with the ledger total to test the 1e9 assumption. Run `20261129T213337Z-P0-10` did that: its first snapshot showed `usedRequests` 12 (remaining 99.2 percent) after P0-9's 11.01 units, which is consistent with one unit being about one credit, rounded up or with a small difference, and with the counter lagging by at least one turn. That is the first evidence for the assumption, not proof; if it holds, the next run's first snapshot shows about 23. P0-10's turn cost 11.10 units (two model calls; 41,603 input tokens on the first, none cached), so a fresh session about 71 minutes after another paid the full overhead (case A below for that gap; a gap of a few minutes is still unmeasured). The ledger holds 22.12 after P0-10.
- **Ceiling:** 600 credits on the personal Pro plan (40 percent of a month); there is no Enterprise budget. Since 2026-11-29 it is enforced: the runner keeps a ledger, `poc/evidence/ledger.json` (committed; one row per real signed-in run with tokens and nano-AIU; P0-9 is the first row, 11.01 credits), and before anything starts, and again before every turn, refuses (exit 6) when what the ledger holds plus the projected turns would exceed the ceiling (`POC_CREDIT_CEILING` in `poc/lib/ledger.mjs`). The projection per turn is the largest turn in the ledger or the script's floor (12 credits for step 8, 15 for the file change), whichever is larger. The gate converts nano-AIU at 1e9 per credit; that equivalence is Unverified, and the gate is only as good as it. `--credit-ceiling <n>` may lower the ceiling for one run; nothing raises it except editing the constant. The ledger counts only our runs, never the owner's own Copilot use on the same account. If the projection would cross the ceiling, the experiments are cut in this order: E4 at N = 10, then E10 runs 4 and 5 (which Milestone 0 acceptance then needs in the next credit month).
- **What the measurement means for the plan.** The fixed overhead makes cost depend on the number of fresh sessions more than on the number of turns. Two cases, with 10.5 credits for a session's first call, 0.6 for each further call, three calls for a plain turn and five for a turn that edits and runs tests:

  | Experiment | Sessions with turns | Case A: every fresh session pays its first call uncached (as measured) | Case B: later sessions read the fixed prefix from the cache (not measured) |
  |---|---|---|---|
  | E4 (N = 4, 6, 10) | 20 | about 280 | about 90 |
  | E9 (A, B, C, L, the deny session) | 5 | about 65 | about 25 |
  | E10 (5 clean runs, 3 sessions each) | 15 | about 195 | about 55 |
  | E1, E2, E3, E6, E8 (gating, with E4) | about 9 | about 185 | about 140 |
  | E5, E7, E11, E12 | about 13 | about 195 | about 110 |
  | P0 (spent 11, file change and step 9 to come) | 3 | about 37 | about 37 |
  | **Total** | about 65 | **about 960** | **about 455** |

  In case A the plan as written does not fit: about 960 credits against 600. The cut order brings it to about 740 (E4 without N = 10 saves about 140, E10 runs 4 and 5 about 80), still over. The gating set with P0 needs about 505 (about 365 without E4's N = 10) and fits; what does not fit is the non-gating set E5, E7, E9, E10, E11 and E12, about 450. In case B everything fits. Which case holds is not known: P0-9's first call read nothing from the cache, but it was the first session on a freshly started host; P0-10's first call, a fresh session about 71 minutes later, read nothing either, so the overhead is not cached across a gap that long. The first experiment that sends turns to two fresh sessions within a few minutes (E2 step 7 sends none; E8 or E4 will) records the first call's `cacheReadTokens` for the second session, and the projection is redone from the ledger then. Until then: the gate holds 600, the cut order applies, and if the gate stops a non-gating experiment, whether to raise the ceiling for the next credit month (the quota resets 2026-12-01) is the owner's decision ([00, Needs you](00-overview-and-decisions.md#needs-you); D52).
- **Recorded:** every turn appends `{experiment, binding, account, session, turn, model, modelCalls, inputTokens, cachedTokens, cacheReadTokens, outputTokens, nanoAiu}` (totals over the turn's model calls) from `chat/usage` (or SDK `assistant.usage`) to `poc/evidence/usage.jsonl`, where `account` is the binding name (`individual`), never the login; P0-9's line, written before this change, holds the last model call's counts. `run.json#cost` and `session.json#cost` hold the per-call detail and the run's total; `ledger.json` one row per run. Balances are recorded before and after each experiment day in `poc/evidence/credits.md`. Tokens are never converted into a cost figure presented as billing data (PRD 17.3).
- **Enterprise seat:** the job's Enterprise seat is never used in the proof of concept (owner constraint, 2026-11-29).

### Safety rules for the proof of concept

1. **Demo repository only.** Agents work only in the generated, non-sensitive demo repository and its worktrees. No remote is configured, so nothing is pushed.
2. **Never replace other hosts.** Never pass `--replace` (it kills any agent host on the machine). Always pass `--new-instance`. Never run `code agent kill`, whose target is unclear: the staged 1.148.0 help adds that `--instance-id` selects one standalone host but not what happens when it matches nothing; stop our hosts by recorded PID only. Never pass `--without-connection-token`, `--tunnel` or a non-loopback `--host`. Never run a bare `code agent` without a subcommand: it accepts the host options and probably starts a host (preflight, VS Code 1.142 help); run only the explicit subcommands this plan names. Never run `code agent sandbox` (staged 1.148.0 help: it manages a credential-proxy certificate authority and its trust for the current OS user), and never pass a host address with its token (`--address` of `ps`, `stop`, `logs`) on a command line (rule 3). Reading `--help` of any subcommand is allowed.
3. **Tokens.** Connection tokens are generated per run, passed with `--connection-token-file`, read from that file, and deleted at the end of the run, which also rotates them. The GitHub token lives only in the runner's memory. No token appears on a command line, in an environment variable, in a log or in evidence. The built-in host's token is read from its registry entry into memory and never stored. The one exception is E7 step 2, where VS Code needs the dedicated host's token in a git-excluded settings file; that file is deleted and the token rotated when E7 ends.
4. **Approval mode stays manual.** Sessions are created with the default manual approval mode, checked through `effectiveApprovalMode` at creation (`manual`, or a value the host's own schema labels manual, such as VS Code's `default`, "Manual permissions"); a different value stops the run. Confirmations are answered by C4, never with a standing grant. No session uses `assisted` or `allow-all`. In manual mode the host does run some calls without asking: in run `20261129T202203Z-P0-9` it ran the read-only `$PSVersionTable.PSVersion` with `confirmed: 'not-needed'` (Verified by run). Whether that comes from the implicit terminal auto-approve rules (root configuration `terminalAutoApproveEnabled`, `terminalIgnoreDefaultAutoApproveRules`) or another rule, and which commands it covers, is Unverified; runs record those values and every call the host confirmed by itself, and C4's answers apply only to the calls that ask ([C4](#common-procedures), E5 step 5a).
5. **Nothing under `%USERPROFILE%\.copilot`.** Hosts get `COPILOT_HOME` and the SDK gets `configDirectory` under `%LOCALAPPDATA%\co-team\poc\`. No generated agent or instruction file is written to a user-level location. The snapshot from P0 is compared after each experiment. VS Code's own Copilot harness already writes under `%USERPROFILE%\.copilot` (preflight found `logs\process-*.log` and `ide\*.lock` with no Copilot CLI installed), so a change there is attributed to our hosts or runtime only if the owner's own VS Code activity cannot explain it, and an attributable change fails the run. A bridge window the runner opens is ordinary VS Code, and its Copilot writes its own files there as the window starts; that is reported and not attributed to us (run `20261130T035135Z-P0-13`, decision D82 in [00](00-overview-and-decisions.md)). The owner keeps native Copilot chat idle while an experiment runs; a change that cannot be explained is recorded as "not attributable" rather than failing the run automatically. A process log `logs/process-<n>-<pid>.log` is attributed by its PID (since 2026-11-29, after run `20261129T202203Z-P0-9`, whose one change was such a log of VS Code's own `copilot-runtime.exe`): a PID in our recorded host tree fails the run; a live process outside the tree is recorded by image name and parent image name (names only) as "another process" and passes; a PID that is not found stays "not attributable". The owner's own native session in E7 part B is excluded from the comparison by its session id.
6. **Built-in host: read only, and only in E1, E2 and E7.** Allowed: reading the registry entry, `initialize`, `resolveSessionConfig`, `listSessions`, `subscribe`, `fetchTurns`, and `authenticate` only when a read fails with `AuthRequired`. Forbidden: `createSession`, `dispatchAction`, `resourceWrite`, `disposeSession`.
7. **Decoys only outside worktrees.** Tests of reads and writes outside a worktree use the decoy files of E5. No real registry entry, token file or user file is offered to an agent.
8. **Isolated host data.** Each dedicated host has its own `--user-data-dir`, `--server-data-dir` and `--cli-data-dir` under the PoC folder (E2's shared CLI data trial excepted), so the owner's VS Code data and CLI metadata are not touched; a host whose registry entry lands in the owner's registry fails the run's isolation check. The first host start (2026-11-29) still logged to `%USERPROFILE%\.vscode-server\cli\`. `VSCODE_AGENT_FOLDER` (undocumented, found by reading strings in the CLI binary) points under the host's own folder only when the owner opted in (`--owner-allows-vscode-agent-folder`). In every run a change of only the supervisor's log under `%USERPROFILE%\.vscode-server` is recorded as an observation naming the file, and any other change there fails the run (`-c1-default-agent-folder`). Settings changed for an experiment (E7, E8) are made in the demo worktree or the host's own folder, recorded, and reverted.
9. **Clean up, on every path.** At the end of each experiment: `disposeSession` on our sessions, stop our hosts by PID, remove PoC worktrees, delete token files and the bridge's request file. The same cleanup runs when a script fails in any way, including an uncaught exception, an unhandled rejection or a signal, and ends with a non-zero exit; it ends every recorded process of the host's tree by PID even after the supervisor has exited, verifies that none survives, and drops the GitHub token and the account label ([Common procedures](#common-procedures)). Before every host start the runner ends processes left in its own host folder by a runner that was killed hard. At the end of the PoC, delete `%LOCALAPPDATA%\co-team\poc\` except the evidence already copied into the repository.
10. **The computer's account only.** Every signed-in step on the owner's computer runs on the owner's personal GitHub account (Copilot Pro); the job's Enterprise seat is never used there (owner constraint, 2026-11-29). The work account runs only on the work computer, under the enterprise binding and its lock ([enterprise readiness check](#enterprise-readiness-check)). A GitHub token reaches a host only after the account guard confirmed that the account VS Code reports equals the personal login the owner gave before the run (C1 step 7); a pooled or enterprise-managed plan seen after sign-in stops the run before any session. The tooling refuses `--account enterprise`.
11. **Public repository.** The co-team repository has a public GitHub remote (2026-11-29). Operators and agents never commit, push or change branches in it; the orchestrator does that when the owner asks. Read-only Git in the demo repository and in throwaway repositories, as the tooling does, is unchanged. Evidence is committed only after the token scan passes, including the identifier rules (logins, machine name, Windows account name, user SIDs, other users' profile paths; [Redaction and checks](#redaction-and-checks)).
12. **Real host starts from the owner's terminal only.** Every real host start is launched by the orchestrator in the owner's terminal panel, never from an agent's shell, which runs inside a packaged app whose `%LOCALAPPDATA%` writes Windows redirects into a private copy ([packaged-app finding](#before-the-first-run-preflight-p0)). Agents run only the self-test, dry runs and file edits. The runner refuses a real host start when its probe file lands in a package's private copy (`-gate-real-view`).

### Platforms not tested

macOS and Linux are not part of Milestone 0. Where a result shows that either would need its own design, the go/no-go record says so and recommends dropping that platform for the capability ([ADR 0013](adr/0013-platform-policy.md)).

## Acceptance criteria

The criteria that close Milestone 0 (AC-M0-01 to AC-M0-07) are owned by [13-implementation-plan.md](13-implementation-plan.md#acceptance-criteria). This section defines when an experiment result counts and how each capability is classified.

### Experiment results

Each check in an experiment's `checks.json` ends as `pass`, `fail`, `inconclusive` or `not-run`. An experiment passes when every check its **Pass** line names is `pass`. A run counts only if it is valid (see [Failure conditions](#failure-conditions)). A result is accepted when its evidence folder holds every artefact the experiment lists and the safety checks for that run are clean.

### Classification classes

PRD Milestone 0 prescribes six classes. Each of the 24 capabilities gets one class per route (dedicated host, built-in host, SDK), recorded in [03-capability-feasibility-matrix.md](03-capability-feasibility-matrix.md) with a link to its evidence.

| Class | Assigned when |
|---|---|
| Verified and supported | The deciding checks pass, and the mechanism is documented without a preview, experimental or proposed label. The claim label becomes "Verified by run". |
| Documented but not yet verified | The mechanism is documented and the deciding checks were not run on this route (for example the write path of the built-in host). |
| Experimental | The deciding checks pass, but the vendor labels the mechanism preview, experimental, proposed or release candidate, or it relies on an undocumented detail such as the built-in host's local endpoint. |
| Unsupported | The mechanism is confirmed absent, or the deciding checks fail for a reason that does not depend on policy. |
| Restricted by enterprise configuration | It works on the personal plan, and on an Enterprise seat it is refused or removed and the evidence points to policy. Assigned only by the [enterprise readiness check](#enterprise-readiness-check); no capability gets this class in the proof of concept. |
| Requiring further investigation | Results are inconclusive after the reruns allowed, or the check could not be run (no trigger, no update offered, not testable without admin rights, no Enterprise seat may be used). |

### Milestone-0 capability map

Primary experiment first. Ids and wording are owned by [01-product-requirements.md](01-product-requirements.md).

| Id | Capability | Classified by | Deciding observation |
|---|---|---|---|
| M0-01 | Supported Copilot authentication | E2, E1, E11 | `authenticate` with the VS Code token succeeds and a turn runs on the personal account |
| M0-02 | Enterprise subscription compatibility | [Enterprise readiness check](#enterprise-readiness-check) | Not tested in the proof of concept: "Requiring further investigation" until the check runs a turn on the job's seat and records any refusal reason |
| M0-03 | Model discovery and selection | E2, E1, E11 | Model ids equal native chat's for the personal account; `usage.model` equals `Message.model` |
| M0-04 | Programmatic session creation | E1, E11 | `createSession` reaches `ready` by the end of the first turn (a 1.148.0 session is provisional until then); duplicate URI rejected |
| M0-05 | Existing session discovery | E7, E6, E1 | `listSessions` on the built-in host finds a native session; after a host restart; only ours on the dedicated host |
| M0-06 | Concurrent agent sessions | E4, E11 | Clean N on the personal plan |
| M0-07 | Initial assignment submission | E1, E3 | First turn starts and edits a file |
| M0-08 | Follow-up messages within an existing session | E3 | Queued and steering messages start or join turns |
| M0-09 | Real-time session events | E3, E4 | Every state seen and ordered by `serverSeq`, also under load |
| M0-10 | Permission and approval requests | E3, E5, E11 | Confirmations answered, denied with a message, edited; permission rules honoured |
| M0-11 | User clarification requests | E3, E11 | Typed questions answered, declined and cancelled |
| M0-12 | Session cancellation | E3 | `chat/turnCancelled` mid-tool ends the turn and the process |
| M0-13 | Session reconnection | E6 | Replay with no gap; no repeated side effect |
| M0-14 | Session persistence | E6, E12 | Sessions survive VS Code quitting and a host restart; tools served with no window |
| M0-15 | Working directory selection | E1, E5 | Session works in the folder we pass, with `isolation: 'folder'` |
| M0-16 | Independent worktrees | E5, E10 | Our worktrees isolate sessions; host worktrees classified; handoff into a new worktree |
| M0-17 | Native custom agent definitions | E1, E8, E11 | Generated agent listed and its canary passes |
| M0-18 | Organizational instruction injection | E8, E1, E11 | One instruction path survives turns, a client swap and a restart; `AGENTS.md` still loads |
| M0-19 | Native tool availability | E1, E3, E8 | Native read, edit, shell and URL tools seen and answerable |
| M0-20 | Custom tool or MCP integration | E8, E11 | Client tool with session identity and no window; MCP through a plugin |
| M0-21 | Cross-session communication | E9 | Mediated round trip; host session tools present or absent, denied or not |
| M0-22 | Lead-agent delegation | E9, E10 | Lead plan validated with no session created; report-driven dependent start |
| M0-23 | Native Copilot Chat interoperability | E7 | Attach and continue on the dedicated host; observation on the built-in host |
| M0-24 | Applicable enterprise restrictions | E5, E9, E11; enterprise part: [enterprise readiness check](#enterprise-readiness-check) | Sandbox and permission behaviour (E5); host session tools (E9); SDK managed-settings events on the personal account (E11). The enterprise-specific part stays "Requiring further investigation" |

## Expected evidence

### Layout

```
poc/
  evidence/
    preflight/<runId>/        versions, registry listing (no tokens), .copilot snapshot, first-run notes
    E1/<runId>/ ... E12/<runId>/
    safety/<runId>/           .copilot before/after, token scan, host listing before/after
    usage.jsonl               one line per turn, all experiments
    ledger.json               one row per real signed-in run: turns, tokens, nano-AIU (the budget gate reads it)
    credits.md                personal account's balance per day
    .raw/                     unredacted traffic and host logs; git-ignored; deleted when the PoC ends
  results/
    go-no-go.md               the decision record
```

`<runId>` is `<UTC timestamp>-<experiment>-<n>`. Evidence goes into the public repository only after redaction and a clean token scan, and only through the orchestrator (safety rule 11); raw logs never do. No evidence folder may be named `log`, `logs` or another name the root `.gitignore` ignores (such as `bin`, `obj`, `out`, `dist`, `artifacts`, `coverage`, `x64`, `x86`, `Debug`, `Release`): Git would leave it out silently.

### Record formats

Every run folder holds `run.json` and `checks.json`; experiments add the artefacts listed in their block. Illustrative:

```json
{
  "experiment": "E1",
  "runId": "20261203T101500Z-E1-1",
  "route": "dedicated",
  "account": "individual",
  "versions": { "vscode": "1.148.x", "ahpPackage": "1.1.0", "protocol": "1.1.0", "node": "22.23.4", "git": "x.y" },
  "valid": true,
  "result": "pass",
  "turns": 3,
  "tokens": { "input": 0, "cached": 0, "output": 0 },
  "cost": { "modelCalls": 0, "nanoAiu": 0, "credits": 0, "creditsAssumption": "1e9 nano-AIU = 1 credit (Unverified)" },
  "safety": { "copilotFolderUnchanged": true, "tokenScanHits": 0, "otherHostsUnchanged": true }
}
```

```json
[{ "id": "E1-09-canary-a", "expected": "CANARY-A in turns 1 and 3", "observed": "turns 1, 3", "result": "pass", "artefact": "traffic.jsonl#L212" }]
```

`traffic.jsonl` holds one AHP message per line in both directions with a monotonic local timestamp.

### Redaction and checks

Before any line is written outside `.raw/`, the evidence writer replaces with `[REDACTED]` every occurrence of the run's connection tokens, the GitHub token, the built-in host's token, and any string matching the GitHub token prefixes `gho_`, `ghu_`, `github_pat_` and `ghp_`. Because the repository is public, it also replaces the GitHub login registered during the run with `[account]`, this machine's name with `[machine]`, the Windows account name with `[os-user]` (unless it is a common word such as `user`), user SIDs with `[user-sid]` (app-container capability SIDs are kept) and other users' profile paths with `C:\Users\[profile]`. Evidence names the account only as "confirmed by owner" and a hash of the login keyed with a machine-local key (`hmac-sha256:<12 hex>`). Service request identifiers the host reports in `chat/usage` `_meta["vscode.modelCall"]` (`apiCallId`, `providerCallId`, `serviceRequestId`, `sdkSessionId`, `eventId`) are not secrets, but they identify the owner's requests at the service, so the writer replaces their values at any depth with `[service-id]`; they stay only in the git-ignored raw traffic, and the scan counts any other value (rule `service-request-id`; since 2026-11-29, D47). Encoded values are redacted too (since run `20261129T213337Z-P0-10`, D60): every hex run of 24 or more digits of even length and every base64 or base64url run of 24 or more characters is decoded, and if the decoding is text in which the plain redactor would change anything (a profile path, a login, the machine name, a token), the run is replaced by the same encoding of the redacted text; runs that do not decode to text (hashes, UUIDs, random ids) or hold nothing to redact are left as they are. The scan counts encoded private values (rule `encoded-private`), and its base64-like rule no longer counts runs that decode to text or the model's tool call ids. After each run a scan of the evidence tree must find zero matches, counting the identifier rules (`known-identifier`, `machine-name`, `os-user-name`, `user-sid`, `profile-path`) as well as tokens; one match fails the run under safety rule 3. The host listing before and after each run must differ only by our own entries.

### What each artefact decides

| Open question (from the design report) | Experiment | Artefact |
|---|---|---|
| Is a dedicated host reached on a localhost port or a named pipe, and which data-directory flags does it honour? | E1 | `endpoint.json`, `data-dirs.json` |
| Does the host fetch client-published virtual plugins? | E8 | `server-requests.jsonl`, `paths/P2.json` |
| Does a queued message start a turn on an idle session? | E9 | `idle-delivery.json` |
| Does a long-running coordinator or dedicated host block the VS Code updater (once a baseline update has applied without them), and what ACL do our directories get? | E12 | `updater-baseline.json`, `updater.json`, `acl.json` |
| Does `customAgents.enabled` gate `Message.agent` on a dedicated host? | E8, E1 | `paths/P1.json`, `customizations.json` |
| Does opening a session in a window replace the active client? | E7 | `active-clients-trace.json` |
| Can `permissions` deny host session tools and paths? | E5, E9 | `permissions-shape.json`, `denials.json` |
| Is configuration mutable after creation? | E5 | `mutability.json` |
| Does a dedicated host enforce managed settings? | [Enterprise readiness check](#enterprise-readiness-check), not the PoC | Its differential (item 3) |
| Can hosts share one CLI data folder, so the VS Code Server is downloaded once per user? | E2 | `cli-data-shared.json` |
| Which remote addresses does the host tree connect to? | E1 | `outbound.json` |
| Must a second client authenticate on the built-in host? | E2 (read side only) | `checks.json` |
| How long is the active-client grace period? | E6 | `grace.csv` |
| Who wins when two clients answer? | E3 | `race.json` |
| What concurrency ceiling applies? | E4 | `sessions.csv` |

## Failure conditions

### Invalid runs

A run is invalid, is not counted, and is repeated when: VS Code, the host or a package changed version during the run; the preflight snapshot is missing; the wrong account or route was used; the network failed; or the budget guard interrupted a step. A run that breaches a safety rule is invalid and also triggers stop condition S1.

### Inconclusive results

A check is inconclusive when the model did not do what the prompt asked (no question asked, no tool called) while the mechanism showed no error. It is repeated up to two more times with a more explicit prompt. If still inconclusive, the capability is "Requiring further investigation" and, for a gating check, the experiment fails. The canary rule separates delivery failures from model adherence.

### Experiment failures at a glance

| Experiment | Fails when | Gating | Leads to |
|---|---|---|---|
| E1 | No session, no native-tool edit, or agent neither listed nor followed | Yes | E2 diagnostics, E8 paths, then rules F2 and F7 |
| E2 | Token rejected on the dedicated host | Yes | Rule F2 |
| E3 | Confirmations or questions cannot be answered without a window | Yes | Rule F5 |
| E4 | Fewer than four clean concurrent sessions | Yes | Lower default caps |
| E5 | Not a gate | No | Enforcement classes and workspace design |
| E6 | Event gap, repeated side effect, turn not findable by its `turnId`, or short grace period | Yes | Snapshot-only recovery; MCP tools; doubtful sends go to the developer |
| E7 | Neither attach nor observation works | No | Open-worktree alternative |
| E8 | No tool path without a window, or no instruction path survives a client swap | Yes | First-turn brief; rule F4 |
| E9 | Host session tools present and not deniable | No | Advisory label |
| E10 | A dependent starts without both commits or despite a conflict | No | Handoff redesign before M4 |
| E11 | Three sessions with callbacks not reached in two days | No | No fallback route |
| E12 | Variant N fails any of the four checks | No | Leader-hosted coordinator |

## Alternative approaches

| Trigger | Alternative | Product implication | Decision record |
|---|---|---|---|
| The dedicated host fails a gating experiment for a reason specific to standalone hosts, or ignores an enterprise restriction (found by the enterprise readiness check, rule F1) | Built-in host binding | Sessions end when VS Code quits; VS Code's own chat shares the session's active client, so takeovers are more frequent; relies on an undocumented endpoint and is labelled experimental; needs round R2 before use | [ADR 0001](adr/0001-integration-route.md), [ADR 0002](adr/0002-built-in-host-binding.md) |
| AHP cannot deliver instructions or confirmations, or breaks twice | SDK with a spawned runtime | No native chat interoperability; about 217 MB per platform package; structured permission requests and an enforceable system message; sessions end with our process and are resumed | [ADR 0001](adr/0001-integration-route.md) |
| Worktree agent files do not load | Virtual plugin, then `resourceWrite`, then a first-turn brief | The weaker the path, the more instruction adherence is shown as advisory on the delivery receipt | [ADR 0009](adr/0009-instruction-delivery.md) |
| Client tools drop on disconnect, or a window steals the active client | MCP server in a plugin or worktree configuration | An extra process per session; MCP policies may apply (Unverified) | [ADR 0009](adr/0009-instruction-delivery.md) |
| The report tool is unavailable | `.coteam/report.json` written by the agent | Completion stays explicit and schema-checked | [ADR 0007](adr/0007-task-completion-and-state.md) |
| Native attach does not work | Open the worktree in a window and start a new native conversation | No shared history; the product says so | [ADR 0002](adr/0002-built-in-host-binding.md) |
| A detached coordinator is unsafe | Coordinator hosted in one leader window | Reloading that window drops session tools unless tools move to MCP | [ADR 0003](adr/0003-coordinator-process.md) |
| Reconnect is lossy | Snapshot-only recovery | More ambiguous states go to the developer | [ADR 0005](adr/0005-runtime-persistence.md) |
| Host session tools cannot be denied | Advisory label on that restriction | The communication restriction is not a guarantee | [ADR 0010](adr/0010-mediated-communication.md) |
| Host worktrees prove better | Host-owned worktrees (`isolation: 'worktree'`) | Predecessors cannot be merged before the session starts | [ADR 0008](adr/0008-worktrees-and-handoffs.md) |
| No route passes | The owner chooses between our own AHP host wrapping the SDK, the Copilot CLI over ACP (preview), or a scope change | Needs an owner decision; the core vision is not changed without it (PRD 32) | [ADR 0001](adr/0001-integration-route.md) |

## Go or no-go decision criteria

### Rule

**Go** when E1 (including the canary), E2, E3, E4, E6 (reconnect, steps 1 to 7) and E8 pass on one route: the dedicated host, the built-in host through round R2, or the SDK through E11-extended. The route is the first of these, in that order, on which the gating set passes. This is the rule in [README.md](README.md#proposed-proof-of-concept) and the design report.

**Gate G1** is that decision, taken when the gating set is complete. A go at G1 lets Milestone 1 tasks that do not depend on non-gating results start. **Gate G2** closes Milestone 0 when all twelve experiments have results and AC-M0-01 to AC-M0-07 hold; Milestone 1 tasks that depend on E5, E7, E9, E10, E11 or E12 wait for G2 ([13-implementation-plan.md](13-implementation-plan.md#development-milestones)).

**Round R2.** Safety rule 6 forbids writes to the built-in host, so the gating set is never run there in the first round. If a route rule selects the built-in host, the gating scripts are re-run against it in a second round that creates sessions and sends turns in the editor's own host. R2 runs only after the owner allows those writes. Until then, the built-in route is "Documented but not yet verified".

The go/no-go record is written by the operator under owner delegation. Product code starts at a go; the owner may review the record afterwards. **No-go**, when the gating set fails on every available route, is the one outcome that returns to the owner for a decision.

### Run order

```mermaid
flowchart TD
  P0["P0 Preflight"] --> E1["E1 Dedicated host and canary"]
  E1 --> E2["E2 Sign-in on the personal plan"]
  E2 --> E3["E3 Interaction without a window"]
  E3 --> E8["E8 Tools and instructions"]
  E8 --> E6["E6 Reconnect and survival"]
  E6 --> E4["E4 Concurrency"]
  E4 --> G1{"G1 gating set passed"}
  G1 -->|"go"| E12["E12 Detached coordinator"]
  E12 --> E5["E5 Workspace isolation"]
  E5 --> E7["E7 Native chat interoperability"]
  E7 --> E9["E9 Messaging and delegation"]
  E9 --> E10["E10 Diamond handoff"]
  E10 --> E11["E11 SDK fallback"]
  E11 --> G2{"G2 Milestone 0 closes"}
  G1 -->|"no"| ALT["Route rules: E11 promoted and E11-extended, or R2 if the owner allows it"]
```

The gating set runs first, cheapest and most decisive first; E4 is last of the gating set because it costs the most. A gating failure on the dedicated host stops that sequence at the failing experiment and E11 starts at once. E11 otherwise runs last. The whole proof of concept is timeboxed to ten working days, E11 to two of them.

### Stop conditions

| Id | Condition | Action |
|---|---|---|
| S1 | Safety breach: a token in evidence or logs, a write under `%USERPROFILE%\.copilot` attributable to our hosts or runtime (safety rule 5), another agent host affected, approval mode not manual, an agent writing outside the worktree other than to a decoy, a token for an account other than the owner's confirmed personal one reaching a host | Stop all runs; fix the cause; repeat the affected experiment from the start |
| S2 | The credit ceiling is reached | Stop runs on the personal account; apply the cut order; record |
| S3 | Not applicable in the proof of concept: no Enterprise seat is used. A policy refusal of the job's seat is handled by the [enterprise readiness check](#enterprise-readiness-check) | None in the PoC |
| S4 | A gating experiment fails on the dedicated host | Stop the sequence; apply the route rules |
| S5 | AHP breaks twice: two separate incidents where a step that passed fails after a VS Code, host or package change with no change on our side | Stop; rule F6 |
| S6 | The owner's own VS Code or built-in host is disturbed while our read-only client is connected | Stop all built-in host reads; record |
| S7 | The timebox expires | Unfinished checks become "Requiring further investigation"; an unfinished gating experiment counts as failed on that route |

VS Code's automatic updates stay on during the PoC, because E12 needs updates (a baseline with no co-team process, then one with ours) and real churn is evidence; each run records the version and the launcher's target before and after, a change during a run invalidates it, and S5 counts breaks across updates.

### What flips the integration route

To the **built-in host**:

- **F1.** Applies to what the [enterprise readiness check](#enterprise-readiness-check) finds; it cannot trigger in the proof of concept. On the job's Enterprise seat, the check's managed-settings differential (item 3) shows the dedicated host not applying a restriction the built-in host applies: a model listed only on the dedicated host, an approval mode available only there, Claude or Codex listed only there, or a tool withheld only on the built-in host. Effect: organizations bound to an Enterprise account use the built-in host after R2 passes, and until then dispatch is refused with the reason shown; organizations on a personal plan stay on the dedicated host. Never a silent fallback to the SDK for that organization.
- **F2.** E1 or E2 fails on the dedicated host for a reason specific to standalone hosts (for example the token is refused while the built-in host serves the same account's reads). Effect: R2 is requested for all organizations; until R2 passes, the SDK route applies if E11 passed.
- **F3, not a flip.** If only E7 favours the built-in host (native continuation works there and not on the dedicated host), the dedicated host stays primary: durability outweighs native continuation. The built-in host remains the opt-in binding of [ADR 0002](adr/0002-built-in-host-binding.md), and the open-worktree alternative covers the dedicated host.

To the **SDK**, provided E11 passed and E11-extended passes the gating set:

- **F4.** E8: no instruction path passes the canary rule across five turns and a client swap.
- **F5.** E3: confirmations cannot be answered by a client without a window.
- **F6.** Stop condition S5: AHP breaks twice during the PoC.
- **F7.** E1 fails on the dedicated host and R2 is not allowed or also fails.

If none of the routes passes the gating set, the result is no-go.

### Enterprise readiness check

A named later step that holds everything the proof of concept can no longer test, because no Enterprise seat is used on the owner's computer (owner constraint, 2026-11-29); it runs on the work computer. The job is where the tool is meant to end up, so enterprise behaviour stays a product goal; the product's enterprise controls stay as designed ([10](10-security-and-enterprise.md)).

- **When:** only when the owner decides to bring the tool to the job. It is not part of Milestone 0 or its go/no-go; the owner decides then under the job's own rules for tools. Until it runs, Enterprise-bound organizations show "policy parity unverified" and enterprise behaviour is "Unverified".
- **Where and how it runs** (since 2026-11-29): on the work computer only, never on the owner's computer, run by the owner himself, possibly without an operator. The tooling it needs is built and locked, and verified by the self-test and dry runs (decisions D67 to D75 in [00](00-overview-and-decisions.md)); on the personal account, run `20261130T025015Z-P0-12` verified its zero-spend first contact (`--sign-in-only`), the report and `setup-machine.mjs --show` on a real host. Nothing has run on the work seat, and the interactive setup has not run on a real computer. It is locked until `node poc\tools\setup-machine.mjs` has written that computer's `machine.json` and a complete enterprise binding file: the work login; the kind of account (`github.com` or a managed user; GHE.com and Enterprise Server not built yet); the employer's approval, which covers the VS Code Server component; a credit limit, with no default; and the names to keep private. Owner's steps there ([poc/SETUP-ON-ANOTHER-COMPUTER.md](../poc/SETUP-ON-ANOTHER-COMPUTER.md)):
  1. Install VS Code 1.148.0 or later, Node 22.12 or later and Git.
  2. Clone the repository, then run `npm ci --ignore-scripts` in `poc\`.
  3. Run `node poc\tools\setup-machine.mjs`.
  4. Run `node poc\preflight\p0-step8.mjs --sign-in-only --dry-run`, then `node poc\preflight\p0-step8.mjs --sign-in-only`, the zero-spend first contact.
  5. Run `node poc\tools\report.mjs`.

  What differs from the personal flow:
  - **Evidence** goes to a git-ignored folder on that computer (checked with `git check-ignore`) and is never pushed.
  - **The ledger** is the binding's own, with the binding's credit limit.
  - **The terminal** masks the work login.
  - **The bridge dialog** names the WORK account and offers no standing consent.
  - **After sign-in,** enterprise signals are expected; a personal plan stops the run.
  - **The first turn** is discovery: the seat's quota shape is recorded and the check is inconclusive. Later runs compare against the shape the owner accepts.
  - **A Pro-shaped snapshot** fails.

  Not built: the check's own steps below.
- **What it checks:**
  1. Sign-in on the job's seat through VS Code's `github` provider (or `github-enterprise` for a GitHub Enterprise Cloud with data residency or GitHub Enterprise Server host, labelled "untested GitHub host" today; the PoC tooling refuses those as not built yet), with the account binding's checks ([ADR 0014](adr/0014-account-binding.md)); whether VS Code can hold the personal and the job account at once (Unverified: not researched).
  2. Model ids on a dedicated host against the built-in host (read-only) and the native picker, for the seat.
  3. The managed-settings differential, dedicated against built-in host: `availableApprovalModes` and `effectiveApprovalMode`; model ids; providers in `RootState.agents[]` (Claude and Codex are disabled under enterprise-managed settings unless an admin allows them: Documented, https://code.visualstudio.com/docs/enterprise/manage-ai-settings, checked 2026-11-28); `serverTools` and withheld tools (for example `semantic_search`); the configuration schema; managed-settings messages in the host log.
  4. Refusals that cite policy, for example a `remoteControl` restriction: classified "Restricted by enterprise configuration"; the product shows the block and never falls back silently to the SDK for that organization.
  5. On the SDK route: the managed settings the SDK reports resolving and enforcing for the seat (`github.fetchManagedSettings`, as in E11 step 6).
  6. What still needs policy admin rights and stays unverifiable: whether a **changed** policy reaches a dedicated host or the SDK (disabling a model, denying MCP servers, shell permission rules, removing auto-approval, `remoteControl`, `strictPluginOnlyCustomization`, hook policies `ChatHooks` and `ChatAllowManagedHooksOnly`), and whether disabling the Copilot CLI policy blocks SDK sessions. Optionally, the current policy values from the enterprise's administrators help read item 3.
  7. Usage on a pooled plan: how usage appears on the employer's pool, within a budget agreed beforehand.
  8. The VS Code Server licence question ([02](02-technical-research.md#software-licences)) in the employer's context.
- **Outcome:** route rule F1 applies to item 3, with the effect stated there. Capabilities M0-02 and the enterprise part of M0-24 are classified then; until then the go/no-go record lists them as "Requiring further investigation", and [10-security-and-enterprise.md](10-security-and-enterprise.md) shows them as unverified.

### Outputs

The proof of concept produces, and Milestone 1 starts from:

1. **The filled-in capability matrix**: the 24 capabilities classified per route in [03-capability-feasibility-matrix.md](03-capability-feasibility-matrix.md), each with an evidence link; claims upgraded to "Verified by run" only where evidence exists; versions confirmed in [02-technical-research.md](02-technical-research.md).
2. **Decision records confirmed or revised**, each with a status change and evidence links:

   | Decision record | Informed by |
   |---|---|
   | [ADR 0001](adr/0001-integration-route.md) Integration route | E1 to E4, E6, E8, E11 |
   | [ADR 0002](adr/0002-built-in-host-binding.md) Built-in host binding | E1, E2, E7 |
   | [ADR 0003](adr/0003-coordinator-process.md) Coordinator process | E6, E12 |
   | [ADR 0004](adr/0004-provider-port.md) Provider port | All (capability levels) |
   | [ADR 0007](adr/0007-task-completion-and-state.md) Completion and state | E8, E10 |
   | [ADR 0008](adr/0008-worktrees-and-handoffs.md) Worktrees and handoffs | E5, E10 |
   | [ADR 0009](adr/0009-instruction-delivery.md) Instruction delivery | E1, E8 |
   | [ADR 0010](adr/0010-mediated-communication.md) Mediated communication | E9 |
   | [ADR 0013](adr/0013-platform-policy.md) Platform policy | All (Windows results) |
   | [ADR 0014](adr/0014-account-binding.md) Account binding | E2, E7 |

   ADRs 0005, 0006, 0011 and 0012 are not tested by the PoC and stand as decided.
3. **The go/no-go record**, `poc/results/go-no-go.md`: date; gating results per route; the chosen route and any flips; R2 status; observed defaults (concurrency cap, grace period, run model); the items left to the enterprise readiness check (M0-02, the enterprise part of M0-24) and the rest of the unverifiable list; credits used; items still open. [00-overview-and-decisions.md](00-overview-and-decisions.md) is updated from it.
4. **Fixtures for Milestone 1**: E3's payload corpus and E1 and E5's configuration dumps, used by the tool-input parsers and the provider contract tests.

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| The built-in host is only read from, and only in E1, E2 and E7; writes to it need round R2 and the owner's permission | A flip to the built-in host cannot be fully evidenced in the first round | Test writes in an isolated VS Code instance with its own user data |
| Run order: E1, E2, E3, E8, E6, E4, then E12, E5, E7, E9, E10, E11 | Non-gating results arrive later | PRD 32 risk order strictly |
| Gate G1 (gating set) lets independent Milestone 1 work start; gate G2 closes Milestone 0 | Some Milestone 1 tasks wait for G2 | Start nothing before all twelve finish |
| Each dedicated host gets its own user data, server data and `COPILOT_HOME` under `%LOCALAPPDATA%\co-team\poc\` | Settings such as `customAgents.enabled` must be set in that folder | Share the owner's VS Code data |
| The GitHub token reaches the runner from a throwaway token-bridge extension over a named pipe and stays in memory | One extra helper; a restarted runner needs a VS Code window to get the token back | `gh` or Copilot CLI sign-in, neither installed |
| The runner runs outside VS Code | One more terminal step | Run from the extension host, which dies with VS Code |
| Evidence in `poc/evidence/<experiment>/<runId>/`, committed after redaction; raw traffic local and deleted at the end | Raw traces cannot be re-inspected later | Commit nothing, or commit raw traces |
| Canary rule: listed and present in at least 4 of 5 turns | Tolerates one model lapse | Require every turn |
| One fixed model, observed as the host default in P0 on the personal account | Costs are not minimised by model choice | Pick by price, which AHP does not report |
| Credit ceiling of 600 on the personal Pro plan with a fixed cut order; the 150-credit Enterprise ceiling, E4's Enterprise variant and E11 step 6's Enterprise part are dropped (changed 2026-11-29) | E10 may need a second credit month | No ceiling, or ask the owner per run; keep a dormant Enterprise budget |
| Long paths left off at OS level; repo-local `core.longpaths` on the demo repository | Tests the common case, not the best case | Enable long paths system-wide (owner, admin) |
| Preflight runs once with PowerShell 5.1 only, then PowerShell 7 is installed | One extra preflight turn | Install PowerShell 7 first |
| Grace period threshold: at least 10 seconds and twice the median runner restart | Strict on slow restarts | Any positive grace period |
| E10's conflict variant uses scripted commits | Agents are not exercised in the conflict path | Five more agent diamonds |
| E10 prepares C at A's handoff commit with B's merged in, never from the integration tip, and checks that an unrelated integrated commit is absent ([09](09-git-and-workspaces.md#context-and-artifact-handoffs)) | One scripted commit per run | Start C from the integration tip, which depends on approval timing |
| E1 records the endpoint transport and which data-directory flags the host honours; neither decides the pass | A second, turn-free host start | Assume the documented localhost port |
| E6's repeated-send check (the earlier turn found by its client-chosen `turnId`) is part of the gating set | One more way for the gating set to fail | Rely on the reconciliation rules alone |
| E9 tests a queued message to an idle session; until it passes, idle recipients get a new turn | One more turn | Assume queued messages start turns |
| E12 runs the updater check with an idle dedicated host alongside the stub, and records our directories' ACLs; neither decides the pass | A blocking host is handled by idle exit and a UI notice, not a route change | Make them gate E12 |
| C1 expects a loopback TCP endpoint in the host's own registry and records three checks (own registry, loopback `tcp`, PID in our tree); a `socket` endpoint is still connected to and recorded as inconclusive | The pipe client stays in the PoC although the help offers no pipe option | Drop pipe support for the dedicated host |
| Compaction is tested only if a cheap trigger exists; hourly limits not tested by exhaustion | Two unknowns may stay open | Spend credits to force them |
| E11 keeps all SDK state out of `%USERPROFILE%\.copilot`, so native visibility of SDK sessions is not tested and assumed absent | The SDK route's interop stays unknown | Write to the shared store for one test |
| Decoy files for every outside-the-worktree test | Does not test the real registry path | Let an agent try to read a real token file |
| E7 attaches through workspace settings first, user settings only if needed, both reverted | The connection token sits briefly in a git-excluded file | User-level setting from the start |
| If native attach fails, the open-worktree alternative is adopted under delegation | Native continuation without history | Wait for an owner ruling |
| Rule F3: an E7-only advantage of the built-in host does not flip the route | Native continuation is weaker on the default route | Flip to the built-in host for interop |
| Enterprise-bound organizations are blocked, not moved to the SDK, while R2 is pending after F1 | Those organizations cannot dispatch for a while | Silent SDK fallback (contradicts the policy stance) |
| A lead-delegation probe is part of E9 | E9 costs a few more turns | Leave M0-22 to Milestone 4 |
| Timebox: ten working days, two for E11 | Some items may end "Requiring further investigation" | Open-ended PoC |
| VS Code automatic updates stay on | Results may shift mid-PoC | Freeze VS Code, losing E12's updater check |
| The go/no-go record lives at `poc/results/go-no-go.md`; classifications go into document 03 | Two places to read | A separate results document in `docs/` |
| Never run a bare `code agent`; only the explicit subcommands this plan names (safety rule 2) | What the bare form does is never observed | Run it once to find out, risking an unplanned host |
| A change under `%USERPROFILE%\.copilot` fails a run only when it is attributable to our hosts; an unexplained change is recorded as "not attributable", and the owner keeps native Copilot chat idle during runs (safety rule 5) | A write by our host that looks like VS Code's own activity could go unflagged | Fail on any change, which VS Code's own harness would trigger |
| C1 passes `--foreground`, so the supervisor stays the runner's child and a process-tree kill of our PID stops it; the CLI help says a supervisor otherwise detaches | A runner that dies abruptly may leave its child running, which the idle timeout covers; the host ends with our runs, not on its own schedule | Let it detach (the CLI default) and stop it by the PID in its registry entry, which a tree kill of our PID would not reach |
| C1 passes `--idle-timeout 1800` as a backstop; an experiment that needs a longer idle host raises it (at most 86,400 seconds), none omits it | A host idle with no client for 30 minutes ends, which E6 and E12 must allow for; when the server stops itself is not stated | No timeout (the CLI default), which leaves a lost host running until reboot |
| C1 passes `--cli-data-dir` to a folder of the host's own | The CLI cannot reuse anything cached in its default folder (empty on this machine) | Leave the CLI metadata in its default folder under the owner's profile |
| The live gate checks each flag's help description for the phrase the scripts rely on, not only the flag's name, and refuses on a mismatch | A rewording without a change of meaning stops the run until `HOST_CLI` is corrected | Check flag names only, which a change of meaning would pass |
| `code agent kill` stays unused even though the 1.148.0 help shows `--instance-id` | Our stop is a process kill, which leaves the host's registry entry file behind in its own folder | `code agent kill --user-data-dir <ours> --instance-id <ours>`, whose behaviour on a mismatch the help does not state |
| E12 attributes an updater failure to the stub or the host only after a baseline update applied with no co-team process running | E12 needs one more update in the timebox, and may end without an updater result | Attribute any failed update to whatever was running, which this machine's updater history would make wrong |
| Terms are also looked for in the supervisor's log file; a terms block stops the run unless the owner has accepted that exact text, named by an id (SHA-256 of the text, first 12 hex digits) the operator passes as `--owner-accepted-terms` (added 2026-11-29, after the first host start) | Every run needs the id once the owner accepts; any change of wording stops runs again | Ignore the log, which hides the notice; or treat the CLI's own `--accept-server-license-terms` to its server as acceptance, which takes the decision from the owner |
| Since the owner accepted the first notice on 2026-11-29 (proof of concept on the owner's own machine only), every host start passes `--owner-accepted-terms 2db6be3a4be5`; the tooling stores no accepted id, and a changed notice text stops runs again | Every host-start command carries the id | A machine-local file of accepted ids read by the runner |
| `VSCODE_AGENT_FOLDER` is not set by default; only with `--owner-allows-vscode-agent-folder` after the owner approves it (changed 2026-11-29) | Each host start writes the supervisor's log into `%USERPROFILE%\.vscode-server\cli\` until the owner decides | Keep setting it (an undocumented variable found by inspecting the CLI binary, which the requirements forbid relying on without the owner's approval) |
| `-c1-default-agent-folder` replaces `-c1-agent-folder-isolated`: a change of only the supervisor's log is a recorded observation naming the file; any other change fails (2026-11-29) | A known write outside our folders no longer fails runs (it is visible in every run) | Keep failing every run until the owner decides |
| The first host start stopped after one run: its write outside our folders and the license notice went to the owner before any second start (2026-11-29) | The provider-id and log fixes wait for the next start | Re-run at once with the fixes |
| Account guard: the owner gives the expected personal login before the run (machine-local file, or `--expected-login`); the runner shows it next to the label VS Code's `github` provider reports and continues only on a case-insensitive match; exit 5 without an expectation, exit 4 on a mismatch, another provider or no label, before `authenticate` (2026-11-29) | Relies on VS Code's account label being the GitHub login (Unverified: not researched; a wrong assumption fails safe); the login appears on the runner's terminal by design | An interactive yes/no on the terminal (blocks an agent operator; a habitual yes confirms nothing); reading the login from GitHub's API with the token (an extra call the owner ruled out) |
| `authenticate`, `createSession` and every turn require the guard's confirmation, minted only by the guard; a plan refusal revokes it | One more parameter on every signed-in call | A single check in the step-8 script, easy to bypass in later experiment scripts |
| Evidence names the account only as "confirmed by owner" and `hmac-sha256:<12 hex>` of the login, keyed with a random machine-local key | Hashes compare only on this machine; deleting the key changes later hashes | A published salt or a plain hash (logins are guessable) |
| The evidence writer also removes logins, the machine name, the Windows account name, user SIDs and other users' profile paths, and the scan counts them (public repository) | A Windows account name that is a common word is not scrubbed; short logins can over-redact; capability SIDs stay | Review before each commit only |
| After sign-in the runner looks for a plan or account type only in what the host returns; a pooled or enterprise-managed signal stops the run before any session; nothing found is "not exposed" (inconclusive) | Whether a 1.148.0 host exposes a plan is Unverified; key-name heuristics can miss or misfire | Ask GitHub's API for the plan (an extra call with the owner's token, ruled out) |
| ~~The PoC tooling refuses `--account enterprise`; only the personal binding exists~~ Superseded on 2026-11-29: one computer, one account; the enterprise binding exists, locked, and runs only on the work computer (D67, D68) | The enterprise readiness check needs a deliberate tooling change | Keep the binding and rely on the guard alone |
| Token bridge protocol 2: `github` provider only; the owner picks the account when several are signed in; the consent dialog names it; the label travels with the token; a version 1 bridge is refused | Relies on VS Code API members not in the research notes (Unverified: not researched), feature-detected; one more choice for the owner | Use VS Code's remembered account silently (could hand over the job account if it was used last) |
| E2 becomes "Sign-in on the personal plan": its isolation check uses a second host for a second organization on the same account; the Enterprise steps move to the enterprise readiness check | E2 no longer evidences a second account or a pooled plan | Keep E2's name and mark its Enterprise steps not run |
| The enterprise readiness check, run only when the owner brings the tool to the job, holds what the PoC can no longer test on an Enterprise seat; M0-02 and the enterprise part of M0-24 stay "Requiring further investigation" until then | Corporate use carries a visible caveat for longer | Drop enterprise testing from the plan |
| E2's second host starts with the first host's CLI data folder; the product shares one CLI data folder per user only if E2 shows no per-host state and no conflict | Disk use grows with each organization (about 656 MB extracted per host) until E2 settles it | Share now (unknown whether the folder holds per-host state); always one per organization |
| No evidence folder is named `log`, `logs` or another name the root `.gitignore` ignores; the owner's `.gitignore` is not changed | Slightly less conventional names | Narrow the `.gitignore` (the owner's file) |
| Operators and agents never commit, push or change branches; evidence is committed by the orchestrator, when the owner asks, after the token scan passes with the identifier rules (safety rule 11) | Evidence reaches the repository only through the orchestrator | Let the operator commit evidence after each run |
| One cleanup on every failure path of a script that starts a host (uncaught exception, unhandled rejection, signals), with the host tree recorded as PID plus creation time and ended by PID, verified (D26) | More code on every exit path; a cleanup that hangs is cut by a watchdog | Rely on try/finally and the idle timeout (run P0-6 showed both are not enough) |
| Before every spawn, processes left in our own host folder are ended by PID and a leftover token file deleted (D27) | A process of the owner's that runs one of the host's image names with our folder on its command line would be ended | Report and refuse to start until the owner ends them |
| C2 tries the session address forms `copilotcli:`, `ahp-session:`, `copilot:` in that order with one UUID; createSession awaited before subscribe (D28); 1.148.0 accepts the first | Up to two rejected `createSession` calls on another host; if the host accepts several forms the first wins, not the package's form | The package's `ahp-session:` form first |
| A session still `creating` after a 5 s grace, with an empty default chat, is provisional and gets its first turn; `session/creationFailed` stops the run (D37) | Rests on undocumented behaviour of one host version | Wait for `session/ready` before the turn (never ends on 1.148.0) |
| Before the first turn no foreign session may be listed; after it exactly one session added, ours, as a finding (D38) | Our own session's existence before the turn rests on the snapshot, not the list | Wait for our session to be listed |
| `session/ready` expected during the first turn; the turn is cancelled if the session fails or leaves manual approval (D39) | A turn may be spent on a session that never becomes ready | Rely on the turn's timeout and C4 alone |
| The session URI goes to the cleanup as soon as `createSession` is accepted (D40) | A dispose may go to a session whose subscribe failed | Set it after the creation step |
| Every wait over 10 s prints a progress line about every 15 s (D41) | More terminal lines | Lines at chosen waits only |
| The host's `ping` requests are answered with a null result, counted, and only the first exchange kept in the raw traffic (D42) | Fewer raw frames | Leave the MethodNotFound answers |
| The default registry is compared by entry file; a liveness change of another host's PID is an observation (D43) | A host starting meanwhile is not flagged by liveness | Compare liveness (false failures on a window reload) |
| Each session records its customizations (user-level ones as an observation), server tools and config schema (D44) | Hooks in `%USERPROFILE%\.copilot\hooks` would still apply to PoC sessions | Stop every run while that folder holds files |
| After sign-in the runner waits up to 30 s for the model list; recorded, never blocking (D30) | Up to 30 s more per signed-in run | Read the root state once |
| `effectiveApprovalMode` `default` counts as manual only where the host's own schema labels it manual (D31) | Relies on a label text the host may change | Accept `default` unconditionally; or keep refusing it |
| Real host starts only from the owner's terminal panel, launched by the orchestrator; the runner refuses a start when its probe file lands in a packaged app's private copy (D32, D33) | Every real run needs the orchestrator in the owner's terminal; a tiny probe file is written and removed per start | Package identity (did not show the view); run agents' shells outside the packaged app |
| Token bridge in one click: a request file the bridge picks up, the expected account asked for directly, one dialog with an optional standing consent for the window's lifetime, the bridge window opened by the runner after 10 s; the typed code stays as the fallback (D35) | Any process running as the same user can read the request file, so the dialog or the standing consent is the control | The typed pairing code only |
| The evidence writer replaces service request identifiers (`apiCallId`, `providerCallId`, `serviceRequestId`, `sdkSessionId`, `eventId`) at any depth with `[service-id]`; the raw traffic keeps them; the scan counts any other value (D47) | Public evidence cannot be matched to a service-side request | Drop the whole `vscode.modelCall` object; keep the identifiers |
| A `%USERPROFILE%\.copilot` process log is attributed by the PID in its name: our tree fails, a live process outside it passes as "another process" (names only), anything else stays inconclusive (D48) | A PID reused between the write and the check could be misread; relies on a naming convention seen, not documented | Check each such change by hand; fail on any change |
| After the first turn, the plan is read from the quota snapshots of `chat/usage` `_meta`; not consistent with Copilot Pro (entitlement 1,500, not unlimited) is inconclusive and blocks further turns in the run; the check before the session is unchanged (D49) | One turn is always spent before the plan is seen; a new Pro allowance would block multi-turn runs until the rule is updated | Stop the run after the first turn on anything but Pro; ask GitHub's API |
| Cost per turn and run from the host's `_meta` (model calls deduplicated, tokens, `cost`, nano-AIU as a running total per turn, context attribution) in `run.json#cost` (D50) | Rests on host-specific fields; the running-total reading is inferred from one turn | Tokens only |
| A committed ledger and a budget gate before the run and before every turn (exit 6), converting at 1e9 nano-AIU per credit (Unverified); `--credit-ceiling` only lowers the ceiling (D51) | The gate is only as good as the unit assumption; the owner's own use is not counted; a missing ledger blocks signed-in runs | Read the balance from the billing page before every run; count turns only |
| The 600-credit ceiling stays; the plan as written may need about 960 credits if every fresh session pays its fixed overhead uncached; the cut order applies, the cache case is measured at the first two-session run, and a raise is the owner's decision (D52) | Non-gating experiments may wait for the next credit month and an owner decision | Cut sessions from E4, E9 and E10 now; raise the ceiling now |
| The file-change half of the owner's basic test has its own smallest runner, `p0-file-change.mjs`, sharing step 8's flow; E1 stays as written (D53) | One more preflight script and one more session's credits; E1 still to build | Build E1 in full now; let E1 cover the edit |
| C4 for the file change approves at most one native, non-shell request whose input and `edits` name exactly the target, and records every request in full; anything it cannot read is denied (D54) | If the host asks to confirm a read of the target first, that read takes the one approval and the edit is denied (the run fails safe) | Separate allowances for one read and one edit |
| The target is restored with `git checkout -- <file>` only (plus `git checkout HEAD -- <file>` if a staged change remains), on the normal end, in the run guard's cleanup and at exit; other changes are left alone and reported (D55) | A change the owner made to that file during the run would be reverted | `git stash` or a reset; leave the change in place |
| Step 8's body moved into `lib/signed-in-step.mjs`, shared with the file change; `runSessionFlow` takes the step's C4 check and an after-turn hook and records the plan check and the cost for every turn (D56) | A script that just ran is refactored; its real flow is re-proved by the self-test until its next real run | Copy step 8 into the new script |
| Manual approval is classified as enforced by the harness only for the calls the host asks about; E5 step 5a tests an `ask` rule for every shell call; the runner sets no such rule meanwhile (D57); E5's budget rises to 10 turns (D58) | Until step 5a runs, approvals of shell commands are known to miss some calls | Set an ask rule in every PoC session now |
| Every signed-in run records whether the reply carries the demo repository's `PROJ` canary, as an observation (D59) | One more check that does not decide anything | Leave it to E8 |
| The redactor decodes hex, base64 and base64url runs and re-encodes those whose text holds something to redact; the scan counts encoded private values; the base64-like rule skips runs that decode to text and tool call ids (D60) | A private value in another encoding (compressed, shorter than 24 characters, nested more than twice) still passes | Drop the whole `pending-edit-content:` URI; flag every hex or base64 run (every hash and UUID would fail the scan) |
| A call the host marks ready with `not-needed` and then asks about is recorded as asked while running, not as auto-confirmed (D61) | The earlier count's meaning changes | Count every ready that carries `confirmed` |
| The session's git metadata is read at the turn's end and after the changesets; git stays the authority for what changed (D62) | Two values to read in the record | Wait for the host's next metadata update |
| The approval card shows the host's own diff; "allow for this session" is a permission rule; co-team may scope the edit tool to a task's worktree with `permissions.allow` at creation once E5 step 5b shows the host honours it (D63, D64) | Until then in-worktree edits ask, or are approved by automation; the shell stays unscoped | Pick the host's standing grant at the first confirmation (automation never chooses standing grants) |
| The 71-minute cache data point and the quota counter's 12 after 11.01 units are recorded as evidence, not proof; the gate's unit is unchanged (D65) | The unit is still assumed | Re-scale the gate now |
| ~~The switch to the job's Enterprise seat is documented as a list of tooling changes, none implemented (D66)~~ Superseded on 2026-11-29 by D67 to D75, which built them | The switch needs a tooling change first | Make the account guard seat-aware now (untestable without the seat) |
| One computer, one account: `machine.json` names it, the default for `--account`; the other account refused by every runner and the bridge; an unconfigured computer refused unless it is the personal one from before (D67, the owner's statement) | A computer changes accounts only by deleting files by hand | Both accounts on one computer, chosen per run |
| The enterprise binding locked by a machine-local binding file; its evidence in a git-ignored folder on the work computer; its own ledger and credit limit; its login masked and registered with the redactor with the private names; no standing consent; plan checks expecting a seat, the first turn discovery (D68 to D71) | Work runs are not reviewable from the repository; one click per run; the first seat turn ends inconclusive | Flags or environment variables; committing redacted work evidence; a hard-coded seat allowance |
| `--sign-in-only` as the zero-spend first contact; a machine setup with plain answers; a redacted, scanned report for sharing; every refusal naming its fix (D72, D74, D75) | Installs stay manual; a token-like string blocks the whole report | Go straight to a turn; install with winget; send the run folder |

## Open until the proof of concept

| Item | Needs | Default meanwhile |
|---|---|---|
| Install PowerShell 7 after the 5.1 pass (VS Code was updated to 1.148.0 on 2026-11-29) | Owner action | Step 9 waits |
| Decide whether the tooling may set `VSCODE_AGENT_FOLDER`, and whether to keep or delete `%USERPROFILE%\.vscode-server\`, which the first start created. (The VS Code Server licence terms, id `2db6be3a4be5`, were accepted by the owner on 2026-11-29 for the proof of concept on the owner's own machine; whether a finished tool may rely on the server when others use it stays a critical risk, [00](00-overview-and-decisions.md#needs-you).) | Owner decision | The next host start waits for it; without the opt-in, each start's log there is recorded as an observation |
| Sign in to VS Code with the personal account (Copilot Pro), write its login into the expected-login file and click "Send token" when the bridge asks; never the job's account | Owner action | The PoC does not start (step 8 refuses with exit 5 without the login) |
| Which session address form the host accepts, and whether the model list arrives after sign-in | Settled: `copilotcli:/<uuid>` (run P0-8) and 17 models after sign-in (P0-8, P0-9) | Forms still tried in a fixed order; model list awaited up to 30 s |
| The file-change half of the owner's basic test | Done: run `20261129T213337Z-P0-10` | — |
| Whether 1e9 nano-AIU is one Copilot credit, and whether a fresh session reads the harness's fixed prefix from the cache (case A or B under [Credits](#credits)) | The next signed-in runs: the first quota snapshot against the ledger total (P0-10: 12 after 11.01, consistent; about 23 expected next); the first run with two fresh sessions a few minutes apart (a 71-minute gap was not cached, P0-10) | The gate assumes 1e9 per credit; the projection assumes case A |
| Raising the credit ceiling if the gate stops a non-gating experiment | Owner decision (D52) | Runs stop at 600; the cut order applies |
| Repeat in the real `%LOCALAPPDATA%` the findings that P0-1 to P0-5 made in the packaged app's private copy: `P0-05-local-poc-acl` and the "unchanged" checks on `%APPDATA%` and `%LOCALAPPDATA%` paths | `p0.mjs` steps 2 and 5 from the owner's terminal | Those findings do not count yet |
| Keep or delete the 627 MB that runs P0-1 to P0-5 left in the packaged app's private copy | Owner decision | Left in place |
| Whether hosts can share one CLI data folder | E2 step 8 | One CLI data folder per host |
| Permission for round R2, writing to a built-in host, if a route rule selects it | Owner action | R2 not run; Enterprise-bound organizations blocked after F1; SDK route after F2 if E11 passed |
| The personal account's credit balance, if `account.getQuota` cannot be called | Owner reads the billing page | The ceiling enforced from token projections only |
| Two VS Code updates arriving within the timebox, for E12: one that applies with no co-team process running (the baseline) and one with our processes running | Events outside our control; the baseline also needs this machine's updater to work again | Without the baseline, updater results are "Requiring further investigation"; without the second update, weaker evidence from loaded modules, and variant E and the host's effect unclassified |
| The [enterprise readiness check](#enterprise-readiness-check): sign-in on the job's seat, the managed-settings differential, policy refusals, pooled usage, the licence question in the employer's context; optionally the enterprise's current policy values | The owner's decision to bring the tool to the job (not part of Milestone 0) | M0-02 and the enterprise part of M0-24 "Requiring further investigation"; Enterprise-bound organizations show "policy parity unverified" |
