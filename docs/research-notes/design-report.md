<!-- Raw research note: Independent design report (revised with the AHP follow-up). Produced by a research agent on 2026-11-28 and saved unedited. Where it differs from the numbered documents in docs/, the numbered documents win. -->

# AI Engineering Team Manager: architecture, proof of concept and plan (revised with the AHP findings)

## What the AHP follow-up changed

- **Route order is unchanged**: dedicated host primary, built-in host opt-in, SDK fallback. AHP has no instructions field, so its go/no-go now hinges on instruction delivery, and that test moves into the first experiment.
- **Instruction delivery**: the default is generated agent and rules files discovered in the worktree. A virtual plugin in `activeClient.customizations` replaces them once its fetch path is proven. Model and agent are set on every turn we send.
- **Tools**: client-contributed tools are primary (confirmed). They belong to the session's active client, so native interaction is modelled as a takeover, and a schema-validated report file is the fallback completion signal.
- **Confirmations**: our dashboard can answer them, but automated scope checks are best-effort (raw `toolInput`, first answer wins). Hard restrictions move into `config.permissions`, `sandboxEnabled` and `mode`.
- **Dispatch idempotency** uses the client-chosen session URI.
- **Worktrees stay ours** with `isolation: 'folder'`. Integration state is derived from Git, because native UI can merge.
- **New threat**: a same-user agent can read the host's endpoint token and approve its own tool calls.
- **Smaller changes**: usage is tokens only; `ask_human` is dropped in favour of native typed questions.

## 0. Evidence from read-only checks (this machine and npm, 2026-11-28)

- **Installed VS Code is 1.142.0**, below the 1.143 agent-host default; the PoC needs an upgrade. Its CLI has `code agent host|ps|stop|kill|logs|endpoints`; flags may differ in 1.148.
- **`code agent host` flags**:
  - `--new-instance` starts an independent supervisor and never touches other registry entries.
  - `--replace` kills any agent host on the machine; never use it.
  - `--idle-timeout` defaults to never self-terminating.
  - `--connection-token-file`, `--user-data-dir`, `--server-data-dir` exist.
- **CLI observe/cancel**: `ps --json`, `logs <session-uri>`, `stop <session-uri>`.
- **Endpoint registry** `%APPDATA%\Code\agent-host\local-endpoint\entries\*.json`, schema v2: `{schemaVersion,type,pid,instanceId,endpoint{type,path},connectionToken,protocolVersion}`. Four entries exist, some dated August, so stale entries look normal and liveness must be checked.
- **`@microsoft/agent-host-protocol` 1.1.0**: zero dependencies, ESM, about 2 MB; exports `./client`, `./ws`, `./hosts` (a `MultiHostClient` with reconnect supervision). Its client docs mention a server-initiated `resourceRequest` answered by `setServerRequestHandler`, a likely fetch path for client-published plugin content (untested).
- **`@microsoft/copilot-sdk` 2.0.4**: depends on `koffi` (native FFI) and per-platform runtime packages; `@microsoft/copilot-sdk-win32-x64` is 217 MB unpacked.
- **Machine**: Node 22.23.4, no `pwsh`, no `copilot` CLI, `LongPathsEnabled=0`, `core.longpaths` unset.

## 1. Integration route

**Decision**
- **Primary**: AHP client against a dedicated host started with `code agent host --new-instance`, one host per GitHub-account/organization binding. The coordinator is the single client and the session's active client.
- **Second binding of the same adapter**: VS Code's built-in host, opt-in and labelled experimental. Use it to adopt or observe a native session, and for policy-governed organizations if the standalone host does not enforce managed settings.
- **Fallback**: Copilot SDK with spawned runtime behind the same port, passing contract tests but out of the VSIX until needed.
- **Rejected for now**: SDK sessions republished via `startAhpHost`, and our own AHP host.

| Criterion | (a) built-in host | (b) dedicated host | (c) SDK spawned |
|---|---|---|---|
| PRD 22.2 rank / support | Rank 1 in spirit; endpoint published by default but no stability statement, discovery schema already broken once (v1 ignored); needs explicit approval | Rank 2; CLI-documented | Rank 3; GA, high churn |
| Auth | We call `authenticate` per connection | Same | Token source undocumented |
| Enterprise policy | Inherits editor policy | Unverified | Opt-in by us |
| Role instructions | Custom agent per message; no system prompt field | Same | `systemMessage`, `organizationText` |
| Confirmation detail | Raw `toolInput`, `edits`, option ids | Same | Structured (command, paths, URLs) |
| 14.2 interop | Same sessions; deep link exists (unverified) | Via `chat.remoteAgentHosts`; deep link has no host component | None unless listed as external |
| Durability | Ends when the app quits | Outlives windows and app | Ends with our process, then resume |
| Packaging | 2 MB pure JS | 2 MB plus the `code` CLI | 217 MB per platform plus FFI |
| Claude/Codex later | Same transport (client tools confirmed on Claude) | Same | Separate SDKs |
| Visual Studio / standalone | No | Yes | Yes |

