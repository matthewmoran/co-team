<!-- Raw research note: VS Code extension APIs for agent sessions. Produced by a research agent on 2026-11-28 and saved unedited. Where it differs from the numbered documents in docs/, the numbered documents win. -->

I had working web access. All findings below come from official docs and release notes, the `microsoft/vscode` source on `main` as of 2026-11-28 (commit `adf84acb`), and the `microsoft/agent-host-protocol`, `microsoft/vscode-vsce` and `github/copilot-sdk` repos. I also read the `product.json` of the VS Code Stable 1.144.1 installed on this machine.

## What has changed (affects every item)
- **Release cadence is weekly.** Current Stable is 1.148 (2026-11-25). Earlier releases: 1.147 (11-18), 1.146 (11-11), 1.145 (11-04), 1.144 (10-28), 1.129 (07-15). So "the last ~8 monthly releases" is now roughly 20 weekly ones. I read 1.129 and 1.144–1.148 in full; the ones in between I only saw indirectly.
- **The Copilot Chat extension now lives inside the VS Code repo.** `microsoft/vscode-copilot-chat` is archived (last push 2026-05-20). The code is now at `microsoft/vscode/extensions/copilot` (v0.77.0, engine `^1.149.0`).
- **Agents now run in a separate process.** The Agent Host runs agent harnesses (the agent runtime: Copilot, Claude, Codex) outside the extension host and speaks the open Agent Host Protocol (AHP). https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture
- **The Local harness is deprecated, removal planned February 2027.** It is the old agent loop that ran inside the extension host.
- **Chat participants are deprecated.** The docs say they "are not supported in the Copilot harness". https://code.visualstudio.com/api/extension-guides/ai/chat

---

## 1. Controlling Copilot sessions from another extension

