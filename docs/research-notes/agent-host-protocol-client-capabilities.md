<!-- Raw research note: Agent Host Protocol: what a client can control (follow-up). Produced by a research agent on 2026-11-28 and saved unedited. Where it differs from the numbered documents in docs/, the numbered documents win. -->

Web access: available. Everything below was read on 2026-11-28 from `main` of microsoft/agent-host-protocol (types are on the 1.2.0 draft line) and microsoft/vscode. Both repos move fast, so treat field names as a snapshot.

Short URL forms used below:
- `AHP:` = `https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/`
- `VSC:` = `https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/`

The WebFetch tool would not copy source verbatim. Field and enum names below are exact; doc-comment text is paraphrased unless it is in quotation marks.

Coverage gaps:
- I only read the first 100K of the roughly 719K characters in `node/copilot/copilotAgent.ts`.
- `types/channels-changeset/actions.ts`, `docs/specification/subscriptions.md` and the samples repo were not re-read for this follow-up.

# Bottom line
- An AHP client can do almost everything on your list:
  - pick the harness and working directory, and request a worktree;
  - set the approval level and per-tool rules through session config;
  - contribute tools that run inside the client, plus plugins;
  - choose model and custom agent per message;
  - answer tool confirmations and questions;
  - queue, steer, cancel and resume turns;
  - watch a status bitset, token usage and changesets.
- **There is no `systemPrompt` or `instructions` field anywhere.** Role instructions have to come from a custom-agent file, selected per message with `Message.agent`.
- Who wins when two clients answer the same prompt is not in the spec.
- Session-to-session orchestration exists only as tools inside VS Code's own host, not as protocol features.

---

## 1. `createSession`

**VERIFIED** (`AHP:types/channels-session/commands.ts`, `docs/specification/session-channel.md`)

`CreateSessionParams` (extends `BaseParams`):

| Field | Type | Meaning |
|---|---|---|
| `channel` | `URI` | Session URI the client chooses, e.g. `ahp-session:/<uuid>`. If it already exists: `SessionAlreadyExists` (-32003). |
| `provider?` | `string` | Selects the harness, e.g. `'copilot'`. Valid ids come from `RootState.agents[].provider`. |
| `workingDirectories?` | `URI[]` | More than one entry only if the agent advertises `multipleWorkingDirectories`; otherwise the host uses only the first. |
| `config?` | `Record<string, unknown>` | Agent-specific values. |
| `activeClient?` | `SessionActiveClient` | Claims the active-client role (and registers tools) at creation. Its `clientId` must match the one sent in `initialize`. |
| `progressToken?` | `string` | For `progress` notifications during setup. |

What creation returns:
- The doc example's result is `null`; there is no result interface.
- The host creates the session with `lifecycle: 'creating'`, then dispatches `session/ready` or `session/creationFailed`, then broadcasts `root/sessionAdded`. You can batch `subscribe` with `createSession` to get the snapshot.

Model and custom agent are chosen per message, not per session:
- Fields: `Message.model?: ModelSelection {id, config?}` and `Message.agent?: AgentSelection {uri}`.
- They travel on `chat/turnStarted.message`, or on `createChat.initialMessage`.
- If absent, the host default model and the provider default agent apply.
- Session-level model and agent selection was removed in 0.5.0 (TypeScript client changelog).
- `AgentSelection.uri` must match an `AgentCustomization.uri`.

Discovering config:
- `resolveSessionConfig {provider?, workingDirectory?, config?}` (root channel) returns `{schema, values}`.
- `sessionConfigCompletions {property, query?, …}` fills properties marked `enumDynamic` (for example, branch lists).
- Schema flags: `sessionMutable`, `chatMutable`, `readOnly`.

Config keys VS Code's host defines (`VSC:common/sessionConfigKeys.ts`; Copilot mapping from `common/sessionConfigProperties.ts`):