**Why (b) over (a)**
- Sessions and their tool endpoint must outlive windows and weekly updates.
- One active client holds a session's tools and customizations, so there must be one stable client.
- A host per account keeps a personal and a corporate Copilot seat apart.
- Our sessions stay out of the user's own chat list unless they attach.

**What flips the choice**
- To (a): the standalone host ignores a restriction the editor host enforces on the Enterprise seat, or sessions on a dedicated host cannot be opened and continued natively while built-in ones can. The second case trades durability for interop and is your call.
- To (c): no instruction path makes a canary survive several turns and a client swap, or clients cannot answer confirmations without a window, or AHP breaks twice during the PoC.

**Policy stance**: if a host refuses us because of policy (for example `remoteControl: disabled`), show the block. Never silently fall back to the SDK for that organization.

**Remaining unknowns, both branches**

| Unknown | If yes | If no |
|---|---|---|
| Host fetches client-published virtual plugins | Move instructions and MCP into the plugin; no files | Keep worktree files |
| `github.copilot.chat.cli.customAgents.enabled` (default false) gates `Message.agent` on a standalone host | Use plugin rules or an instructions file; if neither loads, flip to (c) | Agent file is the role carrier |
| A window opening a session replaces the active client | Tools via MCP in worktree config instead of client tools | Client tools stay primary |
| `config.permissions` can deny host session tools and paths | Harness-enforced denial | Best-effort denial by `toolName` at confirmation |
| Config mutable after creation | Apply policy edits live | Policy edits apply to new attempts only (assume this) |
| Standalone host enforces managed settings | (b) for all orgs | Enterprise-bound orgs default to (a) or are blocked |
| Second client can ride the workbench token on (a) | Skip `authenticate` | Call it with our token (assume this) |

**Provider port**: capabilities are levels, and each session gets a receipt.

```ts
interface Provider {
  id: string;                                   // "ahp:copilot@dedicated/<binding>"
  probe(): Promise<CapabilityReport>;
  createSession(spec: SessionSpec): Promise<{ ref: SessionRef; receipt: DeliveryReceipt }>;
  attach(ref: SessionRef): Promise<SessionHandle>;
  listSessions(scope: ProviderScope): Promise<SessionSummary[]>;
}
interface TurnRequest { text: string; model?: string; agentRef?: string;
  delivery: 'immediate' | 'queued' | 'steering'; turnKey: string; }
```

- `SessionSpec` carries intents: instruction layers, tool grants, roots, permission policy, posture.
- `CapabilityReport` examples: `instructionDelivery: system-append | agent-per-message | first-message`, `permissionDetail: structured | raw`, `nativeUi: same-session | attachable | none`, `durability: host-outlives-ide | ide-lifetime | resume-only`.
- `DeliveryReceipt` records, per intent, the mechanism and class (ours, harness, advisory, not delivered). It is persisted and drives UI badges.
- Model and agent are per turn in the port; the SDK adapter reports them as session-scoped.
- Permission requests normalize to `{kind, paths?, command?, urls?, raw, confidence}`. The AHP adapter sets confidence from per-tool parsers.
- Events normalize to about 12 kinds plus raw passthrough. Completion is never a provider event.

## 2. Process architecture

**Decision**: one coordinator process per OS user, started on demand, with all windows as thin clients. The architecture is "single coordinator behind a pipe". Detached hosting is the default; hosting inside a leader extension host with the same protocol is the fallback.

**Compelling requirements (PRD 23)**
1. Sessions outlive windows, so whatever receives task reports, answers confirmations and starts dependents must too.
2. A session's tools and customizations belong to its one active client. On disconnect the host removes that client after a grace period and fails in-flight calls. A window-hosted client would drop tools on every reload.
3. Authentication is per connection, so one process should hold the token.
4. N worktree windows need one scheduler and one journal writer; leader election fails worse than a daemon.
5. A Visual Studio or standalone UI becomes another pipe client.

