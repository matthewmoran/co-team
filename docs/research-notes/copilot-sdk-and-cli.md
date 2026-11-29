<!-- Raw research note: Microsoft Copilot SDK and Copilot CLI. Produced by a research agent on 2026-11-28 and saved unedited. Where it differs from the numbered documents in docs/, the numbered documents win. -->

I had web access. The checks ran from 2026-11-27 to 2026-11-28. **The main correction: the product changed name and shape this month.** It is now the **Microsoft Copilot SDK v2**, released 2026-11-17. The `@github/copilot-sdk` npm package is deprecated in favour of `@microsoft/copilot-sdk`. v2 loads a native Rust runtime into your own process by default. The SDK pages on docs.github.com still describe v1, so they contradict the repo docs. The v1 names include `@github/copilot-sdk`, `RuntimeConnection.forUri`, `copilot --headless` and a 30-minute idle cleanup. Wherever they conflict, I treated the repo docs at github.com/microsoft/copilot-sdk as authoritative.

---

## 1. Identity and status

**Verified**
- **Name and rename.** The rename was announced 2026-10-28 ([changelog](https://github.blog/changelog/2026-10-28-github-copilot-sdk-is-becoming-microsoft-copilot-sdk/)), and v2.0.0 shipped 2026-11-17 ([release](https://github.com/microsoft/copilot-sdk/releases/tag/v2.0.0)). `github.com/github/copilot-sdk` now resolves to `microsoft/copilot-sdk` (about 10.7k stars, 181 open issues). The repo says the move is phased, and its FAQ still sends bug reports to `github/copilot-sdk` issues.
- **Status.**
  - It went GA on 2026-06-02 ([changelog](https://github.blog/changelog/2026-06-02-copilot-sdk-is-now-generally-available/)), which promises a stable API and production-ready support.
  - The [README](https://github.com/microsoft/copilot-sdk) FAQ says it is GA and follows semver.
  - Secondary sources say it started as a technical preview in January 2026, then went to public preview.
- **Languages:**

  | Language | Package |
  |---|---|
  | Node/TS | `@microsoft/copilot-sdk` |
  | Python | `microsoft-copilot-sdk` |
  | Go | `github.com/microsoft/copilot-sdk/go/v2` |
  | .NET | `Microsoft.Copilot.SDK` |
  | Rust | `copilot-sdk` per the README; the GA post says `github-copilot-sdk` (conflict) |
  | Java | `com.microsoft:copilot-sdk` |

- **npm versions** ([registry](https://registry.npmjs.org/@microsoft/copilot-sdk)):
  - `latest` is 2.0.4 (2026-11-27T13:21Z) and `prerelease` is 2.0.5-preview.2 (2026-11-28T01:09Z). There is also an `unstable` tag.
  - Stable releases so far: 2.0.0 (11-17), 2.0.1 (11-18), 2.0.2 (11-24), 2.0.3 (11-25), 2.0.4 (11-27).
  - Between stable releases there are 2–7 `-preview.N` builds each, often several per day.
  - The npm `repository` field points to `github.com/github/copilot-agent-runtime` (`src/sdk/nodejs`). I could not check whether that repo is public.
  - Maintainers are Microsoft service accounts.
  - The old `@github/copilot-sdk` sits at `latest` 1.0.34 and is marked deprecated.
- **License.** The SDK is MIT, copyright GitHub, Inc. The npm metadata also says MIT for the platform packages (for example `@microsoft/copilot-sdk-win32-x64`). The Copilot CLI itself is under the proprietary [GitHub Copilot CLI License](https://raw.githubusercontent.com/github/copilot-cli/main/LICENSE.md): unmodified redistribution only, and only inside an app that does more than the CLI.
- **Version coupling.**
  - `nodejs/src/sdkProtocolVersion.ts` sets `SDK_PROTOCOL_VERSION = 4`, with a comment that it must match the runtime server.
  - [v2-breaking-changes.md](https://github.com/microsoft/copilot-sdk/blob/main/docs/v2-breaking-changes.md) says to upgrade SDK and runtime together, because mismatched pairs fail connection negotiation.
  - `nodejs/src/cliVersion.ts` sets `COPILOT_CLI_VERSION = "1.0.118-2"`, and the npm metadata carries `copilotRuntime`/`copilotCliVersion` 1.0.118-2.
  - The public CLI is at `latest` 1.0.117 (2026-11-27), with `prerelease` 1.0.118-2.
- **Is the CLI bundled?**
  - No separate CLI install is needed (README FAQ).
  - Node v2 has 8 `optionalDependencies`, `@microsoft/copilot-sdk-{linux-x64,win32-x64,darwin-x64,linux-arm64,win32-arm64,darwin-arm64,linuxmusl-x64,linuxmusl-arm64}`, all pinned to the SDK version.
  - Other dependencies: `koffi` (FFI), `vscode-jsonrpc` 10.0.0, `zod`, `lossless-json`. Engines: node `^20.19.0 || >=22.12.0`.
- **How the binary is found** ([in-process-runtime.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/in-process-runtime.md)):
  - Lookup order: a bundled or cached library, then `COPILOT_CLI_PATH`, then a download where the language supports it.
  - Only one native library path and version can load per process.
  - To use your own binary, extract `github-copilot-<version>-<platform>.tgz` and point `RuntimeConnection.forSpawnedStdio({ path })` at `package/prebuilds/<platform>/copilot-runtime`, keeping the package layout intact ([local-cli.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/local-cli.md)).
  - v1 depended on the CLI npm package; for example 0.1.24-preview.0 needed `@github/copilot` ^0.0.405.
- **Breaking changes.**
  - v2 restructured everything (see item 3).
  - Patch-level previews still rename things. For example, 2.0.4-preview.0 replaced `extension-permission-access` with `extension-launch`, and 2.0.4-preview.2 broke exhaustive Rust struct literals.
  - Copilot CLI 1.0.113 renamed the extension SDK import with no alias ([copilot-cli#5492](https://github.com/github/copilot-cli/issues/5492), still open).

**Preview / experimental:** `session.rpc.fleet.*`, `setTools`, `session.rpc.remote.*`, `network.resolveProxy`, `startAhpHost`, `skills.provider` and folder-trust `addTrusted`.

**Not verified**
- No v2 entries in `CHANGELOG.md`: it stops at v1.0.14 (2026-09-16), and v2 notes exist only in GitHub Releases.
- No formal deprecation policy or support SLA.
- Whether the platform-package binaries are really MIT or fall under the CLI License.

## 2. Architecture and transport

**Verified**
- **Protocol.** Every transport carries JSON-RPC with `Content-Length` framing, protocol 4.
- **Hosting modes (TS):**
  - Default (v2): in-process. Equivalent factories are `RuntimeConnection.forDefault({ baseDirectory })` and `forInProcess`.
  - `forSpawnedStdio({ path, args, env, workingDirectory, baseDirectory, sessionIdleTimeoutSeconds })`. A supplied `env` replaces the parent's entirely.
  - `forSpawnedTcp`.
  - `forTcp(host, port, { connectionToken })` to attach to a running server.
  - `COPILOT_SDK_DEFAULT_CONNECTION=stdio|inprocess` overrides the default.
  - v1 → v2 renames: `forStdio`→`forSpawnedStdio`, `forUri(url)`→`forTcp(host,port)`, client option `connection`→`runtime`. The pre-v1 `cliUrl`/`cliPath`/`useStdio` keys are not in v2's TS docs.
- **In-process means no crash isolation.** A Rust panic in the runtime terminates the host app. All clients share the process env, cwd and worker pool. The C ABI has 19 exported functions ([GitHub blog, Rust migration](https://github.blog/ai-and-ml/generative-ai/migrating-the-github-copilot-runtime-to-rust-using-copilot/)).
- **Standalone server** ([backend-services.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/backend-services.md)):
  - Command: `copilot-runtime --server [--port] [--host] [--config-dir] [--session-idle-timeout] [--log-dir] [--log-level]`.
  - Loopback needs no auth. A non-loopback bind requires `COPILOT_CONNECTION_TOKEN`.
  - Traffic is plaintext TCP with no TLS.
  - Attached clients may not set `github.token`, `github.useLoggedInUser`, telemetry, log level or home dir. Per-session tokens are allowed.
- **Sessions per process.** The runtime is multi-tenant: many clients and sessions can share one process or server. Shared servers must use `mode: "empty"` ([multi-tenancy.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/multi-tenancy.md)).
- **Resource cost** (Microsoft's own numbers, [Command Line blog](https://commandline.microsoft.com/microsoft-copilot-sdk-2-0-github/), 2026-11-17):
  - 10 clients use 126 MB in-process, versus 1,383 MB with the old TypeScript CLI processes.
  - Client, session and one turn take 55.3 ms, versus 5.25 s.
  - The scaling doc's `maxConcurrent = 50` is only an example value.
- **Reference design.** VS Code's Agent Host moved to `@microsoft/copilot-sdk` 2.0.0-preview.2 (runtime 1.0.113-1) but deliberately keeps the runtime out-of-process with `forSpawnedStdio`, and excludes koffi from packaging ([vscode PR #348894](https://github.com/microsoft/vscode/pull/348894), merged 2026-11-18).

**Conflict:** docs.github.com [backend-services](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/backend-services) says to start the server with `copilot --headless --port 4321`. The CLI [command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) lists neither `--headless` nor `--server`. The CLI changelog mentions `--ui-server` (1.0.115) and `--host-allow-session-creation` (1.0.111).

**Not verified**
- Memory or CPU per session.
- Whether in-process hosting is safe inside the VS Code extension host (Electron's Node). Nothing documents it.

## 3. Session API (Node v2, exact names)

**Verified** (sources: [nodejs/README](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/nodejs/README.md), [v2-breaking-changes](https://github.com/microsoft/copilot-sdk/blob/main/docs/v2-breaking-changes.md), generated `nodejs/src/generated/session-events.ts`)

- **Client.**
  - Constructor: `new CopilotClient({ mode: "coding-agent"|"empty" /*required*/, runtime, github:{token,useLoggedInUser,clientId,clientSecret}, models:{onListModels,requestHandler}, observability:{logLevel,telemetry,onGetTraceContext}, sessionFs, network, entra, clientInfo, extensions, installations })`.
  - Methods: `start()`, `stop()`, `forceStop()`, `createSession(CreateSessionOptions)`, `resumeSession(id, ResumeSessionOptions)`, `listSessions(filter?)`, `deleteSession(id)`, `ping()`, `listModels()`, `getForegroundSessionId()`/`setForegroundSessionId()`, `onLifecycle()`, `rpc.*`.
  - `SessionMetadata` fields: `sessionId, startTime, modifiedTime, summary?, isRemote, context?, clientName?, lastClientName?`.
  - Added in 2.0.4 (exact TS method names not confirmed): `sessions.findByName` and `sessions.import` (imports version-1 conversation history).
- **`CreateSessionOptions` root keys:** `model`, `workingDirectory`, `systemMessage`, `clientName`, `configDirectory`, `enableConfigDiscovery` (default `false`). Create-only: `sessionId`, `name`, `cloud`.
- **`CreateSessionOptions` groups:**
  - `inference.{reasoningEffort,reasoningSummary,contextTier,allowMultipleToolCalls,capabilities,enableCitations,providers,models,defaultProvider}`
  - `tools.{definitions,availableTools,excludedTools,search,largeOutput}`
  - `permissions.{onRequest,sandbox,mode}`
  - `interaction.{onUserInputRequest,onElicitationRequest,onShellAuthenticationRequest,onExitPlanModeRequest,onAutoModeSwitchRequest,commands,askUserVariant,autoModeRecovery}`
  - `events.{streaming,includeSubAgentStreamingEvents,onEvent}`
  - `agents.{definitions,default,selected,includedBuiltinAgents,excludedBuiltinAgents,localDiscoveryOnly,directories}`
  - `skills.{directories,provider,enabled,includedBuiltinSkills,disabledSkills}`
  - `mcp.{servers,disabledServers,onAuthRequest,enableApps}`
  - `github.{token,tokenProvider,capi,mcp,telemetryEnabled,fetchManagedSettings,interactiveUser}`
  - `filesystem.{additionalDirectories,trackFileChanges,trustWorkingDirectory}`
  - `execution.{limits,autopilot}`
  - `instructions.{directories,organizationText,onDemandDiscovery}`
  - `hooks.{handlers,directories,enableRepositoryHooks}`
  - `git.{coauthorEnabled,enableHostGitOperations}`
  - `state.{infiniteSessions,memory,enableCrossSessionStore}`
  - `policy.{allowedModels,managedSettings,excludedManagedSettings,enforceManagedModelDefaults}`
  - `plugins.directories`, `extensions.*`, `experiments.*`
  - Do not spread-merge option objects: supplying a group replaces the whole group.
- **System message.**
  - No `mode`: your content is appended after the SDK-managed sections.
  - `mode:"replace"` replaces it.
  - `mode:"customize"` takes `sections` keyed by `preamble, identity, tone, tool_efficiency, environment_context, code_change_rules, guidelines, safety, tool_instructions, custom_instructions, runtime_instructions, last_instructions`. Each section takes `replace|remove|append|prepend|preserve` or a callback.
- **Infinite sessions.** `state.infiniteSessions{enabled,backgroundCompactionThreshold,bufferExhaustionThreshold}` is enabled by default and disabled with `{enabled:false}`.
- **Session object.**
  - Methods: `send(MessageOptions)` returns the message id. `sendAndWait(opts, timeout?)` has a Zod-schema overload. Also `on(type,h)`/`on(h)`, `abort()`, `getEvents()`, `disconnect()`, `setModel()`, `setAutoTier()`, `setFusionTier()`, and `setTools()` (experimental).
  - Properties: `sessionId`, `workspacePath`, `capabilities`, `ui`.
  - Raw RPC examples: `session.rpc.mode.set`, `session.rpc.permissions.setMode`, `session.rpc.fleet.start`, `session.rpc.remote.enable`, `session.rpc.options.update`.
- **`MessageOptions`:** `prompt`, `attachments` (`{type:"file",path,displayName?}` or `{type:"blob",data,mimeType}`), `mode:"enqueue"` (default) or `"immediate"`, `source`, `clientTurnId`, `responseSchema`.
- **Steering and queueing.**
  - `mode:"immediate"` injects the message before the next LLM call. It is best-effort: a tool call already committed finishes first.
  - `enqueue` processes messages FIFO after each turn.
  - Queue changes emit `pending_messages.modified` ([steering-and-queueing.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/steering-and-queueing.md)).
- **Abort.** `session.abort()` emits `abort` plus a cancellation `session.info`. In v2, failures raise JSON-RPC errors.
- **Events.**
  - Envelope: `{id,timestamp,parentId,agentId?,occurredAt?,ephemeral?,type,data}`.
  - The docs list 51 types; the generated union has about 150. Main ones:
    - Assistant: `assistant.turn_start|intent|reasoning|reasoning_delta|streaming_delta|message|message_start|message_delta|tool_call_delta|turn_end|idle|usage`.
    - Tool: `tool.user_requested|execution_start|shell_output|execution_progress|execution_complete`.
    - Session: `session.start|resume|idle|error|warning|info|title_changed|context_changed|usage_info|usage_checkpoint|compaction_start|compaction_complete|task_complete|shutdown|mode_changed|plan_changed|todos_changed|background_tasks_changed|managed_settings_resolved|managed_settings_enforced|mcp_servers_loaded|skills_loaded|custom_agents_updated`.
    - Permission: `permission.requested|completed`.
    - Interaction: `user_input.requested|completed`, `elicitation.requested|completed`, `exit_plan_mode.requested|completed`, `session_limits_exhausted.requested|completed`.
    - Subagent: `subagent.started|configured|completed|failed|selected|deselected`.
    - Other: `hook.start|end|progress`, `skill.invoked`, `external_tool.requested|completed`, `command.queued|execute|completed`, `user.message`, `system.message`, `abort`, `model.call_failure|call_finished`, `capabilities.changed`.
  - v2 removed `data.parentToolCallId`; use the envelope's `agentId` instead. `tool.execution_partial_result` became `tool.shell_output`, which is not replayed on resume.
  - Ephemeral events (deltas, `session.idle`, `assistant.usage`) are not persisted ([streaming-events.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/streaming-events.md)).
- **Persistence** ([session-persistence.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/session-persistence.md)):
  - On disk: `~/.copilot/session-state/{sessionId}/` holds `events.jsonl`, `workspace.yaml`, `checkpoints/`, `plan.md` and `files/`.
  - Overrides: `COPILOT_HOME`/`configDirectory`, or route storage through `sessionFs`.
  - Delete: `deleteSession` is permanent. `disconnect()` keeps data on disk.
  - Not persisted: API keys and bearer callbacks, handlers, and approve-once grants.
  - Session-wide grants are restored only if labelled `source:"human_response"`.
  - The CLI also keeps `~/.copilot/session-store.db` ([chronicle doc](https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/chronicle)).

**Preview / experimental:** forking. The 2.0.4 notes mention forking provider-backed sessions in Rust and TypeScript. The CLI has `/fork` and `/branch`.

**Not verified**
- The exact TS fork method name; the persistence doc lists no fork API.
- `getLastSessionId` in v2.
- Any SDK API for git worktrees (none found). You would create worktrees yourself and point `workingDirectory` at them.

## 4. Human-in-the-loop

**Verified**
- **Permission handler.** `permissions.onRequest(request, invocation)` returns a `PermissionRequestResult`.
  - Result kinds: `approve-once`, `approve-for-session`, `approve-for-location`, `approve-permanently`, `reject` (with `feedback`), `user-not-available`, `no-result`. Extra fields: `approval`, `domain`, `locationKey`.
  - Request kinds and fields (from the generated types):

    | Kind | Fields |
    |---|---|
    | `shell` | `fullCommandText, intention, commands, possiblePaths, possibleUrls, hasWriteFileRedirection, canOfferSessionApproval` |
    | `write` | `fileName, diff, newFileContents, fileEdits` |
    | `read` | `path` |
    | `mcp` | `serverName, toolName, toolTitle, readOnly, args` |
    | `url` | `url, redirectedFrom` |
    | `memory` | (fields not listed here) |
    | `custom-tool` | `toolName, args, skipPermission` |
    | `hook` | (fields not listed here) |
    | `extension-management` | (fields not listed here) |
    | `workflow` | (fields not listed here) |
    | `extension-launch` | (fields not listed here) |
    | `extension-env-access` | (fields not listed here) |

  - Requests also carry `toolCallId` and `managedApprovalRequired`.
  - The `approveAll` helper throws when `github.fetchManagedSettings` is true.
- **User input.** `interaction.onUserInputRequest` receives `{question, choices, allowFreeform, requestId}` and returns `{answer, wasFreeform}`.
- **Elicitation.** `interaction.onElicitationRequest(ctx)` receives `{message, requestedSchema, mode:"form"|"url", elicitationSource}` and returns `{action:"accept"|"decline"|"cancel", content}`. Related: `askUserVariant:"elicitation"`, `session.ui.confirm|select|input|elicitation`, and `onExitPlanModeRequest` (returns `{approved, selectedAction}`).
- **Hooks (`hooks.handlers`):**
  - `onPreToolUse`: returns `permissionDecision:"allow"|"deny"|"ask"`, `permissionDecisionReason`, `modifiedArgs`, `additionalContext`, `suppressOutput`.
  - `onPreMcpToolCall`.
  - `onPostToolUse`: returns `modifiedResult`.
  - `onPostToolUseFailure`.
  - `onUserPromptSubmitted`: returns `modifiedPrompt` or `decision:"block"`.
  - `onUserPromptTransformed`.
  - `onSessionStart`: `source` is `startup|resume|new`.
  - `onSessionEnd`.
  - `onErrorOccurred`: returns `errorHandling:"retry"|"skip"|"abort"`.
  - `onAgentStop`: can request another turn.
  - `onSubagentStart`.
  - `onSubagentStop`: can return `modifiedResponse` ([pre-tool-use.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/hooks/pre-tool-use.md)).
- **Enforceable on the host side:**
  - Handler decisions (the request stays pending until you answer).
  - `onPreToolUse` deny or `modifiedArgs`.
  - `tools.availableTools`/`excludedTools`. They hide tools, but the docs say tool filters are not permission grants.
  - `onlyOverridesBuiltInTool` replacements.
  - `execution.limits` (AI-credit budget) and `maxToolTurns`.
  - `policy.allowedModels`.
  - The sandbox.
- **Advisory only:** system message, agent prompts, instructions files.

**Conflict on defaults**
- v2-breaking-changes says that if you omit `onRequest`, requests are left pending.
- [compatibility.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/troubleshooting/compatibility.md) calls the SDK deny-by-default.
- The README FAQ says first-party tools are on, like `--allow-all`, with the handler still governing each call.

**Known holes**
- `agents.default.excludedTools` hides tools from the main agent only. Subagents can still use them if their own `tools` list includes them ([custom-agents.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/custom-agents.md)).
- `skipPermission:true` bypasses prompts for that custom tool.
- Repository hooks in trusted directories run without per-hook approval.
- There is no way to restrict which agent types the task tool can dispatch per agent ([sdk#2812](https://github.com/github/copilot-sdk/issues/2812)).

**Not verified**
- Whether `onPreToolUse` runs before or after `onRequest`.
- Whether hooks fire for subagent and MCP tool calls. CLI 1.0.111 did start showing subagent permission prompts, which suggests subagents route through the same permission path.

## 5. Custom tools and agents

**Verified**
- **Custom tools.**
  - Definition: `defineTool(name, {description, parameters /*Zod or JSON Schema*/, handler, overridesBuiltInTool, onlyOverridesBuiltInTool, skipPermission, defer:"auto"|"never", idempotent})`, passed in through `tools.definitions`.
  - Return `{textResultForLlm, resultType:"failure"}` to show the model an error. A thrown error only shows a generic failure message.
  - Built-in tools can be overridden; the GA post mentions `grep` and `edit_file`.
  - External tool calls no longer time out after 30 minutes (v2.0.0).
  - `setTools` (experimental) replaces only the calling client's tools.
  - So coordination tools such as "report status" or "ask teammate", running in your extension process, are directly supported.
- **Custom agents.**
  - Fields on `agents.definitions[]`: `name`, `prompt` (both required), `displayName`, `description`, `tools` (null means all), `mcpServers`, `infer` (default true), `skills`, `model`, `reasoningEffort`.
  - Related options: `agents.selected`, `agents.includedBuiltinAgents` (an empty list disables built-ins).
  - Subagents do not inherit skills.
- **Fleet.** `session.rpc.fleet.start({prompt})` is experimental. Subagents are dispatched through the `task` tool, and the plan lives in session SQL tables `todos`/`todo_deps`. All workers share one filesystem, with no worktree isolation ([fleet-mode.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/fleet-mode.md)).
- **Repo customization discovery.**
  - `enableConfigDiscovery` defaults to `false` (`types.ts`).
  - With it set to true, workspace skills, MCP config and `.github/agents` agents are discovered and merged with your definitions. A maintainer confirmed this on Node 2.0.0 / runtime 1.0.113 ([sdk#1889](https://github.com/github/copilot-sdk/issues/1889)); [sdk#1080](https://github.com/github/copilot-sdk/issues/1080) was closed as completed.
  - Repository hooks and settings need workspace trust (`filesystem.trustWorkingDirectory`).
  - `.github/copilot/settings.json` can declare `skillDirectories/agentDirectories/instructionDirectories/hookDirectories`.
  - CLI agent files are read from `~/.copilot/agents/`, `.github/agents/`, `.claude/agents/` and remote org agents. Frontmatter: `description` (required), `name`, `tools`, `model`, `infer`, `mcp-servers`, `include-custom-instructions` (default false), `sidekick`.

**Not verified:** whether SDK sessions automatically load `AGENTS.md` and `.github/copilot-instructions.md` from the working directory. The CLI does. The SDK has a `custom_instructions` prompt section, but no doc spells out the loading behaviour.

## 6. Authentication and billing

**Verified**
- **Auth priority** ([authenticate.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/auth/authenticate.md)):
  1. An explicit token.
  2. `GITHUB_COPILOT_API_TOKEN` plus `COPILOT_API_URL`.
  3. `COPILOT_GITHUB_TOKEN`, then `GH_TOKEN`, then `GITHUB_TOKEN`.
  4. Stored credentials from `copilot login` (OS keychain).
  5. `gh auth` credentials.
- **Token types.** `gho_` (OAuth app), `ghu_` (GitHub App user-to-server) and `github_pat_` are supported. The CLI README says a fine-grained PAT needs the "Copilot Requests" permission. Classic `ghp_` is not supported.
- **`github.tokenProvider`.** It is called with reason `initial|refresh` and must return `expiresIn`, with more than 1 hour remaining. It never falls back to ambient auth. `useLoggedInUser:false` also ignores the env-var tokens.
- **`github.clientId`/`clientSecret`** (added in 2.0.4-preview.0) runs runtime-managed sign-in with your own GitHub.com OAuth or GitHub App ([github-oauth.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/github-oauth.md)). Omit them to use the built-in Copilot CLI app. They do not apply to enterprise-host sign-in.
- **Server-to-server.** GitHub App installation tokens give org-attributed usage. This needs org policy but no user seat.
- **BYOK.** Configure `inference.providers` (`NamedProviderConfig`) with `github.capi.enabled:false`. Only key-based auth works, and keys are never persisted.
- **Billing.**
  - Since 2026-06-01, most plans are metered in GitHub AI Credits (1 credit = $0.01), priced per token by model ([individual billing](https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing)).
  - Monthly allowances: Pro 1,500 (1,000 base + 500 flex), Pro+ 7,000, Max 20,000. Business 1,900 and Enterprise 3,900 per user, pooled.
  - Copilot CLI and "third-party coding agents" both consume credits.
  - Annual Pro/Pro+ subscribers stay on legacy premium requests (one per prompt times the model multiplier) until their plan expires.
  - The SDK FAQ still describes per-prompt counting, which is legacy wording.
  - The OAuth guide says usage is billed to each user's own subscription and rate limits.
- **Usage telemetry in the SDK** ([usage-and-billing.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/usage-and-billing.md)):
  - `assistant.usage` fires once per model call, including subagent calls. Its `cost` is the multiplier. It is ephemeral.
  - Also: `session.usage_checkpoint{totalNanoAiu,totalPremiumRequests}`, `session.usage.getMetrics`, `account.getQuota`, and `billing.multiplier` and token prices from `models.list`.
  - `execution.limits` sets a per-session AI-credit budget.
- **Concurrency limits** ([CLI reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)):
  - Subagents per session tree: Free 2, Pro/Pro+ 4, Max 8, Business 16, Enterprise 32, usage-based 32. Default depth is 6. Requests over the limit are rejected.
  - The same page lists `COPILOT_SUBAGENT_MAX_CONCURRENT` with default 32 and `..._DEPTH` with default 4, which contradicts the table.
  - No numeric rate limits and no cap on concurrent top-level sessions are published ([usage-limits](https://docs.github.com/en/copilot/concepts/usage-limits)).

**Not verified**
- **`vscode.authentication.getSession('github', …)` → SDK.** No official doc (SDK, GitHub or VS Code) describes or permits this.
  - It probably works technically, since VS Code's provider issues `gho_` OAuth tokens and the SDK accepts `gho_` tokens.
  - But whether a third-party product may reuse VS Code's first-party OAuth grant for Copilot is undocumented.
  - VS Code's own Agent Host has had token problems: [vscode#337661](https://github.com/microsoft/vscode/issues/337661) (GHE 401) and [#341484](https://github.com/microsoft/vscode/issues/341484) (no re-acquire after a 401).
  - The documented routes are the logged-in CLI user or your own OAuth/GitHub App.
- **Cost of 5–10 parallel sessions.** It cannot be computed in advance: cost is token-metered per model call, and subagents and fleet multiply it. You have to meter it from the events above.

## 7. Enterprise and policy

**Verified**
- **Seat and CLI policy.** A Copilot seat is required, and the Copilot CLI policy sits under AI Controls → Clients ([admin doc](https://docs.github.com/en/copilot/how-tos/copilot-cli/administer-copilot-cli-for-your-enterprise)). The Copilot app has had its own policy since 2026-07-27.
- **No SDK policy.** The [supported-surfaces table](https://docs.github.com/en/copilot/reference/supported-surfaces-for-policies) has no SDK column.
- **Models.** Only enterprise-enabled models are available in the CLI. In the SDK, `policy.allowedModels` is set by the host.
- **Managed settings in the SDK are opt-in.**
  - `github.fetchManagedSettings` is documented as opt-in: only when true does the runtime fetch enterprise managed settings at session bootstrap.
  - `policy.excludedManagedSettings` lets a "trusted host" exclude managed-setting paths.
  - Related events: `session.managed_settings_enforced` and `session.warning` with `policy_blocked`.
- **MCP and content exclusion.** The surfaces table says the CLI supports "MCP servers in Copilot", "Restrict MCP access to registry servers", content exclusion, model policy and Copilot Memory.
  - **Conflict:** the [CLI concepts page](https://docs.github.com/en/copilot/concepts/copilot-surfaces/copilot-cli) says the CLI cannot yet support the org-level "MCP servers in Copilot" and "MCP Registry URL" policies. An older how-to says the CLI does not support content exclusion.
  - The content-exclusion page warns that indirect file access may be missed, so it is not a security boundary.
  - Nothing says whether any of this applies to SDK sessions.
- **Proxy and certificates.**
  - PAC-aware system proxy (v2.0.0), and `network.resolveProxy` (experimental) with Negotiate, Basic and Kerberos callbacks.
  - `extraCaCertificates` for the sandbox network config (2.0.4-preview.5), and the CLI's `/sandbox ca`.
- **GHE.com (data residency).**
  - The CLI uses `GH_HOST`/`COPILOT_GH_HOST`.
  - Open bugs: [copilot-cli#4938](https://github.com/github/copilot-cli/issues/4938) (SDK session-level tokens still route to api.github.com), [#4527](https://github.com/github/copilot-cli/issues/4527), [#4378](https://github.com/github/copilot-cli/issues/4378).
  - The SDK docs do not cover ghe.com at all.
- **GHES.** The CLI is GA only from GHES 3.22.3, and only as admin-configured BYOK/offline (`COPILOT_PROVIDER_GHES_HOST`, `COPILOT_PROVIDER_GHES_TOKEN`, `COPILOT_OFFLINE`). GitHub-hosted models are not available there ([GHES doc](https://docs.github.com/en/enterprise-server@3.22/copilot/copilot-on-ghes/set-up-copilot-cli)).
- **Telemetry and data.**
  - `COPILOT_TELEMETRY_DISABLED=true`, `github.telemetryEnabled` (default enabled), `observability.telemetry` (OTel, `captureContent`), `clientInfo`.
  - CLI sessions sync to the user's GitHub account by default (`--sync-session`, subject to an org storage policy).
  - The integration ID is env-only: `GITHUB_COPILOT_INTEGRATION_ID`, default `copilot-developer-cli`.

**Not verified:** whether disabling the CLI policy blocks SDK sessions; per-request audit logging.

## 8. Terms for third parties

**What is said**
- **SDK README and FAQ:** a subscription is required unless you use BYOK. Community SDKs are unsupported. There is no clause allowing or forbidding third-party products.
- **GA changelog:** the SDK is for embedding Copilot in your own apps, services and developer tools.
- **OAuth guide:** describes SaaS and multi-user apps built on Copilot, billed to each user's subscription. This is implicit endorsement, not a terms grant.
- **[GitHub Generative AI Services Terms](https://github.com/customer-terms/github-generative-ai-services-terms?locale=en-US)** (March 2026; they replace the Copilot product-specific terms deprecated 2026-03-05):
  - Use is subject to the Acceptable Use Policies.
  - The customer is solely responsible for any app or agent built with the services.
  - Third-party products are used at your own risk.
  - Previews are opt-in under the pre-release terms.
- **[ToS](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service):**
  - One login per person.
  - API: no sharing tokens to get around rate limits, GitHub decides what counts as excessive usage, and no resale.
- **AUP:** no excessive automated bulk activity and no undue burden on servers.
- **Pre-release terms:** as-is, may be discontinued, liability capped at $500.

**Silent on**
- SDK-specific third-party rules.
- Reusing VS Code's token.
- Integration-ID registration or any partner program.
- Concurrency or automation limits.

**Contrast with the other vendors**
- Anthropic forbids third-party products from offering claude.ai login unless previously approved; you must use API keys ([Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)).
- OpenAI: "App-server authentication has never been permitted for commercial or hosted services" ([app-server doc](https://learn.chatgpt.com/docs/app-server)).

## 9. Copilot CLI features that overlap the product

**Verified** (CLI 1.0.117; sources: [command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference), [changelog](https://raw.githubusercontent.com/github/copilot-cli/main/changelog.md))
- **Custom agents:** `--agent` and `/agent`.
- **Built-in review agents:** `/review`, `/rubber-duck`, `/research`, `/security-review`. `/subagents` sets per-agent models.
- **Parallel subagents:**
  - `/fleet` and `--fleet` run subagents in parallel inside one session, on one shared filesystem.
  - The [/fleet blog](https://github.blog/ai-and-ml/github-copilot/run-multiple-agents-at-once-with-fleet-in-copilot-cli/) says there is no file locking.
  - Fleet cannot be combined with `--acp`.
- **Autopilot:** `--autopilot`, `/autopilot`/`/goal`, `--mode=interactive|plan|autopilot`, `--max-autopilot-continues` (default 5), finishing via `task_complete`.
- **Cloud and background work:**
  - `/delegate` sends work to the cloud agent as a PR; it needs both the CLI and cloud-agent policies.
  - `/tasks` shows background tasks. Since 1.0.117, background agents continue after a CLI restart.
- **Resume and history:** `-r/--resume[=id|prefix|name]`, `--continue`, `--session-id`, `-n/--name`, `/fork`/`/branch`, `/undo`/`/rewind`.
- **Worktrees:** `-w/--worktree[=NAME]`, `/worktree`, `/new worktree`, `/move`.
- **ACP:** `--acp [--stdio|--port]`, still public preview. Options are fixed at launch, and interactive slash commands do not run over it ([ACP doc](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server)).
- **Remote control:** `/remote on|off|share`, GA 2026-05-18 on web, mobile and VS Code. An admin must enable it for Business/Enterprise.
- **Memory:** Copilot Memory went GA 2026-10-28, with `/memory`. Only the root agent can write memories.
- **Workflows:** `copilot workflow run`.
- **Non-interactive mode:** `-p`, `--output-format=json` (JSONL; the schema is only documented for `workflow.result`), `--assisted-approval`, and rules like `--allow-tool/--deny-tool shell(git:*)`.
- **Strongest overlap: the [GitHub Copilot app](https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app)** (GA 2026-06-17).
  - It runs isolated parallel sessions, each with its own worktree and branch.
  - Its "Projects" coordinate work toward a goal.
  - Parent sessions can spawn child sessions, each with its own worktree, branch and agent loop (Rust-migration blog).

**Not verified:** the names of the built-in explore/task-type subagents.

## 10. Bridge back to VS Code

**Verified**
- **Harness.** VS Code's "Copilot" harness runs on the Copilot SDK inside the Agent Host, a separate process that can also run standalone via `code agent host` ([Agent Host doc](https://code.visualstudio.com/docs/agents/concepts/agent-host)). The Local harness is deprecated and goes in February 2027 ([harness doc](https://code.visualstudio.com/docs/copilot/agents/copilot-cli)).
- **External sessions** ([manage-sessions](https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions)):
  - VS Code lists local sessions from Copilot CLI, the Copilot app, Claude Code and Codex under an "External" filter (`chat.agentSessions.showExternal`).
  - It only discovers sessions updated in the last 7 days.
  - "Resume in Terminal" exists, but not every session type offers it.
  - The CLI's `/code` (experimental, CLI 1.0.107+) hands a session to VS Code. Permissions that only lived in the CLI process do not carry over. If another CLI process still has the session open, VS Code asks first.
- **Worktrees in VS Code.** "New Worktree" isolates a session. Deleting a session removes its worktrees. A fork reuses the original worktree.
- **Shared format.** The CLI and the SDK both use `~/.copilot/session-state/`.
  - The `CopilotClientMode` docs describe `"coding-agent"` as CLI-equivalent defaults, for coding agents that share sessions with Copilot CLI.
  - v2 did not change the persisted session or event format.

**Not verified:** that SDK-created sessions actually appear in VS Code or in `copilot --resume`. The evidence above points that way, but no doc says so, so it needs testing. Caveats:
- A custom `configDirectory`, `COPILOT_HOME` or `sessionFs` would break discovery.
- `empty` mode disables the cross-session store.
- The SDK has no built-in session locking.
- VS Code's bundled runtime (1.0.113) and SDK 2.0.4's runtime (1.0.118) can differ.

## 11. Other harnesses (brief)

**Claude Agent SDK.** `@anthropic-ai/claude-agent-sdk`; `query({prompt, options})` returns an async generator of `SDKMessage`.
- It spawns a bundled Claude Code native binary from per-platform packages, and the SDK version tracks the Claude Code version.
- Options: `cwd`, `resume`, `continue`, `forkSession`, `sessionId`, `permissionMode`, `canUseTool`, `hooks` (`SessionStart`, `SessionEnd`, `Notification`, `PreCompact`, …), `agents`, `mcpServers`/`createSdkMcpServer` (in-process tools), `allowedTools`/`disallowedTools`, `settingSources`, `systemPrompt`.
- Query methods: `interrupt()`, `streamInput()`, `setPermissionMode()`, `setModel()`.
- Auth is by API key. claude.ai subscription login is barred for third-party products unless approved ([TS reference](https://code.claude.com/docs/en/agent-sdk/typescript)).

**OpenAI Codex.** `@openai/codex-sdk` wraps the `codex` CLI over JSONL: `startThread({workingDirectory, skipGitRepoCheck})`, `resumeThread(id)`, `run()`/`runStreamed()`; threads live in `~/.codex/sessions`. `codex app-server`:
- Transport: JSON-RPC 2.0 over stdio JSONL; WebSocket is experimental.
- Methods: `initialize`, `thread/start|resume|fork|list`, `turn/start|steer|interrupt`.
- Notifications: `item/started|completed`, `item/agentMessage/delta`, `turn/completed`.
- Approval requests: `item/commandExecution/requestApproval` (`accept|acceptForSession|decline|cancel`), `item/fileChange/requestApproval`, `item/permissions/requestApproval`, `mcpServer/elicitation/request`.
- Login: `account/login/start` with `apiKey|chatgpt|chatgptDeviceCode`.
- ChatGPT login through app-server is not allowed for commercial products; "Sign in with ChatGPT" is offered as the replacement.

**Adapter verdict.** One adapter interface looks feasible for all three. Each has:
- a bundled native agent process;
- session or thread ids with resume and fork;
- typed streamed events (deltas, tool start/complete, idle or turn-complete);
- approval callbacks from the agent to the host, with once/session/deny answers;
- interrupt and steer (Copilot `mode:"immediate"`, Codex `turn/steer`, Claude `streamInput`);
- MCP and subagents.

Where they differ: custom tools (Copilot runs them in-process; Claude needs an in-process MCP server; for Codex I found only MCP, not verified), the shape of permission payloads, and auth terms.

---

## Risks for a third-party orchestrator built on the Copilot SDK

1. **Churn.**
   - The rename and v2 restructuring landed 11 days ago.
   - There are several preview builds a day, and renames show up even in patch previews.
   - The old package is deprecated, and the docs.github.com pages are stale (v1).
2. **Version lock.**
   - Protocol 4 is pinned to runtime 1.0.118-2, and a mismatched pair fails to connect.
   - Only one native library version can load per process, which can clash with other runtime copies in the same process (VS Code ships two native runtimes, [vscode#343366](https://github.com/microsoft/vscode/issues/343366)).
3. **In-process default inside the extension host.**
   - No crash isolation: a runtime panic kills the extension host and every extension in it.
   - Shared `process.env`; v1 already broke other extensions this way ([vscode#320880](https://github.com/microsoft/vscode/issues/320880)).
   - Native load failures have been reported (vscode #333934, #344550).
   - VS Code itself uses `forSpawnedStdio`; you should too.
4. **Hung or over-permissive sessions.** Omitting the handler leaves requests pending, `approveAll` throws when managed settings are on, and the docs disagree about the defaults.
5. **Enforcement gaps.**
   - Fetching managed settings is opt-in, and `excludedManagedSettings` lets a host skip paths. Enterprise policy in the SDK therefore partly depends on the host choosing to apply it.
   - Content exclusion is not a security boundary, and the MCP-policy docs conflict.
   - Subagents can use tools you excluded from the main agent.
   - `skipPermission` and trusted repo hooks bypass approval.
6. **Auth.**
   - Reusing VS Code's GitHub token is undocumented.
   - GHE.com routing bugs exist on SDK session tokens.
   - GHES offers only admin-configured BYOK, which breaks the "use the user's Copilot subscription" principle there.
   - A failing `tokenProvider` hard-fails the session, and classic PATs are rejected.
7. **Cost.**
   - Token-metered AI credits times N sessions times subagents/fleet means costs you can't predict.
   - `assistant.usage` is ephemeral, so you must persist usage yourself.
   - Pro users get only 1,500 credits a month.
8. **Throughput.**
   - Subagent concurrency is limited per plan (Pro: 4), and the docs give conflicting defaults.
   - Rate limits are unpublished.
9. **Terms are silent.**
   - Nothing explicitly permits third-party orchestrators.
   - ToS, API and AUP rules on excessive automation are applied at GitHub's discretion.
   - You are solely responsible for agents you build.
   - Your traffic is attributed by default to `copilot-developer-cli` unless you set the env var.
10. **First-party overlap.** The Copilot app (Projects, parent/child sessions with their own worktrees), `/fleet`, remote control and the VS Code Agent Host / Agents window already cover much of the planned product.
11. **Shared session store is unproven for SDK sessions.** It is undocumented, has no locking, only shows 7 days of sessions in VS Code, and runtime versions can drift between VS Code and your SDK.
12. **Key features are experimental:** fleet, `setTools`, remote, folder trust, proxy callback. The TS fork method name is also unconfirmed.
13. **Large, growing event taxonomy** (about 150 types). v2 removed `parentToolCallId`, so handlers need a default case and must correlate by `agentId`.
14. **No SDK worktree API.** Worktree lifecycle and cleanup are yours. `/fleet` workers share one filesystem.
15. **Server mode is plaintext TCP** with no auth on loopback. A non-loopback bind needs `COPILOT_CONNECTION_TOKEN` and exposes shell and file tools plus the token to anyone who can reach the port.
16. **Governance in flux.** The repo is moving from the github org to the microsoft org, issue links still point to the old org, and npm says the package is built from `github/copilot-agent-runtime`, which I could not confirm is public.