| VS Code key | Meaning | Copilot's native key and values |
|---|---|---|
| `isolation` | `'folder'` or `'worktree'`, host-owned; default `folder` | `target`: `workspace` / `worktree` |
| `branch` | Base branch, host-owned | `baseBranch`; the key is presented as `newBranch` for Copilot hosts |
| `autoApprove` | `default` / `assisted` / `autoApprove` | `approvalMode`: `manual` / `assisted` / `allow-all`, default `manual`; read-only companions `availableApprovalModes` and `effectiveApprovalMode` |
| `permissions` | "Per-tool allow and deny lists" | not shown |
| `mode` | Must include `interactive` (plan and autopilot are mentioned in the doc comment) | not shown |

Other keys: `sandboxEnabled`, `worktreeBranchPrefix`, `worktreeIncludeFiles`, `worktreeSymlinkFolders`, `worktreeFolders` (worktrees are "created on first send"), `pullRequestUrl`, `agentMerge`, `shellInitScripts`, `sensitiveEditLocations`.

Where per-role instructions can come from (there is no instructions field):
- **A custom-agent file.**
  - `AgentCustomization` fields: `uri`, `name`, `description?`, `model?`, `tools?: string[]`, `disableModelInvocation?`, `disableUserInvocation?`.
  - The session-state doc says the agent file's markdown body is the system prompt.
  - Rules (`RuleCustomization`, including `.github/instructions/*.md`) also exist.
- **Three ways to get one into a session:**
  - (a) Files the host discovers in the working directory or worktree.
  - (b) Plugins the client publishes in `SessionActiveClient.customizations: ClientPluginCustomization[]`. They must be "container-shaped" Open Plugins format, and clients "MAY synthesize virtual plugins in memory" (draft reference `session.html`).
  - (c) `resourceWrite` into a `DirectoryCustomization` with `writable: true`.
- **Tool restrictions:** `AgentCustomization.tools` plus the `permissions` config.
- **MCP servers:** plugin children; "Bare MCP servers at the top level are server-originated."
- **Toggling:** `session/customizationToggled {id, enablement}` (client-dispatchable).

**UNVERIFIED**
- How client-published plugin content reaches the host. The spec is silent. Server-to-client `resourceRead`/`resourceRequest` exists and is the likely path.
- Whether `autoApprove`, `mode` and `permissions` are `sessionMutable` on the Copilot provider.
- The exact shape of the `permissions` value.
- The spec's session URI form is `ahp-session:/<uuid>`, while VS Code's link code treats backend URIs as `<provider>:/<rawSessionId>`. Use whatever the host gives you.

## 2. Client-contributed tools

**VERIFIED**
- **Registration.** Either `createSession.activeClient`, or dispatch `session/activeClientSet {activeClient}`.
  - `SessionActiveClient` = `{clientId, displayName?, tools: ToolDefinition[], customizations?}`, upserted by `clientId`.
  - `ToolDefinition` = `{name, title?, description?, inputSchema?, outputSchema?, annotations?, _meta?}`. `inputSchema`/`outputSchema` are `{type:'object', properties?, required?}`. `ToolAnnotations` = `{title?, readOnlyHint?, destructiveHint?, idempotentHint?, openWorldHint?}`.
- **Scope.** Per session: `SessionState.activeClients[]`, and "A session MAY have several active clients."
- **Routing.**
  - The call carries `contributor: {kind:'client', clientId}`. Ownership is stable once the call starts.
  - The host adds a `session/inputNeededSet` entry of kind `toolClientExecution` with `{turnId, clientId, toolCall: ToolCallRunningState}`. This kind does not raise the InputNeeded status.
  - The client runs the tool and answers with `chat/toolCallComplete {turnId, toolCallId, result: ToolCallResult, requiresResultConfirmation?}`. It can stream progress with `chat/toolCallContentChanged`.
  - `ToolCallResult` = `{success, pastTenseMessage, content?, structuredContent?, resultMetadata?, error?}`.
- **Disconnect.**
  - "The server SHOULD automatically dispatch that removal when an active client disconnects", or "does not reconnect within a host-defined grace period."
  - "The host SHOULD also cancel that client's in-flight tool calls" by sending `chat/toolCallComplete` with `result.success = false`.
  - VS Code docs: "These tools require that client to remain connected."