**Costs**: lifecycle, version skew, EDR optics, harder debugging. Mitigate with an `attached` mode (child of the extension host) for M0-M1.

**Lifecycle**
- First window spawns it; single instance by exclusive bind of a randomly suffixed named pipe recorded in `%LOCALAPPDATA%\co-team\run\`.
- Handshake carries `{protocolVersion, coreVersion}`. A newer client asks the old daemon to drain and respawns it.
- Idle exit after 10 minutes with no clients and no non-terminal executions.
- Runtime: do not run detached on `Code.exe` (`ELECTRON_RUN_AS_NODE`) until the PoC shows it does not block the Windows updater. Use Node 22.12+ from PATH through M5; bundle `node.exe` in a `win32-x64` VSIX at M6.

**IPC**: JSON-RPC over a named pipe, AHP-style (subscribe, then snapshot plus sequenced actions, shared reducers). No TCP listener for the core API.

**Channel security**
- Assume Node cannot set a pipe DACL; authenticate at the application layer with challenge-response on a secret the spawning window stores in VS Code `SecretStorage`.
- Two roles: UI client, and session tool identity (one session, one org, ends with the attempt).
- Human-only actions (approve plan, accept, integrate, approve knowledge) require the UI role.
- This is a guarantee against other OS users. It only raises the bar against a same-user process, including an agent's shell.

**Stays in the extension host**: views, webview hosting, commands, native diff, `vscode.authentication` (account chosen per org; token handed to the coordinator in memory), consented settings writes, opening worktree windows, Workspace Trust.

## 3. Tools and instruction layers

**Tools**: one handler library (`(ctx, args) => result`) with three bindings: AHP client tool, MCP, SDK `defineTool`. Context comes from the session identity, never from arguments.
- Knowledge: search projects, get profile, search knowledge, get standard, read reference excerpt, propose knowledge.
- Coordination: report task result, propose plan or plan change, message teammate, get handoff.
- Agent-to-human questions use native `chat/inputRequested` typed questions.
- Every write-type tool only proposes.

**Tool delivery under AHP**
- Primary: client-contributed tools in `activeClient`. They are confirmed on Copilot and Claude and need no extra process. They are probably outside MCP allowlists; I have not confirmed that.
- When another client becomes active, the session enters `human_driving`: we send no turns and re-assert on hand-back.
- Fallback completion signal: the agent writes the same schema to `.coteam/report.json` (git-excluded) if the tool is unavailable.
- Flip to MCP declared in worktree config if a window merely opening a session steals the active client, or the grace period is shorter than a coordinator restart.
- `lm.registerTool` is not used.

**Instruction layers**: a deterministic resolver produces ordered sections with provenance and a conflict report. Conflicts are detected only on explicit topic keys; a lower layer overriding a mandatory key is dropped and shown.

| Layer | AHP | SDK |
|---|---|---|
| Org mandatory and defaults | Generated rules/instructions file, so it applies even to turns without our agent | `instructions.organizationText` plus `systemMessage` |
| Team, agent | Generated custom agent (body is the system prompt), selected on every turn we send | `agents.definitions/selected` |
| Project | Native repo files, untouched | `enableConfigDiscovery: true` |
| Assignment | First-turn brief | Same |
| Follow-up | Queued or steering message | `send` |

- Generated files live in the worktree, excluded through `info/exclude`. That path survives active-client swaps and coordinator restarts, and the agent appears in the native picker.
- Org content is never written under `~/.copilot`.
- Splitting org rules from the role agent matters because the agent is per message: a native follow-up may run without our agent.

**Classification**

| Control | AHP | SDK |
|---|---|---|
| Dependency gating, caps, plan/acceptance/integration gates | Ours | Ours |
| Org scope of tool calls; knowledge authoritative only after approval | Ours | Ours |
| Topology on our message tool | Ours | Ours |
| Native `create_session` / `send_message` | Harness if `config.permissions` can deny them; else ours best-effort by `toolName` (each call asks) plus the host's hourly limits | Harness (`excludedTools`; subagent gap) |
| Model, agent | Ours on turns we send; native turns use the user's picker | Harness (session) |
| Planning posture | Harness (`mode: plan`) | Tool exclusion |
| Approval level | Harness (`autoApprove`, default manual; policy may remove auto) | Ours via callback |
| Approve/deny from dashboard | Works, not exclusive (first answer wins) | Ours exclusively |
| Automated scope decisions | Best-effort: `toolName` and `edits` reliable, shell text not; unknown goes to a human | Ours on structured details |
| Sandbox | Harness (`sandboxEnabled`; Windows behaviour unverified) | Harness |
| Writes confined to scope | Post-hoc diff check (ours) | Same |
| Reads outside the workspace | Not enforceable without the sandbox | Same |
| Instruction adherence | Advisory; loading guaranteed only on turns carrying our agent | Advisory; system-level loading guaranteed |
| Enterprise policy | Harness | Harness if we opt in |

Our automation never selects "allow for session" or "allow always" options; those are standing grants and need a human click.

## 4. Persistence

| Tier | Location | Format |
|---|---|---|
| Shared org config | One Git repo per organization | One entity per file. `org.json`; `standards/<id>.md`, `knowledge/<scope>/<id>.md`, `projects/<id>/profile.md` (Markdown plus YAML frontmatter: id, level/status, provenance, verifiedAt); `agents/<id>.agent.md` (pure native) plus `<id>.coteam.json` sidecar; `teams/<id>.json` with three separate edge arrays; `workflows/`, `policies/` |
| Machine-local | `%LOCALAPPDATA%\co-team\config.json` | Org registry (orgId to repo path, account binding), project path mappings, preferences. Active org is per-window state and a required parameter of every launch |
| Runtime | `%LOCALAPPDATA%\co-team\state\orgs\<orgId>\` | Journal segments, snapshots, artifacts |

**Decision: append-only JSONL journal with snapshots and in-memory projections; no database as source of truth.**
- One writer; small volume if deltas are not journaled.
- The domain is state machines with an audit trail, so event sourcing gives approvals, provenance and recovery by construction.
- No native module and no reliance on `node:sqlite` while it is a release candidate.
- Mechanics: fsync on consequential events; truncate a torn tail on load; snapshots written temp, fsync, rename, with retry on Windows `EPERM`.
- If history queries outgrow projections, add a rebuildable `node:sqlite` index as a cache. Flip to SQLite WAL only if single-writer dies.

**Versioning**
- Every file has `kind` and `schema`. Events carry a per-type `v` and are upcast on read, never rewritten.
- Org-repo migrations are explicit user-triggered commits. Readers preserve unknown fields and go read-only when `schema` exceeds what they support.

**Structural isolation**
- State is physically per org.
- Every store and tool API takes an `OrgScope` handle; there is no cross-org query and no bare-path API.
- Project roots are canonicalized (realpath, case-folded, junction escapes rejected) and belong to one org only.
- One agent host per account binding.
- No transcripts stored: refs, transitions, tool-call summaries, structured payloads, relayed messages, and per-turn token usage as reported.

## 5. Orchestration

**Dimensions** (orthogonal fields per task)

| Dimension | States | Truth |
|---|---|---|
| Schedule | blocked, ready, queued, dispatched, closed; held, cancelled, stale | Ours |
| Work | not_started, running, human_driving, idle_unreported, reported(done/blocked/failed), abandoned | Ours |
| Session (per attempt) | creating, idle, in_progress, input_needed(confirmation/question), error(resumable or not), disconnected, unknown, disposed | Provider (`SessionStatus` bits, turn end state) |
| Validation | not_required, pending, running, passed, failed, waived | Ours |
| Acceptance | not_requested, awaiting, accepted, changes_requested | Human |
| Integration | none, ready, integrated(sha), conflicted | Git reachability |

Execution state is derived, except planning, approval, pause and cancel.

**Completion**
- A task is `reported` only on a schema-valid report from the bound attempt (tool call or report file): outcome, commits or "no changes", criteria checklist with evidence, open issues.
- The coordinator then verifies: turn ended, HEAD descends from base, tree clean or checkpoint-committed, changed paths within scope.
- Idle without a report becomes `idle_unreported`, gets one bounded nudge, then `needs_attention`. A human may mark it reported, recorded as an override.
- Validation is command exit codes run by the coordinator, optionally a reviewer-agent verdict labelled as judgement.

**Scheduling**: a pure function `schedule(state, limits) => actions`.
1. Eligible: plan approved, not paused, every dependency edge satisfied at its level (`reported | validated | accepted | integrated`), prior gates approved.
2. Total order: priority, topological rank, creation sequence.
3. Admit under the minimum of provider, org, team and execution caps, plus one writer per workspace.
4. Dispatch: journal `DispatchIntended` with a session URI derived from the attempt id, `createSession` on that `channel`, `SessionBound`, send turn with our turn key, `TurnSent`. A duplicate create is detectable by URI.
5. Resumable errors use `chat/turnResume` up to a bound. Other failures retry as new attempts up to N. Downstream tasks stay blocked with a reason and are never auto-cancelled.
6. Plan edits create a new plan version. Running work is untouched; consumers of changed or rejected inputs are flagged `stale`.
7. Acyclicity is checked on execution edges only.
8. Pause stops admission and never claims suspension.

**Lead protocol**
- Planning session runs in `mode: plan` with knowledge tools and `propose_plan`.
- Payload: tasks (key, instructions, assignee slot or human, dependencies with level, criteria, validation, workspace, modification scope), requested agents, open questions.
- Coordinator checks: schema, acyclic, assignees exist, task count within limit, scopes inside authorized roots, dynamic agents only if allowed and within limit.
- Mandatory gates are injected by policy and are not editable. Limits are not fields.
- Errors return structured, at most 3 revisions. Human approval is the default; auto-approval is never allowed for plans adding agents or cross-project writes.
- During execution the lead receives digests and may call `propose_plan_change` and `message_teammate`. It never creates sessions.
- Every plan element carries `origin: lead | human | policy`. A lost lead session is re-bootstrapped from the journal.

**Communication modes**

| Mode | Enforcement |
|---|---|
| Independent | Message tool not granted (ours); host session tools denied; filesystem side channels remain (advisory) |
| Via lead | Member-to-lead edges only (ours) |
| Direct / explicit | Edge check against the team graph (ours) |

Delivery is a client-dispatched queued message with a provenance header. It is rate-limited per pair, with a loop breaker, and fully logged. AHP has no parent/child field, so relationships live in our journal.

**Reconciliation**

| Journal | Provider | Action |
|---|---|---|
| Intended, unbound | Session URI exists / absent | Adopt / create |
| Bound, no TurnSent | Turn present / absent (`fetchTurns`) | Record / send |
| Running | InProgress / InputNeeded | Resubscribe / surface |
| Running | Active client is not us | `human_driving`; no turns |
| Running | Idle, no report | `idle_unreported` |
| Running | Missing | `disconnected`, then `lost`; human chooses retry |
| Any | Host unreachable | `unknown`; stop admitting |

Sends are at-most-once and ambiguity goes to a human. The journal wins for our states; the provider wins for session state.

## 6. Git and worktrees

**Scheme**
- Branches: `coteam/<exec6>/<taskKey>-<slug>` and `coteam/<exec6>/integration`, lowercase and sanitized for reserved names.
- Worktrees outside the repo at a short configurable root, default `%USERPROFILE%\.ct\w\<repo6>\<exec6>\<task>`.
- **We own worktrees and create sessions with `isolation: 'folder'`.** Host isolation creates the worktree on first send, so we cannot pre-merge predecessors, and archiving a worktree session commits and removes it outside our cleanup rules. The SDK has no equivalent.
- Flip if host worktrees give base-branch and path control and native review works markedly better with them.
- Git operations are serialized per common git dir; status polling uses `GIT_OPTIONAL_LOCKS=0`.

**Handoff**
- The artifact is a commit sha plus a journaled manifest (from, to, sha, stat, report, validation).
- Single predecessor: the dependent branches from that sha.
- Multiple predecessors: the coordinator merges the handoff shas in deterministic order onto the integration tip inside the dependent's new worktree before the session starts.
- On conflict the task does not start (`blocked: handoff_conflict`): developer resolves in the merge editor, or an explicit visible conflict-resolution task, or re-sequencing.
- `git merge-tree --write-tree` predicts conflicts between sibling branches for early warning.
- Always commits, never patches (CRLF drift). Non-code artifacts are committed or stored as attempt artifacts behind `get_handoff`.
- Integration is a developer-approved merge into the execution's integration branch. We never call `invokeChangesetOperation` to merge, and we derive integration state from reachability because native UI can merge too.
- The changeset channel (release candidate) is used only for display; Git stays the truth for scope checks.
- Other projects are read through our excerpt tool, not added as working directories.

**Manual edits and native takeover**
- An explicit Take over stops turns. Hand back computes the diff and informs the agent.
- A native client becoming active triggers the same state automatically.
- Edits made without takeover are detected at turn boundaries. This is an advisory lock and is stated as such.

**Cleanup**: allowed only when the session is disposed, status is clean including untracked files, and the tip is reachable from integration or archived under `refs/coteam/archive/...`. Otherwise an itemized confirmation is required; no implicit `--force`.

**Windows hazards**
- Long paths are off on this machine: keep roots short and set repo-local `core.longpaths` with consent.
- File locks from dev servers, language servers and antivirus: retry, then `cleanup_pending`.
- Refs are case-insensitive.
- No symlinks: setup is a per-project script plus an explicit copy-ignored-files allowlist and a port-offset variable.

## 7. Security

| Threat | Mitigation | Status |
|---|---|---|
| Cross-org leakage | Section 4 isolation; host per account binding; nothing org-specific in user-level Copilot folders; we list only sessions we created; host session tools denied | Guarantee for our stores and tools; not for harness-side memory or a shell |
| Prompt injection (repo, knowledge, messages) | Agent tools only propose; schema and policy validation before any consequential action; retrieved content returned as labelled data; approval UI shows exact text and flags instruction-like or hidden content | Limits blast radius; not prevention |
| Shell reads or writes outside the workspace | `autoApprove` manual by default; `sandboxEnabled` where it works; deny rules in `config.permissions`; post-hoc scope check; tamper detection on org repo and state dir | Not a guarantee; stated in UI |
| Agent self-approval through the host endpoint | The discovery file holds a connection token readable by the same user, so an agent with a shell could attach and approve its own calls. Deny reads of the registry path if rules allow; sandbox; never auto-approve shell | Residual harness-level risk, also true of native VS Code |
| Confirmation race | Any subscribed client can answer first. Put hard limits in harness config, not in our answers | Our automated denials are best-effort |
| Secrets in knowledge | Pattern plus entropy scan at proposal and at approval; high-confidence hits block; payload redaction before journaling; manual push; recommend push protection | Best effort |
| Local IPC abuse | Section 2 controls; AHP token via `--connection-token-file`, never on a command line or in logs; GitHub token in memory only | Guarantee across OS users only |
| Hostile registered repo | Registration is an explicit trust decision, because repo hooks and discovered customizations run unprompted | Disclosure |

## 8. Proof of concept

Preflight: upgrade VS Code; record `code agent host` first-run behaviour; run once with PowerShell 5.1 only. Plain Node scripts under `poc/` and a demo repo.

| # | Risk | Hypothesis | Method and evidence | Pass | If fail |
|---|---|---|---|---|---|
| E1 | 1, 3 | A dedicated host runs native Copilot sessions for an external client, and a generated agent body reaches the model | `authenticate`; dump `resolveSessionConfig` and compare with the VS Code host's keys; `createSession` twice on one `channel`; turn with `Message.model` and `Message.agent` whose file carries a canary | Native-tool file edit; canary honoured; duplicate create detectable | Repeat on (a); then E8 alternatives; then E11 |
| E2 | 2 | Existing auth works on both plans | `authenticate` with a `vscode.authentication` session: required scopes, second account, unauthenticated error; on (a), whether a second client must authenticate; model list vs native picker; host logs for managed-settings fetch | Runs on Pro and Enterprise; model lists match | Editor binding; else SDK with `copilot login` |
| E3 | 3 | Full interaction without a window | Follow-up; steering and queued; cancel mid-tool; each typed question; capture `toolCallReady` for shell, edit, read, URL, MCP and client tools; every option id; deny with `reasonMessage`; `editedToolInput`; `turnResume`; two-client answer race | All scripted; payload corpus saved; race outcome documented | Missing items marked unavailable; confirmation failure triggers flip review |
| E4 | 4 | At least 4 concurrent sessions | 6 then 10; errors, host memory, ordering | 4 clean on Pro; cap documented | Lower default caps |
| E5 | 5 | Folder isolation on our worktrees is sufficient | Folder vs `worktree` plus `branch` (location, path length, meaning of `branch`, archive effect); `sandboxEnabled` on Windows (sibling write, read of the endpoint registry); `permissions` value shape; config mutability | Behaviour classified; isolation owner decided | Informs UI wording and section 6 |
| E6 | 6 | Lossless reconnect; sessions survive app quit | Kill client mid-turn and `reconnect`; measure the active-client grace period and in-flight tool failure; quit VS Code; kill host and `fetchTurns` | No gaps; no silent tool re-run; grace longer than a coordinator restart | Snapshot-only recovery; MCP for tools |
| E7 | 7 | Our sessions are usable in native chat | Attach via `chat.remoteAgentHosts`; does opening or sending change the active client; fate of our tools and agent on native turns; deep link through `vscode.env.openExternal` for both bindings; where VS Code stores the host token; native merge exposure in folder mode | Bidirectional on (a) or (b); takeover detectable | Owner approval for the "open worktree" alternative |
| E8 | 8 | Tools and instructions survive realistic conditions | Client tools (confirmation needed?); canaries through worktree files (with `customAgents.enabled` on and off), virtual plugin, and `resourceWrite`; persistence across compaction, client swap, coordinator restart; MCP in plugin vs worktree config; report-file fallback | One tool path with identity and no window; one instruction path surviving a client swap | First-turn brief only (advisory) or SDK |
| E9 | 9 | Relay works; host session tools controllable | Two-session relay via queued messages; are host tools present on a dedicated host; deny via `permissions` or by `toolName`; do hourly limits touch client turns | Round trip logged; denial effective | Label advisory |
| E10 | 10 | Report-driven diamond with code handoff | A, B, then C merged; forced-conflict variant | C sees both commits; conflict blocks | Redesign handoff |
| E11 | Fallback | SDK viable | Spawned stdio, auth variants, callbacks, external-session visibility, cold start; 2-day timebox | Three sessions with callbacks | No fallback; record |
| E12 | Process | Detached coordinator is safe on Windows | Survive reload, close, quit; updater not blocked (Electron vs Node); tool call with no window; two windows fan-out | All four | Leader-hosted coordinator |

**Go/no-go**: E1 including the canary, E2, E3, E4, E6 (reconnect) and E8 must pass on one binding or on the SDK.

**Not verifiable without policy admin**: propagation of a changed policy (model disable, MCP deny, shell rules, removal of auto-approve, `remoteControl`, `strictPluginOnlyCustomization`, hook policies) to a standalone host or the SDK. Only a differential comparison of native vs standalone on the existing Enterprise seat is possible.

## 9. Phased plan

**Layout** (pnpm workspaces, esbuild, vitest; lint forbids `vscode` imports outside the extension)

```
docs/  poc/
packages/domain            types, schemas, state machines, scheduler, resolver (no I/O)
packages/protocol          CoreApi commands/events/reducers
packages/persistence       journal, snapshots, org repo, migrations
packages/providers         port, capabilities, fake provider, contract tests
packages/provider-ahp      client adapter, host supervisor, editor binding, tool-input parsers
packages/provider-copilot-sdk
packages/git               CLI wrapper, worktrees, handoff
packages/tools             handlers, client-tool and MCP bindings
packages/knowledge         catalog, lexical search, proposals, secret scan
packages/coordinator       process entry, pipe server
packages/ui                React, transport-agnostic, theme-token layer, browser dev harness
packages/vscode-extension
packages/e2e
```

| M | Deliverables and dependencies | Acceptance (testable) |
|---|---|---|
| 0 | PoC, capability matrix, ADRs for route, process, persistence | All 24 PRD items classified with evidence; E10 passes 5/5; Enterprise run recorded; unverifiable list written; go/no-go signed |
| 1 | Domain, protocol, journal, port plus AHP adapter, coordinator, minimal tree and session panel. Depends on M0 | Contract suite green on fake and AHP. Scripted live flow: create, follow-up, confirmation, typed question, cancel. Every turn we send carries model and agent. Coordinator kill mid-turn: 0 duplicate turns in 20/20 runs. Two windows converge within 1 s. Active-client loss yields `human_driving` and no sent turns. v1 journal fixture loads under v2. Receipt persisted per session |
| 2 | Orgs, org repo format, standards, resolver, registration, profiles and AI analysis, discovery tools. Depends on M1 | Property test: org-A identity gets 0 successes on org-B ids, paths, traversal. Same path in two orgs rejected. Resolver golden tests including mandatory-override rejection. Profile invisible to tools until approved, then committed with sha and date. Demo: agent in X identifies an integration in Y through tool calls only. Nothing written under `~/.copilot` |
| 3 | Agent profiles and native import, teams, overrides, designer, individual and manual group assignments, worktrees. Depends on M1; parallel with M2 | Unmodified `.agent.md` round-trips byte-identical. Two instances of one profile run concurrently. Same team on two projects with an empty org-repo diff. Override changes model without touching the agent file. Execution cycle rejected, communication cycle accepted. Cap 2 queues the third task. Worktree created with long paths off |
| 4 | Plan proposal and validation, lead protocol, scheduler, relay, commit handoff, human tasks, gates, failure and retry. Depends on M3 plus `git` | 10k random DAGs: no early dispatch or cap breach; deterministic order. Five invalid-plan classes rejected with structured errors. `PlanApproved` precedes first dispatch. Live diamond: C contains both commits. Mode tests: independent denies, via-lead routes. Forced failure blocks only dependents. Idle-unreported never completed |
| 5 | Knowledge store, proposals, review UI, provenance, staleness, profile-update proposals. Store parts start with M2 | Proposal auto-fills provenance. Unapproved items never returned to other sessions. Seeded high-confidence secrets 100% blocked. Approval yields exactly one commit; rejection none. Changed sources since `verifiedAt` flagged. Demo: knowledge from A reused in B by a new session |
| 6 | Cleanup, takeover, recovery hardening, native interop, acceptance and integration UI, packaging, docs | PRD section 30 scripted run passes on Windows. Chaos matrix (4 kill types at 8 journal points): 0 duplicate turns, 0 lost reports. No turn sent during takeover. Dirty worktree cleanup refused; archive ref present. 10 sessions: UI latency p95 under 500 ms, replay of 50k events under 2 s. Zero serious axe violations. Clean Windows 11 VM install; uninstall leaves no process |

**Parallel tracks** once the M1 contracts freeze: provider and coordinator; UI against the fake transport; org repo and knowledge; git. M2 and M3 are independent.

## 10. Requirements I would challenge

1. **22.2 priority 1 does not exist as a supported mechanism.** The honest top option is AHP via the documented CLI host; attaching to the built-in host needs the explicit approval the PRD demands.
2. **Milestone order.** Handoffs, worktree lifecycle and recovery sit in M6, but the M3 and M4 demos need them and idempotent dispatch shapes the M1 journal. Move the mechanisms earlier and leave hardening in M6. Start the org-repo format and knowledge store in M2.
3. **Commoditized surface.** Dashboards, approvals, worktrees and goal decomposition exist first-party. Keep them thin and spend depth on persistent teams, local isolated knowledge, cross-project discovery and the four-stage completion model. This is no scope cut, only a reallocation of depth.
4. **Node-based designer in the MVP.** Propose a form-based team editor plus a three-layer relationship graph and a read-only plan DAG; free-form workflow graph editing post-MVP. Needs your approval.
5. **"Leverage native delegation" (12.3).** Host session tools bypass our scheduler, limits and org isolation, ask the user every time, and carry no parent/child relationship. Deny them for team coordination; native subagents inside a task are fine.
6. **Approvals from our UI (17.2).** They work but are not exclusive: any attached client can answer first, and a same-user process can reach the host. Present dashboard approvals as convenience, not as a control boundary.
7. **Per-agent model and persistent instructions (9.1).** In the native harness both are per message. A profile's model and role apply to turns we send; native follow-ups may differ. Record the actual model per turn from usage.
8. **Communication and workspace restrictions (15.3, 21.3).** Neither is guaranteed against a shell. Ship three visible badge classes and no lock icon for advisory controls.
9. **Conflict detection (7.2).** Only same-topic structural conflicts are deterministic. Do not imply semantic detection.
10. **Organizations vs accounts.** Add an account binding per org and refuse dispatch on mismatch; the PRD ignores this.
11. **AI-generated profiles (7.6).** Require per-section evidence references and mark unsupported sections unverified.
12. **Usage (17.3).** AHP reports tokens only, with no cost or credit field. Show tokens; claim nothing about spend.
13. **Human roles.** Single-user local tool; "reviewer" is the Git identity.
14. **Visual Studio.** The reuse boundary is the coordinator process plus the web UI in WebView2, not a shared in-process core.
15. **Agents window.** It does not host extension views; our UI lives in regular windows only.

### Critical Files for Implementation
Nothing exists yet; these are the files to create first, plus the PRD.
- The requirements document (PRD), now kept at `docs/source/prd.md`
- C:\Repos\co-team\packages\providers\src\provider.ts (provider port, `CapabilityReport`, `SessionSpec`, `TurnRequest`, `DeliveryReceipt`)
- C:\Repos\co-team\packages\domain\src\scheduler.ts (pure scheduling function and the task dimensions)
- C:\Repos\co-team\packages\persistence\src\journal.ts (append-only journal, snapshots, upcasters, `OrgScope`)
- C:\Repos\co-team\poc\e01-ahp-dedicated-host.mjs (first experiment: config dump, idempotent create, instruction canary)
