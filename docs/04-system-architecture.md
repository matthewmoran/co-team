# System architecture

This document describes how co-team is built: which components exist, which process each one runs in, how they talk to each other and to Copilot, and how the design carries over to other IDEs and harnesses. It owns the component list, the process model and the provider port. Entity fields and journal event names are defined in [05-domain-and-persistence.md](05-domain-and-persistence.md), state transitions and scheduling rules in [06-execution-and-orchestration.md](06-execution-and-orchestration.md), and the enforcement class of every control in the master enforcement table of [10-security-and-enterprise.md](10-security-and-enterprise.md#master-enforcement-table).

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

Claims about VS Code, AHP, the Copilot SDK or GitHub carry a label from the [README conventions](README.md#labels-on-claims-about-external-technology), a source and the date they were checked. Where a table has a "Label" column, every row in it was checked on 2026-11-28. Versions and the full source list are owned by [02-technical-research.md](02-technical-research.md).

## Recommended architecture

co-team is a thin VS Code extension in front of one local **coordinator** process per OS user. The coordinator is the only client of one **dedicated agent host** per account binding, and the agent host runs the same Copilot harness that native chat uses ([ADR 0001](adr/0001-integration-route.md), [ADR 0003](adr/0003-coordinator-process.md)).

| Layer | Process | Code owner | Responsibility |
|---|---|---|---|
| UI clients | The extension host of each VS Code window, plus webviews | Us: `vscode-extension`, `ui` | Views, commands, sign-in, native diff and Git, opening worktrees. Holds no execution state. |
| Coordinator | One Node process per OS user | Us: `coordinator` and the core packages | Scheduling, runtime state, organization knowledge, instruction resolution, worktrees, the tools our agents call |
| Agent host | One per account binding, started with `code agent host` | Microsoft code, started and supervised by us | Sessions, exposed over the Agent Host Protocol (AHP) |
| Harness | The Copilot runtime, run by the agent host | Microsoft | Model loop, native tools, context management, compaction |
| Organization repository | A Git working copy per organization | The user's repository, written by the coordinator | Shared configuration and approved knowledge |
| Runtime state | A journal per organization under `%LOCALAPPDATA%\co-team\state\orgs\<orgId>\` | Coordinator | Execution metadata, decisions, delivery receipts |

**Why this shape.** The PRD's first integration priority (22.2, item 1) does not exist: VS Code has no stable extension API that creates, lists, observes or steers Copilot sessions (Unsupported, [vscode-extension-apis.md](research-notes/vscode-extension-apis.md), checked 2026-11-28). The VS Code docs present AHP as the way to build a separate client that watches sessions, reviews their changes, answers tool approvals, cancels work and adds its own tools (Documented, [VS Code agent host docs][vsc-agent-host-doc], checked 2026-11-28), and `code agent host` starts a host of our own (Documented, same source). Sessions on that host outlive VS Code windows, and a session's tools belong to one client, so the client must be a process that outlives windows too. That process is the coordinator.

**Design rules that every component follows.**

1. The coordinator decides; the harness executes. We never implement a model loop, a context manager or a native tool (PRD 5).
2. The UI never talks to a provider. Every UI action is a command to the coordinator, which records it before acting.
3. Context for every agent tool call (organization, execution, task, attempt) comes from the session's identity, never from tool arguments ([10](10-security-and-enterprise.md#tool-execution)).
4. Every write-type agent tool only proposes. Consequential actions need a validated request and, where policy says so, a human decision.
5. Completion is never a provider event. A task is reported only on a schema-valid report plus our own checks ([ADR 0007](adr/0007-task-completion-and-state.md)).
6. One writer per organization journal: the coordinator ([ADR 0005](adr/0005-runtime-persistence.md)).
7. Every control the UI shows carries its enforcement class, read from the session's delivery receipt ([ADR 0004](adr/0004-provider-port.md), [ADR 0009](adr/0009-instruction-delivery.md)).
8. A host that refuses us is shown as blocked. We never fall back silently to another binding (see [Policy stance](#policy-stance)).
9. While a human drives a session (in our UI or in native chat), we send it no turns ([06](06-execution-and-orchestration.md)).
10. Nothing organization-specific is written under user-level Copilot folders such as `~/.copilot` ([ADR 0009](adr/0009-instruction-delivery.md)).

## Architectural alternatives

### Integration alternatives

| Option | Verdict | Reason | Label |
|---|---|---|---|
| Stable VS Code extension API for Copilot sessions | Not available | No stable API to start, list, observe, message or cancel a session; the stable `vscode.chat` namespace has only `createChatParticipant` | Unsupported, [vscode-extension-apis.md](research-notes/vscode-extension-apis.md) |
| Internal commands such as `workbench.action.chat.open` or `workbench.action.chat.openSessionWithPrompt.<type>` | Rejected | Internal, not a contract; `chat.open` drives the last-focused widget and has no working-directory or session parameter, so it cannot run sessions in parallel | Documented in source only, [built-in commands][vsc-commands] lists neither |
| Proposed APIs (`chatSessionsProvider`, `registerRemoteAgentHost`) | Rejected | Proposed APIs cannot ship in a Marketplace extension and are allowlisted per extension | Documented, [using proposed API][vsc-proposed] |
| Chat participant or Language Model API plus our own loop | Rejected | PRD 5 forbids a replacement harness; chat participants are deprecated and do not work in the Copilot harness | Documented, [chat API guide][vsc-chat-api] |
| **AHP client against a dedicated host** | **Chosen** | Documented host, same harness, durable, one stable client, one host per organization | Documented, [agent host docs][vsc-agent-host-doc] |
| AHP client against VS Code's built-in host | Opt-in, experimental binding ([ADR 0002](adr/0002-built-in-host-binding.md)) | Its sessions are the native ones, but its local endpoint is described only in a source design note with no stability statement, and its schema already changed once | Documented in source only, [LOCAL_ENDPOINT.md][vsc-local-endpoint] |
| Copilot SDK with a spawned runtime | Fallback ([ADR 0001](adr/0001-integration-route.md)) | GA and most enforceable (structured permission requests, pre-tool hooks, credit budgets), but 217 MB per platform, very recent breaking changes, sessions not known to appear in native chat | Documented, [SDK README][sdk-readme], [v2 breaking changes][sdk-v2-breaking] |
| Copilot SDK in-process in the extension host | Rejected | In-process means no crash isolation: a runtime panic ends the extension host; shared `process.env`; native load failures reported. VS Code's own agent host uses a spawned runtime | Documented, [in-process runtime][sdk-in-process], [vscode PR 348894][vsc-pr-348894] |
| Our own AHP host wrapping the SDK (`startAhpHost`), with VS Code attaching to it | Rejected for now | We would own a host implementation; `startAhpHost` is preview; VS Code pushes the user's GitHub credentials to attached hosts | Experimental, [copilot-sdk-and-cli.md](research-notes/copilot-sdk-and-cli.md) |
| Copilot CLI ACP server (`copilot --acp`) | Rejected | Public preview, point-to-point, options fixed at launch, slash commands do not run over it | Experimental, [copilot-sdk-and-cli.md](research-notes/copilot-sdk-and-cli.md) |
| Copilot cloud agent tasks API | Rejected | Public preview; remote execution, which PRD 27 defers | Experimental, [agent-host-protocol-and-landscape.md](research-notes/agent-host-protocol-and-landscape.md) |

### Structural alternatives

| Option | Verdict | Reason |
|---|---|---|
| Everything inside each window's extension host | Rejected | N windows would mean N schedulers and N journal writers; tools would drop on every window reload |
| Leader election among extension hosts | Kept only as the fallback form of hosting (see [Hosting modes](#hosting-modes)) | Leader hand-over drops a session's tools until the next leader re-registers them |
| One coordinator per organization | Rejected for the MVP | More processes and a cross-organization UI that must fan in; isolation is already structural ([05](05-domain-and-persistence.md#organizational-isolation)). Possible later hardening |
| Windows service or scheduled task | Rejected | Needs installation rights, runs outside the VS Code lifecycle, and is not cross-platform by default |
| Remote backend or several local services | Rejected | PRD 5 and 23: no remote backend, no microservices |
| Microsoft Agent Framework as the orchestration engine | Rejected | An in-process .NET and Python library that does not use AHP; our scheduler is a small pure function ([agent-host-protocol-and-landscape.md](research-notes/agent-host-protocol-and-landscape.md)) |
| A database for runtime state | Rejected | See [05](05-domain-and-persistence.md#persistence-strategy) and [ADR 0005](adr/0005-runtime-persistence.md) |

## Component responsibilities

Core logic lives in packages with no VS Code dependency; a lint rule forbids `vscode` imports outside `vscode-extension` (PRD 23). The table maps every responsibility PRD 23 lists to its package and component.

| PRD 23 responsibility | Package | Component | What it does |
|---|---|---|---|
| Domain models | `domain` | Entity types, validation schemas, state machines | Pure types and functions, no I/O. Fields are in [05](05-domain-and-persistence.md#domain-entities) |
| Organization management | `coordinator` over `persistence` | Org service, org registry | Creates or opens an organization repository, binds an account, issues the `OrgScope` handle every store and tool requires |
| Project registration | `coordinator` over `persistence` | Project registry | Registers repositories and local paths, canonicalizes roots, rejects a root another organization already holds |
| Configuration management | `persistence` with `domain` schemas | Org repository store, local config store, migrations | Reads, validates and writes configuration files; writes the organization repository only as commits through `git` |
| Knowledge management | `knowledge` | Catalog, lexical search, proposals, secret scan | Serves knowledge tools and holds proposals until a human decides ([07](07-organizational-knowledge.md)) |
| Agent profiles | `persistence` with `domain` | Agent file and sidecar store, override merge | Reads native `.agent.md` files byte-preserving; computes the effective member configuration ([05](05-domain-and-persistence.md#configuration-schemas)) |
| Team definitions | `domain` with `persistence` | Team graph | Members, gates, the three edge layers; acyclicity is checked on execution edges only |
| Provider integration | `providers`, `provider-ahp`, `provider-copilot-sdk` | Provider port, capability model, fake provider, contract tests; AHP adapter, host supervisor, tool-input parsers; SDK adapter | The only code that knows a harness or a protocol ([Provider abstraction](#provider-abstraction)) |
| Session lifecycle management | `coordinator` | Session manager, reconciler | Creates, attaches, re-asserts and disposes sessions through the port; reconciles the journal with the host on start and after reconnect ([06](06-execution-and-orchestration.md)) |
| Assignment planning | `domain`, `coordinator`, `tools` | Plan validator, planning service, `propose_plan` | Validates lead or assisted plans, versions them, routes them to approval |
| Execution coordination | `coordinator` | Execution service, dispatcher | Applies scheduler actions with two-phase dispatch; pause, cancel, retry |
| Dependency scheduling | `domain` | Scheduler | Pure `schedule(state, limits) => actions` ([06](06-execution-and-orchestration.md)) |
| Agent communication | `coordinator`, `tools`, `domain` | Message relay, `message_teammate`, topology check | Checks the team's communication edges, rate-limits, delivers as queued messages ([ADR 0010](adr/0010-mediated-communication.md)) |
| Context resolution and handoffs | `domain`, `coordinator`, `git`, `tools` | Instruction resolver ([07](07-organizational-knowledge.md)), instruction file writer, handoff builder ([09](09-git-and-workspaces.md)), `get_handoff` | Produces ordered instruction layers with provenance; delivers them; hands commits forward |
| Approval management | `coordinator`, `domain` | Approval service, confirmation broker | Records human decisions; injects mandatory gates from policy; routes tool confirmations between the host and the UI |
| Workspace management | `git` | Git CLI wrapper, worktree service | Creates, inspects, retains and cleans up worktrees ([09](09-git-and-workspaces.md)) |
| Persistence | `persistence` | Journal, snapshots, projection loader | Single-writer journal per organization ([05](05-domain-and-persistence.md#persistence-strategy)) |
| Validation | `coordinator`, `git` | Validation runner, completion checks, scope diff check | Runs named validation commands, checks reports against Git |
| User interface | `ui`, `vscode-extension` | React screens and team canvas; tree views, commands, webview host, sign-in bridge | `ui` talks to a transport interface, never to VS Code ([08](08-user-experience.md)) |

Components that serve several responsibilities:

| Package | Component | What it does |
|---|---|---|
| `protocol` | CoreApi | Commands, topic subscriptions and the reducers the coordinator and UI share |
| `tools` | Tool handler library | One handler per agent tool, `(ctx, args) => result`, with three bindings: AHP client tool, MCP, SDK `defineTool`. The handlers and all three bindings live in `tools`; a binding produces one integration's tool definitions and call dispatch as plain data, so `tools` imports no provider package, and `provider-ahp` and `provider-copilot-sdk` register that output with their harness |
| `coordinator` | Auth broker | Obtains a GitHub token for an account binding from a connected window and keeps it in memory |
| `coordinator` | Pipe server | Authenticates UI clients and session identities and serves CoreApi |
| `e2e` | End-to-end suite | Drives the extension, coordinator and a provider double or live host ([11](11-testing-strategy.md)) |

## Component relationships

```mermaid
flowchart LR
  subgraph win["VS Code window: vscode-extension"]
    tree["Tree views, commands, notifications"]
    whost["Webview host and transport bridge"]
    signin["Sign-in bridge (vscode.authentication)"]
    nativeint["Native integration: diff, open worktree, open in chat"]
    client["Coordinator launcher and pipe client"]
  end
  subgraph web["Webviews: ui"]
    screens["React screens and team canvas"]
    transport["Transport interface"]
  end
  subgraph coord["Coordinator process"]
    pipe["Pipe server and CoreApi (protocol)"]
    orgsvc["Org service and project registry"]
    execsvc["Execution service and dispatcher"]
    domainlib["Scheduler, plan validator, resolver (domain)"]
    sessmgr["Session manager and reconciler"]
    approvals["Approval service and confirmation broker"]
    relay["Message relay"]
    validation["Validation runner"]
    toolrouter["Tool router and handlers (tools)"]
    knowledge["Knowledge service (knowledge)"]
    gitsvc["Git service (git)"]
    stores["Journal, snapshots, org repo store, local config (persistence)"]
    port["Provider port (providers)"]
    ahp["AHP adapter and host supervisor (provider-ahp)"]
    sdk["SDK adapter (provider-copilot-sdk), off by default"]
    broker["Auth broker"]
  end
  host["Agent host"]
  screens --> transport
  transport --> whost
  whost --> client
  tree --> client
  nativeint --> client
  signin --> client
  client -- "JSON-RPC over a named pipe" --> pipe
  pipe --> orgsvc
  pipe --> execsvc
  pipe --> approvals
  pipe --> knowledge
  execsvc --> domainlib
  execsvc --> sessmgr
  execsvc --> gitsvc
  execsvc --> validation
  approvals --> sessmgr
  relay --> sessmgr
  sessmgr --> port
  port --> ahp
  port --> sdk
  ahp -- "AHP" --> host
  ahp -- "our tool calls" --> toolrouter
  toolrouter --> knowledge
  toolrouter --> execsvc
  toolrouter --> relay
  orgsvc --> stores
  execsvc --> stores
  knowledge --> stores
  ahp --> broker
  broker --> pipe
```

**Package dependency rules.** Dependencies point inward to `domain`. The rules are checked by lint.

| Package | May depend on | Must not depend on |
|---|---|---|
| `domain` | Nothing beyond the language runtime | Any I/O, `vscode`, providers |
| `protocol` | `domain` | I/O |
| `persistence` | `domain` | Providers, `vscode` |
| `providers` | `domain` | Concrete adapters |
| `provider-ahp` | `providers`, `domain`, `@microsoft/agent-host-protocol` | `coordinator`, `vscode` |
| `provider-copilot-sdk` | `providers`, `domain`, `@microsoft/copilot-sdk` | `coordinator`, `vscode` |
| `git` | `domain` | Providers |
| `knowledge` | `domain`, `persistence` | Providers |
| `tools` | `domain`, service interfaces the coordinator injects | `vscode`, providers |
| `coordinator` | All of the above | `vscode`, `ui` |
| `ui` | `protocol`, `domain` types | `vscode`, Node APIs |
| `vscode-extension` | `protocol`, the built `ui` bundle | Core packages other than `protocol` and `domain` types |

**Key interfaces.**

| Interface | Between | Package | Shape |
|---|---|---|---|
| CoreApi | UI clients and the coordinator | `protocol` | JSON-RPC commands; topic subscriptions that return a snapshot and then sequenced actions; shared reducers ([Pipe protocol](#pipe-protocol)) |
| Provider port | Coordinator and adapters | `providers` | `probe`, `createSession`, `attach`, `listSessions`, `dispose` ([The port](#the-port)) |
| Tool handler | Tool bindings and handlers | `tools` | `(ctx: ToolContext, args) => ToolResult`; `ctx` is derived from the session binding |
| Stores | Services and persistence | `persistence` | Every method takes an `OrgScope` ([05](05-domain-and-persistence.md#organizational-isolation)) |
| Git service | Services and Git | `git` | Worktree create and remove, merge, status, diff, scope check ([09](09-git-and-workspaces.md)) |
| Transport | `ui` and its host page | `ui` | `send(command)`, `subscribe(topic)`; a VS Code `postMessage` bridge today, a WebView2 bridge later |
| Auth broker | Coordinator and windows | `protocol` | Server-to-client request `auth.tokenRequest {githubHost, accountId}`; the token is returned in memory |

## Process boundaries

### Processes

| Process | Started by | Lifetime | Code | Trust |
|---|---|---|---|---|
| Extension host of each VS Code window | VS Code | The window | Our `vscode-extension` | Ours |
| Webview | VS Code | The editor tab | Our `ui` in a sandboxed frame with a strict content security policy | Ours, renders untrusted content |
| Coordinator | The first window that needs it | Until idle exit ([Lifecycle](#lifecycle-on-windows)) | Ours | Ours |
| Dedicated agent host, one per account binding | The coordinator, through `code agent host` | Until we stop it; outlives windows and coordinator restarts | Microsoft | Trusted code that receives the GitHub token |
| Copilot runtime | The agent host | Per host | Microsoft | Trusted code acting on model decisions |
| Agent tool processes: shells, MCP servers, repository hooks | The runtime | Per tool call or session | Whatever the model or the repository chooses | Untrusted |
| Git CLI | The coordinator | Per command | Git, operating on repository content | Trusted binary, untrusted input (hooks, config) |
| Validation and setup commands | The coordinator | Per run | Project code, possibly written by an agent | Untrusted |
| Built-in agent host | VS Code | The VS Code application | Microsoft | Used only by the opt-in binding |

VS Code's own agent host keeps the Copilot runtime in a separate process (`forSpawnedStdio`) (Documented, [vscode PR 348894][vsc-pr-348894], checked 2026-11-28). That a standalone `code agent host` does the same is assumed from shared code and is Unverified.

### Process and trust-boundary diagram

```mermaid
flowchart TB
  subgraph others["Other OS users"]
    ou["Their processes"]
  end
  subgraph user["One Windows user session: every process below runs as the same OS user"]
    subgraph vsc["VS Code, not our code"]
      subgraph w1["Window 1"]
        ext1["Extension host running our extension"]
        wv1["Webviews running our UI"]
      end
      subgraph w2["Window N, for example an agent worktree"]
        ext2["Extension host running our extension"]
      end
      bih["Built-in agent host, opt-in binding only"]
    end
    coord["Coordinator, ours: journal writer, scheduler, tools, Git, validation"]
    subgraph hostzone["Dedicated agent host per account binding, Microsoft code started by us"]
      host["code agent host, new instance"]
      rt["Copilot runtime"]
    end
    subgraph agentzone["Agent-controlled execution, untrusted"]
      shell["Shells, native tools, MCP servers, repository hooks"]
    end
    gitp["Git CLI and validation commands"]
    subgraph disk["Per-user disk"]
      state["State, run and log directories, token files"]
      orgrepo["Organization repository, Git working copy"]
      wt["Registered repositories and worktrees"]
    end
  end
  gh["GitHub: Copilot service and the organization repository remote"]
  wv1 -- "postMessage" --> ext1
  ext1 -- "B2: JSON-RPC over named pipe, challenge-response" --> coord
  ext2 -- "B2" --> coord
  coord -- "B3: AHP over WebSocket, connection token" --> host
  coord -. "B3, opt-in" .-> bih
  host --> rt
  rt -- "B4: spawns" --> shell
  coord --> gitp
  gitp --> orgrepo
  gitp --> wt
  coord --> state
  shell --> wt
  shell -. "B4: same-user file access" .-> state
  shell -. "B4: same-user file access" .-> orgrepo
  rt -- "B5: HTTPS with the GitHub token" --> gh
  orgrepo -. "B5: manual push by the user" .-> gh
  ou -. "B1: per-user ACLs, pipe authentication, connection tokens" .-> coord
```

| Boundary | Between | Protection | Strength |
|---|---|---|---|
| B1 | Other OS users and everything in this user's session | Per-user profile directories, pipe challenge-response, host connection tokens | A guarantee, assuming default per-user directory permissions (checked in E12) |
| B2 | UI clients and the coordinator | Mutual challenge-response on a secret in VS Code `SecretStorage`; UI role required for human-only actions | Raises the bar against same-user processes; not a guarantee against them |
| B3 | Coordinator and agent host | Connection token in a per-user file, never on a command line; loopback only | Same as B2 |
| B4 | Agent-controlled code and the rest of the session | Harness approval mode (for the calls the host asks about: under "Manual permissions" a 1.148.0 host ran a read-only shell command without asking, Verified by run `20261129T202203Z-P0-9`), permission rules and sandbox; our checks after the fact | No OS boundary: an agent shell runs as the user. See the threat model in [10](10-security-and-enterprise.md#threat-modeling) |
| B5 | This machine and GitHub | HTTPS from the harness; the user pushes the organization repository by hand | Harness-owned |
| B6 | Content and instructions | Repository content, knowledge, agent messages and tool results are data, never instructions to the coordinator | Ours for coordinator decisions; advisory for the model ([10](10-security-and-enterprise.md#prompt-injection-considerations)) |

### Why a separate coordinator process (PRD 23)

PRD 23 asks for a compelling reason before adding a process. There are five, and they cover all three advantages the PRD names.

| Advantage PRD 23 names | Reason | Source and label |
|---|---|---|
| Execution persistence | Sessions keep running after their window closes while the host runs. Whatever receives task reports, answers confirmations and starts dependent tasks must live as long as the sessions | Documented: a turn keeps running after its window closes as long as the agent host runs, [agent host docs][vsc-agent-host-doc] |
| Execution persistence | A session's tools belong to its active client. When that client disconnects, the host removes it after a host-defined grace period and fails its in-flight tool calls. A window-hosted client would drop our tools on every reload | Documented (spec SHOULD), [session channel spec][ahp-session-spec]; grace period value Unverified |
| IDE independence | Opening an agent's worktree opens another window running the same extension. N windows need one scheduler and one journal writer; leader election fails worse than one daemon | Design reasoning ([design-report.md](research-notes/design-report.md)) |
| IDE independence | AHP authentication is per connection, so one process should hold the connection and the token | Documented: each client authenticates on its own connection, [authentication spec][ahp-auth] |
| Future portability | A Visual Studio or standalone UI becomes another pipe client of the same process | See [Future portability](#future-portability) |

**Complexity it adds.** A spawn and single-instance protocol; idle exit; version skew between windows and a running daemon; debugging across processes; a Node runtime to locate or bundle; endpoint-detection and response tools (EDR) may flag a detached `node.exe` that spawns Git and the VS Code CLI; interplay with the VS Code updater on Windows.

**Security implications.** The coordinator is a new local endpoint, so it authenticates every client. It concentrates GitHub tokens and host connection tokens, so it keeps them in memory only. Any same-user process, including an agent's shell, can reach the pipe and read the secret's store, so human-only actions are gated by role but this only raises the bar ([10](10-security-and-enterprise.md#authentication)). It opens no network listener.

**Alternatives** are in [Structural alternatives](#structural-alternatives). The fallback, if a detached process proves unsafe on Windows (experiment E12), is leader-hosted mode below.

### Hosting modes

The coordinator code is identical in every mode; only who starts it and when it exits differ.

| Mode | Started as | Exits when | Use |
|---|---|---|---|
| Detached (default) | An independent process spawned by the first window that needs it | Idle exit | Product default from M2 onward |
| Attached | A child process of one extension host, stdout and stderr piped to an output channel, debuggable with Node's inspector | Its parent window closes | M0 and M1 development, tests, and the basis of leader-hosted mode |
| Leader-hosted (fallback) | Attached to a leader window; other windows connect over the same pipe | The leader closes; the next window to connect respawns it | Only if E12 shows detached hosting blocks the updater or is otherwise unsafe on Windows |

In leader-hosted mode, sessions lose their client tools when the leader closes until the next coordinator re-registers them. Sessions themselves continue in the host.

### Lifecycle on Windows

1. **Discovery.** A window reads `%LOCALAPPDATA%\co-team\run\coordinator.json` (`{pid, pipe, protocolVersion, coreVersion, startedAt}`) and tries the recorded pipe.
2. **Spawn.** If nothing answers, the window spawns the coordinator detached, with no console window. It passes the pipe secret and the path of its own `code` CLI on stdin, never on the command line. How the extension derives the CLI path is Unverified: not researched; preflight records it.
3. **Single instance.** The coordinator binds a pipe with a random 128-bit suffix, then creates the record file exclusively. If the file exists and its pipe answers the handshake, the newcomer exits. If the recorded process is dead or its pipe does not answer, it replaces the record. Two windows spawning at once therefore converge on one coordinator.
4. **Handshake.** Every client sends `{protocolVersion, coreVersion, role, clientKind}`. A client with a newer `coreVersion` asks the running coordinator to drain: it stops admitting dispatches, finishes journal writes, writes a snapshot and exits. The client then spawns the new version, which reconnects to the hosts and reconciles. Sessions keep running in the host throughout.
5. **Recovery.** On start the coordinator loads the latest snapshot, replays the journal tail and reconciles with each host ([05](05-domain-and-persistence.md#runtime-state-management), [06](06-execution-and-orchestration.md)).
6. **Idle exit.** After 10 minutes with no UI client and no execution in a non-terminal state, the coordinator stops the hosts it started and exits. If VS Code quits while work is running, the coordinator and hosts keep running and the next window reconnects.
7. **Crash.** The next window that connects spawns a new coordinator, which recovers as in step 5. Hosts started by the previous instance are adopted from their records ([Agent host processes](#agent-host-processes)).
8. **Runtime.** Node 22.12 or later from `PATH` through M5; a bundled `node.exe` in a `win32-x64` VSIX at M6. We do not run detached on `Code.exe` with `ELECTRON_RUN_AS_NODE`: a long-running process on the VS Code binary may block the Windows updater from replacing it, and E12 must show otherwise first.
9. **Logs.** `%LOCALAPPDATA%\co-team\logs\`, redacted, kept 14 days ([10](10-security-and-enterprise.md#sensitive-information-handling)).

### Pipe protocol

- **Transport.** A Windows named pipe `\\.\pipe\co-team-<random>`; a Unix domain socket in the per-user runtime directory elsewhere. No TCP listener.
- **Framing.** JSON-RPC 2.0, one message per line (newline-delimited JSON, UTF-8). Messages are capped at 8 MiB; larger artifacts are fetched by reference in pages.
- **Authentication.** Mutual HMAC-SHA256 challenge-response over fresh nonces, keyed by a 256-bit secret the first window generates and stores in VS Code `SecretStorage`. The client also verifies the server, so a squatter on a guessed pipe name learns nothing.
- **Roles.** `ui` for windows and future IDE clients: the full CoreApi, including human-only actions (approve a plan, accept, integrate, approve knowledge, answer a confirmation). `session` for one attempt's tool identity, used only by the MCP fallback binding: tool calls only, scoped to one organization, execution and attempt, revoked when the attempt ends.
- **Subscriptions.** `subscribe {topic}` returns `{snapshot, fromSeq}`, then `action` notifications carrying a sequence number, applied by reducers shared through `protocol`, in the style of AHP. Every topic names its organization (for example `org/<orgId>/overview`, `execution/<executionId>`, `attempt/<attemptId>`); there is no cross-organization topic. Streaming text is forwarded only to subscribers of that attempt and coalesced to at most 10 updates per second.
- **Reconnect.** `reconnect {topics with last seen sequence}` returns a replay from an in-memory buffer or a fresh snapshot.
- **Server-to-client requests.** `auth.tokenRequest` and attention notifications only.

### What stays in the extension host

- Tree views, commands, context menus, notifications, status bar, output channels.
- Webview hosting and the transport bridge between `postMessage` and the pipe.
- `vscode.authentication`: the account is chosen per organization; the token is handed to the coordinator in memory on request.
- `SecretStorage` for the pipe secret.
- Spawning or connecting to the coordinator.
- Native diff, Git and file navigation; opening a worktree in a new window; Workspace Trust for those windows.
- Settings writes the user consents to, such as attaching native chat to our host ([Native chat interoperability](#native-chat-interoperability)).
- The active organization for that window, kept in the window's workspace state and passed explicitly on every launch ([05](05-domain-and-persistence.md#shared-versus-local-configuration)).

### Agent host processes

- **Start.** `code agent host --new-instance` with `--connection-token-file` pointing at a fresh random token written to `%LOCALAPPDATA%\co-team\run\hosts\<bindingId>\`, and a per-binding data directory under `%LOCALAPPDATA%\co-team\hosts\<bindingId>\` passed with the `--user-data-dir`, `--server-data-dir` and `--cli-data-dir` flags. The flags exist in the CLI (Documented in source and CLI help, [design-report.md](research-notes/design-report.md), checked 2026-11-28, and with the same text in the CLI help of the staged 1.148.0 build, read 2026-11-28, help text only). Per that help, `--user-data-dir` homes the endpoint registry and `--cli-data-dir` holds the CLI's metadata. The first host start (Verified by run, 2026-11-29, [02](02-technical-research.md#running-a-host-code-agent-host)) showed the VS Code Server downloaded into `--cli-data-dir`, server data and `agent-host.db` in `--server-data-dir`, and the supervisor's own log in `%USERPROFILE%\.vscode-server\cli\` whatever the flags; what else each flag controls is Unverified, and E1 records it. The product does not set `VSCODE_AGENT_FOLDER` to move that log: the variable is undocumented and was found by inspecting the CLI binary, and whether it may be used is the owner's decision (decision D13 in [00](00-overview-and-decisions.md)).
- **Detached.** Per the same help, a supervisor started without `--foreground` detaches, and with `--idle-timeout <seconds>` it ends itself once no client has been connected for that long, never cutting a running session short; unset, it never ends itself. The product starts hosts detached, without `--foreground`, so a coordinator drain, crash or restart leaves sessions running and the next coordinator adopts the host (below), and passes `--idle-timeout` as a backstop for a host no coordinator comes back for; the value is set after E6 and E12. The proof of concept, by contrast, passes `--foreground`, so its runner can stop a host with a process-tree kill ([12](12-proof-of-concept-plan.md#common-procedures)). Nothing here has run yet.
- **Never.** `--replace` (it kills any agent host on the machine), `--without-connection-token`, `--tunnel`, or a non-loopback `--host`.
- **Record.** `run\hosts\<bindingId>.json` holds `{pid, instanceId, endpoint, codeVersion, protocolVersion, startedAt}`. The token itself stays in the token file.
- **Endpoint.** `code agent host` listens on localhost, protected by a connection token (Documented, [agent host docs][vsc-agent-host-doc], checked 2026-11-28). Its CLI help (1.142.0, and the staged 1.148.0 build, read 2026-11-28) offers `--host`, default `localhost`, and `--port`, default 0 with the chosen port recorded in the endpoint registry, and no named-pipe option, so the endpoint is expected to be a loopback TCP port rather than the named pipe the editor's own host publishes; E1 confirms. We connect to the endpoint the host publishes and never reconstruct it.
- **Adoption.** On start the coordinator checks each record: process alive, `initialize` succeeds with the token. A live host is adopted; a dead one is restarted. Hosts we did not start are never touched.
- **One per account binding.** Each organization has its own binding ([05](05-domain-and-persistence.md#domain-entities)), so two organizations never share a host, even on the same GitHub account. The opt-in built-in binding is the exception, and [10](10-security-and-enterprise.md#organizational-isolation) records what that costs. Disk cost: each host's `--cli-data-dir` receives its own VS Code Server download (about 219 MB downloaded, 656 MB extracted, again for each new VS Code build). Decision: one CLI data folder per host until E2's second host tries a shared one ([12](12-proof-of-concept-plan.md#e2-sign-in-on-the-personal-plan)); if E2 shows only the downloaded server and CLI metadata there, with no per-host state and no conflict, the product shares one CLI data folder per user and keeps user data, server data and Copilot home per organization (decision D15 in [00](00-overview-and-decisions.md)).
- **Started on demand.** A host starts when an organization bound to it has work or is opened in the UI, and stops at coordinator idle exit.
- **Updater.** Whether a long-running `code agent host` blocks the VS Code updater on Windows is Unverified: not researched; E12 records it.

### Other platforms

Nothing above needs a platform-specific design: the pipe becomes a Unix domain socket, `%LOCALAPPDATA%` becomes the per-user data directory, and the host is the same CLI. If any step later needs macOS- or Linux-specific design, that platform is dropped there ([ADR 0013](adr/0013-platform-policy.md)).

## Provider abstraction

A provider is our adapter to one harness integration. The port is small; capabilities are reported as levels rather than booleans so that the UI and scheduler can tell "supported but weaker" from "absent" ([ADR 0004](adr/0004-provider-port.md)).

### The port

Illustrative TypeScript, `packages/providers`:

```ts
// Illustrative only.
export type ProviderId = string;   // "ahp:copilot@dedicated/<bindingId>", "ahp:copilot@builtin/<bindingId>", "sdk:copilot/<bindingId>"
export type HarnessId = 'copilot'; // Claude and Codex later, through the same AHP adapter

export interface Provider {
  readonly id: ProviderId;
  readonly harness: HarnessId;
  probe(): Promise<CapabilityReport>;
  createSession(spec: SessionSpec): Promise<CreateResult>;
  attach(ref: SessionRef, cursor?: EventCursor): Promise<SessionHandle>;
  listSessions(scope: ProviderScope): Promise<SessionSummary[]>; // only sessions this binding created
  dispose(ref: SessionRef): Promise<void>;
}

export interface SessionSpec {
  attemptId: string;                    // idempotency key; becomes the AHP session channel
  workingDirectories: CanonicalPath[];  // the task's worktree first
  instructions: InstructionLayer[];     // ordered layers with provenance, from the resolver (07)
  tools: ToolGrant[];                   // which of our tools this member gets
  permissionPolicy: PermissionPolicy;   // approval level, deny rules, sandbox wish
  posture: 'interactive' | 'plan';
  model?: ModelIntent;                  // preferred ids and whether one is required
  nativeSessionTools: 'deny';           // host cross-session tools are never granted to team sessions
}

export interface CreateResult {
  ref: SessionRef;           // our channel plus the resource the host reports
  receipt: DeliveryReceipt;
  existed: boolean;          // true when the channel already existed (duplicate create detected)
}

export interface SessionHandle {
  readonly ref: SessionRef;
  readonly events: AsyncIterable<ProviderEvent>;
  sendTurn(req: TurnRequest): Promise<TurnAck>;
  findTurn(turnKey: string): Promise<TurnSummary | undefined>;  // recovery: was this turn delivered?
  cancelTurn(): Promise<void>;
  resumeTurn(hostTurnId: string): Promise<void>;
  answerPermission(id: string, d: PermissionDecision): Promise<'accepted' | 'already-resolved'>;
  answerInput(id: string, a: InputAnswer): Promise<'accepted' | 'already-resolved'>;
  completeToolCall(id: string, r: ToolResult): Promise<void>;
  reassertActiveClient(): Promise<DeliveryReceipt>;              // after a human hands back
  detach(): Promise<void>;
}

export interface TurnRequest {
  turnKey: string;                                // our idempotency key
  text: string;
  model?: string;                                 // AHP: sent on every turn we send
  agentRef?: string;                              // AHP: the custom agent's customization URI
  delivery: 'immediate' | 'queued' | 'steering';
}
```

`SessionSpec` carries intents, not mechanisms. Each adapter decides how to realize each intent and records what it did in the delivery receipt.

### Capability report

`probe()` runs on every host connection and after every host restart, because VS Code ships weekly. The report is journaled (`ProviderProbed`, [05](05-domain-and-persistence.md#journal-event-catalogue)). A capability the probe cannot establish is listed in `unknown` and treated as its lowest level.

```ts
// Illustrative only.
export interface CapabilityReport {
  providerId: ProviderId;
  hostVersion?: string;
  protocolVersion?: string;
  probedAt: string;
  levels: {
    sessionCreation: 'idempotent-by-client-id' | 'non-idempotent';
    discovery: 'own-sessions' | 'none';
    modelDiscovery: 'listed' | 'none';
    modelSelection: 'per-turn' | 'per-session';
    instructionDelivery: 'system-append' | 'agent-per-message' | 'first-message';
    followUp: 'queue-and-steer' | 'queue-only';
    cancellation: 'turn' | 'none';
    recovery: 'lossless-replay' | 'snapshot-only' | 'resume-only';
    durability: 'host-outlives-ide' | 'ide-lifetime' | 'process-lifetime';
    toolRegistration: 'client-tools' | 'in-process-tools' | 'mcp-only' | 'none';
    toolLifetime: 'while-client-connected' | 'while-process-alive';
    permissionDetail: 'structured' | 'raw';
    permissionExclusivity: 'exclusive' | 'first-answer-wins';
    questions: 'typed' | 'free-text' | 'none';
    workspace: 'multi-root' | 'single-root';
    nativeUi: 'same-session' | 'attachable' | 'none';
    delegation: 'native-subagents' | 'none';
    interAgentMessaging: 'client-relay';
    usage: 'tokens' | 'tokens-and-credits' | 'none';
    budget: 'credit-budget' | 'none';
    policySource: 'editor-host' | 'host-unverified' | 'client-opt-in';
    sandbox: 'available' | 'unverified' | 'none';
    configMutability: 'live' | 'new-sessions-only';
  };
  unknown: string[];
}
```

How the product reacts to a level:

| Level | Effect |
|---|---|
| `nativeUi: none` | "Open in native chat" is replaced by "Open worktree" |
| `permissionExclusivity: first-answer-wins` | Dashboard approvals carry the "convenience, not a control boundary" note ([10](10-security-and-enterprise.md#permission-boundaries)) |
| `permissionDetail: raw` | Automated scope decisions use per-tool parsers and send anything below high confidence to a human |
| `instructionDelivery: agent-per-message` | Role instructions are guaranteed loaded only on turns we send; the receipt says so |
| `toolLifetime: while-client-connected` | The coordinator must stay connected; on loss, sessions are marked as missing tools |
| `configMutability: new-sessions-only` | Policy edits apply to new attempts only, and the UI says so |
| `usage: tokens` | We show token counts and claim nothing about cost or credits |
| `budget: none` | Per-session credit budgets are not offered |

### Delivery receipt

Each session gets a receipt that records, for every intent in its `SessionSpec`, the mechanism used and the enforcement class achieved. It is persisted ([05](05-domain-and-persistence.md#domain-entities)) and drives the badges on every control in the UI. A receipt is re-issued when we re-assert control after a human hands a session back.

```ts
// Illustrative only.
export type EnforcementClass = 'ours' | 'harness' | 'after-the-fact' | 'advisory' | 'not-delivered';

export interface DeliveryItem {
  intent: string;      // "instructions.org", "instructions.role", "model", "approvalLevel", "permissions.deny", "tools.coordination", ...
  mechanism: string;   // "worktree file .github/instructions/coteam-org.instructions.md", "Message.agent", "config.permissions", "client tool"
  class: EnforcementClass;
  coverage: 'every-turn' | 'our-turns' | 'first-turn' | 'session';
  evidence: 'host-echo' | 'probe' | 'assumed';
  note?: string;
}

export interface DeliveryReceipt {
  id: string;
  attemptId: string;
  providerId: ProviderId;
  capabilityReportHash: string;
  items: DeliveryItem[];
  createdAt: string;
}
```

The five values map to the four enforcement classes in the [README](README.md#enforcement-classes), plus `not-delivered` for an intent the provider could not apply at all.

### Normalized events

Adapters translate provider events into 14 kinds plus a raw passthrough. Completion is never one of them.

| Kind | Carries | Journaled |
|---|---|---|
| `lifecycle` | `creating`, `ready`, `failed`, `disposed`, error | On change |
| `status` | The session dimension value ([README](README.md#canonical-names)) and who the active client is (`us`, `other`, `none`) | On change |
| `turnStarted` | Host turn id, our turn key if it was ours, origin `us` or `other` | Yes, if origin is `other` |
| `turnEnded` | `complete`, `cancelled` or `error`, `resumable`, usage as reported | Yes |
| `text` | Response text delta | Never |
| `toolCall` | Phase, tool name, contributor (`us`, `host`, `other`) | Summary only |
| `permissionRequested` | A normalized permission request | Yes |
| `permissionResolved` | Approved or denied, and by whom (`us`, `other-client`, `setting`, `policy`, `unknown`) | Yes |
| `inputRequested` | Typed questions | Yes |
| `inputResolved` | `accept`, `decline` or `cancel`, and by whom | Yes |
| `clientToolCall` | A call to one of our tools, routed to the tool router | Through the tool's own event |
| `changes` | Files, additions, deletions, for display only | No |
| `connection` | `connected`, `replaying`, `disconnected` | On change |
| `raw` | Source and payload, for diagnostics | No |

Mapping AHP status to the session dimension (Documented, [AHP chat state][ahp-chat-state], checked 2026-11-28): `lifecycle: 'creating'` is `creating` (on a 1.148.0 host a new session stays `creating` until its first turn, a provisional session, not listed by `listSessions`; first read in the host bundle, Verified by run `20261129T202203Z-P0-9` with the first turn: `session/ready` 247 ms after `chat/turnStarted`; [02](02-technical-research.md#session-creation-and-configuration)); the `Idle` bit is `idle`; `InProgress` without the 16 bit is `in_progress`; `status & 24 === 24` is `input_needed`; the `Error` bit or `lifecycle: 'failed'` is `error`; a lost connection is `disconnected`; an unreachable host is `unknown`; `root/sessionRemoved` or our dispose is `disposed`.

### Permission requests and decisions

```ts
// Illustrative only.
export interface PermissionRequest {
  id: string;                 // the tool call id
  hostTurnId: string;
  kind: 'shell' | 'write' | 'read' | 'url' | 'mcp' | 'client-tool' | 'other';
  toolName: string;
  paths?: string[];
  command?: string;
  urls?: string[];
  options: { id: string; label: string; approve: boolean; standing: boolean }[];
  raw: unknown;               // the provider payload, kept for display
  confidence: 'high' | 'low' | 'none';
}

export type PermissionDecision =
  | { approve: true; optionId?: string }
  | { approve: false; reason: 'denied' | 'skipped'; message?: string };
```

- **AHP** gives the raw `toolInput`, `edits` with before and after URIs, a risk assessment and option ids; there is no dedicated command-line or path field (Documented, [AHP chat state][ahp-chat-state], checked 2026-11-28). The adapter's per-tool parsers fill `paths`, `command` and `urls` and set `confidence`: `toolName` and `edits` are reliable, shell text is not.
- **SDK** gives structured kinds (`shell` with `fullCommandText`, `possiblePaths`, `possibleUrls`; `write` with `fileName` and `diff`; `read`; `mcp`; `url`; `custom-tool`) (Documented, [SDK Node README][sdk-node-readme], checked 2026-11-28). Confidence is `high` except for shell commands that run scripts.
- **Standing grants.** An option is `standing` if it grants beyond this one call. In VS Code's host these are option ids prefixed `allow-session-rules:` and `allow-always-rules:` (Documented in source, [permissionRules.ts][vsc-permission-rules], checked 2026-11-28); in the SDK they are `approve-for-session`, `approve-for-location` and `approve-permanently`. Our automation never selects a standing option; only a human click can.
- What automation may decide on its own is set out in [10](10-security-and-enterprise.md#tool-execution).

### How each adapter satisfies PRD 22.3

| PRD 22.3 capability | AHP adapter (dedicated or built-in host) | Level reported | SDK adapter | Level reported |
|---|---|---|---|---|
| Session creation | `createSession {channel, provider, workingDirectories, config, activeClient}` with a client-chosen channel; a duplicate fails with `SessionAlreadyExists` (-32003). Documented, [session commands][ahp-session-cmds]. Which address form a 1.148.0 host accepts is Unverified (it rejected a `subscribe` to `ahp-session:/<uuid>` raced ahead of `createSession`, Verified by run 2026-11-29, [02](02-technical-research.md#running-a-host-code-agent-host)); the adapter uses the form the host accepted ([step 5](#dedicated-host-binding-default)). Whether a duplicate create fails as documented is Unverified | `idempotent-by-client-id` after E1 and E6 confirm it | `client.createSession(options)` with the create-only `sessionId`. Documented, [SDK Node README][sdk-node-readme]; behaviour on a duplicate id Unverified | `idempotent-by-client-id` after E11, else `non-idempotent` |
| Session discovery | `listSessions` (paginated, most recent first; whether it returns history is Unverified) and `root/sessionAdded`. We list only sessions whose channel is in our journal | `own-sessions` | `listSessions(filter?)`. Documented; we filter to our ids | `own-sessions` |
| Model discovery | Root state lists agents (`RootState.agents[]`). The exact model-list field is Unverified: not researched; E2 compares it with the native picker. Right after sign-in a 1.148.0 host still listed no Copilot models and reported its model catalogue `pending` (Verified by run 2026-11-29, [02](02-technical-research.md#running-a-host-code-agent-host)), so the adapter waits for `root/agentsChanged` before reporting the list | `listed` after E2 | `client.listModels()`, with billing multiplier from the model list. Documented, [usage and billing][sdk-usage] | `listed` |
| Prompt submission | Dispatch `chat/turnStarted` with `Message.model` and `Message.agent`. Documented, [AHP client capabilities](research-notes/agent-host-protocol-client-capabilities.md) | `per-turn` model | `session.send({prompt, clientTurnId})`. Documented | `per-session` model (`setModel` changes it) |
| Follow-up instructions | `chat/pendingMessageSet {kind: 'queued' or 'steering'}`. Documented | `queue-and-steer` | `send` with `mode: 'enqueue'` or `'immediate'`; immediate is best-effort. Documented, [steering and queueing][sdk-steering] | `queue-and-steer` |
| Event streaming | `subscribe` returns a snapshot and `fromSeq`, then ordered actions with `serverSeq`. Documented, [AHP spec][ahp-spec] | Lossless while connected | `session.on(...)`; ephemeral events such as deltas and `assistant.usage` are not persisted. Documented, [streaming events][sdk-streaming] | Lossless while connected |
| Session cancellation | `chat/turnCancelled`. Documented | `turn` | `session.abort()`. Documented | `turn` |
| Session recovery | `reconnect {clientId, lastSeenServerSeq, subscriptions}` returns a replay or a snapshot; `fetchTurns`; `chat/turnResume` for a resumable error; the host outlives windows. Documented, [AHP spec][ahp-spec] | `lossless-replay` or `snapshot-only` after E6; `host-outlives-ide` | `resumeSession(id)` from persisted `events.jsonl`; the runtime is our child and ends with the coordinator. Documented, [session persistence][sdk-persistence] | `resume-only`; `process-lifetime` |
| Tool registration | Client-contributed tools in `SessionActiveClient.tools`; calls arrive as `toolClientExecution` and are answered with `chat/toolCallComplete`. Confirmed for the Copilot and Claude providers in VS Code's host. Documented, [activeClientState.ts][vsc-active-client]. Removed on disconnect after a grace period (value Unverified) | `client-tools`, `while-client-connected` | `defineTool` in `tools.definitions`. Documented | `in-process-tools`, `while-process-alive` |
| Permission handling | `chat/toolCallReady` then `chat/toolCallConfirmed`; config `autoApprove` and `permissions` (`allow`, `deny`, `ask` lists in the 1.148.0 schema; value shape Unverified). Only calls the host asks about reach the client: in manual mode the 1.148.0 host ran a read-only shell command with `confirmed: 'not-needed'` (Verified by run `20261129T202203Z-P0-9`) and asked for an edit inside the working directory, with its own diff, a `pending-edit-content:` URI and standing-grant options that carry `Edit(...)` permission rules (Verified by run `20261129T213337Z-P0-10`); a `permissions.allow` rule such as `Edit(//<worktree>/**)` set at creation could scope the edit tool to the worktree (E5 step 5b); which calls it runs by itself is Unverified, and whether an `ask` rule makes every shell call ask is E5 step 5a. Multi-client arbitration is not specified; first accepted answer wins by inference (Unverified) | `raw`, `first-answer-wins` | `permissions.onRequest` with structured kinds; `hooks.onPreToolUse` can deny or modify. Documented, [pre-tool-use hooks][sdk-hooks] | `structured`, `exclusive` |
| Workspace selection | `workingDirectories` (more than one only if the agent advertises it) plus config `isolation: 'folder'`; we own the worktrees. Documented, [sessionConfigKeys.ts][vsc-config-keys] | `single-root` unless probed otherwise | `workingDirectory` plus `filesystem.additionalDirectories`. Documented | `multi-root` |
| Native interface interoperability | Built-in host: the sessions are the native ones. Dedicated host: native chat attaches through `chat.remoteAgentHosts` (Experimental); a deep link with no host component exists in source only (Unverified). E7 tests both | Built-in `same-session`; dedicated `attachable` after E7, else `none` | No documented path; external-session listing for SDK sessions is Unverified, and our per-binding config directory hides them ([SDK binding](#copilot-sdk-binding-fallback)) | `none` |
| Delegation | Native subagents (the `task` tool) inside one task stay available. The host's cross-session tools are denied for team sessions ([ADR 0010](adr/0010-mediated-communication.md)); team delegation is the lead proposing a plan that we validate and dispatch | `native-subagents` | Native subagents through `task`; fleet mode is experimental and unused. Documented, [custom agents][sdk-custom-agents] | `native-subagents` |
| Inter-agent communication | Ours: `message_teammate`, relayed as a queued message with a provenance header | `client-relay` | Ours: relayed with `send` in enqueue mode | `client-relay` |

Rows beyond PRD 22.3 that the product also needs:

| Capability | AHP adapter | SDK adapter |
|---|---|---|
| Instruction delivery | No system-prompt field. Role as a generated custom agent selected with `Message.agent`, whose body is the system prompt; organization rules as an instructions file loaded every turn ([ADR 0009](adr/0009-instruction-delivery.md)). Documented, [AHP client capabilities](research-notes/agent-host-protocol-client-capabilities.md). Level `agent-per-message` | `systemMessage` (appended) plus `instructions.organizationText` and `agents.definitions` with `agents.selected`. Documented. Level `system-append` |
| Questions to the user | `chat/inputRequested` with typed questions, answered by `chat/inputCompleted`. Documented. Level `typed` | `interaction.onUserInputRequest` and `onElicitationRequest`. Documented. Level `typed` |
| Usage | `chat/usage` with tokens only in the protocol; no cost or premium-request field. Documented. The 1.148.0 host adds `cost`, `copilotUsage.totalNanoAiu` and `quotaSnapshots` in `_meta` (host-specific, Verified by run `20261129T202203Z-P0-9`), shown only as host-reported where present. Level `tokens` | `assistant.usage` (ephemeral) with a cost multiplier, `session.usage_checkpoint`. Documented, [usage and billing][sdk-usage]. Level `tokens-and-credits` |
| Budget | None. Level `none` | `execution.limits` per-session credit budget. Documented. Level `credit-budget` |
| Planning posture | Config `mode`; `plan` is mentioned only in a doc comment (Unverified) | Tool exclusion or `session.rpc.mode.set`. Documented |
| Enterprise policy | Inherited from the host: the editor's for the built-in host; Unverified for a dedicated host. Level `editor-host` or `host-unverified` | Opt-in through `github.fetchManagedSettings`, which we always set. Level `client-opt-in` |

## Integration architecture

### Bindings

A binding is which host a provider instance talks to, and for which GitHub account. Each organization's account binding selects one ([ADR 0014](adr/0014-account-binding.md)). Both kinds of account are supported, an individual plan and an enterprise seat, so that the tool can be built against a personal plan and then used on an enterprise seat (the owner, 2026-11-29). A machine or an organization is bound to one account and is never switched silently: changing the account is an explicit act, journaled, and the UI names the account the binding expects.

| | Dedicated host (default) | Built-in host (opt-in, experimental) | Copilot SDK (fallback) |
|---|---|---|---|
| Adapter | `provider-ahp` | `provider-ahp` | `provider-copilot-sdk` |
| Connects to | A host we start with `code agent host --new-instance` | VS Code's own host, found through its local endpoint entries | A runtime we spawn with `RuntimeConnection.forSpawnedStdio` |
| PRD 22.2 rank | 2, documented CLI | 1 in spirit, but relies on an endpoint with no stability statement | 3, GA |
| Authentication | `authenticate` per connection with our token | Same; whether a second client can ride the workbench's token is Unverified, so we always authenticate | `github.token` or `github.tokenProvider`; reuse of VS Code's token is undocumented |
| Enterprise policy | Unverified; untested until the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) | Inherits the editor's | Opt-in by us |
| Durability | Outlives windows and the application | Ends when the application quits | Ends with the coordinator; then resume |
| Native chat | Attachable after E7 | Same sessions | None |
| Isolation | One host per account binding | One host shared by every organization and the user's own sessions | One runtime and config directory per account binding |
| Packaging | About 2 MB of pure JavaScript plus the `code` CLI | Same, without the CLI | 217 MB per platform plus a native FFI module |
| Licence of what runs | The VS Code Server, which the user's CLI downloads, under its own terms (Documented for what the text says, read 2026-11-29): a critical risk the owner decides ([10](10-security-and-enterprise.md#vs-code-server-licence)) | VS Code's own host, under VS Code's licence; what that says about third-party clients is Unverified: not researched | The SDK is MIT; whether its runtime binaries are MIT is Unverified ([02](02-technical-research.md#software-licences)) |

Sources for this table: [design-report.md](research-notes/design-report.md) section 1 and the research notes it cites; all Documented except where the cell says otherwise, checked 2026-11-28.

### Dedicated host binding (default)

1. The host supervisor starts or adopts the host ([Agent host processes](#agent-host-processes)) and connects with the token.
2. `initialize` offers the AHP protocol versions we support; the host picks one or fails with `UnsupportedProtocolVersion` (-32005) (Documented, [versioning spec][ahp-versioning], checked 2026-11-28). On failure the binding is shown as unavailable with that reason.
3. The adapter probes: root state, `resolveSessionConfig {provider, workingDirectory}` for the config schema and its `sessionMutable` flags. The session address form is settled by the first `createSession` on the connection (step 5) and kept for that connection.
4. The auth broker obtains a token for the bound account from a connected window, and the adapter calls `authenticate` for the resource the agent declares in `AgentInfo.protectedResources` (Documented, [authentication spec][ahp-auth], checked 2026-11-28). Whether a token from VS Code's GitHub sign-in is accepted is Unverified (E2). On `auth/required` with reason `expired`, the broker asks a window for a fresh token; with no window open, the binding shows "sign-in needed" and admission pauses for that organization. The token is held only in the coordinator's memory, so a coordinator restarted while no window is connected cannot authenticate to the host until a window reconnects. Meanwhile it recovers from its journal, sets each binding to "sign-in needed", stops admission, shows that host's sessions as `unknown` as for an unreachable host, and sends nothing to them; the sessions keep running in the host, and calls to our tools fail once the active-client grace period ends, so agents fall back to the report file. When a window connects, the broker obtains the token and the adapter authenticates, reconnects with replay and reconciles ([06](06-execution-and-orchestration.md#recovery)). What the host allows before `authenticate` is recorded by E12.
5. Session creation uses a channel made from the Attempt id (a client-chosen UUID) in the address form the host accepts. The form is not hard-coded: the sources disagree (`ahp-session:/<uuid>` in the AHP spec and package, `<provider>:/<rawSessionId>` in VS Code's link code, `copilot:/<uuid>` in the 1.148.0 CLI help); a 1.148.0 host accepts `copilotcli:/<uuid>` (Verified by run 2026-11-29, `20261129T193715Z-P0-8`) and rejected a `subscribe` to `ahp-session:/<uuid>` sent before `createSession` answered, with -32001 "No agent for session" ([02](02-technical-research.md#running-a-host-code-agent-host)). On the first creation on a connection the adapter tries the forms in the order the proof of concept settles (it tries `<provider>:/<uuid>`, then `ahp-session:/<uuid>`, then `copilot:/<uuid>`, moving on only after a -32001 or -32602 rejection, which creates no session), always awaits `createSession` before subscribing, and keeps the accepted form for the connection; the form is stored with the Session as `channel` ([05](05-domain-and-persistence.md)). Whether the host keeps our id, and whether a duplicate create fails as documented, are Unverified until E1. **The adapter tolerates both starts** (D45 in [00](00-overview-and-decisions.md)): a session is bound once `createSession` is answered and the subscribe snapshot shows `creating` or `ready`; `failed` or `session/creationFailed` fails the attempt. A 1.148.0 host keeps a new session `creating`, unlisted, until its first turn materialises it, and sends `session/ready` only then (observed up to the turn in P0-8; read in the host bundle; not documented, so a risk: a later host may ready sessions at creation, and the adapter must not depend on either). So the adapter never waits for `session/ready` before the first turn, expects it during that turn, and treats a session still `creating` at the end of the first turn as failed. Existence is checked by subscribing to our URI, not by `listSessions`, which leaves provisional sessions out. The default chat's URI comes from `SessionState.defaultChat` (the host chooses it; it is not derived from the session id). Creation also uses `provider: 'copilotcli'` (the id a 1.148.0 dedicated host lists for Copilot, Verified by run 2026-11-29 in preflight, [02](02-technical-research.md#running-a-host-code-agent-host); the adapter takes the id from `RootState.agents[]` rather than hard-coding it), the worktree as the first working directory, config `{isolation: 'folder', autoApprove, permissions, mode, sandboxEnabled}` from the resolved permission policy, and `activeClient {clientId, displayName, tools}` carrying the member's granted tools. We record the resource the host reports, since VS Code's link code treats session URIs as `<provider>:/<rawSessionId>` (Documented in source, [AHP client capabilities](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28).
6. Instructions: generated `.github/agents/coteam-<member>.agent.md` and `.github/instructions/coteam-org.instructions.md` in the worktree, git-excluded, written before `createSession` ([ADR 0009](adr/0009-instruction-delivery.md), [07](07-organizational-knowledge.md)). From the subscribe snapshot (customizations are already listed while the session is provisional, run P0-8) the adapter looks up our agent's customization URI and sends it as `Message.agent` with `Message.model` on every turn we send. It also records customizations from outside the binding's own folders, such as a user-level `%USERPROFILE%\.copilot\hooks` folder, which a 1.148.0 dedicated host loads despite its own `COPILOT_HOME` (T34 in [10](10-security-and-enterprise.md#threats)). A client-published plugin in `activeClient.customizations` replaces the files only after E8 proves the host fetches it.
7. Confirmations and questions arrive on the subscribed session and chat channels and are routed to the confirmation broker. The host's own `ping` requests to the client (about every 10 s on a 1.148.0 host) are answered with a null result through the AHP client's server-request handler (accepted by a 1.148.0 host: 59 of 59 over 10 minutes in run P0-11, Verified by run); other server requests the adapter does not serve get MethodNotFound (D42 in [00](00-overview-and-decisions.md)).
8. Our tool calls arrive as `toolClientExecution` entries and are routed to the tool router ([sequence 3](#an-agent-calling-one-of-our-tools)).

### Built-in host binding (opt-in, experimental)

- Off by default, enabled per organization, labelled experimental everywhere it appears ([ADR 0002](adr/0002-built-in-host-binding.md)).
- Discovery reads `<userDataPath>\agent-host\local-endpoint\entries\*.json` (schema version 2: `schemaVersion`, `type`, `pid`, `instanceId`, `protocolVersion`, `connectionToken`, `endpoint`), resolving `userDataPath` rather than assuming `%APPDATA%\Code`, ignoring unsupported `schemaVersion` values and entries whose process is dead, and never reconstructing the endpoint path (Documented in source only, [LOCAL_ENDPOINT.md][vsc-local-endpoint], checked 2026-11-28). It connects with `?tkn=`, then `initialize` and `authenticate`.
- Uses: an organization whose Enterprise seat shows the dedicated host ignoring a managed setting the editor's host enforces (found by the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check), never in the proof of concept), or the user preferring native interoperability over durability (E7).
- Costs: sessions end when VS Code quits; the host is shared with the user's own sessions and with every organization using this binding; any format change in the endpoint note breaks discovery.

### Copilot SDK binding (fallback)

- Kept passing the provider contract tests; not shipped in the VSIX until a flip criterion below fires ([ADR 0001](adr/0001-integration-route.md)). When shipped, it goes in a platform-specific `win32-x64` package.
- `new CopilotClient({ mode: 'coding-agent', runtime: RuntimeConnection.forSpawnedStdio({ ... }) })`, never in-process (Documented, [SDK Node README][sdk-node-readme], checked 2026-11-28). SDK and runtime versions are pinned as a pair, because mismatched pairs fail negotiation (Documented, [v2 breaking changes][sdk-v2-breaking]).
- Session options: `github.fetchManagedSettings: true` always, never `policy.excludedManagedSettings`; `permissions.onRequest` and `hooks.onPreToolUse` bound to the confirmation broker; `tools.definitions` from the same handler library through `defineTool`; `systemMessage` appended plus `instructions.organizationText`; `agents.definitions` and `agents.selected` for the role; `enableConfigDiscovery: true` so project files load; `workingDirectory` set to the worktree; `execution.limits` from policy.
- A per-binding `configDirectory` under `%LOCALAPPDATA%\co-team\sdk\<bindingId>\` keeps session state and customizations of different accounts apart. This also hides our sessions from VS Code's external-session list, which costs nothing we rely on, since that path is Unverified for SDK sessions anyway.
- Our tools run in the coordinator process, so they live as long as the runtime does.

### What flips the choice

| From | To | Trigger | Evidence |
|---|---|---|---|
| Dedicated | Built-in, for one organization | The dedicated host ignores a restriction the editor's host enforces on that organization's Enterprise seat | The enterprise readiness check's differential (rule F1); cannot trigger in the proof of concept |
| Dedicated | Built-in, for one organization | Native chat cannot open and continue our sessions on a dedicated host but can on the built-in one, and the user prefers interoperability to durability | E7 |
| AHP (either binding) | SDK, for all organizations | No instruction path keeps a canary instruction across several turns and a client swap | E8 |
| AHP | SDK | A client cannot answer confirmations and questions without a window | E3 |
| AHP | SDK | AHP breaks our adapter twice during the proof of concept | M0 log |
| SDK | AHP | AHP passes the failed experiment on a later VS Code release | Re-run of the failed experiment |

A flip is a recorded decision, never an automatic runtime switch. Changing an organization's binding is an explicit user action, journaled as `AccountBound` ([05](05-domain-and-persistence.md#journal-event-catalogue)), and applies to new attempts only.

### Policy stance

If a host refuses us because of policy, for example a managed `remoteControl: disabled`, the organization's binding is shown as **blocked by policy**, with the host's reason. We never silently fall back to another binding for that organization, never pass `--replace` or disable connection tokens to get around a refusal, never use `policy.excludedManagedSettings`, and never turn off the host's orchestration limits. A refusal whose cause we cannot classify is shown as blocked with the raw error, not retried on another route. The full list of policy conditions and how each could differ from native sessions is in [10](10-security-and-enterprise.md#enterprise-policy-compatibility).

### Version compatibility

- AHP versions are negotiated in `initialize`. Root, Session and Chat channels are stability level 2 (Stable); Changeset and MCP are release candidates (the changeset channel works on a 1.148.0 dedicated host: this turn's and the uncommitted changeset listed the edited file, as git did, Verified by run `20261129T213337Z-P0-10`) (Documented, [AHP spec][ahp-spec], checked 2026-11-28). We depend on the stable channels and use changesets for display only.
- The `@microsoft/agent-host-protocol` client is pinned; the contract suite runs on every build against the fake provider and, for the AHP adapter, against the scripted AHP host, and against a live host before each release ([11](11-testing-strategy.md#one-contract-suite)).
- The minimum VS Code is 1.148, the version researched; the development machine is behind 1.148 and the exact version is confirmed in preflight.
- A capability probe on every connection catches weekly changes the version numbers do not.

### Native chat interoperability

- **Built-in binding.** Our sessions are already in the editor's host and appear in its session list. Opening one there is the native experience.
- **Dedicated binding.** With the user's consent, the extension writes a `chat.remoteAgentHosts` entry for our host at user scope (Experimental, [vscode-extension-apis.md](research-notes/vscode-extension-apis.md), checked 2026-11-28). We never write the workspace-scoped `chat.workspaceRemoteAgentHosts`, because a worktree's `.vscode/settings.json` may be committed and the entry can carry a connection token. Where VS Code stores the token for an attached host is an E7 question.
- **Deep links.** `agent-host-session://<provider>/<rawSessionId>` and `<productUrlProtocol>://agents/agent-host-session/...` exist in source only; neither is documented and the URL handler's registration in Stable is Unverified ([openSessionLink.ts][vsc-open-link], checked 2026-11-28). The UI offers a deep link only after E7 confirms it.
- **Takeover.** A session's tools belong to its active client. When native chat becomes the active client, the task enters `human_driving` and we send no turns until the user hands it back, when we re-assert the active client and issue a new receipt ([06](06-execution-and-orchestration.md), README refinement 3).
- **Credentials an attached window pushes.** A window attached to our dedicated host pushes the GitHub credentials of the account signed in to that window (Documented in the setting's description, [AI settings][vsc-ai-settings], checked 2026-11-28). That account may not be the organization's AccountBinding, and VS Code's host keeps one token per resource for the whole host (Documented in VS Code source, [AHP client capabilities](research-notes/agent-host-protocol-client-capabilities.md)), so the push can replace ours. Detection: the extension writes the attach entry only after checking that the window's signed-in account is the binding's; every window reports its signed-in account and whether its settings attach it to one of our hosts, and an attached window on another account sets the binding to "account mismatch", which refuses dispatch. Handling: on hand-back, and before the first turn we send after any change of active client, the adapter calls `authenticate` again with the bound account's token, so our turns always run under the binding; native turns typed in a mismatched window are flagged in the session panel. Controls and classes are in [10](10-security-and-enterprise.md#copilot-sign-in) (C-54, C-66).

## Data flow

### Starting the coordinator and connecting to a dedicated host

```mermaid
sequenceDiagram
  autonumber
  participant W as VS Code window
  participant S as SecretStorage
  participant R as Run directory
  participant C as Coordinator
  participant H as Dedicated agent host
  participant A as VS Code GitHub sign-in
  W->>R: read coordinator.json
  alt no live coordinator
    W->>S: get or create the pipe secret
    W->>C: spawn detached, secret and code CLI path on stdin
    C->>R: bind random pipe, create coordinator.json exclusively
    C->>C: load snapshot, replay journal tail, build projections
  end
  W->>C: connect pipe, mutual challenge-response
  W->>C: hello with protocolVersion, coreVersion, role ui
  C-->>W: welcome, or drain and respawn if coreVersion differs
  W->>C: subscribe org overview
  C-->>W: snapshot and fromSeq, then sequenced actions
  Note over C: an organization bound to binding B has work or is opened
  C->>R: read hosts record for binding B
  alt no live host for binding B
    C->>R: write a fresh connection token file
    C->>H: code agent host, new instance, token file, per-binding data directory
    H-->>C: endpoint published
  end
  C->>H: open WebSocket with the token
  C->>H: initialize with supported protocolVersions
  H-->>C: chosen protocolVersion and root state
  C->>H: resolveSessionConfig for the probe
  C->>C: build CapabilityReport, journal ProviderProbed
  C->>W: auth.tokenRequest for the bound account
  W->>A: silent session request for that account
  A-->>W: GitHub token
  W-->>C: token, held in memory only
  C->>H: authenticate with resource and token
  H-->>C: ok, or AuthRequired
  C->>H: reconnect with clientId, lastSeenServerSeq, subscriptions
  H-->>C: replay or snapshot
  C->>C: reconcile journal with host state
  C-->>W: BindingStatusChanged connected
```

### Creating a session and running one turn with a tool confirmation

```mermaid
sequenceDiagram
  autonumber
  participant U as Developer in a webview
  participant C as Coordinator
  participant J as Journal
  participant G as Git
  participant H as Agent host
  participant RT as Copilot runtime
  C->>C: schedule admits task T under every cap
  C->>J: DispatchIntended with attemptId, channel, turnKey, fsync
  C->>G: create worktree from base, apply handoffs
  C->>G: write generated agent and rules files, git-excluded
  C->>J: WorkspacePrepared, fsync
  C->>H: createSession with channel, copilot, worktree, config, activeClient tools, plus subscribe
  H-->>C: session ready
  C->>J: SessionBound fsync, DeliveryReceiptRecorded
  C->>H: chat/turnStarted with turnKey, brief, Message.model, Message.agent
  C->>J: TurnSent, fsync
  H->>RT: run the turn
  RT->>H: shell tool call
  H-->>C: chat/toolCallReady with toolInput and options, status InputNeeded
  C->>C: normalize to PermissionRequest, apply deny rules, shell is never auto-approved
  C->>J: PermissionRequested
  C-->>U: confirmation card with the exact command and its confidence
  U->>C: approve once
  C->>J: PermissionResolved by human, fsync
  C->>H: chat/toolCallConfirmed approved, single-call option
  alt another client answered first
    H-->>C: rejected, call no longer pending
    C->>J: PermissionResolved by other client
  end
  H->>RT: run the tool
  RT-->>H: tool result, further steps
  H-->>C: turn complete, status Idle, usage
  C->>J: TurnEnded with state and usage
  C->>C: no report yet, work becomes idle_unreported (06)
```

The order of `DispatchIntended`, `SessionBound` and `TurnSent` is what makes recovery at-most-once: a restart finds the channel or the turn key on the host before repeating anything ([06](06-execution-and-orchestration.md)). Which events are fsynced, and why, is in [05](05-domain-and-persistence.md#journal-event-catalogue).

### An agent calling one of our tools

```mermaid
sequenceDiagram
  autonumber
  participant RT as Copilot runtime
  participant H as Agent host
  participant C as Coordinator tool router
  participant T as Tool handler
  participant J as Journal
  participant G as Git
  RT->>H: call report_task_result with arguments
  H-->>C: chat/toolCallStart, contributor is our client
  H-->>C: inputNeeded entry toolClientExecution with turnId and toolCall
  C->>C: ToolContext from the session URI: org, execution, task, attempt. Never from arguments
  C->>C: attempt is current, tool is granted, toolCallId not seen before
  C->>T: handler with ctx and arguments
  T->>T: validate arguments against the schema
  alt invalid or not allowed
    T-->>C: structured errors
    C->>H: chat/toolCallComplete success false with the errors
  else valid
    T->>J: TaskReportReceived with toolCallId, fsync
    T-->>C: accepted
    C->>H: chat/toolCallComplete success true with pastTenseMessage
  end
  H->>RT: tool result
  RT-->>H: turn ends
  H-->>C: turn complete
  C->>G: completion checks: HEAD descends from the task's start commit, tree clean, paths in scope
  C->>J: CompletionChecked, then the work dimension changes (06)
```

If the same `toolCallId` arrives again after a reconnect, the router returns the stored result without running the handler. If our client is not connected, the host fails the call; the agent then writes the same report to `.coteam/report.json`, which the coordinator reads at turn end ([06](06-execution-and-orchestration.md)).

### Other flows

| Flow | Path | Persisted by us |
|---|---|---|
| GitHub token | VS Code sign-in, extension host, pipe, coordinator memory, host `authenticate` (or SDK `tokenProvider`) | Never |
| Host connection token | Coordinator generates, writes a per-user token file, host reads the file | Token file only, regenerated per host start |
| Instructions | Organization repository at the pinned commit, resolver, generated worktree files, host, model | Resolved layer hashes in the receipt; the generated files live only in the worktree |
| Knowledge | Organization repository, knowledge service, tool result labelled as data, model | Which items were served, per tool call (`ToolCallHandled`) |
| Agent proposals | Tool call, schema validation, secret scan, journal, review queue, human decision, commit to the organization repository | Proposal content until decided; the approved file in Git |
| Events | Host, adapter normalization, session manager, journal (filtered), projections, UI subscriptions | Transitions and structured payloads; never response text |
| Human decisions | UI, CoreApi with the `ui` role, journal fsync, then the host or Git | Every decision, with context |
| Code between tasks | Predecessor commit, handoff manifest, merge into the dependent's worktree before its session starts ([09](09-git-and-workspaces.md)) | Manifest and commit ids |

## Future portability

### Reuse boundary

The reuse boundary is **the coordinator process plus the `ui` web bundle**, not an in-process library shared with another IDE. Visual Studio is a .NET host; any .NET client can speak newline-delimited JSON-RPC over a named pipe, and WebView2 can host the same React bundle behind a different transport bridge. This keeps domain logic, orchestration, configuration, knowledge, provider integrations and persistence in one implementation, as PRD 25 asks, without building a second platform now.

| Part | VS Code (MVP) | Visual Studio (later) | Standalone desktop app (later) |
|---|---|---|---|
| `domain`, `protocol`, `persistence`, `knowledge`, `git`, `tools`, `providers`, adapters, `coordinator` | Used | Reused unchanged, as a process | Reused unchanged, as a process |
| `ui` bundle | VS Code webviews | WebView2 with a pipe transport bridge | The desktop shell's web view |
| Pipe client and coordinator launcher | `vscode-extension` | Rewritten in .NET | Rewritten in the shell |
| Sign-in | `vscode.authentication` | Visual Studio's own GitHub sign-in; whether a token is obtainable for this use is Unverified: not researched | Own OAuth or `copilot login`; SDK route |
| Pipe secret store | VS Code `SecretStorage` | Windows Credential Manager or a DPAPI-protected file | Same |

### Visual Studio

- Visual Studio 2026's Copilot Chat runs on the Microsoft Copilot SDK from 18.12; the announcement does not mention AHP (Documented, [Visual Studio blog][vs-blog], checked 2026-11-28).
- No Visual Studio extensibility API for driving Copilot agent sessions was found (Unverified, [agent-host-protocol-and-landscape.md](research-notes/agent-host-protocol-and-landscape.md), checked 2026-11-28). So, as in VS Code, our sessions would run on our own binding, not inside Visual Studio's chat.
- The dedicated host needs VS Code's `code` CLI. On a machine without VS Code, the SDK binding becomes the default, which is one reason the SDK adapter stays maintained behind the same port.
- An official .NET AHP client exists (Documented, [NuGet][ahp-dotnet], checked 2026-11-28), but a Visual Studio client would talk to the coordinator, not to a host.

### Standalone desktop app

A desktop shell would host the `ui` bundle (WebView2 on Windows), spawn the coordinator and provide sign-in. The Copilot SDK in any of its six languages is the supported route for standalone apps (Documented, [agent-host-protocol-and-landscape.md](research-notes/agent-host-protocol-and-landscape.md), checked 2026-11-28). The shell technology is not chosen; PRD 25 forbids building it in the MVP.

### What does not carry over

- Tree views, commands, context menus, the command palette, status bar items and output channels.
- VS Code's native diff, Git views and "open worktree in a new window".
- `vscode.authentication` and `SecretStorage`.
- Workspace Trust handling for worktree windows.
- Native chat interoperability: `chat.remoteAgentHosts` and VS Code deep links are VS Code features. In Visual Studio, our sessions have no native chat to open in (`nativeUi: none`).
- Generated `.github/agents` and `.github/instructions` files are harness inputs, not IDE features, so they carry over; but whether Visual Studio's own chat would also pick them up when a user opens a worktree there is Unverified: not researched.

### Claude and Codex through the same agent host

- The AHP host runs several harnesses, selected by `createSession.provider` from `RootState.agents[].provider` (Documented, [session commands][ahp-session-cmds], checked 2026-11-28). VS Code's settings list `chat.agentHost.claudeAgent.enabled` (default true) and `chat.agentHost.codexAgent.enabled` (default false), both Experimental ([AI settings][vsc-ai-settings], checked 2026-11-28).
- Client-contributed tools are shared between the Copilot and Claude providers in VS Code's host (Documented, [activeClientState.ts][vsc-active-client], checked 2026-11-28), so our tool binding carries over unchanged.
- Claude and Codex are disabled whenever Copilot enterprise-managed settings apply, unless an administrator allows them through `vscode.allowedHarnesses` (Documented, [managed AI settings][vsc-managed-ai], checked 2026-11-28).
- What changes per harness: the instruction files we generate (Claude reads `CLAUDE.md`, `.claude/rules` and `.claude/agents`), the tool-input parsers, the capability report, and authentication and terms. Anthropic forbids third-party products from offering claude.ai login unless approved, and OpenAI does not permit app-server ChatGPT login for commercial products (Documented, [copilot-sdk-and-cli.md](research-notes/copilot-sdk-and-cli.md), checked 2026-11-28). How a host bills or authenticates Claude and Codex sessions for an external client is Unverified: not researched.
- In the MVP, `harness` is a field with one value. No Claude or Codex adapter, generator or parser is built (PRD 27, PRD 25 "without prematurely implementing abstractions").

## Architectural trade-offs

| Choice | Gain | Cost | Mitigation |
|---|---|---|---|
| Dedicated host instead of the built-in one | Sessions outlive windows and the application; one stable active client; one host per organization; our sessions stay out of the user's own list | Enterprise policy on a host we start is unverified and untested in the proof of concept; native interop needs an attach step; the VS Code Server's licence terms; one server download per organization | The enterprise readiness check and E7; the built-in binding per organization as an opt-in; the owner's decision on the licence ([10](10-security-and-enterprise.md#vs-code-server-licence)); E2's shared CLI data folder trial |
| AHP instead of the SDK | The harness native chat uses; 2 MB of pure JavaScript; same transport for Claude and Codex later | No system-prompt field; raw permission detail; any attached client can answer first | Instructions as files, per-turn agent selection, hard limits in harness config; SDK fallback behind the same port |
| A separate coordinator process | Durable scheduling, one writer, one tool owner, portability | Lifecycle, version skew, EDR optics, harder debugging | Attached mode for M0 and M1; drain-and-respawn; E12; leader-hosted fallback |
| One coordinator for all organizations | One process, one UI, simple lifecycle | Isolation between organizations is structural, not process-level | `OrgScope` on every API, per-organization state and hosts ([05](05-domain-and-persistence.md#organizational-isolation)) |
| One host per account binding, that is per organization, not per GitHub account | No session registry shared between organizations | One more host process per extra organization | Hosts start on demand and stop at idle exit |
| Client tools instead of MCP | No extra process; context from the session identity | Tools exist only while the coordinator is connected | Report-file fallback; MCP binding if E6 shows the grace period is shorter than a restart |
| Worktree files for instructions instead of a plugin | Survive client swaps and coordinator restarts; appear in the native picker | Files on disk the agent and user can see and edit | Git-excluded; regenerated per attempt; plugin after E8 |
| Capability levels instead of one feature set | Honest UI; graceful degradation | More states to test | Contract tests per level against the fake provider |
| Mediated messaging instead of the host's session tools | Scheduler, limits and isolation stay ours | We implement relay, rate limits and logging | Small relay on top of queued messages ([ADR 0010](adr/0010-mediated-communication.md)) |
| Thin session view instead of a chat replica | Effort goes to teams, knowledge and completion states | Fewer chat features in our UI | "Open in native chat" where supported |
| Pinned versions against weekly VS Code releases | Reproducible behaviour | Lag behind new features; breakage when VS Code moves | Probe on every connection; live contract run before each release |
| Node from `PATH` until M6 | No bundling work early | A user dependency on Node 22.12 or later | Bundled `node.exe` in the `win32-x64` VSIX at M6 |

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| One coordinator per OS user, detached by default | Lifecycle and version-skew handling | In-window coordinators with leader election |
| Attached mode for M0 and M1; leader-hosted mode (attached to a leader window) as the E12 fallback | Tools drop while the leader changes in fallback mode | In-process hosting in the extension host |
| Newline-delimited JSON-RPC 2.0 over a named pipe, 8 MiB message cap, no TCP listener | Large artifacts need paging | Content-Length framing; WebSocket over the pipe |
| The AHP adapter takes the Copilot provider id from `RootState.agents[]` (`copilotcli` on 1.148.0, Verified by run 2026-11-29) instead of a constant | One more lookup; no session can be created if no listed agent is Copilot | Hard-code the id, which already differed from the research's `copilot` |
| Mutual HMAC-SHA256 challenge-response on a 256-bit secret in `SecretStorage`, generated once per user and rotated on demand | Only raises the bar against same-user processes | Rotating the secret on every spawn |
| Two pipe roles, `ui` and `session`; human-only actions need `ui` | Same-user processes can still obtain the `ui` secret | One role for everything |
| Idle exit after 10 minutes with no UI client and no non-terminal execution; hosts we started stop with it | A cold start after long idle | Never exit; exit with the last window |
| Node 22.12+ from `PATH` through M5, bundled `node.exe` at M6, never `ELECTRON_RUN_AS_NODE` before E12 | A Node dependency for early users | Run on `Code.exe` |
| Secret and CLI path passed on stdin, never on the command line | Slightly more spawn code | Command-line arguments or environment variables |
| One dedicated host per account binding, so never shared between organizations | One host process per organization, and one VS Code Server download per organization until E2 settles sharing | One host per GitHub account |
| Per-binding host data directory and token file under `%LOCALAPPDATA%\co-team\` | Depends on flags whose semantics preflight must confirm | Default data directory shared with the editor |
| One `--cli-data-dir` per host until E2's second host tries a shared one; shared per user if E2 finds only the downloaded server and CLI metadata, no per-host state and no conflict; user data, server data and Copilot home stay per organization (decision D15 in [00](00-overview-and-decisions.md)) | About 219 MB downloaded and 656 MB extracted per organization, again for each VS Code build, until E2 | Share now, not knowing whether the folder holds per-host state; always per organization |
| The product does not set `VSCODE_AGENT_FOLDER`; the supervisor's log stays in `%USERPROFILE%\.vscode-server\cli\` unless the owner approves the variable (decision D13 in [00](00-overview-and-decisions.md)) | A write outside our folders on every host start | Set the undocumented variable, found by inspecting the CLI binary |
| Fresh random connection token per host start | Native chat attachment must be refreshed after a host restart | A stable token |
| Never `--replace`, `--without-connection-token`, `--tunnel` or a non-loopback host | None | — |
| Product hosts start detached (the CLI default, no `--foreground`) with an `--idle-timeout` backstop; the proof of concept alone runs them in the foreground | A host is not in the coordinator's process tree, so it is stopped by its recorded PID; a host no coordinator returns to lingers until its idle timeout | `--foreground` under the coordinator, which ties sessions to the coordinator's lifetime and defeats adoption after a drain or crash |
| Hosts start on demand when an organization bound to them has work or is opened | First action in an organization waits for host start | Start every host with the coordinator |
| Session channel from the Attempt id (a client-chosen UUID) in the address form the host accepts, tried in a fixed order on the first creation of a connection and then kept; not hard-coded as `ahp-session:/<attemptId>` (decision D29 in [00](00-overview-and-decisions.md)) | Attempt ids must be UUIDs; up to two rejected `createSession` calls per connection; relies on the host keeping our id (E1, E6) | Host-chosen ids plus a separate mapping |
| Model and agent sent on every turn we send | Native follow-ups may still use other values | Rely on host defaults |
| Capability levels with an `unknown` list treated as the lowest level; probe on every connection | More states to test | Booleans; probe once per install |
| 14 normalized event kinds plus `raw`; completion is never a provider event | Adapters must map every new event or pass it raw | Pass provider events through unchanged |
| Automation never selects a standing-grant option | More human clicks | Allow "allow for session" for trusted profiles |
| Client tools primary, report file as fallback completion signal, MCP binding only if E6 requires it | Tools need a connected coordinator | MCP first |
| SDK adapter uses only `forSpawnedStdio`, `mode: 'coding-agent'`, `fetchManagedSettings: true` and a per-binding `configDirectory`; out of the VSIX until a flip fires | No native listing of SDK sessions | In-process runtime; shared `~/.copilot` state |
| Built-in host binding off by default, per organization, labelled experimental | Fewer users get native-session interop | Built-in host as default |
| A refusal for policy is shown as blocked; a binding change is an explicit, journaled user action applying to new attempts | Some organizations cannot run until the user acts | Automatic fallback to another binding |
| Native chat attach only through user-scope `chat.remoteAgentHosts`, with consent; never workspace scope | Agents window only, until E7 says more | Workspace settings in each worktree |
| A coordinator restarted with no window connected waits for a window to supply the token, with admission stopped and sessions shown as `unknown` | No progress on that organization's sessions, and no tools for them, until a window opens | Store the token on disk so the coordinator can re-authenticate alone |
| Attach only from a window signed in with the bound account; an attached window on another account sets "account mismatch" and refuses dispatch; re-authenticate with the bound token before our first turn after any change of active client | Native turns in a mismatched window can only be flagged | Accept whichever account an attached window pushes |
| Minimum VS Code 1.148 | Users on older builds must update | Support back to 1.143 |
| Reuse boundary for Visual Studio and a standalone app is the coordinator process plus the `ui` bundle | Each IDE needs its own thin client | A shared in-process .NET or JavaScript core |
| `harness` is a field with only `copilot` in the MVP | Claude and Codex need adapter work later | Build multi-harness abstractions now |
| `ui` depends only on `protocol` and a transport interface; lint forbids `vscode` outside the extension | A bridge layer in each host | Call VS Code APIs from webviews |
| Streaming text coalesced to at most 10 updates per second per attempt, never journaled | Slightly less smooth streaming | Forward every delta |

## Open until the proof of concept

| Question | Experiment | Default meanwhile |
|---|---|---|
| Does a dedicated host run native Copilot sessions for our client, and does a generated agent body reach the model? | E1 | Yes; built-in binding, then SDK, if not |
| Which endpoint does `code agent host` publish (localhost TCP, as its CLI help implies, or a pipe), and what do `--user-data-dir`, `--server-data-dir` and `--cli-data-dir` control? | Preflight, E1 | Connect to whatever the host publishes; per-binding data directory |
| Does a detached host survive the coordinator, and when does `--idle-timeout` end it? | E6, E12 | Detached with an idle timeout; value chosen from those runs |
| Is a token from VS Code's GitHub sign-in accepted by `authenticate` on the personal plan, and with which scopes? | [E2](12-proof-of-concept-plan.md#e2-sign-in-on-the-personal-plan); a second account waits for the enterprise readiness check | Accepted; otherwise built-in binding, then SDK with `copilot login` |
| Does the dedicated host enforce the same managed settings as the editor's host on an Enterprise seat? | The [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) (differential only), not the proof of concept | Enterprise-bound organizations show "policy parity unverified" ([10](10-security-and-enterprise.md#enterprise-policy-compatibility)) |
| Can hosts share one `--cli-data-dir` without per-host state or conflicts? | E2's second host | One CLI data folder per host |
| May the dedicated-host route rely on the VS Code Server under its licence when other people use co-team? (Accepted for the proof of concept on the owner's own machine, 2026-11-29.) | Owner decision ([10](10-security-and-enterprise.md#vs-code-server-licence)) | The route stands; nothing is distributed |
| Can every confirmation and question be answered with no window, and who wins a two-client race? | E3 | Yes; first answer wins |
| How long is the active-client grace period, and do in-flight tool calls fail cleanly? | E6 | Shorter than a coordinator restart (the conservative reading): tools are re-registered on reconnect and the report file covers the gap; client tools stay primary if E6 shows it is longer, MCP binding if not |
| Does opening or typing in a session from native chat change the active client? Do deep links work? | E7 | Yes, modelled as takeover; no deep links |
| Does any instruction path survive turns, compaction and a client swap? Does `github.copilot.chat.cli.customAgents.enabled` gate a standalone host? Are client-published plugins fetched? | E8 | Worktree files; flip to SDK if none survives |
| Is the SDK viable, is `clientTurnId` visible after resume, and does a duplicate `sessionId` fail? | E11 | Fallback kept; SDK recovery treated as `resume-only` with human resolution of ambiguous turns |
| Is a detached coordinator safe on Windows, and does a long-running `code agent host` or detached Node process block the VS Code updater? | E12 | Detached; leader-hosted if not |
| Which `config` keys are `sessionMutable` on the Copilot provider? | E5 | `new-sessions-only` |
| Concurrent sessions per host before errors | E4 | Provider cap of 4 ([06](06-execution-and-orchestration.md)) |

[vsc-agent-host-doc]: https://code.visualstudio.com/docs/agents/concepts/agent-host
[vsc-commands]: https://code.visualstudio.com/api/references/commands
[vsc-proposed]: https://code.visualstudio.com/api/advanced-topics/using-proposed-api
[vsc-chat-api]: https://code.visualstudio.com/api/extension-guides/ai/chat
[vsc-local-endpoint]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md
[vsc-pr-348894]: https://github.com/microsoft/vscode/pull/348894
[vsc-config-keys]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/common/sessionConfigKeys.ts
[vsc-active-client]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/node/activeClientState.ts
[vsc-permission-rules]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/common/permissionRules.ts
[vsc-open-link]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/common/openSessionLink.ts
[vsc-ai-settings]: https://code.visualstudio.com/docs/agents/reference/ai-settings
[vsc-managed-ai]: https://code.visualstudio.com/docs/enterprise/manage-ai-settings
[ahp-spec]: https://microsoft.github.io/agent-host-protocol/
[ahp-session-cmds]: https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/types/channels-session/commands.ts
[ahp-session-spec]: https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/session-channel.md
[ahp-chat-state]: https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/types/channels-chat/state.ts
[ahp-auth]: https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/authentication.md
[ahp-versioning]: https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/docs/specification/versioning.md
[ahp-dotnet]: https://www.nuget.org/packages/Microsoft.VisualStudioCode.AgentHostProtocol
[sdk-readme]: https://github.com/microsoft/copilot-sdk
[sdk-node-readme]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/nodejs/README.md
[sdk-v2-breaking]: https://github.com/microsoft/copilot-sdk/blob/main/docs/v2-breaking-changes.md
[sdk-in-process]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/in-process-runtime.md
[sdk-steering]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/steering-and-queueing.md
[sdk-streaming]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/streaming-events.md
[sdk-persistence]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/session-persistence.md
[sdk-hooks]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/hooks/pre-tool-use.md
[sdk-custom-agents]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/custom-agents.md
[sdk-usage]: https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/usage-and-billing.md
[vs-blog]: https://devblogs.microsoft.com/visualstudio/?p=257637