- **Works with the Copilot harness in VS Code's host** (`VSC:node/activeClientState.ts`):
  - `ActiveClientToolSet` is "Shared between the Copilot and Claude providers."
  - It exposes a merged tool view to the SDK and routes calls back to the owning client.
  - On a name clash, the preferred client wins, then first-inserted.
  - "a single long-lived instance per session URI survives SDK-session dispose / resume cycles"; reconnecting with an identical tool list does not restart the SDK.

**UNVERIFIED**
- The grace-period value (not found).
- Whether client tools go through the normal confirmation flow. `isWithheldClientTool` withholds `semantic_search` under managed permission rules, which suggests policy does apply.

## 3. Tool confirmation and permissions

**VERIFIED** (`AHP:types/channels-chat/state.ts`, `actions.ts`, `docs/specification/chat-channel.md`)

Tool-call lifecycle:
- Statuses (`ToolCallStatus`): `streaming` → `pending-confirmation` → `running` / `auth-required` → `pending-result-confirmation` → `completed` / `cancelled`.
- Server actions: `chat/toolCallStart` `{toolCallId, toolName, displayName, intention?, contributor?}`, then `chat/toolCallDelta`, then `chat/toolCallReady`.
- `chat/toolCallReady` carries `invocationMessage`, `toolInput?`, `confirmationTitle?`, `riskAssessment?`, `edits?: FileEditCollection`, `editable?`, `confirmed?`, `options?: ConfirmationOption[]`.

Information the client gets about a call:
- `toolName`, `displayName`, `intention`, `invocationMessage`.
- `toolInput` (`string | ContentRef`): the tool's raw input.
- `edits` (before/after file URIs plus `ContentRef`).
- `riskAssessment {kind:'judge', status, reason, safety 0..1}`.
- There is **no dedicated command-line or file-path field** on a pending call. `BackgroundShellWork.command` exists only for background shells.

Answering:
- Approve: `chat/toolCallConfirmed {turnId, toolCallId, approved:true, confirmed, editedToolInput?, selectedOptionId?}`.
- Deny: `{approved:false, reason:'denied'|'skipped', userSuggestion?: Message, reasonMessage?, selectedOptionId?}`. `userSuggestion`/`reasonMessage` is how you deny with a message.
- Result gate: `chat/toolCallResultConfirmed {approved}`.
- Rejected if the call is not in `pending-confirmation`.

Options and reasons:
- `ConfirmationOption {id, label, kind:'approve'|'deny', group?}`.
- `ToolCallConfirmationReason`: `not-needed`, `user-action`, `setting`. This tells you whether a call was auto-approved by a setting.
- VS Code encodes scoped grants as option ids (`VSC:common/permissionRules.ts`):
  - `allow-session-rules:<JSON rule array>` (allow for this session);
  - `allow-always-rules:<JSON rule array>` (host-wide, persisted);
  - rule syntax examples: `Shell(git *)`, `Mcp(server/tool)`, `WebFetch(pattern)`, `Read(...)`, `Edit(...)`.

Session-level view and auto-approve:
- `SessionState.inputNeeded` mirrors pending confirmations as `toolConfirmation` entries.
- A client may answer by dispatching to the chat channel without subscribing to that chat.
- Auto-approve the client can set: config `autoApprove` / `approvalMode`, plus `permissions`.
- What it can read: `effectiveApprovalMode`, `availableApprovalModes`, and `confirmed: 'setting'` on calls. Enterprise policy can remove `autoApprove` (`copilotApprovalPolicy.ts`).

**NOT IN SPEC / UNVERIFIED**
- **Multi-client arbitration is not specified.** Because the reducer rejects confirmations once a call leaves `pending-confirmation`, the first accepted answer effectively wins; that is an inference.
- The exact option ids and labels the Copilot harness offers (allow once, allow in session, etc.) were not found.

## 4. Questions to the user

