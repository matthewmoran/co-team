<!-- Raw research note: Agent Host Protocol, landscape and portability. Produced by a research agent on 2026-11-28 and saved unedited. Where it differs from the numbered documents in docs/, the numbered documents win. -->

Web access: available. All sources below were fetched on 2026-11-28.

# Bottom line
"Agent Host Protocol" is a real, published protocol. Microsoft owns it, it is MIT-licensed and versioned (spec 1.1.0 released 2026-11-12; 1.2.0 is in draft), and there are official client libraries in six languages. It is the multi-client session-sync layer that sits above agent harnesses (Copilot SDK, Claude Agent SDK, Codex app-server), not an API for a harness itself. VS Code has no stable extension API that exposes agent-host sessions. An extension can only reach them by acting as its own AHP client (or host) outside the extension API.

---

# Part A: Agent Host Protocol

## A.1 Primary sources (VERIFIED)
- **Spec site:** https://microsoft.github.io/agent-host-protocol/ (the root serves "Specification v1.1.0"; `/draft/` serves "1.2.0 (draft)").
- **Repo:** https://github.com/microsoft/agent-host-protocol
  - MIT, "Copyright © 2026 Microsoft". About 479 stars and 1,116 commits on main.
  - Contains `docs/`, `schema/` (JSON Schema 2020-12), `types/test-cases` (language-independent tests) and `clients/`.
- **Versioning spec:** https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/docs/specification/versioning.md
- **Implementations list:** https://microsoft.github.io/agent-host-protocol/guide/implementations.html
- **Samples:** https://github.com/microsoft/agent-host-protocol-samples (Rust `minimal-chat-host`, Rust `advanced-workspace-host`, web `ahp-chat`).
- **VS Code blog, 2026-08-26** (Lourens, Peet, Murtaugh): https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture
- **VS Code docs:** https://code.visualstudio.com/docs/agents/concepts/agent-host
- **GitHub engineering blog, 2026-11-17** (Peet and Lourens, bylined as "Principal Software Engineers at GitHub"): https://github.blog/engineering/engineering-principles/building-the-agent-host-protocol-for-sessions-that-continue-across-devices/
- **VS Code source, `src/vs/platform/agentHost/`:**
  - Folders: `browser`, `common`, `electron-browser`, `electron-main`, `node`, `test`.
  - Docs in that folder: `AGENTS.md`, `ARTIFACT_INTEGRATIONS_PROPOSAL.md`, `LOCAL_ENDPOINT.md`, `OTEL.md`, `PERFORMANCE.md`. There is no `protocol.md` at that root.
  - Wire types live in `common/state/protocol/`. They are generated, carry a "DO NOT EDIT" banner, come from the AHP repo via `scripts/sync-agent-host-protocol.ts`, and are pinned via `.ahp-version` to commit `1928cd4e` (source: `common/state/AGENTS.md`).
- **Release notes timeline:**
  - 1.129 (2026-07-15): first appearance.
  - 1.130 (07-22): "progressively rolling it out".
  - 1.143: the Copilot harness became the default for new sessions.
  - 1.146 (11-11): Local harness deprecated.
  - 1.148 (11-25): "We've released version 1.1.0 of the Agent Host Protocol."
  - URLs follow the pattern https://code.visualstudio.com/updates/v1_129 (and v1_130, v1_143, v1_146, v1_148).

## A.2 What it is (VERIFIED)

**Problem it solves.** Agent sessions used to die with the window or app that ran them, and each client (the Copilot app, mobile) needed its own one-off integration. AHP makes a session a shared resource:
- Several clients (editor window, Agents window, browser, Copilot app, phone) can attach to one session.
- Sessions survive disconnects, and concurrent edits are reconciled.