**VERIFIED**
- **The stable API has no session control.** The stable `vscode.chat` namespace contains only `createChatParticipant` (`vscode.d.ts` on main). There is no stable way to start, observe, message, cancel or reveal a session.
- **`workbench.action.chat.open` is an internal command, not a contract.** The Built-in Commands page (https://code.visualstudio.com/api/references/commands) lists only `vscode.editorChat.start` for chat.
  - Its argument shape comes from source (`src/vs/workbench/contrib/chat/browser/actions/chatActions.ts`, `IChatViewOpenOptions`): `query` (required; a bare string also works), `isPartialQuery`, `toolIds`, `previousRequests`, `attachScreenshot`, `attachFiles`, `attachHistoryItemChanges`, `attachHistoryItemChangeRanges`, `mode` ("The mode ID or name"), `modelSelector`, `blockOnResponse`, `toolsInclude`, `toolsExclude`, `preserveInput`.
  - `modelSelector` throws if no model matches.
  - `blockOnResponse` resolves when the response completes, errors, or reaches a pending confirmation, and returns the pending-confirmation info.
  - It always acts on the last-focused chat widget (`widgetService.lastFocusedWidget` / `revealWidget()`). It has no working-directory, harness, worktree or session-resource parameter, so you cannot use it to run sessions concurrently.
  - While the Agents view is active it refuses Ask/Edit modes and chat participants with: "Ask and Edit modes and chat participants are not available while the Agents view is enabled."
- **Related internal commands:**
  - `workbench.action.chat.newChat`.
  - `workbench.action.newChatWindow` with `{mode, query, auxiliary}`. The query is placed in the input but not sent.
- **Internal commands generated for each session type.** They are registered for every `chatSessions` contribution (`chatSessions.contribution.ts`):
  - `workbench.action.chat.openSessionWithPrompt.<type>` with `{resource, prompt, attachedContext}`. It sends to an existing session and waits for completion.
  - `workbench.action.chat.openNewSessionEditor.<type>` and `...openNewSessionSidebar.<type>` with `{prompt, attachedContext, initialSessionOptions, sessionToolIds, importConversation}`. They return the new session URI.
  - `...openNewChatSessionInPlace.<type>` and `...openNewChatSessionExternal.<type>`.
  - Copilot itself calls `workbench.action.chat.openSessionWithPrompt.copilotcli`.
  - Session type IDs in source: `agent-host-copilotcli`, `agent-host-claude`, `agent-host-codex`. Copilot's `package.json` also contributes `copilotcli` (a legacy provider behind `github.copilot.chat.cli.legacyProvider.enabled`) and `copilot-cloud-agent`.
- **Opening a session in an editor group is also internal.** `workbench.action.chat.openSessionInEditorGroup`, `...openSessionInNewEditorGroup` and `...openSessionInNewWindow` take internal `IAgentSession` context objects.
- **The AHP is the documented way to control sessions.** The docs describe it as the way to build a client that will "monitor progress, review changes, approve tool calls, cancel work, and contribute tools".
  - `code agent host` starts a standalone host on localhost protected by a connection token; `--tunnel` exposes it through a dev tunnel. https://code.visualstudio.com/docs/agents/concepts/agent-host
  - Protocol (https://microsoft.github.io/agent-host-protocol/, types in the repo):
    - `createSession` takes `provider`, `workingDirectories`, `config` (values from `resolveSessionConfig`), `activeClient` and `progressToken`. Other requests: `listSessions`, `subscribe`, `fetchTurns`.
    - Starting a turn is the action `chat/turnStarted`, sent with `dispatchAction`. Others: `chat/turnCancelled`, `chat/pendingMessageSet` (kinds `queued` / `steering`), `chat/toolCallConfirmed`, `chat/inputRequested` / `chat/inputCompleted`.
    - Session status bits are `Idle`, `InProgress`, `InputNeeded` and `Error`. Session lists change through `root/sessionAdded`, `root/sessionRemoved` and `root/sessionSummaryChanged`.
    - Authentication: the `copilot` agent declares `https://api.github.com` as a protected resource, and the client pushes a GitHub token with `authenticate`.
  - Versions: AHP v1.0 was announced in 1.144; 1.1.0 was released per the 1.148 notes; 1.2.0 is a draft, and the site warns that breaking changes are expected. TypeScript client: `@microsoft/agent-host-protocol`.
- **Extra CLI subcommands exist in source only** (`cli/src/commands/args.rs`), not in the docs:
  - `code agent ps` lists active sessions, `code agent stop` cancels a turn, `code agent logs` streams events, `code agent kill` kills the host.
  - `code agent endpoints` prints every live host endpoint, including its connection token. This includes hosts owned by editor windows, which register under `<user-data-dir>/agent-host/local-endpoint/entries/`.
  - Host flags: `--host`, `--port`, `--connection-token[-file]`, `--without-connection-token`, `--replace`, `--new-instance`, `--foreground`, `--github-environment`.

**PROPOSED**
- `vscode.chat.registerRemoteAgentHost({name, address, connectionToken})` (`vscode.proposed.remoteAgentHost.d.ts`, added 2026-11-17, present in `release/1.148`). It makes the Agents window and editor windows connect to an AHP host and list its sessions.
- Stable settings can do part of this without the API: `chat.remoteAgentHosts` (Agents window) and `chat.workspaceRemoteAgentHosts` (editor windows; trusted workspaces only; the setting text warns "connected hosts receive your GitHub credentials").

**NOT VERIFIED**
- Whether a `query` sent through `chat.open` lands in a Copilot-harness (Agent Host) session or a Local one in current builds.
- Whether `openNewSessionEditor.agent-host-copilotcli` is actually registered.
- Whether an extension can reveal a session by opening an `agent-host-session://<provider>/<id>` link (an internal opener exists in `src/vs/platform/agentHost/common/openSessionLink.ts`).
- Whether third-party clients are supported against the editor's own local host. The docs say local hosts use a message port and do not cover it.
- Whether a standalone host enforces enterprise managed settings.

## 2. Chat sessions / Agent Sessions API

**VERIFIED**
- **`chatSessionsProvider` is proposed and has been since 2025-07-17** (`vscode.proposed.chatSessionsProvider.d.ts`).
  - `chat.createChatSessionItemController(type, refreshHandler)` replaces the deprecated `registerChatSessionItemProvider`. The controller has `items`, `createChatSessionItem`, `newChatSessionItemHandler`, `forkHandler`, `getChatSessionInputState`, `resolveChatSessionItem` and `createChatSessionInputState`.
  - `ChatSessionItem` has `resource`, `label`, `status` (`Failed` / `Completed` / `InProgress` / `NeedsInput`), `archived`, `timing`, `changes`, `badge` and `metadata`.
  - `chat.registerChatSessionContentProvider(scheme, provider, defaultChatParticipant, capabilities)` returns a `ChatSession` with `history`, `activeResponseCallback` and `requestHandler`. The extension must supply the request handler, i.e. its own agent loop or a proxy to one.
- **The `chatSessions` contribution point requires the proposal.** Source checks `isProposedApiEnabled(ext, 'chatSessionsProvider')`. Fields include `type`, `name`, `displayName`, `when`, `capabilities` (including `supportsHandOffs`), `commands`, `canDelegate`, `customAgentTarget` and `requiresCustomModels`. It is not on the contribution-points page.
  - In the installed 1.144.1 `product.json`, only `GitHub.copilot-chat`, `GitHub.vscode-pull-request-github` and `openai.chatgpt` are allowed to use this proposal.
- **(a) Contributing your own session type:** possible only through this proposed API (or by registering an AHP host, item 1).
- **(b) Reading Copilot's sessions:** no API in any `.d.ts` enumerates another provider's sessions.
  - The closest pieces are all proposed and allowed only for Copilot: `window.activeChatPanelSessionResource` / `onDidChangeActiveChatPanelSessionResource` and `chat.onDidDisposeChatSession` (`chatParticipantPrivate`); `chat.onDidReceiveChatDebugEvent` and `registerChatDebugLogProvider`, which says "Only one provider can be registered at a time" (`chatDebug`).
  - Reading sessions is only possible as an AHP client (`listSessions`).
- **The Agents window** opens with `code --agents` or "Chat: Open Agents window". VS Code itself shows external sessions from Copilot CLI, the GitHub Copilot app, Claude Code and Codex, controlled by `chat.agentSessions.showExternal`. https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions

**PROPOSED**
- `agentSessionsWorkspace` (`workspace.isAgentManaged`, 2026-01-26).
- `chatSessionCustomizationProvider` (2026-03-27).
- `remoteAgentHost` (2026-11-17).

**NOT VERIFIED**
- Which release each proposal first shipped in (I only have git commit dates).
- The term "Agent HQ": it does not appear in any current page I read.

## 3. Background agents and worktrees

**VERIFIED**
- **The old "background agents" page is gone.** `/docs/copilot/agents/background-agents` now serves "Choose an agent harness".
- **The Copilot harness replaces them.** It runs the Copilot SDK inside the Agent Host, and sessions survive closing the window (the desktop app must stay running).
  - The Agent Host arrived as opt-in in 1.129 (`chat.agentHost.enabled`).
  - 1.145: Copilot harness sessions "keep running in the background" and are reachable from both the editor and the Agents window.
  - Admin fallbacks: `vscode.temporaryDefaultToLocalHarness` (from 1.142) and `vscode.temporaryAllowLocalHarness` (from 1.143). https://code.visualstudio.com/docs/agents/run/move-to-copilot
- **Worktrees** (https://code.visualstudio.com/docs/agents/run/worktrees):
  - The Agents window has a "New Worktree" option, defaulted by `sessions.useWorktree` (Insiders).
  - A worktree starts from committed files on the base branch; uncommitted and untracked files are not copied.
  - Chat-view worktrees are experimental, Insiders only, single Git folder.
  - Dev Container sessions don't offer worktrees.
  - "Merge Changes" in the Agents window merges a worktree branch back.
  - "Chat: Open Worktree Cleanup" commits non-ignored changes and removes the folders.
  - Worktree path and branch naming are not documented.
  - Agent-side tools `isolate_session` and `set_workspace` exist in source.
- **Handoff:**
  - Only from Local, through the Session Target dropdown, to Copilot, Claude or Codex. Copilot, Claude and Codex sessions "can't hand off to another harness or to a cloud session".
  - Cloud sessions are experimental (`chat.agentHost.cloudSandbox.enabled`) and GitHub-backed repos only.
  - Copilot CLI's `/code` (experimental, CLI 1.0.107+) hands a CLI session to VS Code.
  - Related settings: `chat.agentHost.devContainer.handoff.enabled`, `chat.agentHost.moveChats.enabled`.
- **No documented extension API or command triggers any of this.** Only the internal per-type commands (item 1) or AHP `createSession` with `workingDirectories`.

**NOT VERIFIED**
- How worktree isolation is requested through AHP (probably a `config` key; not confirmed).

## 4. Custom agents and customization files

**VERIFIED** (https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference)
- **`.agent.md` frontmatter:**
  - Both harnesses: `name`, `description`, `tools`, `model` (string or ordered list), `model-policy` (`preferred` / `required`), `reasoning-effort`, `user-invocable`, `disable-model-invocation`, `target` (`vscode` | `github-copilot`), `hooks`.
  - Copilot only: `skills`, `github`, `mcp-servers`, `deferred-tool-loading`, `strict-tools-list`, `include-custom-instructions`.
  - Local only: `argument-hint`, `advancedOptions`, `agents`, `handoffs` (`label`, `agent`, `prompt`, `send`, `model`).
  - `infer` is deprecated. The spelling `user-invokable` is not documented; only `user-invocable` is.
  - Copilot tool aliases: `execute`, `read`, `edit`, `search`, `agent`, `web`, `todo`, `*`.
  - Copilot doesn't support `#file:` / `#tool:` references in the body.
  - `.chatmode.md` files should be renamed to `.agent.md`.
  - **Possible blocker:** `github.copilot.chat.cli.customAgents.enabled` (default `false`) is described as "Enable using custom agents in Copilot harness sessions".
- **Agent file locations:** `.github/agents`, `.claude/agents`, `~/.copilot/agents`, `~/.claude/agents`, VS Code profile storage (Local, deprecated), and organization-level (auto-detected; hide with `github.copilot.chat.organizationCustomAgents.enabled`).
- **Instructions:**
  - Copilot reads `.github/copilot-instructions.md`, `AGENTS.md` (including nested ones), `.github/instructions/**/*.instructions.md` (`applyTo`, `name`, `description`), and `~/.copilot/...` for user files.
  - Claude reads `CLAUDE.md` and `.claude/rules`.
- **Prompt files:** the Copilot harness does not load `*.prompt.md`; the docs say to convert them to skills.
- **Skills (`SKILL.md`):** fields `name` (must match the folder), `description`, `argument-hint`, `user-invocable`, `disable-model-invocation`, and `context: fork` (experimental). Locations: `.github/skills` and `~/.copilot/skills` (Copilot), `.claude/skills`, `.agents/skills`.
- **Hooks:** Local event names are PascalCase; Copilot uses camelCase (`preToolUse`, `agentStop`, …). Policies: `ChatHooks` (`chat.useHooks`) and `ChatAllowManagedHooksOnly`.
- **Static contribution points are stable** (documented on the contribution-points page, no proposal check in `chatPromptFilesContribution.ts`):
  - `chatAgents` (`path`, `when`, `sessionTypes`), `chatInstructions`, `chatPromptFiles`, `chatSkills`.
  - `chatPlugins` exists in source but is undocumented.
  - The Agents window treats these, plus `languageModelTools` and `mcpServerDefinitionProviders`, as the reasons to enable an extension there.

**PROPOSED**
- `chatPromptFiles` (2026-01-09): `registerCustomAgentProvider`, `registerInstructionsProvider`, `registerPromptFileProvider`, `registerSkillProvider`, `registerHookProvider`, plus readers `getCustomAgents`, `getInstructions`, `getSkills`, `getSlashCommands`, `getHooks`, `getPlugins`.
- `chatHooks` (2026-02-04).
- `chatSessionCustomizationProvider`.

**NOT VERIFIED**
- Whether extension-contributed `chatAgents` / `chatSkills` actually reach Copilot-harness sessions. The docs say extensions "can provide … custom agents, skills, and instructions", but I did not test it.
- The storage mechanism for organization-level agents.

## 5. Built-in orchestration (overlap check)

**VERIFIED**
- **Built-in agents and planning:**
  - The Copilot harness has Ask, Agent and Plan agents.
  - `/plan` produces a plan with "Implement Plan / Approve Plan Only / Implement with Autopilot / Reject" actions.
  - `/research` exists (Insiders preview).
- **Subagents:**
  - Copilot uses its native `task` tool; Local uses `runSubagent`. Local nesting is controlled by `chat.subagents.allowInvocationsFromSubagents`, max depth 5.
  - Parallel subagents are prompt-driven, with no documented limit.
- **Agents can already orchestrate whole sessions.** Agent Host session tools (1.129 notes; names from `src/vs/platform/agentHost/common/serverToolNames.ts`): `list_sessions`, `get_current_session`, `create_session`, `create_chat`, `send_message`, `get_session_context`, `set_workspace`, `isolate_session`, `list_models`, `rename_chat`, `archive_chat`, `delete_session`, `move_session`.
  - Available to the Copilot and Claude harnesses, and to Codex through its experimental integration.
  - "Sending a message to another session always asks for your confirmation first."
  - `chat.agentHost.agentOrchestrationLimits` (default `on`) caps sessions and chats created, messages sent, and recursion depth over a sliding one-hour window.
- **Other related built-ins:**
  - `chat.remoteSessions.tools.enabled` lets agents create, inspect and message sessions on remote machines.
  - Nested sessions can use a different harness (`chat.agentHost.multipleChatProviders.enabled`), each with its own model, agent and permissions (1.145).
  - Also present: Inbox mode (`sessions.list.inboxEnabled`), Automations, Send Later and Drafts (1.147), model comparison tools, Copilot Fusion (1.144), and model routers (1.147, experimental).
- **Overlap is large.** An agent can already create, monitor and message sibling sessions in worktrees, and the Agents window already offers triage across sessions.

**NOT VERIFIED**
- Copilot CLI's `fleet` command (contributed with `"when": "false"`, i.e. hidden).

## 6. Stable APIs to build on

**VERIFIED** (stable `vscode.d.ts` unless marked)
- **Chat Participant API:** still stable (`chat.createChatParticipant`) but documented as deprecated and not supported in the Copilot harness. It only works with the Local harness, which is being removed in February 2027.
- **Language Model API** (`lm.selectChatModels`, `onDidChangeChatModels`):
  - Consent is an authentication dialog, so call it from a user action.
  - No numeric rate limits are published; VS Code shows users each extension's request usage.
  - System messages are not supported.
  - Copilot registers the vendors `copilot`, `copilotcli` and `anthropic`.
- **Language Model Chat Provider:** stable `lm.registerLanguageModelChatProvider` plus the `languageModelChatProviders` contribution. Admins can block it with the "Bring Your Own Language Model Key" policy. These models reach the Agent Host only with `chat.agentHost.byokModels.enabled` (experimental, off by default).
- **Language Model Tools** (`lm.registerTool`, `lm.tools`, `lm.invokeTool`, `languageModelTools`):
  - A generic confirmation is always shown for extension tools.
  - In the Copilot harness, a tool works only while the contributing extension is enabled in that window and the window stays connected.
  - Policy `ChatAgentExtensionTools` (`chat.extensionTools.enabled`) can turn them off.
  - The `languageModelToolSets` contribution is proposed.
- **MCP:** stable `lm.registerMcpServerDefinitionProvider` plus `mcpServerDefinitionProviders`.
- **PROPOSED:**
  - `mcpServerDefinitions`: `lm.mcpServerDefinitions`, and `lm.startMcpGateway()`, which exposes MCP servers over localhost HTTP for external agent processes.
  - `languageModelProxy`: `lm.getModelProxy()` returns `{uri, key}`; allowed only for `openai.chatgpt`.
- **Outside VS Code:** the Copilot SDK (`@microsoft/copilot-sdk`, GA, MIT) embeds the same Copilot harness runtime. It requires a Copilot subscription unless you bring your own key, and is billed like Copilot CLI.

**NOT VERIFIED**
- Whether `vscode.lm` calls are billed in AI credits (billing docs now use AI credits; neither page addresses extensions).
- The exact releases in which the chat-provider and MCP-provider APIs were finalized.

## 7. Proposed API rules

**VERIFIED**
- **Docs:** "should not publish extensions using the proposed API on the Marketplace"; proposals are available only in Insiders. You enable them with `enabledApiProposals` plus `--enable-proposed-api=<id>` or the argv.json `enable-proposed-api` entry. https://code.visualstudio.com/api/advanced-topics/using-proposed-api
- **vsce refuses to publish** with: "Extensions using unallowed proposed API … can't be published to the Marketplace. Use --allow-proposed-apis <APIS...> or --allow-all-proposed-apis to bypass." (`vscode-vsce/src/publish.ts`)
- **Runtime check** (`extensionsProposedApi.ts`):
  - The `product.json` entry `extensionEnabledApiProposals` always wins.
  - Otherwise, unless VS Code runs from source, runs in extension development mode on a non-Stable build, or `--enable-proposed-api` was passed, the extension's proposals are cleared and it logs "CANNOT USE these API proposals".
  - **Conflict:** the `--enable-proposed-api <id>` path has no quality check in source, while the docs say Insiders only. I did not test this.
- **The installed Stable 1.144.1 allowlists 66 extensions.** Third-party examples: `openai.chatgpt`, `FoundryLocal.foundry-local-chat`, `TeamsDevApp.ms-teams-vscode-extension`. I found no public process for getting added.
- **What this means for you:** a Marketplace-published third-party extension cannot rely on any proposal above unless Microsoft allowlists it.

## 8. Enterprise controls

**VERIFIED**
- **VS Code device policies** (Group Policy ADMX, macOS `.mobileconfig`, Linux `/etc/vscode/policy.json`), from https://code.visualstudio.com/docs/enterprise/policies:
  - Agent mode: `ChatAgentMode` (`chat.agent.enabled`).
  - MCP: `ChatMCP` (`chat.mcp.access`), `ChatAllowedMcpServers`, `ChatDeniedMcpServers`, `ChatAllowManagedMcpServersOnly`, `McpGalleryServiceUrl`.
  - Extension tools: `ChatAgentExtensionTools`.
  - Tool approval: `ChatToolsAutoApprove` (`chat.tools.global.autoApprove`), `ChatToolsEligibleForAutoApproval`, `ChatToolsTerminalEnableAutoApprove` (`chat.tools.terminal.enableAutoApprove`).
  - Hooks and plugins: `ChatHooks`, `ChatAllowManagedHooksOnly`, `ChatPluginsEnabled`, `ChatEnabledPlugins`, `ChatStrictPluginOnlyCustomization`.
  - Models and harnesses: `ChatDefaultModel`, `ChatEditorPreferCopilotHarness`, `Claude3PIntegration`, `Codex3PIntegration`.
  - Extensions: `AllowedExtensions` (`extensions.allowed`, which supports publisher, `<publisher>.<ext>`, version lists, `@platform`, `"stable"`).
- **Copilot managed settings** are delivered by MDM, by the server (`copilot/managed-settings.json` in the org's `.github-private` repo), or by a file. Precedence: MDM, then server, then file, then user. They override device policies.
  - `permissions.allow` / `ask` / `deny` (regex shell rules; a non-empty `deny` forces the Copilot harness), `permissions.defaultMode`, `permissions.disableBypassPermissionsMode`, `permissions.disableAssistedPermissionsMode`.
  - `allowedMcpServers` / `deniedMcpServers`, `sandbox`, `model`, `fusionTier`, `enabledPlugins`, `remoteControl` (`disabled` / `requireSSO` / `enabled`).
  - `vscode.allowedHarnesses` (file or MDM only). Without it, Claude and Codex are disabled whenever managed settings apply.
  - `strictPluginOnlyCustomization` accepts `true` or a list that can include `"extensions"` (1.146), so it can block extension-contributed customizations.
  - Sources: https://code.visualstudio.com/docs/enterprise/manage-ai-settings, https://docs.github.com/en/copilot/reference/enterprise-managed-settings-reference
- **GitHub org/enterprise policies that apply to VS Code:** "Configure models", "Configure custom models", "MCP servers in Copilot", "Restrict MCP access to registry servers", "Editor preview features", "Content exclusion".

**CONFLICT**
- Content exclusion: the concepts page lists VS Code "Chat and agent" as Supported, while older how-to pages say Agent mode is unsupported.

**NOT VERIFIED**
- Whether `vscode.lm` model availability follows the org's model policies.
- How `remoteControl` affects external AHP clients.

## 9. UI building blocks (brief)
- **Editor windows:** tree views, webview views and panels, and custom editors are all stable. The guidance says "Only use webviews when absolutely necessary" and recommends pairing a tree view for lists with a webview for detail. https://code.visualstudio.com/api/ux-guidelines/webviews
- **The Agents window won't host your views.**
  - An extension with code runs there only if it declares `"capabilities": {"agentsWindow": {"supported": true}}`, is on the product allowlist `sessionsWindowAllowedExtensions`, or the user overrides it with `extensions.supportAgentsWindow`.
  - It has no Activity Bar, Status Bar, debugging or walkthroughs. Source says "the sidebar and panel only host views of the sessions window".
  - Docs: https://code.visualstudio.com/docs/agents/run/agents-window-configuration; source: `extensionManifestPropertiesService.ts`.
- **Proposed in-chat surfaces:** `chatResources` (shows a resource, e.g. in a custom editor, in a chat's Artifacts pill), `chatArtifactIntegrations`, `chatOutputRenderer`, `chatStatusItem`.

---

## Things a third-party extension cannot do today
- Start a Copilot agent session through a stable, documented API with a chosen prompt, agent, model and working directory. Only internal commands exist, and `chat.open` drives one focused widget with no working directory.
- List or read Copilot's local, Agent Host, CLI or cloud sessions, or subscribe to their progress, approval or question state, through any VS Code extension API (stable or proposed).
- Contribute its own session type or register an agent host in a Marketplace build: `chatSessions` and `registerRemoteAgentHost` are proposed and allowlisted.
- Use any proposal above in a Marketplace-published extension without Microsoft adding it to `product.json`.
- Hand off sessions or trigger cloud or Dev Container handoff through an API, or hand a Copilot or Claude session onward at all.
- Integrate as a chat participant in Copilot-harness sessions.
- Show views (tree or webview) in the Agents window, or run any code there without the `agentsWindow` declaration or user enablement.
- Make extension tools work in Copilot sessions after the contributing window disconnects, or skip the generic confirmation for extension tools.
- Have prompt files (`*.prompt.md`) or `handoffs` / `agents` frontmatter honored in Copilot-harness sessions.

The only non-proposed way to control native Copilot sessions is to act as an external AHP client of a host, for example one your extension starts with `code agent host`. The protocol is documented; using it against the editor's own local host relies on undocumented details. The protocol is still evolving, and enterprise policy (`remoteControl`, harness and sandbox rules) may constrain it.