**VERIFIED**
- **The request.** The server dispatches `chat/inputRequested {request: ChatInputRequest}`; it also appears as response part kind `inputRequest`.
  - `ChatInputRequest {id, message?, url?, questions?: ChatInputQuestion[], answers?}`.
  - Question kinds: `text`, `number`, `integer`, `boolean`, `single-select`, `multi-select`.
  - Options: `{id, label, description?, recommended?}`, plus `allowFreeformInput?`, `required?`, `defaultValue?`, `min`/`max`.
- **Answering.**
  - Sync drafts with `chat/inputAnswerChanged {requestId, questionId, answer?}`.
  - Finish with `chat/inputCompleted {requestId, response:'accept'|'decline'|'cancel', answers?}`. It is rejected if `accept` is missing required answers.
  - Answer states: `draft`, `submitted`, `skipped`.
  - These are mirrored into `inputNeeded` as `chatInput` entries.
- **VS Code reuses this mechanism** for its orchestration-limit prompt: question id `'orchestrationLimit'`, answers `'allowMore'`, `'allowUnlimited'`, `'deny'`.

## 5. Status model for a dashboard

**VERIFIED**
- **Session status** (`SessionStatus`, a bitset): `Idle=1`, `Error=2`, `InProgress=8`, `InputNeeded=24` (includes the InProgress bit), `IsRead=32`, `IsArchived=64`.
  - "`status & SessionStatus.InProgress` matches both ordinary in-progress turns and turns that are paused waiting for input."
  - Session status comes from the default chat, but `InputNeeded` and `Error` are promoted from any chat.
- **`SessionSummary`**: `resource`, `provider`, `title`, `status`, `activity?`, `origin?` (automation only), `project?`, `workingDirectories?`, `annotations?`, `createdAt`, `modifiedAt`, `changes? {additions, deletions, files}`, `chats?`, `defaultChat?`.
- **`SessionState`** adds: `lifecycle` (`creating`/`ready`/`failed`), `creationError?`, `activeClients`, `serverTools?`, `config?`, `customizations?`, `changesets?`, `inputNeeded?`.
- **`ChatState`**: `status`, `activity?`, `modifiedAt`, `turns`, `activeTurn? {id, startedAt, message, responseParts, usage}`, `queuedMessages?`, `backgroundWork?` (shell or subagent), `provider?`, `workingDirectories?`, `interactivity?`.
- **Turns**: `{id, startedAt?, duration?, message, usage, state: 'complete'|'cancelled'|'error'}`.
- **Usage**: `UsageInfo {inputTokens?, outputTokens?, model?, cacheReadTokens?, _meta?}`, delivered via `chat/usage`. There is **no premium-request or cost field**; `SessionModelInfo._meta.pricing` is only an example key.
- **Errors**: `ErrorInfo {errorType, errorCode?, message, stack?}`; `ErrorResponsePart.resumable`.
- **How to tell states apart:**

| What you see | Meaning |
|---|---|
| `status & 24 === 24` | Waiting for input |
| `InProgress` bit set without the 16 bit | Running |
| `Idle` with the last turn's `state` | Finished: `complete`, `cancelled` or `error` |
| `Error` bit, or `lifecycle: 'failed'` | Failed |

- The model in use is `message.model` or `usage.model`.

## 6. Steering

**VERIFIED** (all client-dispatchable)
- `chat/pendingMessageSet {kind:'steering'|'queued', id, message}`; steering is injected mid-turn, queued starts the next turn.
- `chat/pendingMessageRemoved {kind, id}` and `chat/queuedMessagesReordered {order}`.
- `chat/turnCancelled {turnId, duration}` (rejected if there is no active turn).
- `chat/turnResume {turnId}` (only for the latest errored turn whose error is resumable).
- `chat/truncated` and `chat/turnStarted {turnId, startedAt, message, queuedMessageId?}`.
- `steeringMessage` is deprecated.

## 7. Agent-to-agent features inside VS Code's host