It deliberately stays out of agent behaviour. The doctrine page (https://microsoft.github.io/agent-host-protocol/guide/doctrine) says AHP is "not the place to implement an agent loop" and that it "should not enshrine a particular agent loop, harness, model provider, tool schema."

**Relationship to the Copilot SDK, Copilot CLI, Claude and Codex.**
- VS Code's Agent Host process runs harness adapters that implement `IAgent`:
  - `node/copilot/copilotAgent.ts` uses the Copilot SDK. The bundled version comes from `IProductService.copilotVersions.sdk`.
  - `node/claude/claudeAgent.ts` uses the Claude Agent SDK, per the blog.
  - `node/codex/codexAgent.ts` runs against the Codex app-server.
- The Copilot SDK 2.0 post (https://commandline.microsoft.com/microsoft-copilot-sdk-2-0-github/, 2026-11-17) says "VS Code's agent host works this way, built on the Copilot SDK." It calls AHP "a separate, open protocol."
- So the Copilot SDK is the harness/runtime API below the host, and AHP is the client-facing API above it.
- I found no documentation that the Copilot CLI speaks AHP. Its documented server protocol is ACP (`copilot --acp`).
- GitHub runs a second, independent host written in Rust for its cloud and self-hosted hosts.

**Transport.**
- JSON-RPC 2.0, transport-agnostic ("any reliable, ordered, bidirectional message stream").
- WebSocket is the documented transport and "is what the VS Code implementation uses", with one message per text frame.
- Inside VS Code, the workbench talks to the host over a local message port; remote connections use WebSocket.
- External local clients reach the host over WebSocket on a Unix domain socket or Windows named pipe (`LOCAL_ENDPOINT.md`).
- Relay transports named in `AGENTS.md`: "Web PubSub" and "Mission Control".

**State model.**
- **Channels** are addressed by URI.
  - Required: root `ahp-root://`, session `ahp-session:/<uuid>`, chat `ahp-chat:/<cid>`.
  - Optional: terminal, changeset (`<sessionUri>/changeset/<id>` in VS Code), MCP, telemetry `ahp-otlp:`, resource watch, annotations, canvas, `ahp-tcp:`, `ahp-search:`, `ahp-automations://`, `ahp-automation-run:/<id>`.
- **Subscribing.** `subscribe` returns a snapshot `{resource, state, fromSeq}`. Ordered `action` notifications carrying `serverSeq` follow.
- **Reducers.** Pure reducers (`rootReducer`, `sessionReducer`, `chatReducer`, `terminalReducer`) are shared by host and client.
- **Client-dispatched actions.**
  - Clients send `dispatchAction` notifications with `clientSeq` and apply them optimistically.
  - The host's echo carries `origin {clientId, clientSeq}`, or `rejectionReason` if it refused the action.
  - Examples: `chat/turnStarted` (its side effect starts the agent), `chat/turnCancelled`, `chat/toolCallConfirmed`, `session/titleChanged`, `session/isArchivedChanged`, `root/configChanged`, `terminal/input`.
- **Server-only actions:** `chat/delta`, `chat/responsePart`, `chat/turnComplete`, `chat/error`, `chat/toolCallStart`, `session/ready`, `root/agentsChanged`, `terminal/data`.
- **Commands:** `initialize`, `ping`, `reconnect`, `subscribe`, `createSession`, `disposeSession`, `listSessions`, `fetchTurns`, `completions`, `authenticate`, `createResourceWatch`, `resource*`.
- **Notifications:** `root/sessionAdded`, `root/sessionRemoved`, `root/sessionSummaryChanged`, `auth/required`.
- **Reconnect:** `reconnect {clientId, lastSeenServerSeq, subscriptions}` returns either `replay` or `snapshot`.
- **Extension points:** names prefixed `x-`, and `_meta`. VS Code adds its own `vscode/*` RPCs (for example `vscode/importSession`, `vscode/stopBackgroundWork`), each gated by a `_meta` capability flag.

**Auth.** There are two layers.
1. **Transport gate.** VS Code's local endpoint requires `?tkn=<connectionToken>` and answers HTTP 403 otherwise. `code agent host` listens on localhost by default and is "protected by a connection token".
2. **Per-connection `authenticate` command.**
   - Agents declare `AgentInfo.protectedResources` in the RFC 9728 shape.
   - The client sends `{channel:"ahp-root://", resource, token, expiresIn?, scopes?, target?, accountId?}`.
   - Errors: `AuthRequired` (-32007) and the `auth/required` notification (reason `required` or `expired`).
   - The spec's example is resource `https://api.github.com`, auth server `https://github.com/login/oauth`, resource name "GitHub Copilot".
   - In other words, the client hands the user's GitHub token to the host. The VS Code setting docs warn: "Connected hosts receive your GitHub credentials."

**Versioning.**
- SemVer. The client offers `InitializeParams.protocolVersions`, the host picks one and returns `InitializeResult.protocolVersion`, and a mismatch fails with `UnsupportedProtocolVersion` (-32005).
- Below 1.0, peers are compatible only within the same MINOR version.
- The spec and each client library release independently.
- Each channel has its own stability index:

| Stability level | Channels |
|---|---|
| 2 (Stable) | Root, Session, Chat, Terminal, Telemetry, Resource watch |
| 1.2 (Release candidate) | Changeset, MCP |
| 1.1 | Annotations |
| 1 (Experimental) | Canvas |
| 1.0 (Early development) | TCP, Search, Automation |

## A.3 Maturity and openness

**VERIFIED**
- **Release history** (TypeScript client changelog, https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/clients/typescript/CHANGELOG.md):
  - 0.2.0 (2026-05-28) was the first npm publish.
  - Most 0.x releases list removals or renames, for example 0.5.0 flattened `SessionState`.
  - 0.9.0 (2026-08-28), 1.0.0 (2026-10-02), 1.1.0 (2026-11-12).
  - So 1.0 is less than two months old.
- **Official client libraries:**

| Language | Package |
|---|---|
| Rust | `ahp`, `ahp-types`, `ahp-ws` |
| TypeScript | `@microsoft/agent-host-protocol` (`AhpClient` from `/client`, `WebSocketTransport` from `/ws`, plus a multi-host subpath) |
| Kotlin | `com.microsoft.agenthostprotocol:agent-host-protocol` (ships no transport) |
| Swift | `AgentHostProtocol`, `AgentHostProtocolClient` |
| Go | `github.com/microsoft/agent-host-protocol/clients/go` |
| .NET | `Microsoft.VisualStudioCode.AgentHostProtocol` (plus `.Abstractions`) 1.1.0, 2026-11-13, targets net8.0 and netstandard2.0, about 10K downloads (https://www.nuget.org/packages/Microsoft.VisualStudioCode.AgentHostProtocol) |

- **Third parties are explicitly invited.** The VS Code blog says "Because AHP is open, you can build clients that connect to an Agent Host" and that other applications can implement either side.
  - Listed third-party clients: AHPX, ahpc, WeChat AHP (a VS Code extension), ahpw.
  - Listed third-party hosts: pi-ahp, ahpd, hydra-ahp, AHP-ACP Gateway, AgentConnect.
- **Adopters:**
  - VS Code, as both client and reference host.
  - The GitHub Copilot app, as a client: "Experimental > Direct Connections", then "Environments > Add Agent Host Protocol Host" (GitHub blog).
  - GitHub's Rust cloud host.
  - github.com and GitHub Mobile, through "GitHub environments" (preview).
- **Visual Studio and JetBrains:** I found no statement that either will adopt AHP. JetBrains' public protocol work is ACP.
- **Is it on by default in stable?** In effect, yes.
  - 1.143: "The Copilot harness is now the default for new sessions… These sessions run through the Agent Host."
  - The Local harness (which runs in the extension host) is deprecated and will be removed in February 2027 (https://code.visualstudio.com/docs/agents/run/move-to-copilot).
- **Settings that control harness choice:**
  - `vscode.temporaryAllowLocalHarness` and `vscode.temporaryDefaultToLocalHarness` (enterprise; the latter is removed in February 2027).
  - Device policy `ChatEditorPreferCopilotHarness`.
- **Agent host settings** (from https://code.visualstudio.com/docs/agents/reference/ai-settings):

| Setting | Default | Label / note |
|---|---|---|
| `chat.agentHost.claudeAgent.enabled` | true | Experimental |
| `chat.agentHost.codexAgent.enabled` | false | Experimental |
| `chat.remoteAgentHostsEnabled` | true | Experimental |
| `chat.remoteAgentHostsAutoConnect` | true | Experimental |
| `chat.workspaceRemoteAgentHosts` | [] | Experimental; takes `address`, `name`, optional `connectionToken`; needs a trusted workspace |
| `chat.agentHost.remoteConnections` | "devTunnel" | Preview |
| `chat.agentHost.githubEnvironments.enabled` | true | Preview |
| `chat.agentHost.multipleChatProviders.enabled` | false | Experimental |
| `chat.agentHost.agentOrchestrationLimits` | "on" | Experimental; "per-session creation and messaging limits… recursive session creation depth" |
| `chat.agentHost.byokModels.enabled` | false | Experimental |

  - Claude and Codex are disabled when Copilot enterprise-managed settings apply, unless an admin allows them.
- **CLI entry points:** `code agent host` / `code-insiders agent host` (with `--tunnel`), `code agent endpoints` (lists the editor's host endpoints, per the GitHub blog), and `code --agents` (opens the Agents window).

**UNVERIFIED / CONFLICTS**
- **No long-term stability or deprecation-window commitment found.** The doctrine page says "Breaking changes may still be necessary while the protocol is under active development", while core channels are marked Stable.
- **`chat.agentHost.enabled`:** 1.129 said "To opt in, enable chat.agentHost.enabled." The key is absent from the current settings reference, so I can't confirm it still exists.
- **Default timing before 1.143 is unclear.** The 2026-08-26 blog says the Agent Host is enabled in Stable and Insiders, while 1.130 described a progressive rollout.
- **Stale snippets on the spec site:** the clients guide still shows Kotlin `0.2.0` and Swift `from: "0.1.0"`.
- **`common/state` conventions.** The file `common/state/AGENTS.md` refers to a `protocol.md` that I couldn't find at `agentHost/` or `agentHost/common/`.

## A.4 Can a third-party VS Code extension reach it?

**VERIFIED: there is no stable extension API for agent-host sessions.** The relevant proposed APIs in `src/vscode-dts/` are:
- **`vscode.proposed.remoteAgentHost.d.ts`:** `chat.registerRemoteAgentHost({name, address, connectionToken?}): Disposable`. It is the same as the user choosing "Add Remote Agent Host…", meaning VS Code connects to *your* AHP host. It gives the extension no access to sessions or messages.
- **`vscode.proposed.chatSessionsProvider.d.ts`:** `createChatSessionItemController` and `registerChatSessionContentProvider`. This is provider-side only (statuses `Failed`, `Completed`, `InProgress`, `NeedsInput`). An extension cannot list or observe sessions owned by other providers.
- **`vscode.proposed.agentSessionsWorkspace.d.ts`:** only `workspace.isAgentManaged`.
- **`vscode.proposed.remoteCodingAgents.d.ts`:** an empty placeholder.
- **Proposed APIs can't ship on the Marketplace.** They are "only available in Insiders distribution and should not be used in published extensions" (https://code.visualstudio.com/api/advanced-topics/using-proposed-api).
- **Requests for read access went nowhere.**
  - #327671 (read `ChatSessionStatus`) was closed "not planned" by a bot on 2026-09-27 for lack of upvotes.
  - #318855 (session observation API) is open with no maintainer reply.

**VERIFIED: three ways in that don't need an extension API.**
1. **Connect to VS Code's own local host.**
   - Discovery files live at `<userDataPath>/agent-host/local-endpoint/entries/<identity>.json`. Each holds `connectionToken`, `protocolVersion`, `pid`, `instanceId` and `endpoint` (either `socket.path` or `tcp` host and port).
   - Open a WebSocket to the published path with `?tkn=`. The directories are owner-only.
   - This is documented only in the repo design doc `src/vs/platform/agentHost/LOCAL_ENDPOINT.md`, with no stability statement.
   - A third-party extension already does this: `formulahendry/vscode-wechat-ahp`. It scans `%APPDATA%\Code` and the Insiders folder, doesn't search custom `--user-data-dir` locations, and works only in the local UI extension host (no Remote-SSH, WSL or web).
2. **Spawn `code agent host` ourselves and connect to it.**
3. **Run our own AHP host** (for example one wrapping the Copilot SDK) and have VS Code attach to it via `chat.workspaceRemoteAgentHosts` (experimental setting) or `registerRemoteAgentHost` (proposed API). VS Code then pushes the user's GitHub credentials to that host.

One constraint applies to all three: tools a client contributes are routed back to that client, and extension tools only work in editor windows where the extension is running.

**UNVERIFIED**
- Whether a second client on VS Code's local host can create Copilot sessions without its own `authenticate` call.
- Whether a token from `vscode.authentication.getSession('github', …)` is accepted for the `https://api.github.com` resource.
- The output format of `code agent endpoints`.

## A.5 How it compares with other layers (as far as it affects our choice)
- **ACP** (agentclientprotocol.com, originated by Zed):
  - Point-to-point, single client. The AHP guide says "AHP is a coordination layer. ACP is a communication layer. They compose naturally", and an AHP host can use ACP to talk to agents below it.
  - Copilot CLI: `copilot --acp` (stdio by default, `--port <n>` for TCP), "public preview and subject to change" (https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server).
  - VS Code has no native ACP. Issue #265496 is open and locked; the only substantive maintainer comment (2025-09) said it wasn't planned right away. Community bridges exist: `formulahendry/vscode-acp` and `formulahendry/ahp-acp-gateway`.
- **MCP** (latest spec revision 2026-07-28): connects agents to tools and context. AHP has an optional MCP channel, and its `authenticate` supports `target.kind: "mcpServer"`. MCP is how we would inject our knowledge base and tools into any harness, not how we would drive sessions.
- **A2A** (Linux Foundation; v1.0.0 on 2026-03-12): agent-to-agent calls over HTTP, JSON-RPC or gRPC between remote opaque agents. None of the coding harnesses here use it; not relevant for local Copilot control.
- **Microsoft Agent Framework** (1.0 GA 2026-04-02/03; .NET and Python): an in-process orchestration library with sequential, concurrent, handoff, group-chat and Magentic patterns. Since Build 2026 it supports "building agents on the GitHub Copilot SDK as a backend." It is a candidate engine for our own orchestration, not a channel into VS Code sessions, and it doesn't mention AHP.
- **Copilot SDK** (Microsoft Copilot SDK 2.0, 2026-11-17; GA since 2026-06-02):
  - The direct way to create and own sessions.
  - Packages: `@microsoft/copilot-sdk`, `microsoft-copilot-sdk`, `Microsoft.Copilot.SDK` 2.0.4, `github.com/microsoft/copilot-sdk/go/v2`, Rust `copilot-sdk`, `com.microsoft:copilot-sdk`.
  - Talks "protocol-4 JSON-RPC" to a runtime that runs in-process (native Rust) by default, or as a stdio/TCP child process, or via `copilot-runtime --server`.
  - Supports multiple durable sessions per runtime, and a Copilot CLI can attach to a running session.
  - Needs a Copilot subscription or BYOK.
- **Implication:** use the Copilot SDK for sessions we start and own. Use an AHP client to see and steer sessions users start in VS Code or the Copilot app. After February 2027, every Copilot session in VS Code runs through the Agent Host, so AHP becomes the only session-level window into them.

---

# Part B: Overlap and competitive landscape

## GitHub first-party (VERIFIED unless marked)
- **Connected cloud experience** (2026-10-28, GA on paid plans; https://github.blog/changelog/2026-10-28-work-from-anywhere-with-a-new-connected-copilot-cloud-experience/):
  - Start a task from github.com, Mobile, CLI, the Copilot app, VS Code, Slack or Teams and continue it on another surface.
  - Cloud sandboxes, billed from 2026-11-23.
  - Copilot CLI `--environment-host` registers your own machine as an environment; local devices can also be registered through "GitHub Mission Control".
- **Mission control, agents panel and repo Agents tab:** assign, steer and track tasks (changelog entries 2025-11-27 and 2026-01-26). Claude and Codex as assignable agents were in **public preview** as of 2026-02 (https://github.blog/changelog/2026-02-26-claude-and-codex-now-available-for-copilot-business-pro-users/). I found no GA notice.
- **Copilot cloud agent:** assign issues via the GraphQL `replaceActorsForAssignable` mutation or REST. The agent tasks API is **public preview** (https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api).
- **Org and enterprise custom agents:** stored in `/agents` of the org's `.github` or `.github-private` repo; enterprise source set with `PUT /enterprises/{enterprise}/copilot/custom-agents/source`. **Public preview.**
- **GitHub Copilot app** (desktop for macOS, Windows, Linux; "built on GitHub Copilot CLI"; https://docs.github.com/en/copilot/concepts/agents/github-copilot-app):
  - Parallel isolated sessions, each with its own worktree and branch; canvases; automations; Interactive, Plan and Autopilot modes.
  - **Projects** are in **public preview** (https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-projects):
    - "Give Copilot a goal, and it coordinates the work", across several repos or none.
    - A Library tab holds User and Agent artifacts.
    - The Overview tab groups work as **Needs input / Open / Working / Done**, with "Steer this session".
    - Recurring automations.
  - Status conflict: a 2026-06-17 changelog says the app is GA, while the docs page doesn't state a status.
- **Copilot CLI `/fleet`:** splits a plan into parallel subagents; `/tasks` lists them (https://docs.github.com/en/copilot/concepts/agents/copilot-cli/fleet).
- **Copilot Memory:** GA (2026-10-28). Repository memories plus personal preferences; no org-level memory scope documented. Copilot Dreaming is in **public preview** (https://github.blog/changelog/2026-10-28-github-intelligence-puts-your-code-context-and-history-to-work).
- **Copilot Spaces:** GA (changelog 2026-06-02). Org-owned spaces have admin/editor/viewer roles, there is a REST API, and Spaces replaced knowledge bases.

## VS Code first-party (VERIFIED)
- **Agents window** (https://code.visualstudio.com/docs/agents/run/agents-window):
  - Sessions across workspaces, in parallel and in a grid.
  - Harness picker (Copilot, Claude, Codex) and environment picker (This Computer, SSH, Dev Tunnels, Dev Containers).
  - New Worktree isolation, a Changes panel (Branch, Uncommitted, Session, Last Turn) with range feedback, Create PR.
  - Agent merge is experimental (`chat.agentMerge.enabled`).
  - Inbox is experimental (`sessions.list.inboxEnabled`). Cloud sessions are experimental; cloud automations are preview.
  - "Mark as Done", with `chat.agentSessions.autoMarkAsDoneMergedSessionsAfterDays` (Preview).
- **Subagents** (https://code.visualstudio.com/docs/agents/run/subagents):
  - The Copilot harness uses a native `task` tool; Claude and Codex use their own subagents.
  - Subagent chats are read-only.
- **Custom agents** are `.agent.md` files. "Custom-agent handoffs are supported only in the Local harness," which is deprecated, so handoffs lose support when Local is removed in February 2027.
- **External sessions** from Copilot CLI, the Copilot app, Claude Code and Codex can be discovered (`chat.agentSessions.showExternal`).

## Third-party tools

| Tool | What it does | How it drives the harness |
|---|---|---|
| Claude Code agent teams (https://code.claude.com/docs/en/agent-teams) | A lead plus teammates, shared task list (pending / in progress / completed, with dependencies), file-based mailboxes, `TaskCompleted` hooks. Experimental: `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`. "One team per session… can't share a team across sessions"; the team config is deleted when the session ends; reusable roles come from subagent definitions | Separate Claude Code processes, in-process or as tmux/iTerm2 panes |
| Conductor (https://www.conductor.build/docs) | macOS app running Claude Code, Codex, Cursor and OpenCode in parallel, each with its own workspace, branch, diff and PR; also has a cloud product | Not documented |
| Vibe Kanban (https://github.com/BloopAI/vibe-kanban) | Kanban board of tasks, worktree per task, includes GitHub Copilot. "Vibe Kanban is sunsetting" | Not documented on the repo page |
| Crystal, now Nimbalyst (https://nimbalyst.com/crystal) | Parallel sessions in worktrees, session kanban, team wiki. Crystal is frozen at v0.3.5 | "uses the same Claude Code CLI under the hood" |
| claude-squad (https://github.com/smtg-ai/claude-squad) | Terminal UI over parallel sessions in worktrees | tmux running any CLI via `-p` |
| GitHub Spec Kit (https://github.github.com/spec-kit/) | Spec-driven slash commands (`/speckit.*`), 30+ agents, 1.0.0 released 2026-08-21 | Prompt and command files only; no runtime control |
| BMAD Method v6 | Role personas (PM, Analyst, Architect, SM, Dev, QA…) | Generated prompt / chat-mode files |
| Copilot Orchestrator (VS Code Marketplace, JeromyStatia) | DAG plans, worktree per job, pre/post-checks, snapshot validation before merge | MCP stdio server plus Copilot CLI agents (a CLI subprocess is implied, not stated) |
| Agent Dashboard (AmiSchreiber, v1.24.3, 404 installs) | Monitors Copilot, Claude, Codex and Aider sessions | Reads session files, claims "AHP" for `~/.copilot/session-state`, Claude hooks/OTel, process scan |
| Copilot Multi-Agent (mvduijnhoven, v0.1.0) | Team defined in settings, delegation between agents | Chat Participant API plus `delegateWork` / `reportOut` tools |

## What looks covered and what looks unserved
**Already covered first-party** (some of it still in preview):
- A parallel-session dashboard with approvals and an inbox.
- Worktree isolation.
- Mixing Copilot, Claude and Codex.
- Breaking an objective into coordinated sessions (Copilot app Projects, `/fleet`, subagents).
- Reusable individual agent profiles, including at org and enterprise level.
- Recurring automations.
- Continuing a session across devices.
- Repo-scoped memory and org-shared Spaces.

**Not clearly served:**
- **Persistent, reusable *teams*** (named groups of profiles) that carry across projects. Claude teams live and die with one session, Copilot app Projects are per goal, and VS Code custom agents are individual profiles.
- **Organization-level knowledge with isolation between organizations, kept locally.** Copilot Memory is repo or personal; Spaces are GitHub-hosted per org.
- **Finding reusable knowledge and artifacts across projects.** This is only partial today: the Agents window spans workspaces and Projects can span repos.
- **Explicitly separate states for execution-complete, validated, accepted and integrated.** First-party states are coarse: Needs input / Open / Working / Done, and the session statuses InProgress / NeedsInput / Completed / Failed. The closest third-party example is Copilot Orchestrator's pre/post-checks and snapshot validation.

---

# Part C: Portability to Visual Studio and a standalone app

**VERIFIED**
- **Visual Studio 2026 already runs on the Copilot SDK.** From 18.12 (2026-11-10, https://devblogs.microsoft.com/visualstudio/?p=257637), Copilot Chat "runs on the Microsoft Copilot SDK". The toggle is "Use new Copilot chat experience". The post doesn't mention an agent host or AHP.
  - Earlier: Agent (Preview) (2026-07-28), a cloud agent powered by the Copilot coding agent (April), and `.agent.md` custom agents (March).
- **No Visual Studio extensibility API for driving Copilot agent sessions was found.**
- **Officially supported building blocks usable from a Visual Studio extension or a desktop app:**
  - `Microsoft.Copilot.SDK` 2.0.4 (targets net10.0 and netstandard2.0). `GitHub.Copilot.SDK` 1.0.34 is deprecated in its favour.
  - The AHP .NET client `Microsoft.VisualStudioCode.AgentHostProtocol` 1.1.0, which can talk to `code agent host`, VS Code's local host, or our own host.
  - The Copilot CLI ACP server (preview).
  - The cloud agent tasks API (preview).
- **Standalone desktop apps:** the Copilot SDK in any of its six languages is the supported route. GitHub's own standalone app is the Copilot app, built on Copilot CLI.

**UNVERIFIED**
- Whether the SDK's in-process native runtime works inside VSSDK (.NET Framework) or VisualStudio.Extensibility out-of-process hosts.
- Redistribution terms for the native runtime.
- Whether Visual Studio will ever host or consume AHP.