**VERIFIED** (VS Code-specific server tools, not part of AHP)
- **Tool names** (`VSC:common/serverToolNames.ts`): `list_sessions`, `get_current_session`, `set_workspace`, `isolate_session`, `create_session`, `list_models`, `create_chat`, `rename_chat`, `archive_chat`, `send_message`, `get_session_context`, `delete_session`, `move_session`.
- **Details** (`VSC:node/shared/sessionServerTools.ts`):
  - `create_session {relationship:'currentSession'|'independent', prompt, title, workspace?, worktree?, model?, reasoningEffort?, contextTier?, harness?}`.
  - `send_message {operation:'send'|'replace'|'cancel', session, message, delivery:'queue'|'steer', messageId?, expectedRevision?}`. It refuses "to send a message to the current chat."
  - `get_session_context {session, detail:'summary'|'digest'|'full', transcriptLimit (max 50)}`.
  - Tools needing user confirmation: `set_workspace`, `create_session`, `create_chat`, `send_message`, `delete_session`, `move_session`.
- **Limits:**
  - `maxSessionSpawnDepth = 3` (applies to independent sessions).
  - `maxCreatedSessions = 50` and `maxCreatedChats = 50` per session.
  - `maxSentMessages = 100` and `orchestrationLimitWindowMs = 3,600,000` (one hour) in `common/sessionActionLimiter.ts`.
  - Setting `chat.agentHost.agentOrchestrationLimits` (default `"on"`; `off` removes the limits).
- **Relationships in the protocol:**
  - `ChatOrigin` kinds: `user`, `fork {chat, turnId}`, `sideChat`, `tool {chat, toolCallId}` (a subagent's chat).
  - `BackgroundSubagentWork {chat}`.
  - `SessionOrigin` only has kind `automation`. **The spec has no parent/child session field.**
  - Tool-sent messages carry `sourceSession`, `sourceChat` and `sourceTurnId` metadata.
- **Implication:** our message-a-teammate tool can be a client tool on our side; we don't need the host's tools.

**UNVERIFIED**
- Which harnesses receive these tools, and the setting that enables them. The source only shows `isEnabled` gates, for example `chatMoves.enabled` for `move_session`.

## 8. Lifetime and persistence of VS Code's local host

**VERIFIED**
- VS Code docs (https://code.visualstudio.com/docs/agents/concepts/agent-host): "An active turn can continue after its project window closes while the Agent Host remains running"; "keep the application running"; "Closing a project folder is different from quitting the application."
- One session can be shown in several windows at once.
- Endpoint entries are "one per running agent host process" with `type: 'editor'|'standalone'`.
- Graceful shutdown: `DEFAULT_SHUTDOWN_TIMEOUT_MS = 4500`.
- **Storage locations:**
  - `{userDataPath}/agentSessionData/<key>/` holds a per-session database (`node/sessionDataService.ts`); `cleanupOrphanedData` removes unknown sessions.
  - `agent-host.db` holds the session registry and catalogs (`AGENTS.md`).
  - Copilot SDK state lives in `COPILOT_HOME/session-state/<sdk-session-id>`.
  - Restore retries up to `MAX_SESSION_RESTORE_ATTEMPTS = 5`, then falls back to read-only history.

**UNVERIFIED**
- That there is exactly one host per application instance (strongly implied by the docs and the registry).
- What happens when the last window closes (on Windows that normally quits the app).
- **`listSessions`:** the spec is silent on history. It is paginated and most-recent-first, and the `IsArchived` bit plus the `list_sessions` tool's `includeArchived` suggest persisted and archived sessions are returned.

## 9. Local endpoint (`VSC:LOCAL_ENDPOINT.md`, `node/localAgentHostMetadata.ts`)

**VERIFIED**
- **What it is:** a WebSocket server on a Unix domain socket or Windows named pipe, for "other processes running as the same user."
- **Enabled by default:**
  - No setting gates it. Publishing runs unconditionally in the code.
  - "Entries are optional": if publishing fails, the host keeps running on its MessagePort.
  - The only related key is `chat.agentHost.ahpJsonlLoggingEnabled`, which is for logging.
- **Stability:** no third-party or stability statement. Readers must ignore unsupported `schemaVersion` values; version 1 entries are already ignored.
- **Entry fields** (schema version 2): `schemaVersion: 2`, `type`, `pid`, `instanceId`, `protocolVersion`, `connectionToken`, `endpoint` (`{type:'socket', path}` or `{type:'tcp', host, port}`), optional `quality` and `tunnelName`.
- **Connecting:** open the WebSocket with `?tkn=`, then send `initialize`. A missing or wrong token gets HTTP 403. Never reconstruct `endpoint.path`.
- **Stale entries:** readers drop entries whose PID is confirmed dead.
- **Windows paths:**
  - Discovery: `<userDataPath>\agent-host\local-endpoint\entries\<sha256-hex("${type}\0${pid}\0${instanceId}")>.json`. Resolve `userDataPath` (the default is `%APPDATA%\Code`) rather than assuming it.
  - Pipe: `\\.\pipe\vscode-agent-host-<sha256-hex(userDataPath)>-<instanceId>`, where `instanceId` is 16 random bytes in base64url.
  - Legacy read-only `metadata.json` also exists.
- **Permissions:** owner-only ACLs, with SYSTEM and Administrators also granted access.

**NOT FOUND**
- What `code agent endpoints` prints. It is only mentioned in the GitHub blog.

## 10. Authentication for a second client

**VERIFIED**
- `docs/specification/authentication.md`: "Authentication status is per-connection (each client authenticates independently)." It also contains a conflicting design note: "Authentication is per-resource, not per-connection." Using an agent unauthenticated returns `AuthRequired` (-32007).
- VS Code implementation:
  - `node/agentHostAuthenticationScope.ts` is per connection and is cleared on dispose ("Authentication connection has ended").
  - `node/agentHostAuthenticationService.ts` keeps a host-wide `_tokens` map keyed by resource, scopes and target, records the accepting `clientId`, and falls back to an "ambient" token. Per-session sponsor bindings require "a validated GitHub owner."

**UNVERIFIED**
- Whether a second client that never authenticates can create Copilot sessions using the workbench's ambient token. Plan to always call `authenticate` with your own token for the resource in `AgentInfo.protectedResources`.

## 11. Changes and worktrees

**VERIFIED**
- **Changeset catalogue entry:** `Changeset {label, uriTemplate (RFC 6570), changeKind, description?, capabilities?.review}`.
  - Template variables: none, `{turnId}`, or `{originalTurnId}`+`{modifiedTurnId}`.
  - Kinds: `session`, `branch`, `uncommitted`, `turn`, `compare-turns`.
- **Subscribed state:** `ChangesetState {status:'computing'|'recomputing'|'ready'|'error', files: ChangesetFile[], operations?}`.
  - Each file is `{id, edit: FileEdit (before/after uri + ContentRef, diff {added, removed}), reviewed?, nonce?, status?}`.
- **Operations:** `invokeChangesetOperation {channel, operationId, target? {kind:'resource'|'range', resource, range?, side?, nonce?}}` returns `{message?, followUp?}`.
- **Worktrees can be driven by a client:**
  - Creation: `createSession.config` with `isolation:'worktree'` (Copilot's `target`).
  - Merge: VS Code's "Merge Changes" operation on the `branch` changeset of worktree sessions, with the confirmation "Merge the worktree changes into the parent repository?…".
  - Archiving commits the worktree and removes it.
  - Agents can also call `isolate_session` themselves.
- VS Code also ships accept, discard, commit, pull-request, checkout and sync operation providers (`VSC:node/`).

**UNVERIFIED**
- Those other providers' operation id strings.

## 12. Opening a specific session in VS Code

**VERIFIED (source only, not documented)** — `VSC:common/openSessionLink.ts`
- Internal link: `agent-host-session://<provider>/<rawSessionId>`, with query params `connectionAuthority`, `session`, `chat` and `turn`.
- External link: `<productUrlProtocol>://agents/agent-host-session/<provider>/<rawSessionId>[/chat/<chatId>][?…]`. `AGENTS_AUTHORITY = 'agents'` comes from `src/vs/base/common/network.ts`.
- Session tools return an `openLink` built this way.

**UNVERIFIED / NOT FOUND**
- That `vscode://agents/…` is registered as an OS URL handler in Stable.
- Any documented command that takes a session URI. Documented entry points are only "Open in Agents" and `code --agents`.
