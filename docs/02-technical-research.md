# Technical research

This document is the single reference for what VS Code, GitHub Copilot, the Agent Host Protocol (AHP) and the Microsoft Copilot SDK can and cannot do for co-team, as found on 2026-11-27/28. It consolidates the four research notes in [research-notes/](research-notes/README.md) (`vscode-extension-apis.md`, `agent-host-protocol-and-landscape.md`, `agent-host-protocol-client-capabilities.md`, `copilot-sdk-and-cli.md`) and the read-only checks in `design-report.md` section 0, keeping their API names, setting keys, commands, versions and URLs exactly. Other documents cite external facts from here instead of restating them. It answers PRD item 31.2; the decisions built on these facts are in the [ADRs](adr/README.md), and feasibility per capability is in [03](03-capability-feasibility-matrix.md).

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

**How to read the labels.** Every claim carries a label from [README](README.md#labels-on-claims-about-external-technology) and was checked on 2026-11-28; in tables the date is in the label column's heading. The notes' "VERIFIED" becomes **Documented** (read in official docs, the published spec or open source, never run by us); "PROPOSED", preview and experimental become **Experimental**; "NOT VERIFIED", "not found" and conflicts become **Unverified**; confirmed absence is **Unsupported**. **Documented (source only)** marks a fact read only in source code: it exists, but nobody has promised it. **Verified by run** marks only what the proof of concept's runs showed (the first host start, run `20261129T145444Z-P0-4`, and the failed signed-in run `20261129T171145Z-P0-6`, both 2026-11-29), with that date and run id; facts read on 2026-11-29 carry that date. Short source forms follow the AHP follow-up note: `AHP:` is `https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/` and `VSC:` is `https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/`. Where a note gave no URL, the source is named as the note named it.

**Versions checked**

| Component | Version | Released | Related releases | Label (checked 2026-11-28) |
|---|---|---|---|---|
| VS Code Stable | 1.148 | 2026-11-25 | Weekly cadence: 1.147 (2026-11-18), 1.146 (2026-11-11), 1.145 (2026-11-04), 1.144 (2026-10-28); 1.129 (2026-07-15) | Documented |
| VS Code on the development machine | 1.148.0 (commit `661626d0e7`) since 2026-11-29, installed from the signed installer the updater had downloaded; before that 1.142.0 with 1.148.0 staged but not applied | | Preflight P0, 2026-11-28 and 2026-11-29 (local read-only checks; [poc/README.md](../poc/README.md#first-host-start-2026-11-29)); the notes disagreed (1.142.0 and 1.144.1) | Documented (local read-only check) |
| Copilot Chat extension, now `microsoft/vscode/extensions/copilot` | 0.77.0, engine `^1.149.0` | | `microsoft/vscode-copilot-chat` archived, last push 2026-05-20 | Documented |
| AHP specification | 1.1.0 | 2026-11-12 | 1.2.0 is a draft and the site warns that breaking changes are expected; v1.0 was announced in VS Code 1.144; 1.1.0 was announced in the 1.148 notes | Documented |
| AHP TypeScript client `@microsoft/agent-host-protocol` | 1.1.0 | 2026-11-12 | 0.2.0 (2026-05-28, first npm publish), 0.9.0 (2026-08-28), 1.0.0 (2026-10-02) | Documented |
| AHP .NET client `Microsoft.VisualStudioCode.AgentHostProtocol` | 1.1.0 | 2026-11-13 | Targets net8.0 and netstandard2.0 | Documented |
| AHP wire types inside VS Code | Pinned via `.ahp-version` to commit `1928cd4e` | | Generated from the AHP repo by `scripts/sync-agent-host-protocol.ts` | Documented (source only) |
| Microsoft Copilot SDK, Node `@microsoft/copilot-sdk` | 2.0.4 (`latest`) | 2026-11-27T13:21Z | 2.0.5-preview.2 (`prerelease`, 2026-11-28T01:09Z); stable 2.0.0 (2026-11-17), 2.0.1 (11-18), 2.0.2 (11-24), 2.0.3 (11-25); GA since 2026-06-02 | Documented |
| Microsoft Copilot SDK, .NET `Microsoft.Copilot.SDK` | 2.0.4 | Not researched | Targets net10.0 and netstandard2.0 | Documented |
| Deprecated SDK packages `@github/copilot-sdk` and `GitHub.Copilot.SDK` | 1.0.34 | | Deprecated in favour of the Microsoft packages | Documented |
| SDK wire protocol | `SDK_PROTOCOL_VERSION = 4` | | Must match the runtime server | Documented |
| Copilot runtime pinned by SDK 2.0.4 | `COPILOT_CLI_VERSION = "1.0.118-2"` | | npm metadata `copilotRuntime`/`copilotCliVersion` 1.0.118-2 | Documented |
| Copilot runtime in VS Code's agent host | `@microsoft/copilot-sdk` 2.0.0-preview.2, runtime 1.0.113-1 | [vscode PR #348894](https://github.com/microsoft/vscode/pull/348894) merged 2026-11-18 | Kept out of process with `forSpawnedStdio` | Documented |
| Copilot CLI | 1.0.117 (`latest`) | 2026-11-27 | 1.0.118-2 (`prerelease`) | Documented |
| Visual Studio 2026 | 18.12 | 2026-11-10 | Copilot Chat "runs on the Microsoft Copilot SDK" | Documented |

## Current VS Code capabilities

### Platform changes that affect everything

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Releases are weekly; current Stable is 1.148 (2026-11-25). The note read 1.129 and 1.144 to 1.148 in full. | Documented | VS Code release notes, e.g. https://code.visualstudio.com/updates/v1_148 |
| Agents run in a separate process, the Agent Host, which runs harnesses (Copilot, Claude, Codex) outside the extension host and speaks AHP. | Documented | https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture |
| Timeline: the Agent Host arrived opt-in in 1.129 (`chat.agentHost.enabled`); 1.130 was "progressively rolling it out"; in 1.143 "The Copilot harness is now the default for new sessions… These sessions run through the Agent Host"; in 1.145 Copilot harness sessions "keep running in the background" and are reachable from the editor and the Agents window; 1.146 deprecated the Local harness; 1.148 released AHP 1.1.0. | Documented | https://code.visualstudio.com/updates/v1_129, https://code.visualstudio.com/updates/v1_130, https://code.visualstudio.com/updates/v1_143, https://code.visualstudio.com/updates/v1_146, https://code.visualstudio.com/updates/v1_148 |
| The Copilot harness runs the Copilot SDK inside the Agent Host; its sessions survive closing the window as long as the desktop app keeps running. | Documented | https://code.visualstudio.com/docs/agents/concepts/agent-host |
| The Local harness (the old agent loop inside the extension host) is deprecated; removal is planned for February 2027. | Documented | https://code.visualstudio.com/docs/agents/run/move-to-copilot, https://code.visualstudio.com/docs/copilot/agents/copilot-cli |
| Admin fallbacks: `vscode.temporaryDefaultToLocalHarness` (from 1.142, removed February 2027) and `vscode.temporaryAllowLocalHarness` (from 1.143); device policy `ChatEditorPreferCopilotHarness`. | Documented | https://code.visualstudio.com/docs/agents/run/move-to-copilot |
| Chat participants are deprecated and "are not supported in the Copilot harness". | Documented | https://code.visualstudio.com/api/extension-guides/ai/chat |
| The Copilot Chat extension's code moved into the VS Code repository (`extensions/copilot`, v0.77.0); `microsoft/vscode-copilot-chat` is archived. | Documented | `microsoft/vscode` on `main`, commit `adf84acb` |
| The former background-agents page (`/docs/copilot/agents/background-agents`) now serves "Choose an agent harness". | Documented | VS Code docs |

### Session control from an extension

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| The stable `vscode.chat` namespace contains only `createChatParticipant`. There is no stable way to start, observe, message, cancel or reveal a session. | Unsupported | `vscode.d.ts` on `main` |
| The Built-in Commands page lists only `vscode.editorChat.start` for chat. | Documented | https://code.visualstudio.com/api/references/commands |
| `workbench.action.chat.open` is an internal command, not a contract. Arguments (`IChatViewOpenOptions` in `src/vs/workbench/contrib/chat/browser/actions/chatActions.ts`): `query` (required; a bare string also works), `isPartialQuery`, `toolIds`, `previousRequests`, `attachScreenshot`, `attachFiles`, `attachHistoryItemChanges`, `attachHistoryItemChangeRanges`, `mode` ("The mode ID or name"), `modelSelector` (throws if no model matches), `blockOnResponse` (resolves on completion, error or pending confirmation and returns the confirmation info), `toolsInclude`, `toolsExclude`, `preserveInput`. | Documented (source only) | `chatActions.ts` |
| `workbench.action.chat.open` always acts on the last-focused chat widget (`widgetService.lastFocusedWidget` / `revealWidget()`) and has no working-directory, harness, worktree or session-resource parameter, so it cannot run sessions concurrently. While the Agents view is active it refuses with "Ask and Edit modes and chat participants are not available while the Agents view is enabled." | Documented (source only) | `chatActions.ts` |
| Other internal commands: `workbench.action.chat.newChat`; `workbench.action.newChatWindow` with `{mode, query, auxiliary}` (the query is placed in the input, not sent). | Documented (source only) | VS Code source |
| Per session type, VS Code registers `workbench.action.chat.openSessionWithPrompt.<type>` `{resource, prompt, attachedContext}` (sends to an existing session and waits), `workbench.action.chat.openNewSessionEditor.<type>` and `...openNewSessionSidebar.<type>` `{prompt, attachedContext, initialSessionOptions, sessionToolIds, importConversation}` (return the new session URI), and `...openNewChatSessionInPlace.<type>`, `...openNewChatSessionExternal.<type>`. Copilot itself calls `workbench.action.chat.openSessionWithPrompt.copilotcli`. | Documented (source only) | `chatSessions.contribution.ts` |
| Session type ids in source: `agent-host-copilotcli`, `agent-host-claude`, `agent-host-codex`. Copilot's `package.json` also contributes `copilotcli` (legacy, behind `github.copilot.chat.cli.legacyProvider.enabled`) and `copilot-cloud-agent`. | Documented (source only) | VS Code source |
| `workbench.action.chat.openSessionInEditorGroup`, `...openSessionInNewEditorGroup` and `...openSessionInNewWindow` take internal `IAgentSession` context objects. | Documented (source only) | VS Code source |
| The documented way to control sessions is AHP: the docs describe building a client that will "monitor progress, review changes, approve tool calls, cancel work, and contribute tools". | Documented | https://code.visualstudio.com/docs/agents/concepts/agent-host |
| Whether a `query` sent through `chat.open` lands in a Copilot-harness session or a Local one; whether `openNewSessionEditor.agent-host-copilotcli` is actually registered. | Unverified | |

### Proposed APIs

All of these are proposals: usable only in Insiders or development builds, and only by extensions the product allows. Dates are git commit dates; the release each first shipped in is Unverified.

| Proposal | What it offers | Label (checked 2026-11-28) |
|---|---|---|
| `chatSessionsProvider` (since 2025-07-17) | `chat.createChatSessionItemController(type, refreshHandler)` (replaces the deprecated `registerChatSessionItemProvider`); the controller has `items`, `createChatSessionItem`, `newChatSessionItemHandler`, `forkHandler`, `getChatSessionInputState`, `resolveChatSessionItem`, `createChatSessionInputState`. `ChatSessionItem` has `resource`, `label`, `status` (`Failed` / `Completed` / `InProgress` / `NeedsInput`), `archived`, `timing`, `changes`, `badge`, `metadata`. `chat.registerChatSessionContentProvider(scheme, provider, defaultChatParticipant, capabilities)` returns a `ChatSession` with `history`, `activeResponseCallback` and `requestHandler`; the extension supplies the request handler, i.e. its own agent loop or a proxy. Provider side only: an extension cannot list or observe other providers' sessions. | Experimental |
| `chatSessions` contribution point | Requires the proposal (`isProposedApiEnabled(ext, 'chatSessionsProvider')`). Fields `type`, `name`, `displayName`, `when`, `capabilities` (including `supportsHandOffs`), `commands`, `canDelegate`, `customAgentTarget`, `requiresCustomModels`. Not on the contribution-points page. In the installed 1.144.1 `product.json`, only `GitHub.copilot-chat`, `GitHub.vscode-pull-request-github` and `openai.chatgpt` may use it. | Experimental |
| `remoteAgentHost` (2026-11-17, in `release/1.148`) | `vscode.chat.registerRemoteAgentHost({name, address, connectionToken})`: VS Code's Agents window and editor windows connect to *your* AHP host and list its sessions, the same as the user choosing "Add Remote Agent Host…". Gives the extension no access to sessions or messages. | Experimental |
| `agentSessionsWorkspace` (2026-01-26) | `workspace.isAgentManaged` only. | Experimental |
| `chatSessionCustomizationProvider` (2026-03-27) | Not detailed in the notes. | Experimental |
| `remoteCodingAgents` | An empty placeholder. | Experimental |
| `chatParticipantPrivate` | `window.activeChatPanelSessionResource` / `onDidChangeActiveChatPanelSessionResource`, `chat.onDidDisposeChatSession`; allowed only for Copilot. | Experimental |
| `chatDebug` | `chat.onDidReceiveChatDebugEvent`, `registerChatDebugLogProvider` ("Only one provider can be registered at a time"); allowed only for Copilot. | Experimental |
| `chatPromptFiles` (2026-01-09) | `registerCustomAgentProvider`, `registerInstructionsProvider`, `registerPromptFileProvider`, `registerSkillProvider`, `registerHookProvider`; readers `getCustomAgents`, `getInstructions`, `getSkills`, `getSlashCommands`, `getHooks`, `getPlugins`. | Experimental |
| `chatHooks` (2026-02-04) | Not detailed in the notes. | Experimental |
| `mcpServerDefinitions` | `lm.mcpServerDefinitions`; `lm.startMcpGateway()` exposes MCP servers over localhost HTTP for external agent processes. | Experimental |
| `languageModelProxy` | `lm.getModelProxy()` returns `{uri, key}`; allowed only for `openai.chatgpt`. | Experimental |
| `languageModelToolSets` contribution | Tool sets. | Experimental |
| In-chat surfaces | `chatResources` (shows a resource in a chat's Artifacts pill), `chatArtifactIntegrations`, `chatOutputRenderer`, `chatStatusItem`. | Experimental |

Requests for read access went nowhere: issue #327671 (read `ChatSessionStatus`) was closed "not planned" by a bot on 2026-09-27; #318855 (session observation API) is open with no maintainer reply (Documented, checked 2026-11-28).

### Rules for proposed APIs

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Extensions "should not publish extensions using the proposed API on the Marketplace"; proposals are available only in Insiders; enable them with `enabledApiProposals` plus `--enable-proposed-api=<id>` or the argv.json `enable-proposed-api` entry. Proposed APIs are "only available in Insiders distribution and should not be used in published extensions". | Documented | https://code.visualstudio.com/api/advanced-topics/using-proposed-api |
| vsce refuses to publish with "Extensions using unallowed proposed API … can't be published to the Marketplace. Use --allow-proposed-apis <APIS...> or --allow-all-proposed-apis to bypass." | Documented (source only) | `vscode-vsce/src/publish.ts` |
| At runtime (`extensionsProposedApi.ts`) the `product.json` entry `extensionEnabledApiProposals` always wins; otherwise, unless VS Code runs from source, in extension development mode on a non-Stable build, or with `--enable-proposed-api`, the extension's proposals are cleared and it logs "CANNOT USE these API proposals". | Documented (source only) | `extensionsProposedApi.ts` |
| The installed Stable 1.144.1 allowlists 66 extensions; third-party examples include `openai.chatgpt`, `FoundryLocal.foundry-local-chat`, `TeamsDevApp.ms-teams-vscode-extension`. No public process for being added was found. | Documented (allowlist); Unverified (process) | Installed `product.json` |
| Consequence: a Marketplace-published third-party extension cannot rely on any proposal above unless Microsoft allowlists it. | Documented | As above |

### Stable APIs to build on

| API | Facts | Label (checked 2026-11-28) | Source |
|---|---|---|---|
| Chat Participant API `chat.createChatParticipant` | Stable but documented as deprecated and not supported in the Copilot harness; works only with the Local harness. | Documented | https://code.visualstudio.com/api/extension-guides/ai/chat |
| Language Model API `lm.selectChatModels`, `onDidChangeChatModels` | Consent is an authentication dialog, so call from a user action; no numeric rate limits published; VS Code shows users each extension's request usage; system messages are not supported; Copilot registers the vendors `copilot`, `copilotcli` and `anthropic`. | Documented | `vscode.d.ts` |
| Language Model Chat Provider `lm.registerLanguageModelChatProvider`, contribution `languageModelChatProviders` | Admins can block it with the "Bring Your Own Language Model Key" policy; these models reach the Agent Host only with `chat.agentHost.byokModels.enabled` (Experimental, off by default). | Documented | `vscode.d.ts` |
| Language Model Tools `lm.registerTool`, `lm.tools`, `lm.invokeTool`, contribution `languageModelTools` | A generic confirmation is always shown for extension tools; in the Copilot harness a tool works only while the contributing extension is enabled in that window and the window stays connected; policy `ChatAgentExtensionTools` (`chat.extensionTools.enabled`) can turn them off. | Documented | `vscode.d.ts` |
| MCP `lm.registerMcpServerDefinitionProvider`, contribution `mcpServerDefinitionProviders` | Stable. | Documented | `vscode.d.ts` |
| Static contribution points `chatAgents` (`path`, `when`, `sessionTypes`), `chatInstructions`, `chatPromptFiles`, `chatSkills` | Stable and documented; no proposal check in `chatPromptFilesContribution.ts`. `chatPlugins` exists in source, undocumented. The Agents window treats these, `languageModelTools` and `mcpServerDefinitionProviders` as reasons to enable an extension there. Whether extension-contributed `chatAgents`/`chatSkills` reach Copilot-harness sessions is Unverified. | Documented | Contribution-points page; VS Code source |
| Not established | Whether `vscode.lm` calls are billed in AI credits; whether `vscode.lm` model availability follows the organization's model policies; the releases in which the chat-provider and MCP-provider APIs were finalized. | Unverified | |

### UI building blocks and the Agents window

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Tree views, webview views and panels, and custom editors are stable. Guidance: "Only use webviews when absolutely necessary"; pair a tree view for lists with a webview for detail. | Documented | https://code.visualstudio.com/api/ux-guidelines/webviews |
| The Agents window opens with `code --agents` or "Chat: Open Agents window" and shows external sessions from Copilot CLI, the GitHub Copilot app, Claude Code and Codex, controlled by `chat.agentSessions.showExternal`. | Documented | https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions |
| Extension code runs in the Agents window only if it declares `"capabilities": {"agentsWindow": {"supported": true}}`, is on the product allowlist `sessionsWindowAllowedExtensions`, or the user overrides with `extensions.supportAgentsWindow`. The window has no Activity Bar, Status Bar, debugging or walkthroughs; "the sidebar and panel only host views of the sessions window". | Documented | https://code.visualstudio.com/docs/agents/run/agents-window-configuration; `extensionManifestPropertiesService.ts` |

### Worktrees and handoff in VS Code

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| The Agents window offers "New Worktree", defaulted by `sessions.useWorktree` (Insiders). A worktree starts from committed files on the base branch; uncommitted and untracked files are not copied. | Documented | https://code.visualstudio.com/docs/agents/run/worktrees |
| Chat-view worktrees are experimental, Insiders only, single Git folder. Dev Container sessions don't offer worktrees. | Experimental | As above |
| "Merge Changes" in the Agents window merges a worktree branch back; "Chat: Open Worktree Cleanup" commits non-ignored changes and removes the folders; deleting a session removes its worktrees; a fork reuses the original worktree. | Documented | As above; https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions |
| Worktree path and branch naming are not documented. Agent-side tools `isolate_session` and `set_workspace` exist in source. | Unverified (naming); Documented (source only) (tools) | As above |
| Handoff exists only from Local, through the Session Target dropdown, to Copilot, Claude or Codex; Copilot, Claude and Codex sessions "can't hand off to another harness or to a cloud session". | Documented | VS Code docs |
| Cloud sessions are experimental (`chat.agentHost.cloudSandbox.enabled`) and for GitHub-backed repositories only. Related settings: `chat.agentHost.devContainer.handoff.enabled`, `chat.agentHost.moveChats.enabled`. | Experimental | VS Code docs |
| No documented extension API or command triggers worktrees or handoff; only the internal per-type commands or AHP `createSession` with `workingDirectories`. | Unsupported | |

### What a third-party extension cannot do today

All Unsupported (checked 2026-11-28), from `vscode-extension-apis.md`:

- Start a Copilot agent session through a stable, documented API with a chosen prompt, agent, model and working directory.
- List or read Copilot's local, Agent Host, CLI or cloud sessions, or subscribe to their progress, approval or question state, through any extension API, stable or proposed.
- Contribute its own session type or register an agent host in a Marketplace build (`chatSessions` and `registerRemoteAgentHost` are proposed and allowlisted).
- Use any proposal in a Marketplace-published extension without Microsoft adding it to `product.json`.
- Hand off sessions or trigger cloud or Dev Container handoff through an API, or hand a Copilot or Claude session onward at all.
- Integrate as a chat participant in Copilot-harness sessions.
- Show views in the Agents window, or run code there without the `agentsWindow` declaration or user enablement.
- Make extension tools work in Copilot sessions after the contributing window disconnects, or skip the generic confirmation for extension tools.
- Have prompt files (`*.prompt.md`) or `handoffs` / `agents` frontmatter honoured in Copilot-harness sessions.

The only non-proposed way to control native Copilot sessions is to act as an external AHP client of a host, for example one started with `code agent host` (Documented, checked 2026-11-28).

## Copilot integration mechanisms

PRD 22.2 asks for integration approaches to be investigated in a fixed order. Each is evaluated below; the decisions are recorded in [ADR 0001](adr/0001-integration-route.md) and [ADR 0002](adr/0002-built-in-host-binding.md).

| PRD 22.2 rank | Mechanism | Label (checked 2026-11-28) | What the research found | Use in co-team |
|---|---|---|---|---|
| 1. Supported integration with native Copilot sessions | VS Code extension API for sessions | Unsupported | Stable `vscode.chat` has only `createChatParticipant`; nothing creates, lists, observes or steers sessions ([above](#session-control-from-an-extension)). | Not used: it does not exist. |
| 1 (proposed) | `chatSessionsProvider`, `remoteAgentHost` | Experimental | Allowlisted, Insiders only, refused by vsce; `chatSessionsProvider` needs our own request handler, i.e. our own agent loop. | Not used: cannot be published, and the content provider would mean a competing harness. |
| 2. Supported AHP integration | AHP client of a dedicated host started with `code agent host` | Documented | Open, MIT, spec 1.1.0, official clients; the documented CLI starts a standalone host on localhost behind a connection token; same Copilot harness as native chat ([AHP](#agent-host-protocol)). | **Primary route** ([ADR 0001](adr/0001-integration-route.md)). |
| 2 | AHP client of VS Code's built-in host through its local endpoint | Documented (source only) | Endpoint published unconditionally, described only in `LOCAL_ENDPOINT.md` with no stability statement; version 1 discovery entries are already ignored by readers. Its sessions are the native ones. | **Opt-in binding**, off by default, labelled experimental, tested in the proof of concept ([ADR 0002](adr/0002-built-in-host-binding.md)). |
| 2 | Our own AHP host, or SDK sessions republished with `startAhpHost` | Experimental (`startAhpHost` is preview) | VS Code attaches to such a host through settings or a proposed API and then pushes the user's GitHub credentials to it. | Not used for now. |
| 3. Supported Copilot SDK integration | Copilot SDK v2 with a spawned runtime (`RuntimeConnection.forSpawnedStdio`) | Documented | GA, MIT, embeds the same runtime, most enforceable control (structured permission requests, pre-tool hooks, credit budgets); v2 shipped 2026-11-17 with heavy churn; its sessions are not known to appear in native chat ([SDK](#copilot-sdk)). | **Fallback** behind the same provider port, kept passing contract tests, shipped only if needed ([ADR 0001](adr/0001-integration-route.md)). |
| 3 | Copilot SDK in-process default (`RuntimeConnection.forDefault`, `forInProcess`) | Documented | No crash isolation: a runtime panic ends the host process; shared `process.env`; native load failures reported; VS Code itself keeps the runtime out of process. | Not used. |
| 4. Other documented mechanisms | Copilot CLI ACP server `copilot --acp` ([docs](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server)) | Experimental | "Public preview and subject to change"; single client, stdio by default or `--port <n>`; options fixed at launch; interactive slash commands do not run; `/fleet` cannot be combined with it; Copilot CLI is under a proprietary licence. | Not used: one client per process and no multi-session control. |
| 4 | Internal VS Code commands (`workbench.action.chat.open`, `workbench.action.chat.openSessionWithPrompt.<type>` and siblings) | Documented (source only) | Not a contract; act on the last-focused widget; no working-directory or harness parameter. | Not used: PRD 22.2 forbids relying on undocumented internals without documented risk and approval, and they cannot run concurrent sessions. |
| 4 | Session deep links (`agent-host-session://<provider>/<rawSessionId>`, `<productUrlProtocol>://agents/agent-host-session/...`) | Documented (source only) | Built by session tools as `openLink`; OS URL-handler registration in Stable is Unverified. | Evaluated in E7 for "open in native chat"; not relied on before then. |
| 4 | Remote-agent-host settings `chat.remoteAgentHosts` (Agents window) and `chat.workspaceRemoteAgentHosts` (editor windows) | Experimental | VS Code attaches to an AHP host and lists its sessions; "connected hosts receive your GitHub credentials"; editor-window form needs a trusted workspace. | Used so native chat can attach to our dedicated host (MVP-28), tested in E7. |
| 4 | Chat participants | Documented (deprecated) | Not supported in the Copilot harness. | Not used. |
| 4 | Language Model API `lm.selectChatModels` | Documented | Raw model access without system messages. | Not used: it would mean our own agent loop; PRD 22.2 forbids falling back to a raw model API. |
| 4 | Language model tools `lm.registerTool` | Documented | Work only while the contributing window is connected; generic confirmation always shown. | Not used: our tools must work with no window open. |
| 4 | MCP servers declared as plugin children or in `.agent.md` frontmatter (`mcp-servers`), or through `lm.registerMcpServerDefinitionProvider` | Documented | Standard tool channel for any harness. | Fallback for our tools if AHP client tools fail (E8). |
| 4 | Static contribution points `chatAgents`, `chatInstructions`, `chatSkills` | Documented; reach into Copilot-harness sessions Unverified | Content is per extension, not per organization or session; `strictPluginOnlyCustomization` can list `"extensions"` to block them. | Not used for role delivery. |
| 4 | Copilot CLI non-interactive mode (`-p`, `--output-format=json`) | Documented | JSONL schema documented only for `workflow.result`; proprietary licence. | Not used. |
| 4 | Copilot cloud agent tasks API | Experimental (public preview) | Remote execution as pull requests. | Not used: remote execution is deferred by PRD 27. |

### How the routes differ

PRD 21.1 and 22.2 ask where SDK-managed sessions differ from native ones. "Built-in" and "dedicated" are the two AHP bindings defined in the [glossary](README.md#glossary).

| Aspect | Built-in host (AHP) | Dedicated host (AHP) | Copilot SDK, spawned runtime |
|---|---|---|---|
| Same sessions as native chat | Yes, these are the native sessions (Documented, source only) | No; VS Code can attach to the host through settings (Experimental) | No; whether they appear as external sessions is Unverified |
| Harness | The Copilot runtime via the Copilot SDK inside the host (Documented) | Same (Documented) | Same runtime, embedded by us (Documented) |
| Authentication | Per-connection `authenticate` with a GitHub token (Documented); whether a second client can ride the workbench's ambient token is Unverified | Same (Documented) | Token sources in a fixed priority (Documented); reusing VS Code's token is Unverified |
| Enterprise managed settings | Whatever the editor's host applies; how it fetches them was not researched (Unverified) | Whether a standalone host enforces them is Unverified | Opt-in by the host app via `github.fetchManagedSettings` (Documented) |
| Role instructions | Custom agent per message; no system-prompt field (Documented) | Same (Documented) | `systemMessage`, `instructions.organizationText`, `agents.definitions` (Documented) |
| Confirmation detail | Raw `toolInput`, `edits`, option ids (Documented) | Same (Documented) | Structured request kinds with command text, paths and URLs (Documented) |
| Who can answer confirmations | Any attached client; arbitration unspecified (Documented; arbitration Unverified) | Same, but only clients we let connect | Our handler only (Documented) |
| Durability | Ends when the app quits: "keep the application running" (Documented) | Separate process that outlives windows (Documented); detaches unless `--foreground`, and `--idle-timeout` unset means it never ends itself (CLI help of 1.142.0 and of 1.148.0); with `--foreground` it stays the starter's child and a process-tree kill ends it and its server (Verified by run, 2026-11-29) | Ends with our process; `resumeSession` afterwards (Documented) |
| Usage data | Tokens only (Documented) | Tokens only (Documented) | Per-call cost multiplier, checkpoints, credit budget (Documented) |
| Models | Per message `Message.model`; host default otherwise (Documented) | Same (Documented) | `listModels()`, `policy.allowedModels` set by the host app (Documented) |
| Billing | AI credits; Copilot CLI and "third-party coding agents" both consume credits (Documented); any per-route difference is Unverified | Same | Same |
| Packaging | AHP TypeScript client about 2 MB, zero dependencies (Documented, npm) | Same, plus the `code` CLI | `@microsoft/copilot-sdk-win32-x64` is 217 MB unpacked, plus `koffi` FFI (Documented, npm) |
| Other harnesses later | Claude and Codex run in the same host (Documented; `chat.agentHost.codexAgent.enabled` defaults to false) | Same | Separate SDKs per vendor |

## Agent Host Protocol

### What it is

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| AHP is a published protocol owned by Microsoft, MIT-licensed ("Copyright © 2026 Microsoft"), versioned, with official clients in six languages. The repository holds `docs/`, `schema/` (JSON Schema 2020-12), `types/test-cases` and `clients/`; about 479 stars and 1,116 commits on main. | Documented | https://github.com/microsoft/agent-host-protocol, https://microsoft.github.io/agent-host-protocol/ |
| It is the multi-client session-sync layer above agent harnesses (Copilot SDK, Claude Agent SDK, Codex app-server): several clients (editor window, Agents window, browser, Copilot app, phone) attach to one session; sessions survive disconnects; concurrent edits are reconciled. | Documented | https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture, https://github.blog/engineering/engineering-principles/building-the-agent-host-protocol-for-sessions-that-continue-across-devices/ |
| It stays out of agent behaviour: "not the place to implement an agent loop"; it "should not enshrine a particular agent loop, harness, model provider, tool schema." | Documented | https://microsoft.github.io/agent-host-protocol/guide/doctrine |
| VS Code's Agent Host runs harness adapters implementing `IAgent`: `node/copilot/copilotAgent.ts` (Copilot SDK; bundled version from `IProductService.copilotVersions.sdk`), `node/claude/claudeAgent.ts` (Claude Agent SDK), `node/codex/codexAgent.ts` (Codex app-server). "VS Code's agent host works this way, built on the Copilot SDK"; AHP is "a separate, open protocol". | Documented | VS Code source `src/vs/platform/agentHost/`; https://commandline.microsoft.com/microsoft-copilot-sdk-2-0-github/ |
| GitHub runs a second, independent host written in Rust for its cloud and self-hosted hosts. Adopters: VS Code (client and reference host), the GitHub Copilot app as a client ("Experimental > Direct Connections", then "Environments > Add Agent Host Protocol Host"), github.com and GitHub Mobile through "GitHub environments" (preview). | Documented (Copilot app and GitHub environments: Experimental) | GitHub engineering blog above |
| Third parties are invited: "Because AHP is open, you can build clients that connect to an Agent Host". Listed third-party clients: AHPX, ahpc, WeChat AHP (a VS Code extension), ahpw. Listed hosts: pi-ahp, ahpd, hydra-ahp, AHP-ACP Gateway, AgentConnect. Samples: Rust `minimal-chat-host`, Rust `advanced-workspace-host`, web `ahp-chat`. | Documented | https://microsoft.github.io/agent-host-protocol/guide/implementations.html, https://github.com/microsoft/agent-host-protocol-samples |
| The Copilot CLI is not documented to speak AHP; its documented server protocol is ACP (`copilot --acp`). | Unverified (no documentation found) | |

### Versions, stability and client libraries

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| SemVer. The client offers `InitializeParams.protocolVersions`; the host picks one and returns `InitializeResult.protocolVersion`; a mismatch fails with `UnsupportedProtocolVersion` (-32005). Below 1.0, peers are compatible only within the same MINOR version. The spec and each client library release independently. | Documented | https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/docs/specification/versioning.md |
| Most 0.x client releases listed removals or renames (for example 0.5.0 flattened `SessionState` and removed session-level model and agent selection). 1.0 is less than two months old. | Documented | https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/clients/typescript/CHANGELOG.md |
| No long-term stability or deprecation-window commitment: "Breaking changes may still be necessary while the protocol is under active development", while core channels are marked Stable. | Unverified (conflict) | Doctrine page |
| Channel stability: 2 (Stable) Root, Session, Chat, Terminal, Telemetry, Resource watch; 1.2 (Release candidate) Changeset, MCP; 1.1 Annotations; 1 (Experimental) Canvas; 1.0 (Early development) TCP, Search, Automation. | Documented | Versioning spec |
| Official clients: Rust `ahp`, `ahp-types`, `ahp-ws`; TypeScript `@microsoft/agent-host-protocol` (`AhpClient` from `/client`, `WebSocketTransport` from `/ws`, plus a multi-host subpath); Kotlin `com.microsoft.agenthostprotocol:agent-host-protocol` (no transport); Swift `AgentHostProtocol`, `AgentHostProtocolClient`; Go `github.com/microsoft/agent-host-protocol/clients/go`; .NET `Microsoft.VisualStudioCode.AgentHostProtocol` (plus `.Abstractions`) 1.1.0, about 10K downloads. | Documented | https://www.nuget.org/packages/Microsoft.VisualStudioCode.AgentHostProtocol; the AHP repository |
| `@microsoft/agent-host-protocol` 1.1.0 has zero dependencies, is ESM, about 2 MB, and exports `./client`, `./ws` and `./hosts` (a `MultiHostClient` with reconnect supervision). Its client docs mention a server-initiated `resourceRequest` answered by `setServerRequestHandler`. | Documented | npm package metadata and docs (design-report section 0) |

### Transport and connection

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| JSON-RPC 2.0, transport-agnostic ("any reliable, ordered, bidirectional message stream"). WebSocket is the documented transport and "is what the VS Code implementation uses", one message per text frame. | Documented | AHP spec |
| Inside VS Code the workbench talks to the host over a local message port; remote connections use WebSocket; external local clients of the editor's own host use WebSocket over a Unix domain socket or Windows named pipe. Relay transports named in `AGENTS.md`: "Web PubSub" and "Mission Control". This describes the editor's host; for a host started with `code agent host`, see [Running a host](#running-a-host-code-agent-host). | Documented (source only) | `VSC:LOCAL_ENDPOINT.md`, `AGENTS.md` |
| Two authentication layers: a transport gate (the local endpoint requires `?tkn=<connectionToken>` and answers HTTP 403 otherwise) and a per-connection `authenticate` command ([Authentication](#authentication)). | Documented | AHP spec; `VSC:LOCAL_ENDPOINT.md` |
| `ping` runs both ways. The package types it as a client-to-server command with `result: null` ("Ping carries no payload in either direction; the response itself is the signal"); its `ServerCommandMap` (requests the server may send) lists only the `resource*` family and `createResourceWatch`. A 1.148.0 dedicated host nevertheless sends the client `{"id":<n>,"method":"ping","params":{"channel":"ahp-root://"}}` about every 10 s. `AhpClient` answers any server request it has no handler for with -32601; the package's way to answer is `AhpClient.setServerRequestHandler`. The host kept the connection while every ping got -32601 (minutes, in runs P0-6 and P0-8); the PoC now answers with a null result, which the host accepts: in run P0-11 it sent 59 pings over 10 minutes, every 10.0 s (10,000 to 10,016 ms), all 59 were answered with a null result and none with an error, and it kept the connection throughout. | Documented (types) for the shape; Verified by run, 2026-11-29 (`20261129T193715Z-P0-8`), for the host's requests; Verified by run, 2026-11-30 (`20261130T021254Z-P0-11`), for the null answer | `@microsoft/agent-host-protocol` 1.1.0 `dist/types/common/commands.d.ts` (`PingParams`), `common/messages.d.ts`, `dist/client/client.d.ts`; `poc/README.md` |

### State model and messages

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Channels are addressed by URI. Required: root `ahp-root://`, session `ahp-session:/<uuid>`, chat `ahp-chat:/<cid>`. Optional: terminal, changeset (`<sessionUri>/changeset/<id>` in VS Code), MCP, telemetry `ahp-otlp:`, resource watch, annotations, canvas, `ahp-tcp:`, `ahp-search:`, `ahp-automations://`, `ahp-automation-run:/<id>`. | Documented | AHP spec |
| `subscribe` returns a snapshot `{resource, state, fromSeq}`, followed by ordered `action` notifications carrying `serverSeq`. Pure reducers (`rootReducer`, `sessionReducer`, `chatReducer`, `terminalReducer`) are shared by host and client. | Documented | AHP spec |
| Clients send `dispatchAction` notifications with `clientSeq` and apply them optimistically; the host's echo carries `origin {clientId, clientSeq}` or a `rejectionReason`. Client-dispatched examples: `chat/turnStarted` (its side effect starts the agent), `chat/turnCancelled`, `chat/toolCallConfirmed`, `session/titleChanged`, `session/isArchivedChanged`, `root/configChanged`, `terminal/input`. | Documented | AHP spec |
| Server-only actions: `chat/delta`, `chat/responsePart`, `chat/turnComplete`, `chat/error`, `chat/toolCallStart`, `session/ready`, `root/agentsChanged`, `terminal/data`. | Documented | AHP spec |
| Commands: `initialize`, `ping`, `reconnect`, `subscribe`, `createSession`, `disposeSession`, `listSessions`, `fetchTurns`, `completions`, `authenticate`, `createResourceWatch`, `resource*`. Notifications: `root/sessionAdded`, `root/sessionRemoved`, `root/sessionSummaryChanged`, `auth/required`. | Documented | AHP spec |
| Extension points use `x-` prefixes and `_meta`. VS Code adds its own `vscode/*` RPCs (for example `vscode/importSession`, `vscode/stopBackgroundWork`), each gated by a `_meta` capability flag. | Documented (source only) | VS Code source |

### Session creation and configuration

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `CreateSessionParams`: `channel` (a session URI the client chooses, e.g. `ahp-session:/<uuid>`; an existing one returns `SessionAlreadyExists` (-32003)), `provider?` (harness id such as `'copilot'`, from `RootState.agents[].provider`; a 1.148.0 dedicated host lists `copilotcli`, Verified by run 2026-11-29, see [Conflicts](#conflicts-and-empty-searches)), `workingDirectories?` (more than one only if the agent advertises `multipleWorkingDirectories`; otherwise only the first is used), `config?`, `activeClient?` (claims the active-client role and registers tools; its `clientId` must match `initialize`), `progressToken?`. | Documented | `AHP:types/channels-session/commands.ts`, `docs/specification/session-channel.md` |
| Creation has no result interface (the doc example returns `null`). The host creates the session with `lifecycle: 'creating'`, then dispatches `session/ready` or `session/creationFailed`, then broadcasts `root/sessionAdded`; `subscribe` can be batched with `createSession` to get the snapshot. | Documented | As above |
| **On a 1.148.0 host a new `copilotcli` session stays provisional until its first turn.** Observed: `createSession` on `copilotcli:/<uuid>` answered `null` after 196 ms; the subscribe snapshot had `lifecycle: 'creating'`, status 1, one chat (`ahp-chat:/<uuid>` with a UUID of the host's, also `defaultChat`), our client in `activeClients` and the config values; then one `session/metaChanged` and, for about 147 s until the run was stopped, no `session/ready`, no `root/sessionAdded`, only pings; `listSessions` would not have listed it. Read in the installed host bundle (`resources\app\out\vs\platform\agentHost\node\agentHostMain.js`, minified): a session whose lifecycle is `creating` and whose default chat has no active turn and no turns is "idle provisional" (`_isIdleProvisional`); `getOverlaySessionSummaries` leaves such sessions out of the list; `session/ready` is dispatched at creation only for a session that is not provisional, otherwise when the session is materialised (with `_clearSessionProvisional`, `markSessionUsed`, `onSessionMaterialized`), which happens when the first turn is sent. The package's type definitions do not describe this; two source comments in it mention provisional sessions and materialisation (the session reducer on `session/ready`: "for provisional sessions the first turn can start before materialization completes"; the `progress` notification: "the first time a session of that provider is materialized"). That the first turn makes the session ready was then observed: in run `20261129T202203Z-P0-9` the provisional session's default chat was subscribed, the first turn sent to it, `session/ready` came 247 ms after `chat/turnStarted`, and after the turn `listSessions` listed exactly one session, ours. | Verified by run, 2026-11-29 (`20261129T193715Z-P0-8` up to the turn; `20261129T202203Z-P0-9` the turn and after); the rule first read in the host bundle (source, not documented); undocumented behaviour of this host version, a risk ([04](04-system-architecture.md#dedicated-host-binding-default), D37 and D45 in [00](00-overview-and-decisions.md)) | `poc/evidence/preflight/20261129T193715Z-P0-8/` (`operator-run-stopped.json`, `session-snapshot.json`), `poc/evidence/preflight/20261129T202203Z-P0-9/` (`session.json#ready`); the installed VS Code 1.148.0; `@microsoft/agent-host-protocol` 1.1.0 `src/types/channels-session/reducer.ts`, `src/types/channels-root/notifications.ts` |
| What a new session's snapshot carries on that host (same run): `customizations` with the user-level folder `%USERPROFILE%\.copilot\hooks` (hooks, enabled, loaded, writable) although the host ran with `COPILOT_HOME` in our own folder, the workspace's discovery folders (`.github`, `.claude`, `.agents` under the demo repository), our `copilot-home`'s agents, instructions and skills, built-in agents and skills, and a built-in `github-mcp-server` (state stopped, controlled by the setting `chat.agentHost.githubMcpServer.enabled`); `serverTools`: agent-feedback comment tools and VS Code's cross-session tools (`list_sessions`, `get_current_session`, `set_workspace`, `create_session`, `archive_chat`, `send_message`, `get_session_context`, `delete_session`, `isolate_session`); and the session's config schema (keys below, under "Not established"). | Verified by run, 2026-11-29 (`20261129T193715Z-P0-8`) | `poc/evidence/preflight/20261129T193715Z-P0-8/session-snapshot.json`, `session-config-schema.json` |
| Model and custom agent are chosen per message, not per session: `Message.model?: ModelSelection {id, config?}` and `Message.agent?: AgentSelection {uri}`, carried on `chat/turnStarted.message` or `createChat.initialMessage`; if absent, the host default model and provider default agent apply. `AgentSelection.uri` must match an `AgentCustomization.uri`. | Documented | As above; TypeScript client changelog |
| **There is no `systemPrompt` or `instructions` field anywhere.** Role instructions come from a custom-agent file selected per message. | Documented | AHP types |
| `resolveSessionConfig {provider?, workingDirectory?, config?}` on the root channel returns `{schema, values}`; `sessionConfigCompletions {property, query?, …}` fills properties marked `enumDynamic` (for example branch lists). Schema flags: `sessionMutable`, `chatMutable`, `readOnly`. | Documented | AHP types |
| VS Code host config keys (`VSC:common/sessionConfigKeys.ts`, Copilot mapping in `common/sessionConfigProperties.ts`): `isolation` (`'folder'` or `'worktree'`, host-owned, default `folder`; Copilot `target`: `workspace` / `worktree`); `branch` (base branch, host-owned; Copilot `baseBranch`, presented as `newBranch` for Copilot hosts); `autoApprove` (`default` / `assisted` / `autoApprove`; Copilot `approvalMode`: `manual` / `assisted` / `allow-all`, default `manual`, with read-only `availableApprovalModes` and `effectiveApprovalMode`); `permissions` ("Per-tool allow and deny lists"); `mode` (must include `interactive`; plan and autopilot mentioned in the doc comment). | Documented (source only) | `VSC:common/sessionConfigKeys.ts`, `common/sessionConfigProperties.ts` |
| Other keys: `sandboxEnabled`, `worktreeBranchPrefix`, `worktreeIncludeFiles`, `worktreeSymlinkFolders`, `worktreeFolders` (worktrees are "created on first send"), `pullRequestUrl`, `agentMerge`, `shellInitScripts`, `sensitiveEditLocations`. | Documented (source only) | As above |
| Not established: whether `autoApprove`, `mode` and `permissions` are `sessionMutable` on the Copilot provider; the exact shape of the `permissions` value; whether `mode` accepts `plan` on the Copilot provider. | Unverified | |
| The schema a 1.148.0 dedicated host returns for a new `copilotcli` session answers the shape part (not the behaviour): `isolation` (`folder`, `worktree`; default `worktree`; not session-mutable); `sandboxEnabled` (`default`, `on`, `off`; session- and chat-mutable); `autoApprove` (`default` "Manual permissions", `assisted`, `autoApprove` "Allow all"; default `default`; session- and chat-mutable); `permissions`, an object with `allow`, `deny` and `ask` lists of rule strings (`Tool(specifier)`, for example `Shell(npm run *)`, `Read(./src/**)`, `Mcp(server/tool)`; "Deny rules reject matching calls; ask rules require confirmation before allow rules or implicit defaults"; default `{allow: [], deny: []}`; session- and chat-mutable); `mode` (`interactive`, `plan`, `autopilot`; session- and chat-mutable); read-only `shellInitScripts`, `sensitiveEditLocations`, `availableApprovalModes`, `effectiveApprovalMode`, `vscode.modelConfiguration`; `branch` (dynamic enum); read-only `worktreeBranchPrefix`, `worktreeIncludeFiles`, `worktreeSymlinkFolders`, `pullRequestUrl`. Whether the harness enforces these values is still E5's question. | Verified by run, 2026-11-29 (`20261129T193715Z-P0-8`), schema only | `poc/evidence/preflight/20261129T193715Z-P0-8/session-config-schema.json` |
| Session URI form: the spec uses `ahp-session:/<uuid>`, while VS Code's link code treats backend URIs as `<provider>:/<rawSessionId>`, and the staged 1.148.0 CLI help of `agent stop` and `agent logs` gives the example `copilot:/<uuid>` (read 2026-11-28); use whatever the host returns. **A 1.148.0 dedicated host accepts `copilotcli:/<uuid>`**, `<provider>:/<uuid>` with the provider id it lists: in run `20261129T193715Z-P0-8` `createSession` on that address answered `null` after 196 ms and a subscribe to it returned the session. Earlier, in run `20261129T171145Z-P0-6`, it rejected a `subscribe` to `ahp-session:/<uuid>`, sent before `createSession` on that URI had answered, with -32001 "No agent for session" (row under [Running a host](#running-a-host-code-agent-host)). Whether it also accepts `ahp-session:/<uuid>` for `createSession` was not tried. The PoC keeps trying `copilotcli:/<uuid>`, `ahp-session:/<uuid>`, `copilot:/<uuid>` in that order and records which one the host accepts ([poc/README.md](../poc/README.md)). | Verified by run, 2026-11-29 (`20261129T193715Z-P0-8`) for `copilotcli:/<uuid>`; the package and CLI forms still a conflict between sources | `VSC:common/openSessionLink.ts`; `poc/evidence/preflight/staged-1.148.0-not-installed-help-only/`; `poc/evidence/preflight/20261129T171145Z-P0-6/`, `poc/evidence/preflight/20261129T193715Z-P0-8/` |

### Turns, steering and cancellation

All client-dispatchable (Documented, checked 2026-11-28; `AHP:types/channels-chat/actions.ts`):

| Action | Effect |
|---|---|
| `chat/turnStarted {turnId, startedAt, message, queuedMessageId?}` | Starts a turn |
| `chat/pendingMessageSet {kind:'steering'\|'queued', id, message}` | Steering is injected mid-turn; queued starts the next turn |
| `chat/pendingMessageRemoved {kind, id}`, `chat/queuedMessagesReordered {order}` | Edit the queue |
| `chat/turnCancelled {turnId, duration}` | Cancels; rejected if there is no active turn |
| `chat/turnResume {turnId}` | Only for the latest errored turn whose error is resumable |
| `chat/truncated` | Truncates history |

`steeringMessage` is deprecated.

### Tool confirmations

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `ToolCallStatus`: `streaming` → `pending-confirmation` → `running` / `auth-required` → `pending-result-confirmation` → `completed` / `cancelled`. Server actions `chat/toolCallStart {toolCallId, toolName, displayName, intention?, contributor?}`, `chat/toolCallDelta`, `chat/toolCallReady` (`invocationMessage`, `toolInput?`, `confirmationTitle?`, `riskAssessment?`, `edits?: FileEditCollection`, `editable?`, `confirmed?`, `options?: ConfirmationOption[]`). | Documented | `AHP:types/channels-chat/state.ts`, `actions.ts`, `docs/specification/chat-channel.md` |
| The client sees `toolName`, `displayName`, `intention`, `invocationMessage`, raw `toolInput` (`string \| ContentRef`), `edits` (before/after URIs plus `ContentRef`) and `riskAssessment {kind:'judge', status, reason, safety 0..1}`. There is **no dedicated command-line or file-path field** on a pending call; `BackgroundShellWork.command` exists only for background shells. | Documented | As above |
| Approve: `chat/toolCallConfirmed {turnId, toolCallId, approved:true, confirmed, editedToolInput?, selectedOptionId?}`. Deny: `{approved:false, reason:'denied'\|'skipped', userSuggestion?: Message, reasonMessage?, selectedOptionId?}`. Result gate: `chat/toolCallResultConfirmed {approved}`. Rejected unless the call is in `pending-confirmation`. | Documented | As above |
| `ConfirmationOption {id, label, kind:'approve'\|'deny', group?}`. `ToolCallConfirmationReason`: `not-needed`, `user-action`, `setting` (tells whether a setting auto-approved a call). VS Code encodes scoped grants as option ids: `allow-session-rules:<JSON rule array>`, `allow-always-rules:<JSON rule array>` (host-wide, persisted); rule examples `Shell(git *)`, `Mcp(server/tool)`, `WebFetch(pattern)`, `Read(...)`, `Edit(...)`. | Documented (option ids: source only) | `VSC:common/permissionRules.ts` |
| `SessionState.inputNeeded` mirrors pending confirmations as `toolConfirmation` entries; a client may answer by dispatching to the chat channel without subscribing to it. The client can set `autoApprove`/`approvalMode` and `permissions`, and read `effectiveApprovalMode`, `availableApprovalModes` and `confirmed: 'setting'`. Enterprise policy can remove `autoApprove` (`copilotApprovalPolicy.ts`). | Documented | AHP types; VS Code source |
| Multi-client arbitration is not specified. Because the reducer rejects confirmations once a call leaves `pending-confirmation`, the first accepted answer effectively wins (an inference). The exact option ids and labels the Copilot harness offers were not found. | Unverified | |

### Questions to the user

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| The server dispatches `chat/inputRequested {request: ChatInputRequest}`, also a response part of kind `inputRequest`. `ChatInputRequest {id, message?, url?, questions?: ChatInputQuestion[], answers?}`; question kinds `text`, `number`, `integer`, `boolean`, `single-select`, `multi-select`; options `{id, label, description?, recommended?}` plus `allowFreeformInput?`, `required?`, `defaultValue?`, `min`/`max`. | Documented | AHP types |
| Drafts sync with `chat/inputAnswerChanged {requestId, questionId, answer?}`; completion with `chat/inputCompleted {requestId, response:'accept'\|'decline'\|'cancel', answers?}`, rejected if `accept` lacks required answers. Answer states `draft`, `submitted`, `skipped`; mirrored into `inputNeeded` as `chatInput` entries. | Documented | AHP types |

### Status, usage and changes

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `SessionStatus` bitset: `Idle=1`, `Error=2`, `InProgress=8`, `InputNeeded=24` (includes the InProgress bit), `IsRead=32`, `IsArchived=64`. "`status & SessionStatus.InProgress` matches both ordinary in-progress turns and turns that are paused waiting for input." Session status comes from the default chat; `InputNeeded` and `Error` are promoted from any chat. | Documented | AHP types |
| Reading it: `status & 24 === 24` waiting for input; InProgress without the 16 bit running; `Idle` plus the last turn's `state` (`complete`, `cancelled`, `error`) finished; `Error` bit or `lifecycle: 'failed'` failed. | Documented | AHP types |
| `SessionSummary`: `resource`, `provider`, `title`, `status`, `activity?`, `origin?` (automation only), `project?`, `workingDirectories?`, `annotations?`, `createdAt`, `modifiedAt`, `changes? {additions, deletions, files}`, `chats?`, `defaultChat?`. `SessionState` adds `lifecycle` (`creating`/`ready`/`failed`), `creationError?`, `activeClients`, `serverTools?`, `config?`, `customizations?`, `changesets?`, `inputNeeded?`. | Documented | AHP types |
| `ChatState`: `status`, `activity?`, `modifiedAt`, `turns`, `activeTurn? {id, startedAt, message, responseParts, usage}`, `queuedMessages?`, `backgroundWork?` (shell or subagent), `provider?`, `workingDirectories?`, `interactivity?`. Turns `{id, startedAt?, duration?, message, usage, state: 'complete'\|'cancelled'\|'error'}`. Errors `ErrorInfo {errorType, errorCode?, message, stack?}`; `ErrorResponsePart.resumable`. The model in use is `message.model` or `usage.model`. | Documented | AHP types |
| `UsageInfo {inputTokens?, outputTokens?, model?, cacheReadTokens?, _meta?}` via `chat/usage`. **No premium-request or cost field**; `SessionModelInfo._meta.pricing` is only an example key. | Documented | AHP types |
| Changesets: catalogue entry `Changeset {label, uriTemplate (RFC 6570), changeKind, description?, capabilities?.review}` with variables none, `{turnId}`, or `{originalTurnId}`+`{modifiedTurnId}`; kinds `session`, `branch`, `uncommitted`, `turn`, `compare-turns`. `ChangesetState {status:'computing'\|'recomputing'\|'ready'\|'error', files: ChangesetFile[], operations?}`; each file `{id, edit: FileEdit, reviewed?, nonce?, status?}`. `invokeChangesetOperation {channel, operationId, target?}` returns `{message?, followUp?}`. | Documented (channel is Release candidate) | AHP types |
| VS Code's "Merge Changes" operation on the `branch` changeset of worktree sessions asks "Merge the worktree changes into the parent repository?…"; archiving a worktree session commits the worktree and removes it. VS Code also ships accept, discard, commit, pull-request, checkout and sync operation providers; their operation id strings were not found. | Documented (source only); Unverified (ids) | `VSC:node/` |

### Reconnection

`reconnect {clientId, lastSeenServerSeq, subscriptions}` returns either `replay` or `snapshot` (Documented, checked 2026-11-28; AHP spec). The grace period before a disconnected active client's tools are removed was not found (Unverified, checked 2026-11-28).

### Running a host: `code agent host`

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `code agent host` (or `code-insiders agent host`) starts a standalone host on localhost "protected by a connection token"; `--tunnel` exposes it through a dev tunnel. | Documented | https://code.visualstudio.com/docs/agents/concepts/agent-host |
| Host flags in source: `--host`, `--port`, `--connection-token[-file]`, `--without-connection-token`, `--replace`, `--new-instance`, `--foreground`, `--github-environment`. | Documented (source only) | `cli/src/commands/args.rs` |
| Further subcommands in source only: `code agent ps` (lists active sessions), `code agent stop` (cancels a turn), `code agent logs` (streams events), `code agent kill` (kills the host), `code agent endpoints` (prints every live host endpoint, including its connection token, also for hosts owned by editor windows). `code agent endpoints` is otherwise mentioned only in the GitHub blog; its output format was not found. | Documented (source only); Unverified (output) | `cli/src/commands/args.rs` |
| On the installed, older CLI: `--new-instance` starts an independent supervisor and never touches other registry entries; `--replace` kills any agent host on the machine; `--idle-timeout` defaults to never self-terminating; `--connection-token-file`, `--user-data-dir`, `--server-data-dir` exist; `ps --json`, `logs <session-uri>`, `stop <session-uri>`. | Documented (CLI help, 1.142.0) | CLI help on the development machine (design-report section 0; preflight run `20261128T225705Z-P0-2`) |
| The staged 1.148.0 CLI's `agent host --help` has the same text as 1.142.0 for every option except `--github-environment` (now "Runs in the background unless `--foreground` is passed") and `--github-environment-root` (now "Restrict access to a project directory ... Defaults to all local filesystems"). In both: a supervisor runs "in the foreground instead of detaching it" only with `--foreground`, so it detaches by default; `--host` defaults to `localhost` and `--port` to 0 ("the OS picks a free ephemeral port; the chosen port is recorded in the shared agent-host endpoint registry"); no option names a named pipe or socket, so a host started this way is reached on a loopback TCP port with a connection token; `--user-data-dir` homes the endpoint registry (`<user-data-dir>/agent-host/local-endpoint/entries/`); `--idle-timeout <seconds>` ends the supervisor once no client has been connected for that long, the server stopping itself only "after it has had no running agent sessions and no clients for a while"; the global `--cli-data-dir` sets the CLI's metadata folder. | Documented (CLI help of the staged, not installed 1.148.0 build, read 2026-11-28; not run as a host) | `poc/evidence/preflight/staged-1.148.0-not-installed-help-only/` |
| The staged 1.148.0 `agent --help` adds `sandbox`, "Manage sandbox certificate trust on this computer as the current OS user"; `sandbox ca` creates, trusts, removes or checks "the credential-proxy CA in this user's COPILOT_HOME" and keeps "the stored CA and private key" when trust is removed. `kill` takes `--user-data-dir` and `--instance-id` (required to choose non-interactively when several standalone hosts are live); `ps`, `stop` and `logs` take `--user-data-dir`, `--address` (a WebSocket address with the token in its query) and `--tunnel`; `endpoints` takes `--user-data-dir`. The help does not say what `kill` does when the id matches nothing. | Documented (CLI help of the staged 1.148.0 build, read 2026-11-28); subcommand help was not recorded for 1.142.0 | As above |
| The installed 1.148.0 prints the same `code agent` help as the staged build for every subcommand, apart from the Usage line, which names `code-tunnel.exe`; `cli.js` still hands `agent` to `bin\code-tunnel.exe` with stdin ignored. | Documented (CLI help and `cli.js` of the installed 1.148.0, read 2026-11-29) | `poc/evidence/preflight/20261129T144855Z-P0-3/` |
| `code agent host --new-instance --foreground` with `--connection-token-file`, `--user-data-dir`, `--server-data-dir`, `--cli-data-dir` and `--idle-timeout`, no authentication: the supervisor stays the spawned process and writes a `type: 'standalone'`, `schemaVersion` 2 entry under `<user-data-dir>\agent-host\local-endpoint\entries\` (keys `schemaVersion`, `type`, `pid`, `instanceId`, `protocolVersion` (`0.1.0`), `connectionToken` (the token from our file), `endpoint` `{type:'tcp', host:'127.0.0.1', port}`, `quality`), and nothing in the default registry. It listens only on that loopback port, prints `ws://localhost:<port>?tkn=<token>` on stdout, and is ready about 11 s after the spawn on a first start. A client offering only AHP `1.1.0` gets `1.1.0` (`serverInfo` `vscode-agent-host` 1.148.0). A process-tree kill of the supervisor ends the whole tree. | Verified by run, 2026-11-29 (`20261129T145444Z-P0-4`) | `poc/evidence/preflight/20261129T145444Z-P0-4/` |
| What the supervisor starts: it downloads the VS Code Server build of its own commit (218,700,426 bytes for 1.148.0) into `<cli-data-dir>\servers\Stable-<commit>\` (3,878 files, 656 MB extracted), then runs it through `cmd.exe` with `--start-server --accept-server-license-terms --without-connection-token --socket-path ... --server-data-dir ...` (flag names; values not recorded), so the server listens on local named pipes without a token while the supervisor's TCP port requires one. Under the server run a second `node.exe` and `copilot-runtime.exe` from the server's `node_modules\@microsoft\copilot-sdk-win32-x64\` (`--headless --no-auto-update --stdio --no-auto-login`). Server data, the extensions folder and `agent-host.db` go to `--server-data-dir`; the runtime's process log goes to `COPILOT_HOME`. The supervisor's own log goes to `%USERPROFILE%\.vscode-server\cli\agent-host-stable.log` regardless of `--cli-data-dir`; the server's license notice appears only there, not on stdout. Where the download comes from is not printed. | Verified by run, 2026-11-29 (`20261129T145444Z-P0-4`) | As above |
| Consequence for disk use: each host's `--cli-data-dir` receives its own copy of the server (about 219 MB downloaded, 656 MB extracted), and again for each new VS Code build, so one host per organization costs that per organization. Whether hosts can share one CLI data folder is tried by E2's second host ([12](12-proof-of-concept-plan.md#e2-sign-in-on-the-personal-plan), decision D15 in [00](00-overview-and-decisions.md)). | Verified by run for one host, 2026-11-29; the repeat per host is inferred from the download location, Unverified until E2 | As above |
| Outbound connections during that start: the supervisor connected to two addresses on port 443 while the server downloaded (host names not determined), and the server's two `node.exe` processes connected to one address on port 443. No sign-in happened. What the server's connection is for was not determined. | Verified by run, 2026-11-29 (`20261129T145444Z-P0-4`), for the connections, addresses and ports; purpose Unverified | `operator-checks.json` in that run |
| `RootState.agents[]` of that host, before authentication: providers `copilotcli` (displayName "Copilot", "Copilot SDK agent running in the local agent host process"), `claude` and `codex`, each with no models; `copilotcli` requires `https://api.github.com` ("GitHub Copilot", authorization server `https://github.com/login/oauth`, scopes `read:user`, `user:email`) and optionally `https://api.github.com/repos` (`repo`). The research notes and the plan wrote the provider as `copilot`. | Verified by run, 2026-11-29 (`20261129T145444Z-P0-4`) | `root-state.json` in that run |
| Signed in, run `20261129T171145Z-P0-6` (failed run): `authenticate` with VS Code's GitHub token (scopes `read:user`, `user:email`) for `https://api.github.com` succeeded in 584 ms. The root state read 3 ms later still listed no `copilotcli` models, its `fromSeq` had not moved since startup, and the root configuration value `vscode.agentModelCatalog.status.copilotcli` was `pending` (it was already `pending` before sign-in); no root action arrived during the run, so whether and how the list arrives later was not observed (through `root/agentsChanged` is inferred). `resolveSessionConfig` for `copilotcli` returned VS Code's keys: `isolation` (default `worktree`), `autoApprove` with values `default`, `assisted`, `autoApprove` labelled "Manual permissions", "Assisted permissions", "Allow all", and `effectiveApprovalMode` `default`. A `subscribe` to `ahp-session:/<uuid>`, sent 0.1 ms after `createSession` on that URI and before its answer, was rejected with -32001 "No agent for session: ahp-session:/<uuid>"; the `createSession` got no answer before the runner exited, so whether it created a session is not known. The host sent the client a `ping` request every 10 s. | Verified by run, 2026-11-29 (`20261129T171145Z-P0-6`) for what was observed; the model list's later arrival and the accepted session form Unverified | `poc/evidence/preflight/20261129T171145Z-P0-6/`; traffic in `evidence/.raw/` (local) |
| Signed in again, run `20261129T193715Z-P0-8` (stopped by the operator before any turn): the host was ready 403 ms after the spawn (server already downloaded); `authenticate` succeeded in 404 ms; **17 `copilotcli` models were listed 595 ms after sign-in** on the personal Pro account, through three `root/agentsChanged`, while `vscode.agentModelCatalog.status.copilotcli` stayed `pending` before and after, so that status does not tell whether models are listed. No plan or account type was exposed. `createSession` on `copilotcli:/<uuid>` was accepted and the session stayed provisional ([Session creation](#session-creation-and-configuration)). | Verified by run, 2026-11-29 (`20261129T193715Z-P0-8`) | `poc/evidence/preflight/20261129T193715Z-P0-8/` |
| The first signed-in turn, run `20261129T202203Z-P0-9`: token after 2 s, `authenticate` 715 ms, 17 `copilotcli` models after 752 ms; the provisional session became ready 247 ms after `chat/turnStarted`; model `claude-sonnet-5.5` (the session default, no `Message.model` sent); the agent ran `$PSVersionTable.PSVersion` through the `powershell` tool (`_meta.toolKind` `terminal`, `toolInput` `{"command", "description"}`), which printed Windows PowerShell 5.1.26100.9818. **The host ran that command with `confirmed: 'not-needed'`, without asking the client, under `autoApprove: 'default'` ("Manual permissions")**: manual approval does not mean every call asks; which calls the host runs by itself is Unverified. The reply ended with the demo repository's `AGENTS.md` canary, so the project instruction file reached a dedicated-host session with no VS Code window. **`chat/usage` `_meta` carries host-specific fields beyond the protocol's tokens**: per model call `vscode.modelCall` (tokens, duration, service request identifiers), `cost`, `copilotUsage.totalNanoAiu` (10,466,050,000 after the first call, 11,012,540,000 after the second), `turnTokenTotals`, `contextAttribution` (system prompt 10,510 tokens, custom instructions 112, tool definitions 28,771) and `quotaSnapshots`: `premium_interactions` with an entitlement of 1,500, not unlimited, `usedRequests` 0 and `remainingPercentage` 100, `chat` and `completions` unlimited. 1,500 matches the documented Pro allowance; nothing about the plan was exposed before the first turn. The first model call carried 41,513 input tokens with none cached; the second read 41,509 from the cache. | Verified by run, 2026-11-29 (`20261129T202203Z-P0-9`); the unit of nano-AIU against billed credits, and of `usedRequests`, Unverified | `poc/evidence/preflight/20261129T202203Z-P0-9/` (`turn.json`, `session.json`, `operator-checks.json`), `poc/evidence/ledger.json` |
| Root configuration of that host also carries `terminalAutoApproveEnabled` (schema default `true`, "Whether terminal auto-approve rules forwarded by the connected client are allowed to apply") and `terminalIgnoreDefaultAutoApproveRules` (default `false`, "Ignore implicit terminal auto-approve rules and use only explicit permission rules"). Whether implicit terminal auto-approve rules apply to a session in `default` (manual) mode is not established. | Verified by run, 2026-11-29 (schema text); effect Unverified | As above |
| `VSCODE_AGENT_FOLDER` overrides the `.vscode-server` folder the supervisor logs to. It was found by reading strings in the `code-tunnel.exe` binary, so it is an undocumented mechanism found by inspecting a binary (see the licence's section 5.1 under [Software licences](#software-licences)). Since 2026-11-29 the PoC tooling sets it only when the owner opts in; otherwise each start appends to `%USERPROFILE%\.vscode-server\cli\agent-host-stable.log` and the run records that as an observation ([12](12-proof-of-concept-plan.md), decision D13 in [00](00-overview-and-decisions.md)). | Unverified (inferred from strings in `code-tunnel.exe` 1.148.0; not in the help; not yet run) | |

### VS Code's built-in host and its local endpoint

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| The local endpoint is a WebSocket server on a Unix domain socket or Windows named pipe for "other processes running as the same user". No setting gates it; publishing runs unconditionally; "Entries are optional": if publishing fails, the host keeps running on its MessagePort. The only related key is `chat.agentHost.ahpJsonlLoggingEnabled`, for logging. | Documented (source only) | `VSC:LOCAL_ENDPOINT.md`, `node/localAgentHostMetadata.ts` |
| No third-party or stability statement. Readers must ignore unsupported `schemaVersion` values; version 1 entries are already ignored. | Documented (source only) | As above |
| Entry fields (schema version 2): `schemaVersion: 2`, `type` (`'editor'\|'standalone'`), `pid`, `instanceId`, `protocolVersion`, `connectionToken`, `endpoint` (`{type:'socket', path}` or `{type:'tcp', host, port}`), optional `quality` and `tunnelName`. One entry per running agent host process. A legacy read-only `metadata.json` also exists. | Documented (source only) | As above |
| Connect by opening the WebSocket with `?tkn=`, then send `initialize`; a missing or wrong token gets HTTP 403; never reconstruct `endpoint.path`; drop entries whose PID is confirmed dead. | Documented (source only) | As above |
| Windows paths: discovery `<userDataPath>\agent-host\local-endpoint\entries\<sha256-hex("${type}\0${pid}\0${instanceId}")>.json` (default `userDataPath` is `%APPDATA%\Code`; resolve it rather than assume); pipe `\\.\pipe\vscode-agent-host-<sha256-hex(userDataPath)>-<instanceId>`, with `instanceId` 16 random bytes in base64url. Owner-only ACLs, with SYSTEM and Administrators also granted access. | Documented (source only) | As above |
| On the development machine the registry held four entries, some dated August, so stale entries are normal and liveness must be checked. | Documented (local read-only check) | design-report section 0 |
| A third-party extension already connects this way: `formulahendry/vscode-wechat-ahp` scans `%APPDATA%\Code` and the Insiders folder, ignores custom `--user-data-dir` locations, and works only in the local UI extension host (no Remote-SSH, WSL or web). | Documented | Extension source |
| Whether third-party clients are supported against the editor's own host (the docs say local hosts use a message port and do not cover it). | Unverified | |

### Host settings

From https://code.visualstudio.com/docs/agents/reference/ai-settings (checked 2026-11-28):

| Setting | Default | Label |
|---|---|---|
| `chat.agentHost.claudeAgent.enabled` | true | Experimental |
| `chat.agentHost.codexAgent.enabled` | false | Experimental |
| `chat.remoteAgentHostsEnabled` | true | Experimental |
| `chat.remoteAgentHostsAutoConnect` | true | Experimental |
| `chat.workspaceRemoteAgentHosts` | [] | Experimental; takes `address`, `name`, optional `connectionToken`; needs a trusted workspace |
| `chat.agentHost.remoteConnections` | "devTunnel" | Experimental (vendor label: Preview) |
| `chat.agentHost.githubEnvironments.enabled` | true | Experimental (Preview) |
| `chat.agentHost.multipleChatProviders.enabled` | false | Experimental |
| `chat.agentHost.agentOrchestrationLimits` | "on" | Experimental; "per-session creation and messaging limits… recursive session creation depth" |
| `chat.agentHost.byokModels.enabled` | false | Experimental |

`chat.remoteAgentHosts` (Agents window) exists in Stable builds; its own label is not stated in the notes (Unverified). Claude and Codex are disabled when Copilot enterprise-managed settings apply, unless an admin allows them (Documented). `chat.agentHost.enabled` is absent from the current settings reference (Unverified).

### Lifetime and storage

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| "An active turn can continue after its project window closes while the Agent Host remains running"; "keep the application running"; "Closing a project folder is different from quitting the application." One session can be shown in several windows at once. | Documented | https://code.visualstudio.com/docs/agents/concepts/agent-host |
| Graceful shutdown `DEFAULT_SHUTDOWN_TIMEOUT_MS = 4500`. `{userDataPath}/agentSessionData/<key>/` holds a per-session database (`node/sessionDataService.ts`; `cleanupOrphanedData` removes unknown sessions); `agent-host.db` holds the session registry and catalogues; Copilot SDK state lives in `COPILOT_HOME/session-state/<sdk-session-id>`; restore retries up to `MAX_SESSION_RESTORE_ATTEMPTS = 5`, then falls back to read-only history. | Documented (source only) | VS Code source, `AGENTS.md` |
| Not established: exactly one host per application instance (strongly implied); what happens when the last window closes (on Windows that normally quits the app); whether `listSessions` returns persisted history (the spec is silent; it is paginated and most-recent-first, and `IsArchived` plus `includeArchived` suggest persisted and archived sessions are returned). | Unverified | |

## Copilot SDK

The product was renamed this month and v2 restructured it. The docs.github.com SDK pages still describe v1 and contradict the repository docs; the research treated the repository docs at github.com/microsoft/copilot-sdk as authoritative and so does this document (see [Conflicts](#conflicts-and-empty-searches)).

### Identity, status and packages

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Rename to Microsoft Copilot SDK announced 2026-10-28; v2.0.0 shipped 2026-11-17; `github.com/github/copilot-sdk` resolves to `microsoft/copilot-sdk` (about 10.7k stars, 181 open issues); the move is phased and the FAQ still sends bug reports to `github/copilot-sdk`. | Documented | https://github.blog/changelog/2026-10-28-github-copilot-sdk-is-becoming-microsoft-copilot-sdk/, https://github.com/microsoft/copilot-sdk/releases/tag/v2.0.0 |
| GA since 2026-06-02 ("stable API and production-ready support"); the README FAQ says GA and semver. Secondary sources say it started as a technical preview in January 2026. | Documented | https://github.blog/changelog/2026-06-02-copilot-sdk-is-now-generally-available/, https://github.com/microsoft/copilot-sdk |
| Packages: Node `@microsoft/copilot-sdk`; Python `microsoft-copilot-sdk`; Go `github.com/microsoft/copilot-sdk/go/v2`; .NET `Microsoft.Copilot.SDK`; Rust `copilot-sdk` per the README but `github-copilot-sdk` per the GA post; Java `com.microsoft:copilot-sdk`. | Documented; Rust name Unverified (conflict) | README; GA post |
| npm: `latest` 2.0.4, `prerelease` 2.0.5-preview.2, an `unstable` tag; 2 to 7 `-preview.N` builds between stable releases, often several a day. The npm `repository` field points to `github.com/github/copilot-agent-runtime` (`src/sdk/nodejs`), not confirmed public. Maintainers are Microsoft service accounts. | Documented; repository visibility Unverified | https://registry.npmjs.org/@microsoft/copilot-sdk |
| Preview or experimental parts: `session.rpc.fleet.*`, `setTools`, `session.rpc.remote.*`, `network.resolveProxy`, `startAhpHost`, `skills.provider`, folder-trust `addTrusted`, and forking (2.0.4 notes mention forking provider-backed sessions in Rust and TypeScript; the TS method name is unconfirmed). | Experimental | Release notes |
| No v2 entries in `CHANGELOG.md` (it stops at v1.0.14, 2026-09-16; v2 notes are only in GitHub Releases); no formal deprecation policy or support SLA. | Unverified (not found) | |

### Version coupling and packaging

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `nodejs/src/sdkProtocolVersion.ts` sets `SDK_PROTOCOL_VERSION = 4` and must match the runtime server; upgrade SDK and runtime together, because mismatched pairs fail connection negotiation. `nodejs/src/cliVersion.ts` sets `COPILOT_CLI_VERSION = "1.0.118-2"`. | Documented | https://github.com/microsoft/copilot-sdk/blob/main/docs/v2-breaking-changes.md |
| No separate CLI install is needed. Node v2 has 8 `optionalDependencies`, `@microsoft/copilot-sdk-{linux-x64,win32-x64,darwin-x64,linux-arm64,win32-arm64,darwin-arm64,linuxmusl-x64,linuxmusl-arm64}`, pinned to the SDK version; other dependencies `koffi` (FFI), `vscode-jsonrpc` 10.0.0, `zod`, `lossless-json`; engines node `^20.19.0 \|\| >=22.12.0`. `@microsoft/copilot-sdk-win32-x64` is 217 MB unpacked. | Documented | README FAQ; npm metadata |
| Binary lookup: bundled or cached library, then `COPILOT_CLI_PATH`, then a download where the language supports it. Only one native library path and version can load per process. To use your own binary, extract `github-copilot-<version>-<platform>.tgz` and point `RuntimeConnection.forSpawnedStdio({ path })` at `package/prebuilds/<platform>/copilot-runtime`, keeping the package layout. | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/in-process-runtime.md, https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/local-cli.md |
| Patch-level previews still rename things (2.0.4-preview.0 replaced `extension-permission-access` with `extension-launch`; 2.0.4-preview.2 broke exhaustive Rust struct literals). Copilot CLI 1.0.113 renamed the extension SDK import with no alias. | Documented | Release notes; https://github.com/github/copilot-cli/issues/5492 |

### Hosting modes

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Every transport carries JSON-RPC with `Content-Length` framing, protocol 4. | Documented | SDK docs |
| TypeScript modes: in-process default (`RuntimeConnection.forDefault({ baseDirectory })`, `forInProcess`); `forSpawnedStdio({ path, args, env, workingDirectory, baseDirectory, sessionIdleTimeoutSeconds })` (a supplied `env` replaces the parent's entirely); `forSpawnedTcp`; `forTcp(host, port, { connectionToken })` to attach. `COPILOT_SDK_DEFAULT_CONNECTION=stdio\|inprocess` overrides the default. v1 to v2 renames: `forStdio`→`forSpawnedStdio`, `forUri(url)`→`forTcp(host,port)`, client option `connection`→`runtime`. | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/nodejs/README.md |
| In-process means no crash isolation: a Rust panic terminates the host app; all clients share env, cwd and worker pool. The C ABI exports 19 functions. | Documented | https://github.blog/ai-and-ml/generative-ai/migrating-the-github-copilot-runtime-to-rust-using-copilot/ |
| Standalone server `copilot-runtime --server [--port] [--host] [--config-dir] [--session-idle-timeout] [--log-dir] [--log-level]`: loopback needs no auth; a non-loopback bind requires `COPILOT_CONNECTION_TOKEN`; plaintext TCP, no TLS; attached clients may not set `github.token`, `github.useLoggedInUser`, telemetry, log level or home dir (per-session tokens allowed). | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/backend-services.md |
| The runtime is multi-tenant: many clients and sessions share one process or server; shared servers must use `mode: "empty"`. | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/multi-tenancy.md |
| Microsoft's numbers: 10 clients use 126 MB in-process versus 1,383 MB with the old TypeScript CLI processes; client, session and one turn take 55.3 ms versus 5.25 s. The scaling doc's `maxConcurrent = 50` is only an example. | Documented | https://commandline.microsoft.com/microsoft-copilot-sdk-2-0-github/ |
| VS Code's Agent Host uses `@microsoft/copilot-sdk` 2.0.0-preview.2 (runtime 1.0.113-1) but keeps the runtime out of process with `forSpawnedStdio` and excludes koffi from packaging. | Documented | https://github.com/microsoft/vscode/pull/348894 |
| Memory or CPU per session; whether in-process hosting is safe inside the VS Code extension host. | Unverified | |

### Session API (Node v2)

Exact names from the Node README, `v2-breaking-changes.md` and the generated `nodejs/src/generated/session-events.ts` (Documented, checked 2026-11-28).

| Area | Names |
|---|---|
| Client constructor | `new CopilotClient({ mode, runtime, github:{token,useLoggedInUser,clientId,clientSecret}, models:{onListModels,requestHandler}, observability:{logLevel,telemetry,onGetTraceContext}, sessionFs, network, entra, clientInfo, extensions, installations })`; `mode` is required: `"coding-agent"` or `"empty"` |
| Client methods | `start()`, `stop()`, `forceStop()`, `createSession(CreateSessionOptions)`, `resumeSession(id, ResumeSessionOptions)`, `listSessions(filter?)`, `deleteSession(id)`, `ping()`, `listModels()`, `getForegroundSessionId()`/`setForegroundSessionId()`, `onLifecycle()`, `rpc.*`. Added in 2.0.4 (TS names not confirmed, Unverified): `sessions.findByName`, `sessions.import` |
| `SessionMetadata` | `sessionId, startTime, modifiedTime, summary?, isRemote, context?, clientName?, lastClientName?` |
| `CreateSessionOptions` root | `model`, `workingDirectory`, `systemMessage`, `clientName`, `configDirectory`, `enableConfigDiscovery` (default `false`); create-only `sessionId`, `name`, `cloud` |
| Groups | `inference.{reasoningEffort,reasoningSummary,contextTier,allowMultipleToolCalls,capabilities,enableCitations,providers,models,defaultProvider}`; `tools.{definitions,availableTools,excludedTools,search,largeOutput}`; `permissions.{onRequest,sandbox,mode}`; `interaction.{onUserInputRequest,onElicitationRequest,onShellAuthenticationRequest,onExitPlanModeRequest,onAutoModeSwitchRequest,commands,askUserVariant,autoModeRecovery}`; `events.{streaming,includeSubAgentStreamingEvents,onEvent}`; `agents.{definitions,default,selected,includedBuiltinAgents,excludedBuiltinAgents,localDiscoveryOnly,directories}`; `skills.{directories,provider,enabled,includedBuiltinSkills,disabledSkills}`; `mcp.{servers,disabledServers,onAuthRequest,enableApps}`; `github.{token,tokenProvider,capi,mcp,telemetryEnabled,fetchManagedSettings,interactiveUser}`; `filesystem.{additionalDirectories,trackFileChanges,trustWorkingDirectory}`; `execution.{limits,autopilot}`; `instructions.{directories,organizationText,onDemandDiscovery}`; `hooks.{handlers,directories,enableRepositoryHooks}`; `git.{coauthorEnabled,enableHostGitOperations}`; `state.{infiniteSessions,memory,enableCrossSessionStore}`; `policy.{allowedModels,managedSettings,excludedManagedSettings,enforceManagedModelDefaults}`; `plugins.directories`, `extensions.*`, `experiments.*`. Supplying a group replaces the whole group; do not spread-merge |
| System message | No `mode`: content appended after SDK-managed sections; `mode:"replace"` replaces; `mode:"customize"` takes `sections` keyed `preamble, identity, tone, tool_efficiency, environment_context, code_change_rules, guidelines, safety, tool_instructions, custom_instructions, runtime_instructions, last_instructions`, each `replace`, `remove`, `append`, `prepend`, `preserve` or a callback |
| Infinite sessions | `state.infiniteSessions{enabled,backgroundCompactionThreshold,bufferExhaustionThreshold}`, enabled by default |
| Session object | `send(MessageOptions)` returns the message id; `sendAndWait(opts, timeout?)` with a Zod-schema overload; `on(type,h)`/`on(h)`, `abort()`, `getEvents()`, `disconnect()`, `setModel()`, `setAutoTier()`, `setFusionTier()`, `setTools()` (Experimental). Properties `sessionId`, `workspacePath`, `capabilities`, `ui`. Raw RPC examples `session.rpc.mode.set`, `session.rpc.permissions.setMode`, `session.rpc.fleet.start`, `session.rpc.remote.enable`, `session.rpc.options.update` |
| `MessageOptions` | `prompt`, `attachments` (`{type:"file",path,displayName?}` or `{type:"blob",data,mimeType}`), `mode` (`"enqueue"` default or `"immediate"`), `source`, `clientTurnId`, `responseSchema` |
| Steering and queueing | `"immediate"` injects before the next LLM call, best-effort (a committed tool call finishes first); `enqueue` is FIFO after each turn; queue changes emit `pending_messages.modified` ([steering-and-queueing.md](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/steering-and-queueing.md)) |
| Abort | `session.abort()` emits `abort` and a cancellation `session.info`; in v2 failures raise JSON-RPC errors |
| Not found | An SDK API for Git worktrees (none; create them yourself and point `workingDirectory` at them); `getLastSessionId` in v2; the TS fork method name (Unverified) |

### Events and persistence

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Envelope `{id,timestamp,parentId,agentId?,occurredAt?,ephemeral?,type,data}`. The docs list 51 types; the generated union has about 150. Main families: `assistant.*` (`turn_start`, `intent`, `reasoning`, `reasoning_delta`, `streaming_delta`, `message`, `message_start`, `message_delta`, `tool_call_delta`, `turn_end`, `idle`, `usage`); `tool.*` (`user_requested`, `execution_start`, `shell_output`, `execution_progress`, `execution_complete`); `session.*` (`start`, `resume`, `idle`, `error`, `warning`, `info`, `title_changed`, `context_changed`, `usage_info`, `usage_checkpoint`, `compaction_start`, `compaction_complete`, `task_complete`, `shutdown`, `mode_changed`, `plan_changed`, `todos_changed`, `background_tasks_changed`, `managed_settings_resolved`, `managed_settings_enforced`, `mcp_servers_loaded`, `skills_loaded`, `custom_agents_updated`); `permission.requested\|completed`; `user_input.*`, `elicitation.*`, `exit_plan_mode.*`, `session_limits_exhausted.*`; `subagent.started\|configured\|completed\|failed\|selected\|deselected`; and `hook.*`, `skill.invoked`, `external_tool.*`, `command.*`, `user.message`, `system.message`, `abort`, `model.call_failure\|call_finished`, `capabilities.changed`. | Documented | `nodejs/src/generated/session-events.ts`; https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/streaming-events.md |
| v2 removed `data.parentToolCallId` (use the envelope's `agentId`); `tool.execution_partial_result` became `tool.shell_output`, which is not replayed on resume. Ephemeral events (deltas, `session.idle`, `assistant.usage`) are not persisted. | Documented | As above |
| On disk `~/.copilot/session-state/{sessionId}/` holds `events.jsonl`, `workspace.yaml`, `checkpoints/`, `plan.md`, `files/`; override with `COPILOT_HOME`/`configDirectory` or `sessionFs`. `deleteSession` is permanent; `disconnect()` keeps data. Not persisted: API keys, bearer callbacks, handlers, approve-once grants; session-wide grants are restored only if labelled `source:"human_response"`. The CLI also keeps `~/.copilot/session-store.db`. | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/session-persistence.md, https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/chronicle |

### Human in the loop

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `permissions.onRequest(request, invocation)` returns a `PermissionRequestResult` of kind `approve-once`, `approve-for-session`, `approve-for-location`, `approve-permanently`, `reject` (with `feedback`), `user-not-available` or `no-result`, with extra fields `approval`, `domain`, `locationKey`. | Documented | SDK generated types |
| Request kinds: `shell` (`fullCommandText, intention, commands, possiblePaths, possibleUrls, hasWriteFileRedirection, canOfferSessionApproval`), `write` (`fileName, diff, newFileContents, fileEdits`), `read` (`path`), `mcp` (`serverName, toolName, toolTitle, readOnly, args`), `url` (`url, redirectedFrom`), `custom-tool` (`toolName, args, skipPermission`), and `memory`, `hook`, `extension-management`, `workflow`, `extension-launch`, `extension-env-access` (fields not listed). Requests carry `toolCallId` and `managedApprovalRequired`. The `approveAll` helper throws when `github.fetchManagedSettings` is true. | Documented | As above |
| `interaction.onUserInputRequest` receives `{question, choices, allowFreeform, requestId}` and returns `{answer, wasFreeform}`. `interaction.onElicitationRequest(ctx)` receives `{message, requestedSchema, mode:"form"\|"url", elicitationSource}` and returns `{action:"accept"\|"decline"\|"cancel", content}`. Related: `askUserVariant:"elicitation"`, `session.ui.confirm\|select\|input\|elicitation`, `onExitPlanModeRequest` (returns `{approved, selectedAction}`). | Documented | As above |
| Hooks (`hooks.handlers`): `onPreToolUse` (returns `permissionDecision:"allow"\|"deny"\|"ask"`, `permissionDecisionReason`, `modifiedArgs`, `additionalContext`, `suppressOutput`), `onPreMcpToolCall`, `onPostToolUse` (`modifiedResult`), `onPostToolUseFailure`, `onUserPromptSubmitted` (`modifiedPrompt` or `decision:"block"`), `onUserPromptTransformed`, `onSessionStart` (`source` `startup\|resume\|new`), `onSessionEnd`, `onErrorOccurred` (`errorHandling:"retry"\|"skip"\|"abort"`), `onAgentStop` (can request another turn), `onSubagentStart`, `onSubagentStop` (`modifiedResponse`). | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/hooks/pre-tool-use.md |
| Enforceable by the host app: handler decisions (a request stays pending until answered), `onPreToolUse` deny or `modifiedArgs`, `tools.availableTools`/`excludedTools` (they hide tools but are not permission grants), `onlyOverridesBuiltInTool` replacements, `execution.limits` (AI-credit budget) and `maxToolTurns`, `policy.allowedModels`, the sandbox. Advisory only: system message, agent prompts, instruction files. | Documented | SDK docs |
| Known holes: `agents.default.excludedTools` hides tools from the main agent only, and subagents can still use them; `skipPermission:true` bypasses prompts for that custom tool; repository hooks in trusted directories run without per-hook approval; no way to restrict which agent types the task tool can dispatch per agent. | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/custom-agents.md, https://github.com/github/copilot-sdk/issues/2812 |
| Defaults conflict: v2-breaking-changes says omitted `onRequest` leaves requests pending; compatibility.md calls the SDK deny-by-default; the README FAQ says first-party tools are on, like `--allow-all`, with the handler still governing each call. | Unverified (conflict) | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/troubleshooting/compatibility.md |
| Whether `onPreToolUse` runs before or after `onRequest`; whether hooks fire for subagent and MCP calls (CLI 1.0.111 began showing subagent permission prompts, which suggests the same path). | Unverified | |

### Custom tools and agents

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `defineTool(name, {description, parameters, handler, overridesBuiltInTool, onlyOverridesBuiltInTool, skipPermission, defer:"auto"\|"never", idempotent})`, passed in `tools.definitions`; `parameters` is Zod or JSON Schema. Return `{textResultForLlm, resultType:"failure"}` to show the model an error (a thrown error shows only a generic failure). Built-in tools can be overridden (the GA post mentions `grep` and `edit_file`). External tool calls no longer time out after 30 minutes (v2.0.0). `setTools` (Experimental) replaces only the calling client's tools. | Documented | SDK README |
| `agents.definitions[]`: `name`, `prompt` (both required), `displayName`, `description`, `tools` (null means all), `mcpServers`, `infer` (default true), `skills`, `model`, `reasoningEffort`; plus `agents.selected` and `agents.includedBuiltinAgents` (an empty list disables built-ins). Subagents do not inherit skills. | Documented | custom-agents.md |
| Fleet: `session.rpc.fleet.start({prompt})` is Experimental; subagents go through the `task` tool; the plan lives in session SQL tables `todos`/`todo_deps`; all workers share one filesystem with no worktree isolation. | Experimental | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/fleet-mode.md |

### Usage telemetry

`assistant.usage` fires once per model call, including subagent calls; its `cost` is the multiplier and it is ephemeral. Also `session.usage_checkpoint{totalNanoAiu,totalPremiumRequests}`, `session.usage.getMetrics`, `account.getQuota`, and `billing.multiplier` and token prices from `models.list`; `execution.limits` sets a per-session AI-credit budget (Documented, checked 2026-11-28; https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/usage-and-billing.md).

### Risks the research recorded for a third-party orchestrator on the SDK

From `copilot-sdk-and-cli.md` (each Documented unless stated, checked 2026-11-28): churn (rename and v2 eleven days old, several previews a day, stale v1 docs); version lock (protocol 4 pinned to runtime 1.0.118-2, one native library per process, and VS Code ships two native runtimes, [vscode#343366](https://github.com/microsoft/vscode/issues/343366)); in-process hosting inside the extension host (no crash isolation, shared `process.env`, which already broke other extensions in v1, [vscode#320880](https://github.com/microsoft/vscode/issues/320880), and native load failures reported in vscode #333934 and #344550); hung or over-permissive sessions from the conflicting handler defaults; enforcement gaps (opt-in managed settings, `excludedManagedSettings`, subagent tool gap, `skipPermission`, trusted repo hooks); authentication (VS Code token reuse undocumented, GHE.com routing bugs, GHES BYOK only, hard failure of a failing `tokenProvider`, classic PATs rejected); unpredictable cost; per-plan subagent limits and unpublished rate limits; silent terms; first-party overlap; an unproven shared session store; experimental key features; a large event taxonomy (about 150 types) that needs a default case; no worktree API; plaintext server mode; governance in flux.

## Native session interoperability

PRD 14.2 prefers that a developer can open a co-team session in native Copilot Chat and continue the same session.

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| AHP lets several clients attach to one session; one session can be shown in several VS Code windows at once. | Documented | AHP spec; https://code.visualstudio.com/docs/agents/concepts/agent-host |
| VS Code can attach to an external AHP host and list its sessions through `chat.remoteAgentHosts` (Agents window) or `chat.workspaceRemoteAgentHosts` (editor windows; trusted workspaces only; "connected hosts receive your GitHub credentials"), or through the proposed `registerRemoteAgentHost`. | Experimental | [Host settings](#host-settings); `vscode.proposed.remoteAgentHost.d.ts` |
| A session's contributed tools and customizations belong to its active client; "A session MAY have several active clients"; a disconnected active client is removed after a grace period. Whether a window that opens or sends to a session replaces the active client is not established. | Documented; replacement Unverified | `AHP:types/channels-session/commands.ts`; `VSC:node/activeClientState.ts` |
| Deep links (source only): internal `agent-host-session://<provider>/<rawSessionId>` with query parameters `connectionAuthority`, `session`, `chat`, `turn`; external `<productUrlProtocol>://agents/agent-host-session/<provider>/<rawSessionId>[/chat/<chatId>][?…]`, with `AGENTS_AUTHORITY = 'agents'` from `src/vs/base/common/network.ts`; session tools return an `openLink` built this way. An internal opener exists in `src/vs/platform/agentHost/common/openSessionLink.ts`. | Documented (source only) | `VSC:common/openSessionLink.ts` |
| Whether `vscode://agents/…` is registered as an OS URL handler in Stable; whether an extension can reveal a session by opening such a link; any documented command taking a session URI (the documented entry points are only "Open in Agents" and `code --agents`). For a dedicated host, the deep link has no host component. | Unverified | |
| VS Code lists external local sessions from Copilot CLI, the Copilot app, Claude Code and Codex under an "External" filter (`chat.agentSessions.showExternal`), only those updated in the last 7 days; "Resume in Terminal" exists but not for every session type. | Documented | https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions |
| Copilot CLI `/code` (experimental, CLI 1.0.107+) hands a CLI session to VS Code; permissions that lived only in the CLI process do not carry over; if another CLI process still has the session open, VS Code asks first. | Experimental | As above |
| Import paths exist in source: `importConversation` on the internal new-session commands, and VS Code's `vscode/importSession` RPC gated by a `_meta` flag. | Documented (source only) | VS Code source |
| The CLI and the SDK both use `~/.copilot/session-state/`; `CopilotClientMode` `"coding-agent"` means CLI-equivalent defaults "for coding agents that share sessions with Copilot CLI"; v2 did not change the persisted session or event format. | Documented | SDK docs |
| Whether SDK-created sessions appear in VS Code or in `copilot --resume`. Caveats: a custom `configDirectory`, `COPILOT_HOME` or `sessionFs` breaks discovery; `empty` mode disables the cross-session store; there is no session locking; VS Code's bundled runtime (1.0.113) and SDK 2.0.4's runtime (1.0.118) can differ. | Unverified | |

**What this means for each route.** On VS Code's built-in host, our sessions are native sessions. On a dedicated host, native chat can reach them only by attaching to the host through experimental settings. On the SDK route there is no documented path. Opening a new native conversation never carries the original history (PRD 14.2), and nothing in the research suggests otherwise. Test: E7 in [12](12-proof-of-concept-plan.md).

## Custom agent support

### `.agent.md` files in VS Code

From https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference (Documented, checked 2026-11-28):

| Scope | Frontmatter fields |
|---|---|
| Both harnesses | `name`, `description`, `tools`, `model` (string or ordered list), `model-policy` (`preferred` / `required`), `reasoning-effort`, `user-invocable`, `disable-model-invocation`, `target` (`vscode` or `github-copilot`), `hooks` |
| Copilot harness only | `skills`, `github`, `mcp-servers`, `deferred-tool-loading`, `strict-tools-list`, `include-custom-instructions` |
| Local harness only | `argument-hint`, `advancedOptions`, `agents`, `handoffs` (`label`, `agent`, `prompt`, `send`, `model`) |

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `infer` is deprecated; only `user-invocable` is documented (not `user-invokable`). Copilot tool aliases: `execute`, `read`, `edit`, `search`, `agent`, `web`, `todo`, `*`. Copilot doesn't support `#file:` / `#tool:` references in the body. `.chatmode.md` files should be renamed to `.agent.md`. | Documented | File reference above |
| **Possible blocker:** `github.copilot.chat.cli.customAgents.enabled` (default `false`) is described as "Enable using custom agents in Copilot harness sessions". Whether it gates `Message.agent` on a standalone host is not established. | Documented (setting); Unverified (effect on a dedicated host) | As above |
| Agent file locations: `.github/agents`, `.claude/agents`, `~/.copilot/agents`, `~/.claude/agents`, VS Code profile storage (Local, deprecated), and organization level (auto-detected; hide with `github.copilot.chat.organizationCustomAgents.enabled`). The storage mechanism for organization-level agents is Unverified. | Documented | As above |
| Organization and enterprise custom agents live in `/agents` of the organization's `.github` or `.github-private` repository; the enterprise source is set with `PUT /enterprises/{enterprise}/copilot/custom-agents/source`. | Experimental (public preview) | GitHub docs |
| "Custom-agent handoffs are supported only in the Local harness", so handoffs lose support when Local is removed in February 2027. | Documented | https://code.visualstudio.com/docs/agents/run/subagents |

### Instructions, skills, prompt files and hooks

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Copilot reads `.github/copilot-instructions.md`, `AGENTS.md` (including nested ones), `.github/instructions/**/*.instructions.md` (frontmatter `applyTo`, `name`, `description`), and `~/.copilot/...` for user files. Claude reads `CLAUDE.md` and `.claude/rules`. | Documented | VS Code docs |
| The Copilot harness does not load `*.prompt.md`; the docs say to convert them to skills. | Documented | VS Code docs |
| Skills (`SKILL.md`): `name` (must match the folder), `description`, `argument-hint`, `user-invocable`, `disable-model-invocation`, `context: fork` (Experimental). Locations `.github/skills`, `~/.copilot/skills` (Copilot), `.claude/skills`, `.agents/skills`. | Documented | VS Code docs |
| Hooks: Local event names are PascalCase; Copilot uses camelCase (`preToolUse`, `agentStop`, …). Policies `ChatHooks` (`chat.useHooks`) and `ChatAllowManagedHooksOnly`. | Documented | VS Code docs |

### Custom agents through AHP

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `AgentCustomization`: `uri`, `name`, `description?`, `model?`, `tools?: string[]`, `disableModelInvocation?`, `disableUserInvocation?`. The session-state doc says the agent file's markdown body is the system prompt. `RuleCustomization` (including `.github/instructions/*.md`) also exists. | Documented | AHP types |
| Three ways to get a customization into a session: (a) files the host discovers in the working directory or worktree; (b) plugins the client publishes in `SessionActiveClient.customizations: ClientPluginCustomization[]`, which must be "container-shaped" Open Plugins format, and clients "MAY synthesize virtual plugins in memory" (draft reference `session.html`); (c) `resourceWrite` into a `DirectoryCustomization` with `writable: true`. Toggle with `session/customizationToggled {id, enablement}`. | Documented (plugins: draft spec) | AHP types and draft reference |
| How client-published plugin content reaches the host: the spec is silent; server-to-client `resourceRead`/`resourceRequest` (answered by `setServerRequestHandler` in the TypeScript client) is the likely path. | Unverified | |
| Tool restrictions: `AgentCustomization.tools` plus the `permissions` config. MCP servers are plugin children; "Bare MCP servers at the top level are server-originated." | Documented | AHP types |

### Custom agents in the SDK and the CLI

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| `enableConfigDiscovery` defaults to `false`; with `true`, workspace skills, MCP config and `.github/agents` agents are discovered and merged with your definitions (maintainer-confirmed on Node 2.0.0 / runtime 1.0.113). Repository hooks and settings need workspace trust (`filesystem.trustWorkingDirectory`). `.github/copilot/settings.json` can declare `skillDirectories/agentDirectories/instructionDirectories/hookDirectories`. | Documented | https://github.com/github/copilot-sdk/issues/1889, https://github.com/github/copilot-sdk/issues/1080 |
| CLI agent files are read from `~/.copilot/agents/`, `.github/agents/`, `.claude/agents/` and remote organization agents. Frontmatter: `description` (required), `name`, `tools`, `model`, `infer`, `mcp-servers`, `include-custom-instructions` (default false), `sidekick`. | Documented | CLI docs |
| Whether SDK sessions automatically load `AGENTS.md` and `.github/copilot-instructions.md` from the working directory (the CLI does; the SDK has a `custom_instructions` prompt section, but no doc spells out loading). | Unverified | |

## Cross-session communication

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| AHP has no session-to-session feature and **no parent/child session field**: `SessionOrigin` only has kind `automation`. `ChatOrigin` kinds: `user`, `fork {chat, turnId}`, `sideChat`, `tool {chat, toolCallId}` (a subagent's chat); `BackgroundSubagentWork {chat}`. Tool-sent messages carry `sourceSession`, `sourceChat`, `sourceTurnId` metadata. | Documented | AHP types |
| VS Code's host gives agents session tools (`VSC:common/serverToolNames.ts`): `list_sessions`, `get_current_session`, `set_workspace`, `isolate_session`, `create_session`, `list_models`, `create_chat`, `rename_chat`, `archive_chat`, `send_message`, `get_session_context`, `delete_session`, `move_session`. They are VS Code-specific, not part of AHP. Available to the Copilot and Claude harnesses, and to Codex through its experimental integration (1.129 notes). | Documented (source and release notes) | `VSC:common/serverToolNames.ts`; https://code.visualstudio.com/updates/v1_129 |
| `create_session {relationship:'currentSession'\|'independent', prompt, title, workspace?, worktree?, model?, reasoningEffort?, contextTier?, harness?}`; `send_message {operation:'send'\|'replace'\|'cancel', session, message, delivery:'queue'\|'steer', messageId?, expectedRevision?}` (refuses "to send a message to the current chat"); `get_session_context {session, detail:'summary'\|'digest'\|'full', transcriptLimit (max 50)}`. Tools that need user confirmation: `set_workspace`, `create_session`, `create_chat`, `send_message`, `delete_session`, `move_session`. "Sending a message to another session always asks for your confirmation first." | Documented (source only) | `VSC:node/shared/sessionServerTools.ts` |
| Limits: `maxSessionSpawnDepth = 3` (independent sessions), `maxCreatedSessions = 50` and `maxCreatedChats = 50` per session, `maxSentMessages = 100`, `orchestrationLimitWindowMs = 3,600,000` (one hour) in `common/sessionActionLimiter.ts`; `chat.agentHost.agentOrchestrationLimits` (default `"on"`; `off` removes them). The limit prompt reuses `chat/inputRequested` with question id `'orchestrationLimit'` and answers `'allowMore'`, `'allowUnlimited'`, `'deny'`. | Documented (source only); setting Experimental | As above |
| Which harnesses receive these tools on which hosts, and the setting that enables them (source shows only `isEnabled` gates such as `chatMoves.enabled` for `move_session`). | Unverified | |
| Related built-ins: `chat.remoteSessions.tools.enabled` lets agents create, inspect and message sessions on remote machines; nested sessions can use a different harness with `chat.agentHost.multipleChatProviders.enabled` (Experimental), each with its own model, agent and permissions (1.145). | Documented; Experimental where stated | VS Code release notes |
| Subagents: the Copilot harness uses its native `task` tool, Local uses `runSubagent` (nesting via `chat.subagents.allowInvocationsFromSubagents`, max depth 5); parallel subagents are prompt-driven with no documented limit; subagent chats are read-only. | Documented | https://code.visualstudio.com/docs/agents/run/subagents |
| Copilot CLI `/fleet` and `--fleet` run subagents in parallel inside one session on one shared filesystem, with no file locking; `/tasks` lists them; fleet cannot be combined with `--acp`. Copilot CLI's `fleet` command in VS Code is contributed with `"when": "false"` (hidden). | Documented; VS Code `fleet` command Unverified | https://docs.github.com/en/copilot/concepts/agents/copilot-cli/fleet, https://github.blog/ai-and-ml/github-copilot/run-multiple-agents-at-once-with-fleet-in-copilot-cli/ |
| Subagent concurrency per session tree: Free 2, Pro/Pro+ 4, Max 8, Business 16, Enterprise 32, usage-based 32; default depth 6; requests over the limit are rejected. The same page lists `COPILOT_SUBAGENT_MAX_CONCURRENT` default 32 and `..._DEPTH` default 4. | Unverified (conflict) | https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference |

Implication drawn by the research: a message-a-teammate tool can be a client tool on our side; we do not need the host's session tools.

## Tool and MCP integration

### AHP client-contributed tools

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Register with `createSession.activeClient` or by dispatching `session/activeClientSet {activeClient}`. `SessionActiveClient = {clientId, displayName?, tools: ToolDefinition[], customizations?}`, upserted by `clientId`. `ToolDefinition = {name, title?, description?, inputSchema?, outputSchema?, annotations?, _meta?}` with `{type:'object', properties?, required?}` schemas; `ToolAnnotations = {title?, readOnlyHint?, destructiveHint?, idempotentHint?, openWorldHint?}`. | Documented | AHP types |
| Per session: `SessionState.activeClients[]`; "A session MAY have several active clients." A call carries `contributor: {kind:'client', clientId}`, and ownership is stable once the call starts. The host adds a `session/inputNeededSet` entry of kind `toolClientExecution` with `{turnId, clientId, toolCall: ToolCallRunningState}`, which does not raise the InputNeeded status. The client answers with `chat/toolCallComplete {turnId, toolCallId, result: ToolCallResult, requiresResultConfirmation?}` and can stream progress with `chat/toolCallContentChanged`. `ToolCallResult = {success, pastTenseMessage, content?, structuredContent?, resultMetadata?, error?}`. | Documented | AHP types |
| Disconnect: "The server SHOULD automatically dispatch that removal when an active client disconnects" or "does not reconnect within a host-defined grace period"; "The host SHOULD also cancel that client's in-flight tool calls" with `result.success = false`. VS Code docs: "These tools require that client to remain connected." | Documented | AHP spec; VS Code docs |
| In VS Code's host, `ActiveClientToolSet` is "Shared between the Copilot and Claude providers", exposes a merged tool view to the SDK and routes calls back to the owning client; on a name clash the preferred client wins, then first-inserted; "a single long-lived instance per session URI survives SDK-session dispose / resume cycles", and reconnecting with an identical tool list does not restart the SDK. | Documented (source only) | `VSC:node/activeClientState.ts` |
| The grace-period value; whether client tools go through the normal confirmation flow (`isWithheldClientTool` withholds `semantic_search` under managed permission rules, which suggests policy applies); whether client tools fall outside MCP allowlist policies. | Unverified | |

### MCP

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| MCP connects agents to tools and context; latest spec revision 2026-07-28. AHP has an optional MCP channel (stability: Release candidate) and its `authenticate` supports `target.kind: "mcpServer"`. | Documented | AHP spec |
| VS Code: stable `lm.registerMcpServerDefinitionProvider` and `mcpServerDefinitionProviders`; proposed `lm.startMcpGateway()`. Policies `ChatMCP` (`chat.mcp.access`), `ChatAllowedMcpServers`, `ChatDeniedMcpServers`, `ChatAllowManagedMcpServersOnly`, `McpGalleryServiceUrl`; managed settings `allowedMcpServers` / `deniedMcpServers`; GitHub policies "MCP servers in Copilot" and "Restrict MCP access to registry servers". | Documented (gateway Experimental) | https://code.visualstudio.com/docs/enterprise/policies |
| SDK: `mcp.{servers,disabledServers,onAuthRequest,enableApps}`; custom tools in-process through `defineTool` ([Custom tools and agents](#custom-tools-and-agents)). | Documented | SDK README |

### VS Code extension tools

`lm.registerTool` tools show a generic confirmation every time and work in the Copilot harness only while the contributing extension is enabled in that window and the window stays connected; `ChatAgentExtensionTools` can disable them (Documented, checked 2026-11-28; see [Stable APIs](#stable-apis-to-build-on)).

## Authentication

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| AHP: agents declare `AgentInfo.protectedResources` in the RFC 9728 shape; the client sends `authenticate {channel:"ahp-root://", resource, token, expiresIn?, scopes?, target?, accountId?}`. Errors `AuthRequired` (-32007) and the `auth/required` notification (reason `required` or `expired`). The spec example is resource `https://api.github.com`, auth server `https://github.com/login/oauth`, resource name "GitHub Copilot": the client hands the user's GitHub token to the host. | Documented | `docs/specification/authentication.md` |
| "Authentication status is per-connection (each client authenticates independently)", but the same document contains a design note "Authentication is per-resource, not per-connection." | Unverified (conflict) | As above |
| VS Code's implementation: `node/agentHostAuthenticationScope.ts` is per connection and cleared on dispose ("Authentication connection has ended"); `node/agentHostAuthenticationService.ts` keeps a host-wide `_tokens` map keyed by resource, scopes and target, records the accepting `clientId`, falls back to an "ambient" token; per-session sponsor bindings require "a validated GitHub owner". | Documented (source only) | VS Code source |
| Whether a second client that never authenticates can create Copilot sessions on the built-in host using the workbench's ambient token; whether a token from `vscode.authentication.getSession('github', …)` is accepted for the `https://api.github.com` resource. | Unverified | |
| VS Code's own Agent Host has had token problems: a GHE 401 and no re-acquire after a 401. | Documented | https://github.com/microsoft/vscode/issues/337661, https://github.com/microsoft/vscode/issues/341484 |
| SDK priority: an explicit token; `GITHUB_COPILOT_API_TOKEN` plus `COPILOT_API_URL`; `COPILOT_GITHUB_TOKEN`, then `GH_TOKEN`, then `GITHUB_TOKEN`; stored `copilot login` credentials (OS keychain); `gh auth` credentials. | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/auth/authenticate.md |
| Token types `gho_` (OAuth app), `ghu_` (GitHub App user-to-server) and `github_pat_` are supported; a fine-grained PAT needs the "Copilot Requests" permission; classic `ghp_` is not supported. | Documented | As above; CLI README |
| `github.tokenProvider` is called with reason `initial\|refresh`, must return `expiresIn` with more than an hour left, and never falls back to ambient auth; `useLoggedInUser:false` also ignores the env-var tokens. `github.clientId`/`clientSecret` (since 2.0.4-preview.0) run runtime-managed sign-in with your own GitHub.com OAuth or GitHub App; omit them to use the built-in Copilot CLI app; they do not apply to enterprise-host sign-in. | Documented | https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/github-oauth.md |
| GitHub App installation tokens give organization-attributed usage, needing organization policy but no user seat. BYOK via `inference.providers` (`NamedProviderConfig`) with `github.capi.enabled:false`; key-based auth only; keys never persisted. | Documented | SDK docs |
| The PoC token bridge (2026-11-29) also uses `vscode.authentication` members beyond `getSession`: the session's account label (`AuthenticationSession.account.label`), `authentication.getAccounts` (required by its automatic flow, which asks for the expected account directly; only if present in the fallback command), `authentication.onDidChangeSessions`, the `getSession` options `clearSessionPreference` and `account`, and the `onStartupFinished` activation event. They belong to VS Code's published extension API but are not in the research notes; nor is whether the account label equals the GitHub login, which the PoC's account guard relies on (a wrong assumption fails safe: the run stops). | Unverified: not researched | |
| Reusing `vscode.authentication.getSession('github', …)` with the SDK: no official doc describes or permits it; it probably works technically, since VS Code's provider issues `gho_` tokens; the documented routes are the logged-in CLI user or your own OAuth or GitHub App. | Unverified | |
| A Copilot seat is required. | Documented | https://docs.github.com/en/copilot/how-tos/copilot-cli/administer-copilot-cli-for-your-enterprise |
| GHE.com: the CLI uses `GH_HOST`/`COPILOT_GH_HOST`; open bugs include SDK session-level tokens still routing to api.github.com; the SDK docs do not cover ghe.com. | Documented | https://github.com/github/copilot-cli/issues/4938, https://github.com/github/copilot-cli/issues/4527, https://github.com/github/copilot-cli/issues/4378 |
| GHES: the CLI is GA only from GHES 3.22.3, and only as admin-configured BYOK/offline (`COPILOT_PROVIDER_GHES_HOST`, `COPILOT_PROVIDER_GHES_TOKEN`, `COPILOT_OFFLINE`); GitHub-hosted models are not available there. | Documented | https://docs.github.com/en/enterprise-server@3.22/copilot/copilot-on-ghes/set-up-copilot-cli |

## Licensing

### Software licences

| Component | Licence | Label (checked 2026-11-28) | Source |
|---|---|---|---|
| Agent Host Protocol (spec, types, clients) | MIT, "Copyright © 2026 Microsoft" | Documented | https://github.com/microsoft/agent-host-protocol |
| Microsoft Copilot SDK | MIT, copyright GitHub, Inc. | Documented | https://github.com/microsoft/copilot-sdk |
| SDK platform packages (e.g. `@microsoft/copilot-sdk-win32-x64`) | MIT per npm metadata; whether the bundled binaries are MIT or fall under the CLI licence is not established | Documented (metadata); Unverified (binaries) | https://registry.npmjs.org/@microsoft/copilot-sdk |
| Copilot CLI | Proprietary GitHub Copilot CLI License: unmodified redistribution only, and only inside an app that does more than the CLI | Documented | https://raw.githubusercontent.com/github/copilot-cli/main/LICENSE.md |
| Redistribution terms for the SDK's native runtime in other hosts | Not found | Unverified | |
| VS Code Server, which `code agent host` downloads and runs ([Running a host](#running-a-host-code-agent-host)) | Its own licence terms, below | Documented for what the text says (read 2026-11-29) | https://code.visualstudio.com/license/server, reached from https://aka.ms/vscode-server-license |

**VS Code Server licence.** The first dedicated host start showed that the CLI downloads the VS Code Server and passes `--accept-server-license-terms` to it by itself, and that the licence notice appears only in the supervisor's log (Verified by run, 2026-11-29, `20261129T145444Z-P0-4`). The licence text was read on 2026-11-29 at the source above; the page shows no version or date. What it says, by section (Documented for what the text says; paraphrased except where quoted, so read the source for the exact wording):

| Section | What the text says |
|---|---|
| 1.1 | Permits running any number of copies together with Visual Studio Code to develop and test your own applications, and requires a Visual Studio Code licence for any use |
| 5 | Allows only the uses the agreement expressly grants, and requires respecting the software's technical limits on how it may be used. Forbids reverse engineering, decompiling or disassembling it (5.1); hosting, sharing, publishing, renting or leasing it (5.4); and offering it stand-alone, or to "combine it with any of your applications for others to use" (5.5) |
| 2.1 | The software may gather information about the user and their use of it and send it to Microsoft; some of this can be turned off, not all |
| Not mentioned | Third-party clients, programmatic control, the Agent Host Protocol, `code agent host` and GitHub Copilot |

We draw no legal conclusion. Three findings relate to these sections, and the owner decides what follows ([00, Needs you](00-overview-and-decisions.md#needs-you); risk in [10](10-security-and-enterprise.md#vs-code-server-licence)): a third-party client driving the server is neither expressly permitted nor expressly forbidden by the text; section 5.5 is the clause that could matter if co-team is given to other people, although co-team never distributes the server (each user's own VS Code CLI downloads it); section 5.1 relates to `VSCODE_AGENT_FOLDER`, found by reading strings in the CLI binary ([Running a host](#running-a-host-code-agent-host)); section 2.1 relates to the server's observed outbound connection (same section). The owner accepted these terms on 2026-11-29 for the proof of concept on the owner's own machine (notice text id `2db6be3a4be5`); that acceptance does not answer the question for a tool other people use.

**How the two fallbacks differ.**

| Route | What runs, and under which licence | Label |
|---|---|---|
| Built-in host ([ADR 0002](adr/0002-built-in-host-binding.md)) | VS Code's own agent host, started by VS Code for its own chat inside the installation the user already has, under VS Code's own licence; co-team starts no VS Code Server for it. Its own risk stays the undocumented endpoint | Documented that it is VS Code's own host process (research notes); what VS Code's product licence says about third-party clients driving it: Unverified: not researched |
| Copilot SDK | `@microsoft/copilot-sdk` is MIT and brings its own runtime as platform packages (`@microsoft/copilot-sdk-win32-x64` and others) whose npm metadata also says MIT; whether those binaries are MIT or fall under the proprietary GitHub Copilot CLI License is not established. No VS Code Server is involved | Documented (SDK and metadata, [copilot-sdk-and-cli.md](research-notes/copilot-sdk-and-cli.md), checked 2026-11-28); Unverified (binaries) |

In passing, the downloaded VS Code Server ships the same `@microsoft/copilot-sdk-win32-x64` runtime (Verified by run, 2026-11-29, `20261129T145444Z-P0-4`).

**This project's licence.** The owner created the GitHub repository with the GNU AGPL v3 (`LICENSE` at the repository root, the licence text alone), recorded 2026-11-29 as the owner's choice. Whether it is "AGPL-3.0-only" or "AGPL-3.0-or-later" is not stated, so manifests carry no SPDX identifier until the owner chooses (decision D16 in [00](00-overview-and-decisions.md)).

**Planned dependencies.** What the research notes record; "none recorded" means the notes record nothing that conflicts, not a legal opinion.

| Dependency | Licence in the research notes | Conflict shown in the notes |
|---|---|---|
| `@microsoft/agent-host-protocol` (AHP client, 1.1.0) | MIT, "Copyright © 2026 Microsoft" (repository; [agent-host-protocol-and-landscape.md](research-notes/agent-host-protocol-and-landscape.md)); `poc\package-lock.json` also records MIT | None recorded |
| `@microsoft/copilot-sdk` (fallback, 2.0.4) | MIT, copyright GitHub, Inc. ([copilot-sdk-and-cli.md](research-notes/copilot-sdk-and-cli.md)) | None recorded |
| SDK platform runtime packages (`@microsoft/copilot-sdk-win32-x64` and others) | npm metadata says MIT; whether the binaries fall under the proprietary GitHub Copilot CLI License is Unverified (same note) | Open: if the CLI License applies, its terms (unmodified redistribution only, and only inside an app that does more than the CLI) would govern bundling them in a VSIX; the notes do not settle it. Not shipped until the route needs it |
| Copilot CLI | Proprietary GitHub Copilot CLI License (same note) | Not a planned dependency |
| VS Code Server | Its own licence (above) | Not shipped by co-team: each user's VS Code CLI downloads it |
| `@xyflow/react`, React, zod, esbuild, vitest, fast-check, pnpm, TypeScript, the SDK's `koffi`, `vscode-jsonrpc` and `lossless-json`, the bundled `node.exe` (M6) | Not recorded in the research notes | Unverified: not researched |

### Subscriptions and billing

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Since 2026-06-01 most plans are metered in GitHub AI Credits (1 credit = $0.01), priced per token by model. Monthly allowances: Pro 1,500 (1,000 base + 500 flex), Pro+ 7,000, Max 20,000; Business 1,900 and Enterprise 3,900 per user, pooled. Annual Pro/Pro+ subscribers stay on legacy premium requests (one per prompt times the model multiplier) until their plan expires. | Documented | https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing |
| Copilot CLI and "third-party coding agents" both consume credits. The SDK FAQ still describes per-prompt counting (legacy wording). The OAuth guide says usage is billed to each user's own subscription and rate limits. | Documented | As above; SDK FAQ; github-oauth.md |
| Cloud sandboxes are billed from 2026-11-23. | Documented | https://github.blog/changelog/2026-10-28-work-from-anywhere-with-a-new-connected-copilot-cloud-experience/ |
| No numeric rate limits and no cap on concurrent top-level sessions are published. | Unverified (not found) | https://docs.github.com/en/copilot/concepts/usage-limits |
| Usage data: the AHP protocol gives tokens only ([Status, usage and changes](#status-usage-and-changes)); the 1.148.0 host adds `cost`, `copilotUsage.totalNanoAiu` and `quotaSnapshots` in `chat/usage` `_meta`, host-specific (Verified by run `20261129T202203Z-P0-9`); the SDK gives cost multipliers, checkpoints, quota and a credit budget ([Usage telemetry](#usage-telemetry)). The cost of 5 to 10 parallel sessions cannot be computed in advance: cost is token-metered per model call, and subagents and fleet multiply it. | Documented | As cited |

### Terms

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| GitHub Generative AI Services Terms (March 2026; they replace the Copilot product-specific terms deprecated 2026-03-05): use is subject to the Acceptable Use Policies; the customer is solely responsible for any app or agent built with the services; third-party products are used at your own risk; previews are opt-in under the pre-release terms. | Documented | https://github.com/customer-terms/github-generative-ai-services-terms?locale=en-US |
| Terms of Service: one login per person; no sharing tokens to get around rate limits; GitHub decides what counts as excessive usage; no resale. Acceptable Use: no excessive automated bulk activity and no undue burden on servers. Pre-release terms: as-is, may be discontinued, liability capped at $500. | Documented | https://docs.github.com/en/site-policy/github-terms/github-terms-of-service |
| SDK README and FAQ: a subscription is required unless you use BYOK; community SDKs are unsupported; no clause allows or forbids third-party products. The GA changelog says the SDK is for embedding Copilot in your own apps, services and developer tools; the OAuth guide describes multi-user apps billed to each user (implicit endorsement, not a grant). | Documented | SDK README; GA changelog; github-oauth.md |
| The terms are silent on SDK-specific third-party rules, reusing VS Code's token, integration-id registration or a partner programme, and concurrency or automation limits. | Unverified (not found) | |
| Other vendors: Anthropic forbids third-party products from offering claude.ai login unless previously approved (API keys instead); OpenAI: "App-server authentication has never been permitted for commercial or hosted services". | Documented | https://code.claude.com/docs/en/agent-sdk/overview, https://learn.chatgpt.com/docs/app-server |

## Enterprise policies

### VS Code device policies

Delivered by Group Policy ADMX, macOS `.mobileconfig` or Linux `/etc/vscode/policy.json` (Documented, checked 2026-11-28; https://code.visualstudio.com/docs/enterprise/policies):

| Area | Policies (setting) |
|---|---|
| Agent mode | `ChatAgentMode` (`chat.agent.enabled`) |
| MCP | `ChatMCP` (`chat.mcp.access`), `ChatAllowedMcpServers`, `ChatDeniedMcpServers`, `ChatAllowManagedMcpServersOnly`, `McpGalleryServiceUrl` |
| Extension tools | `ChatAgentExtensionTools` (`chat.extensionTools.enabled`) |
| Tool approval | `ChatToolsAutoApprove` (`chat.tools.global.autoApprove`), `ChatToolsEligibleForAutoApproval`, `ChatToolsTerminalEnableAutoApprove` (`chat.tools.terminal.enableAutoApprove`) |
| Hooks and plugins | `ChatHooks`, `ChatAllowManagedHooksOnly`, `ChatPluginsEnabled`, `ChatEnabledPlugins`, `ChatStrictPluginOnlyCustomization` |
| Models and harnesses | `ChatDefaultModel`, `ChatEditorPreferCopilotHarness`, `Claude3PIntegration`, `Codex3PIntegration` |
| Extensions | `AllowedExtensions` (`extensions.allowed`: publisher, `<publisher>.<ext>`, version lists, `@platform`, `"stable"`) |

### Copilot managed settings

Delivered by MDM, by the server (`copilot/managed-settings.json` in the organization's `.github-private` repository) or by a file; precedence MDM, then server, then file, then user; they override device policies (Documented, checked 2026-11-28; https://code.visualstudio.com/docs/enterprise/manage-ai-settings, https://docs.github.com/en/copilot/reference/enterprise-managed-settings-reference).

| Key | Effect |
|---|---|
| `permissions.allow` / `ask` / `deny` | Regex shell rules; a non-empty `deny` forces the Copilot harness |
| `permissions.defaultMode`, `permissions.disableBypassPermissionsMode`, `permissions.disableAssistedPermissionsMode` | Approval modes |
| `allowedMcpServers` / `deniedMcpServers`, `sandbox`, `model`, `fusionTier`, `enabledPlugins` | Tools, sandbox and model |
| `remoteControl` | `disabled` / `requireSSO` / `enabled`; how it affects external AHP clients is Unverified |
| `vscode.allowedHarnesses` | File or MDM only; without it, Claude and Codex are disabled whenever managed settings apply |
| `strictPluginOnlyCustomization` | `true` or a list that can include `"extensions"` (1.146), so it can block extension-contributed customizations |

### GitHub organization and enterprise policies

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| Policies that apply to VS Code: "Configure models", "Configure custom models", "MCP servers in Copilot", "Restrict MCP access to registry servers", "Editor preview features", "Content exclusion". | Documented | VS Code enterprise docs |
| A Copilot seat is required; the Copilot CLI policy sits under AI Controls → Clients; the Copilot app has had its own policy since 2026-07-27. Only enterprise-enabled models are available in the CLI. | Documented | https://docs.github.com/en/copilot/how-tos/copilot-cli/administer-copilot-cli-for-your-enterprise |
| The supported-surfaces table has no SDK column. It says the CLI supports "MCP servers in Copilot", "Restrict MCP access to registry servers", content exclusion, model policy and Copilot Memory. | Documented | https://docs.github.com/en/copilot/reference/supported-surfaces-for-policies |
| The CLI concepts page says the CLI cannot yet support the organization-level "MCP servers in Copilot" and "MCP Registry URL" policies; an older how-to says the CLI does not support content exclusion. | Unverified (conflict with the row above) | https://docs.github.com/en/copilot/concepts/copilot-surfaces/copilot-cli |
| Content exclusion: the concepts page lists VS Code "Chat and agent" as Supported, while older how-to pages say Agent mode is unsupported. The content-exclusion page warns that indirect file access may be missed, so it is not a security boundary. Nothing says whether it applies to SDK sessions. | Unverified (conflict); Documented (warning) | VS Code and GitHub docs |

### Policy on each route

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| SDK: `github.fetchManagedSettings` is opt-in; only when true does the runtime fetch enterprise managed settings at session bootstrap. `policy.excludedManagedSettings` lets a "trusted host" exclude managed-setting paths. Events `session.managed_settings_enforced` and `session.warning` with `policy_blocked`. `policy.allowedModels` is set by the host app. | Documented | SDK docs |
| AHP on VS Code's host: enterprise policy can remove `autoApprove` (`copilotApprovalPolicy.ts`); `isWithheldClientTool` withholds `semantic_search` under managed permission rules. | Documented (source only) | VS Code source |
| Whether a standalone host (`code agent host`) enforces enterprise managed settings; whether disabling the CLI policy blocks SDK sessions; per-request audit logging. | Unverified | |
| Copilot CLI remote control `/remote on\|off\|share` is GA (2026-05-18) on web, mobile and VS Code; an admin must enable it for Business and Enterprise. | Documented | CLI command reference |
| Proxy and certificates: PAC-aware system proxy (v2.0.0); `network.resolveProxy` (Experimental) with Negotiate, Basic and Kerberos callbacks; `extraCaCertificates` for the sandbox network config (2.0.4-preview.5); the CLI's `/sandbox ca`. | Documented; Experimental where stated | SDK release notes |
| Telemetry and data: `COPILOT_TELEMETRY_DISABLED=true`, `github.telemetryEnabled` (default enabled), `observability.telemetry` (OTel, `captureContent`), `clientInfo`. CLI sessions sync to the user's GitHub account by default (`--sync-session`, subject to an organization storage policy). The integration id is env-only: `GITHUB_COPILOT_INTEGRATION_ID`, default `copilot-developer-cli`. | Documented | SDK and CLI docs |

The effect of a *changed* policy (a model disabled, an MCP server denied, shell rules, auto-approve removed, `remoteControl`, `strictPluginOnlyCustomization`, hook policies) on a standalone host or the SDK cannot be tested without policy administrator rights, which the owner does not have. The design report proposed a side-by-side comparison of native and standalone behaviour on the owner's Enterprise seat (design-report section 8); since 2026-11-29 no Enterprise seat is used for testing (owner constraint), so the proof of concept tests no enterprise policy at all, and that comparison waits for the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check).

## Technical limitations

| Limitation | Affects | Label (checked 2026-11-28) |
|---|---|---|
| No stable VS Code API controls Copilot sessions; proposals cannot be published. | Integration route | Unsupported (API); Experimental (proposals) |
| AHP has no system-prompt or instructions field; model and custom agent are per message. | Role instructions, model choice | Documented |
| Custom agents in Copilot-harness sessions may be gated by `github.copilot.chat.cli.customAgents.enabled` (default `false`). | Role instructions | Documented (setting); Unverified (effect on a dedicated host) |
| Client tools and customizations belong to the active client and are removed after a grace period of unknown length; in-flight calls fail on disconnect. | Our tools, recovery | Documented; grace period Unverified |
| Any attached client can answer a confirmation; arbitration is unspecified. A same-user process can read the local endpoint's connection token. | Approvals, security | Documented; arbitration Unverified |
| Pending tool calls expose raw `toolInput`, with no command-line or path field. | Automated scope checks | Documented |
| AHP usage has tokens only, no cost or credit field, in the protocol; `_meta` is "provider-specific metadata", where the 1.148.0 host puts `cost`, nano-AIU and quota snapshots (host-specific, Verified by run `20261129T202203Z-P0-9`). | Usage display | Documented; the host fields Verified by run |
| No parent/child relationship between sessions in AHP; native session tools ask for confirmation on every message and have hourly limits. | Delegation, messaging | Documented |
| Host worktrees are created on first send; archiving a worktree session commits and removes it. | Worktree ownership | Documented (source only) |
| The built-in host's local endpoint has no stability statement and has already changed schema once. | Built-in host binding | Documented (source only) |
| The built-in host ends when VS Code quits. | Durability | Documented |
| Enterprise policy enforcement on a host we start is unknown and is not tested in the proof of concept; the enterprise readiness check is the first test. | Enterprise use | Unverified |
| `code agent host` runs the VS Code Server, whose licence terms the CLI accepts by itself (`--accept-server-license-terms`); the text does not mention third-party clients. | Dedicated-host route, distribution | Verified by run (flag, 2026-11-29); licence text Documented (read 2026-11-29) |
| VS Code's Agents window does not host extension views. | UI placement | Documented |
| AHP 1.0 is under two months old; client 0.x releases broke often; no deprecation-window commitment. | Maintenance | Documented; commitment Unverified |
| SDK v2 is days old; previews rename things; SDK and runtime must match; one native library per process; in-process mode has no crash isolation. | SDK fallback | Documented |
| SDK enforcement gaps: managed settings opt-in, subagents can use tools excluded from the main agent, `skipPermission`, trusted repo hooks. | SDK fallback, security | Documented |
| No SDK API for Git worktrees; fleet workers share one filesystem. | Isolation | Documented |
| No published rate limits or top-level session caps; subagent caps per plan with conflicting defaults. | Concurrency | Unverified |
| Content exclusion is not a security boundary. | Security | Documented |
| Terms neither forbid nor explicitly permit third-party orchestrators. | Product risk | Unverified (silent) |

### Conflicts and empty searches

Reported as the notes report them. None is resolved here; the "Meanwhile" column states only what the notes or [README](README.md) already prescribe, or which experiment will settle it.

**Where sources conflict**

| Topic | What the sources say | Meanwhile |
|---|---|---|
| VS Code version on the development machine | `vscode-extension-apis.md` read Stable 1.144.1's `product.json`; `design-report.md` reports 1.142.0 installed. | Settled by preflight P0 (2026-11-28): 1.142.0 was installed; 1.144.1 was one of twelve version folders the updater left behind, and 1.148.0 was staged but not applied. Since 2026-11-29 1.148.0 is installed. |
| Copilot provider id | The research notes and the plan use `provider: 'copilot'`. | A dedicated 1.148.0 host lists `copilotcli` (Verified by run, 2026-11-29). Use the id the host lists. |
| Proposed-API gate | Source shows no quality check on the `--enable-proposed-api <id>` path; the docs say proposals are Insiders only. | Not relied on; we use no proposals. |
| Content exclusion in VS Code | The concepts page lists VS Code "Chat and agent" as Supported; older how-to pages say Agent mode is unsupported. | Treat content exclusion as not a boundary either way. |
| Content exclusion and MCP policies in the CLI | The supported-surfaces table says the CLI supports "MCP servers in Copilot", "Restrict MCP access to registry servers" and content exclusion; the CLI concepts page says it cannot yet support "MCP servers in Copilot" and "MCP Registry URL"; an older how-to says it does not support content exclusion. | Unresolved; relevant only to the SDK fallback (E11). |
| `chat.agentHost.enabled` | 1.129 said "To opt in, enable chat.agentHost.enabled"; the key is absent from the current settings reference. | Unresolved; preflight records it. |
| Agent Host default before 1.143 | The 2026-08-26 blog says the Agent Host is enabled in Stable and Insiders; 1.130 described a progressive rollout. | Irrelevant once on 1.148. |
| AHP stability | Core channels are marked Stable (level 2); the doctrine says "Breaking changes may still be necessary while the protocol is under active development". | Pin versions; contract tests ([11](11-testing-strategy.md)). |
| AHP spec-site snippets | The clients guide still shows Kotlin `0.2.0` and Swift `from: "0.1.0"`, while clients are at 1.1.0. | Use package registries for versions. |
| AHP authentication scope | `authentication.md` says "Authentication status is per-connection"; the same document's design note says "Authentication is per-resource, not per-connection". VS Code's implementation has both a per-connection scope and a host-wide token map. | Always call `authenticate` on our own connection (E2). |
| Session URI form | The spec uses `ahp-session:/<uuid>`; VS Code's link code treats backend URIs as `<provider>:/<rawSessionId>`; the staged 1.148.0 CLI help's example is `copilot:/<uuid>`. A 1.148.0 host rejected a `subscribe` to `ahp-session:/<uuid>` sent before `createSession` answered (Verified by run, 2026-11-29, `20261129T171145Z-P0-6`). | Try the forms in a fixed order with one UUID and use the one the host accepts (P0 step 8, then E1). |
| SDK documentation versions | docs.github.com SDK pages describe v1 (`@github/copilot-sdk`, `RuntimeConnection.forUri`, `copilot --headless`, a 30-minute idle cleanup); the repository docs describe v2. | The research treated the repository docs as authoritative. |
| SDK server command | docs.github.com [backend-services](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/backend-services) says `copilot --headless --port 4321`; the CLI command reference lists neither `--headless` nor `--server`; the CLI changelog mentions `--ui-server` (1.0.115) and `--host-allow-session-creation` (1.0.111); the repository docs give `copilot-runtime --server`. | Not used: the fallback spawns the runtime over stdio. |
| SDK Rust package name | README: `copilot-sdk`; GA post: `github-copilot-sdk`. | Not used (TypeScript only). |
| SDK permission defaults | v2-breaking-changes: omitted `onRequest` leaves requests pending; compatibility.md: deny-by-default; README FAQ: first-party tools on, like `--allow-all`, with the handler governing each call. | Always supply `onRequest` (E11). |
| Subagent concurrency defaults | The CLI reference table gives per-plan limits (Pro 4, Enterprise 32) and default depth 6; the same page lists `COPILOT_SUBAGENT_MAX_CONCURRENT` default 32 and depth default 4. | Unresolved; E4 observes behaviour. |
| SDK billing wording | The SDK FAQ describes per-prompt counting; billing docs use AI credits. | The FAQ wording is legacy, per the research. |
| GitHub Copilot app status | A 2026-06-17 changelog says GA; the docs page states no status. | Overlap analysis only. |
| How AHP isolation is requested | `vscode-extension-apis.md`: "probably a `config` key; not confirmed"; the AHP follow-up found `isolation: 'folder'\|'worktree'` in VS Code's session config keys. | Not a contradiction; the follow-up is the newer finding (E5 confirms). |

**Searches that came up empty or were not completed**

| Area | Not found or not established |
|---|---|
| VS Code APIs | The release each proposal first shipped in; the releases that finalized the chat-provider and MCP-provider APIs; whether `vscode.lm` calls are billed in AI credits; whether `vscode.lm` model availability follows organization model policies; a public process for joining the proposed-API allowlist; the term "Agent HQ" in any current page. |
| VS Code session control | Whether `chat.open` lands in a Copilot-harness or Local session; whether `openNewSessionEditor.agent-host-copilotcli` is registered; whether an `agent-host-session://` link reveals a session; whether `vscode://agents/…` is an OS URL handler in Stable; any documented command that takes a session URI. |
| VS Code customizations | Whether extension-contributed `chatAgents` / `chatSkills` reach Copilot-harness sessions; the storage mechanism for organization-level agents; worktree path and branch naming; Copilot CLI's hidden `fleet` command. |
| AHP host | The output of `code agent endpoints`; whether third-party clients are supported against the editor's own host; whether a standalone host enforces managed settings; exactly one host per application instance; what happens when the last window closes; whether `listSessions` returns persisted history. |
| AHP client control | The active-client grace period; whether client tools go through confirmation; how client-published plugin content reaches the host; whether `autoApprove`, `mode` and `permissions` are `sessionMutable`; the shape of `permissions`; multi-client arbitration; the Copilot harness's confirmation option ids; changeset operation ids other than merge; which harnesses get host session tools and which setting enables them; whether a second client can ride the workbench token; whether a `vscode.authentication` token is accepted; how `remoteControl` affects external clients. |
| AHP research coverage | Only the first 100K of about 719K characters of `node/copilot/copilotAgent.ts` were read; `types/channels-changeset/actions.ts`, `docs/specification/subscriptions.md` and the samples repository were not re-read in the follow-up; the `protocol.md` that `common/state/AGENTS.md` refers to was not found. |
| Copilot SDK | v2 entries in `CHANGELOG.md`; a deprecation policy or SLA; the licence of platform-package binaries; whether `github/copilot-agent-runtime` is public; memory and CPU per session; whether in-process hosting is safe in the extension host; the TS fork method; `getLastSessionId`; exact TS names of `sessions.findByName` and `sessions.import`; an SDK worktree API; whether SDK sessions load `AGENTS.md` and `.github/copilot-instructions.md`; the order of `onPreToolUse` and `onRequest`; whether hooks fire for subagent and MCP calls; whether SDK sessions appear in VS Code or `copilot --resume`; names of built-in explore and task subagents. |
| GitHub policy and terms | Whether disabling the CLI policy blocks SDK sessions; per-request audit logging; published rate limits or top-level session caps; any terms clause on third-party orchestrators, VS Code token reuse, integration ids or automation limits; an organization-level scope for Copilot Memory; a GA notice for Claude and Codex as assignable agents. |
| Licences and host behaviour (2026-11-29) | Whether a third-party client may drive the VS Code Server under its licence; what VS Code's product licence says about third-party clients of the built-in host; the licences of `@xyflow/react`, React, zod, esbuild, vitest, fast-check, pnpm, TypeScript, `koffi`, `vscode-jsonrpc`, `lossless-json` and the bundled `node.exe`; what the server's outbound connection is for; the `vscode.authentication` members the PoC token bridge uses beyond `getSession`, and whether the account label is the GitHub login. |
| Portability | Any Visual Studio extensibility API for driving Copilot agent sessions; whether Visual Studio or JetBrains will adopt AHP; whether the SDK's in-process runtime works in VSSDK (.NET Framework) or VisualStudio.Extensibility hosts; redistribution terms for the native runtime; custom tools in Codex other than through MCP. |

## Official references

Every URL cited above, deduplicated and grouped by the vendor that publishes it. Source files read without a URL are listed under the two short prefixes. All checked 2026-11-28.

### Microsoft: VS Code

- https://code.visualstudio.com/docs/agents/concepts/agent-host
- https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture
- https://code.visualstudio.com/docs/agents/reference/ai-settings
- https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference
- https://code.visualstudio.com/docs/agents/run/agents-window
- https://code.visualstudio.com/docs/agents/run/agents-window-configuration
- https://code.visualstudio.com/docs/agents/run/move-to-copilot
- https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions
- https://code.visualstudio.com/docs/agents/run/subagents
- https://code.visualstudio.com/docs/agents/run/worktrees
- https://code.visualstudio.com/docs/copilot/agents/copilot-cli
- https://code.visualstudio.com/docs/enterprise/policies
- https://code.visualstudio.com/docs/enterprise/manage-ai-settings
- https://code.visualstudio.com/license/server, reached from https://aka.ms/vscode-server-license (read 2026-11-29)
- https://code.visualstudio.com/api/extension-guides/ai/chat
- https://code.visualstudio.com/api/references/commands
- https://code.visualstudio.com/api/advanced-topics/using-proposed-api
- https://code.visualstudio.com/api/ux-guidelines/webviews
- https://code.visualstudio.com/updates/v1_129
- https://code.visualstudio.com/updates/v1_130
- https://code.visualstudio.com/updates/v1_143
- https://code.visualstudio.com/updates/v1_146
- https://code.visualstudio.com/updates/v1_148
- https://github.com/microsoft/vscode/pull/348894
- https://github.com/microsoft/vscode/issues/320880
- https://github.com/microsoft/vscode/issues/337661
- https://github.com/microsoft/vscode/issues/341484
- https://github.com/microsoft/vscode/issues/343366
- Source under `VSC:` = https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/ : `LOCAL_ENDPOINT.md`, `common/sessionConfigKeys.ts`, `common/sessionConfigProperties.ts`, `common/permissionRules.ts`, `common/serverToolNames.ts`, `common/sessionActionLimiter.ts`, `common/openSessionLink.ts`, `node/activeClientState.ts`, `node/shared/sessionServerTools.ts`, `node/sessionDataService.ts`, `node/localAgentHostMetadata.ts`, `node/agentHostAuthenticationScope.ts`, `node/agentHostAuthenticationService.ts`, `node/copilot/copilotAgent.ts`
- Other VS Code source named without a URL: `vscode.d.ts` and `src/vscode-dts/` proposals, `chatActions.ts`, `chatSessions.contribution.ts`, `chatPromptFilesContribution.ts`, `extensionsProposedApi.ts`, `extensionManifestPropertiesService.ts`, `cli/src/commands/args.rs`, `src/vs/base/common/network.ts`, `copilotApprovalPolicy.ts`; `vscode-vsce/src/publish.ts`; issues #318855, #327671, #265496, #333934, #344550

### Microsoft: Agent Host Protocol

- https://microsoft.github.io/agent-host-protocol/
- https://microsoft.github.io/agent-host-protocol/guide/doctrine
- https://microsoft.github.io/agent-host-protocol/guide/implementations.html
- https://github.com/microsoft/agent-host-protocol
- https://github.com/microsoft/agent-host-protocol-samples
- https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/docs/specification/versioning.md
- https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/clients/typescript/CHANGELOG.md
- https://www.nuget.org/packages/Microsoft.VisualStudioCode.AgentHostProtocol
- Source under `AHP:` = https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/ : `types/channels-session/commands.ts`, `types/channels-chat/state.ts`, `types/channels-chat/actions.ts`, `docs/specification/session-channel.md`, `docs/specification/chat-channel.md`, `docs/specification/authentication.md`

### Microsoft: Copilot SDK, Visual Studio and other

- https://github.com/microsoft/copilot-sdk
- https://github.com/microsoft/copilot-sdk/releases/tag/v2.0.0
- https://github.com/microsoft/copilot-sdk/blob/main/docs/v2-breaking-changes.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/nodejs/README.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/in-process-runtime.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/local-cli.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/backend-services.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/multi-tenancy.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/setup/github-oauth.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/auth/authenticate.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/steering-and-queueing.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/streaming-events.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/session-persistence.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/custom-agents.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/fleet-mode.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/usage-and-billing.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/hooks/pre-tool-use.md
- https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/troubleshooting/compatibility.md
- https://commandline.microsoft.com/microsoft-copilot-sdk-2-0-github/
- https://devblogs.microsoft.com/visualstudio/?p=257637

### GitHub

- https://docs.github.com/en/copilot/reference/enterprise-managed-settings-reference
- https://docs.github.com/en/copilot/reference/supported-surfaces-for-policies
- https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference
- https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server
- https://docs.github.com/en/copilot/concepts/copilot-surfaces/copilot-cli
- https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app
- https://docs.github.com/en/copilot/concepts/agents/github-copilot-app
- https://docs.github.com/en/copilot/concepts/agents/copilot-cli/fleet
- https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing
- https://docs.github.com/en/copilot/concepts/usage-limits
- https://docs.github.com/en/copilot/how-tos/copilot-cli/administer-copilot-cli-for-your-enterprise
- https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/chronicle
- https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/backend-services
- https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-projects
- https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api
- https://docs.github.com/en/enterprise-server@3.22/copilot/copilot-on-ghes/set-up-copilot-cli
- https://docs.github.com/en/site-policy/github-terms/github-terms-of-service
- https://github.com/customer-terms/github-generative-ai-services-terms?locale=en-US
- https://github.blog/engineering/engineering-principles/building-the-agent-host-protocol-for-sessions-that-continue-across-devices/
- https://github.blog/ai-and-ml/generative-ai/migrating-the-github-copilot-runtime-to-rust-using-copilot/
- https://github.blog/ai-and-ml/github-copilot/run-multiple-agents-at-once-with-fleet-in-copilot-cli/
- https://github.blog/changelog/2026-06-02-copilot-sdk-is-now-generally-available/
- https://github.blog/changelog/2026-10-28-github-copilot-sdk-is-becoming-microsoft-copilot-sdk/
- https://github.blog/changelog/2026-10-28-work-from-anywhere-with-a-new-connected-copilot-cloud-experience/
- https://github.blog/changelog/2026-10-28-github-intelligence-puts-your-code-context-and-history-to-work
- https://github.blog/changelog/2026-02-26-claude-and-codex-now-available-for-copilot-business-pro-users/
- https://raw.githubusercontent.com/github/copilot-cli/main/LICENSE.md
- https://raw.githubusercontent.com/github/copilot-cli/main/changelog.md
- https://github.com/github/copilot-cli/issues/4378
- https://github.com/github/copilot-cli/issues/4527
- https://github.com/github/copilot-cli/issues/4938
- https://github.com/github/copilot-cli/issues/5492
- https://github.com/github/copilot-sdk/issues/1080
- https://github.com/github/copilot-sdk/issues/1889
- https://github.com/github/copilot-sdk/issues/2812
- https://github.github.com/spec-kit/

### Package registries

- https://registry.npmjs.org/@microsoft/copilot-sdk

### Other vendors and projects

- https://code.claude.com/docs/en/agent-teams
- https://code.claude.com/docs/en/agent-sdk/overview
- https://code.claude.com/docs/en/agent-sdk/typescript
- https://learn.chatgpt.com/docs/app-server
- agentclientprotocol.com (named without a path in the notes)
- https://www.conductor.build/docs
- https://github.com/BloopAI/vibe-kanban
- https://nimbalyst.com/crystal
- https://github.com/smtg-ai/claude-squad
- Named without a URL: `formulahendry/vscode-wechat-ahp`, `formulahendry/vscode-acp`, `formulahendry/ahp-acp-gateway`; Marketplace extensions Copilot Orchestrator (JeromyStatia), Agent Dashboard (AmiSchreiber), Copilot Multi-Agent (mvduijnhoven)

## Existing tools and overlap

### GitHub first-party

| Tool | What it does | Label (checked 2026-11-28) | Source |
|---|---|---|---|
| Connected cloud experience (2026-10-28, GA on paid plans) | Start a task from github.com, Mobile, CLI, the Copilot app, VS Code, Slack or Teams and continue elsewhere; cloud sandboxes billed from 2026-11-23; Copilot CLI `--environment-host` registers your own machine; devices also through "GitHub Mission Control" | Documented | https://github.blog/changelog/2026-10-28-work-from-anywhere-with-a-new-connected-copilot-cloud-experience/ |
| Mission control, agents panel, repository Agents tab | Assign, steer and track tasks; Claude and Codex as assignable agents were public preview as of 2026-02 (no GA notice found) | Documented; Claude and Codex Experimental | https://github.blog/changelog/2026-02-26-claude-and-codex-now-available-for-copilot-business-pro-users/ |
| Copilot cloud agent | Assign issues via the GraphQL `replaceActorsForAssignable` mutation or REST; the agent tasks API is public preview | Documented; API Experimental | https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api |
| GitHub Copilot app (desktop, macOS, Windows, Linux; "built on GitHub Copilot CLI") | Parallel isolated sessions with own worktree and branch; canvases; automations; Interactive, Plan and Autopilot modes; parent sessions spawn child sessions with their own worktree, branch and agent loop | Documented (status conflict: see above) | https://docs.github.com/en/copilot/concepts/agents/github-copilot-app, https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app |
| Copilot app Projects | "Give Copilot a goal, and it coordinates the work", across several repositories or none; Library tab with User and Agent artifacts; Overview groups work as Needs input / Open / Working / Done with "Steer this session"; recurring automations | Experimental (public preview) | https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-projects |
| Copilot CLI | Custom agents (`--agent`, `/agent`); review agents (`/review`, `/rubber-duck`, `/research`, `/security-review`; `/subagents` sets per-agent models); `/fleet`; autopilot (`--autopilot`, `/autopilot`/`/goal`, `--mode=interactive\|plan\|autopilot`, `--max-autopilot-continues` default 5, finishing via `task_complete`); `/delegate` to the cloud agent; `/tasks` (background agents survive a CLI restart since 1.0.117); resume (`-r/--resume[=id\|prefix\|name]`, `--continue`, `--session-id`, `-n/--name`, `/fork`/`/branch`, `/undo`/`/rewind`); worktrees (`-w/--worktree[=NAME]`, `/worktree`, `/new worktree`, `/move`); `copilot workflow run`; non-interactive `-p`, `--output-format=json`, `--assisted-approval`, `--allow-tool/--deny-tool shell(git:*)` | Documented | https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference, https://raw.githubusercontent.com/github/copilot-cli/main/changelog.md |
| Copilot Memory (GA 2026-10-28) | Repository memories plus personal preferences; no organization-level scope documented; only the root agent writes memories (`/memory`); Copilot Dreaming is public preview | Documented; Dreaming Experimental | https://github.blog/changelog/2026-10-28-github-intelligence-puts-your-code-context-and-history-to-work |
| Copilot Spaces (GA 2026-06-02) | Organization-owned spaces with admin, editor and viewer roles; a REST API; replaced knowledge bases | Documented | GitHub changelog 2026-06-02 |
| GitHub Spec Kit (1.0.0, 2026-08-21) | Spec-driven slash commands (`/speckit.*`) for 30+ agents; prompt and command files only, no runtime control | Documented | https://github.github.com/spec-kit/ |

### VS Code first-party

| Tool | What it does | Label (checked 2026-11-28) | Source |
|---|---|---|---|
| Agents window | Sessions across workspaces, in parallel and in a grid; harness picker (Copilot, Claude, Codex) and environment picker (This Computer, SSH, Dev Tunnels, Dev Containers); New Worktree isolation; a Changes panel (Branch, Uncommitted, Session, Last Turn) with range feedback; Create PR; "Mark as Done" with `chat.agentSessions.autoMarkAsDoneMergedSessionsAfterDays` (Preview) | Documented | https://code.visualstudio.com/docs/agents/run/agents-window |
| Agents window experimental parts | Agent merge (`chat.agentMerge.enabled`), Inbox (`sessions.list.inboxEnabled`), cloud sessions; cloud automations are preview | Experimental | As above |
| Built-in planning | Ask, Agent and Plan agents; `/plan` with "Implement Plan / Approve Plan Only / Implement with Autopilot / Reject"; `/research` (Insiders preview) | Documented; `/research` Experimental | VS Code docs |
| Other built-ins | Automations, Send Later and Drafts (1.147), model comparison tools, Copilot Fusion (1.144), model routers (1.147, experimental) | Documented; routers Experimental | VS Code release notes |
| Session orchestration by agents | Agents can create, monitor and message sibling sessions in worktrees ([Cross-session communication](#cross-session-communication)) | Documented (source only) | As cited |

### Third-party tools

| Tool | What it does | How it drives the harness | Label (checked 2026-11-28) |
|---|---|---|---|
| Claude Code agent teams (https://code.claude.com/docs/en/agent-teams) | A lead plus teammates, shared task list (pending / in progress / completed, with dependencies), file-based mailboxes, `TaskCompleted` hooks; `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`; "One team per session… can't share a team across sessions"; team config deleted when the session ends; reusable roles from subagent definitions | Separate Claude Code processes, in-process or as tmux/iTerm2 panes | Experimental |
| Conductor (https://www.conductor.build/docs) | macOS app running Claude Code, Codex, Cursor and OpenCode in parallel, each with workspace, branch, diff and PR; also a cloud product | Not documented | Documented |
| Vibe Kanban (https://github.com/BloopAI/vibe-kanban) | Kanban of tasks, worktree per task, includes GitHub Copilot; "Vibe Kanban is sunsetting" | Not documented | Documented |
| Crystal, now Nimbalyst (https://nimbalyst.com/crystal) | Parallel sessions in worktrees, session kanban, team wiki; Crystal frozen at v0.3.5 | "uses the same Claude Code CLI under the hood" | Documented |
| claude-squad (https://github.com/smtg-ai/claude-squad) | Terminal UI over parallel sessions in worktrees | tmux running any CLI via `-p` | Documented |
| BMAD Method v6 | Role personas (PM, Analyst, Architect, SM, Dev, QA…) | Generated prompt and chat-mode files | Documented |
| Copilot Orchestrator (Marketplace, JeromyStatia) | DAG plans, worktree per job, pre/post-checks, snapshot validation before merge | MCP stdio server plus Copilot CLI agents (a CLI subprocess is implied, not stated) | Documented |
| Agent Dashboard (AmiSchreiber, v1.24.3, 404 installs) | Monitors Copilot, Claude, Codex and Aider sessions | Reads session files, claims "AHP" for `~/.copilot/session-state`, Claude hooks and OTel, process scan | Documented |
| Copilot Multi-Agent (mvduijnhoven, v0.1.0) | Team defined in settings, delegation between agents | Chat Participant API plus `delegateWork` / `reportOut` tools | Documented |

### Covered and not served

Already covered first-party, some of it in preview (Documented or Experimental as above, checked 2026-11-28): a parallel-session dashboard with approvals and an inbox; worktree isolation; mixing Copilot, Claude and Codex; breaking an objective into coordinated sessions (Copilot app Projects, `/fleet`, subagents); reusable individual agent profiles, including at organization and enterprise level; recurring automations; continuing a session across devices; repository-scoped memory and organization-shared Spaces.

Not clearly served (the research's reading of the above, checked 2026-11-28):

- **Persistent, reusable teams** carried across projects. Claude teams live and die with one session; Copilot app Projects are per goal; VS Code custom agents are individual profiles.
- **Organization-level knowledge, isolated between organizations, kept locally.** Copilot Memory is repository or personal; Spaces are GitHub-hosted per organization.
- **Finding reusable knowledge and artifacts across projects.** Only partial today: the Agents window spans workspaces and Projects can span repositories.
- **Separate states for execution-complete, validated, accepted and integrated.** First-party states are coarse (Needs input / Open / Working / Done; InProgress / NeedsInput / Completed / Failed). The closest third-party example is Copilot Orchestrator's checks.

This is why [01](01-product-requirements.md#rc-03-depth-allocation-against-first-party-overlap) puts the product's depth in those four areas.

## Other harnesses and portability

### Other coding harnesses

| Harness | Facts | Label (checked 2026-11-28) | Source |
|---|---|---|---|
| Claude Agent SDK `@anthropic-ai/claude-agent-sdk` | `query({prompt, options})` returns an async generator of `SDKMessage`; spawns a bundled Claude Code native binary from per-platform packages, versions tracking Claude Code. Options `cwd`, `resume`, `continue`, `forkSession`, `sessionId`, `permissionMode`, `canUseTool`, `hooks` (`SessionStart`, `SessionEnd`, `Notification`, `PreCompact`, …), `agents`, `mcpServers`/`createSdkMcpServer` (in-process tools), `allowedTools`/`disallowedTools`, `settingSources`, `systemPrompt`. Query methods `interrupt()`, `streamInput()`, `setPermissionMode()`, `setModel()`. Auth by API key; claude.ai subscription login is barred for third-party products unless approved. | Documented | https://code.claude.com/docs/en/agent-sdk/typescript |
| OpenAI Codex `@openai/codex-sdk` and `codex app-server` | SDK wraps the `codex` CLI over JSONL: `startThread({workingDirectory, skipGitRepoCheck})`, `resumeThread(id)`, `run()`/`runStreamed()`; threads in `~/.codex/sessions`. App-server: JSON-RPC 2.0 over stdio JSONL (WebSocket experimental); `initialize`, `thread/start\|resume\|fork\|list`, `turn/start\|steer\|interrupt`; notifications `item/started\|completed`, `item/agentMessage/delta`, `turn/completed`; approvals `item/commandExecution/requestApproval` (`accept\|acceptForSession\|decline\|cancel`), `item/fileChange/requestApproval`, `item/permissions/requestApproval`, `mcpServer/elicitation/request`; login `account/login/start` with `apiKey\|chatgpt\|chatgptDeviceCode`. ChatGPT login through app-server is not allowed for commercial products. | Documented | https://learn.chatgpt.com/docs/app-server |
| Through AHP | VS Code's host runs Claude (`chat.agentHost.claudeAgent.enabled`, default true) and Codex (`chat.agentHost.codexAgent.enabled`, default false) harnesses; client tools are confirmed shared between the Copilot and Claude providers. | Documented; settings Experimental | [Host settings](#host-settings); `VSC:node/activeClientState.ts` |
| Adapter verdict from the research | One adapter interface looks feasible for all three: each has a bundled native agent process; session or thread ids with resume and fork; typed streamed events; approval callbacks with once, session and deny answers; interrupt and steer (Copilot `mode:"immediate"`, Codex `turn/steer`, Claude `streamInput`); MCP and subagents. They differ in custom tools (Copilot in-process; Claude via an in-process MCP server; Codex only MCP found, Unverified), permission payload shapes and auth terms. | Documented (analysis of documented APIs) | `copilot-sdk-and-cli.md` section 11 |

### Neighbouring protocols and frameworks

| Item | Facts | Label (checked 2026-11-28) | Source |
|---|---|---|---|
| ACP (agentclientprotocol.com, originated by Zed) | Point-to-point, single client. "AHP is a coordination layer. ACP is a communication layer. They compose naturally"; an AHP host can use ACP to talk to agents below it. VS Code has no native ACP: issue #265496 is open and locked, and the only substantive maintainer comment (2025-09) said it was not planned right away. Community bridges `formulahendry/vscode-acp`, `formulahendry/ahp-acp-gateway`. JetBrains' public protocol work is ACP. | Documented | AHP guide; agentclientprotocol.com |
| MCP | Agents to tools and context; latest revision 2026-07-28. How we would expose our knowledge and tools to any harness, not how we would drive sessions. | Documented | |
| A2A (Linux Foundation; v1.0.0 2026-03-12) | Agent-to-agent calls over HTTP, JSON-RPC or gRPC between remote opaque agents; none of these coding harnesses use it. | Documented | |
| Microsoft Agent Framework (1.0 GA 2026-04-02/03; .NET and Python) | In-process orchestration library with sequential, concurrent, handoff, group-chat and Magentic patterns; since Build 2026 supports "building agents on the GitHub Copilot SDK as a backend"; does not mention AHP. A candidate orchestration engine, not a channel into VS Code sessions. | Documented | |

### Visual Studio and standalone applications

| Fact | Label (checked 2026-11-28) | Source |
|---|---|---|
| From Visual Studio 2026 18.12 (2026-11-10), Copilot Chat "runs on the Microsoft Copilot SDK" (toggle "Use new Copilot chat experience"); the post mentions neither an agent host nor AHP. Earlier: Agent (Preview) (2026-07-28), a cloud agent powered by the Copilot coding agent (April), `.agent.md` custom agents (March). | Documented | https://devblogs.microsoft.com/visualstudio/?p=257637 |
| No Visual Studio extensibility API for driving Copilot agent sessions was found; no statement that Visual Studio or JetBrains will adopt AHP. | Unverified (not found) | |
| Usable building blocks from a Visual Studio extension or desktop app: `Microsoft.Copilot.SDK` 2.0.4 (net10.0, netstandard2.0; `GitHub.Copilot.SDK` 1.0.34 deprecated in its favour); the AHP .NET client `Microsoft.VisualStudioCode.AgentHostProtocol` 1.1.0, which can talk to `code agent host`, VS Code's local host or our own host; the Copilot CLI ACP server (preview); the cloud agent tasks API (preview). For standalone apps, the Copilot SDK in any of its six languages is the supported route; GitHub's own standalone app is built on Copilot CLI. | Documented; preview items Experimental | As above; NuGet |
| Whether the SDK's in-process native runtime works inside VSSDK (.NET Framework) or VisualStudio.Extensibility out-of-process hosts; redistribution terms for the native runtime. | Unverified | |

The research's implication for us: the portable boundary is a separate local process speaking a documented protocol, which a Visual Studio extension or a desktop app can also reach ([ADR 0003](adr/0003-coordinator-process.md), [04](04-system-architecture.md)).

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| Map the notes' VERIFIED to Documented, PROPOSED and preview to Experimental, NOT VERIFIED, not found and conflicts to Unverified, and confirmed absence to Unsupported. | "Documented" covers both official docs and source code. | Keep the notes' own labels. |
| Add the qualifier "Documented (source only)" for facts read only in source code. | One more phrase to read. | Label them Unverified, which would understate that they exist. |
| Put the check date in the label column heading of every table, and in the text for claims outside tables. | The date is not repeated in every cell. | Repeat "checked 2026-11-28" in every cell. |
| Report every conflict with both sides and no resolution; state only treatments the notes or README already prescribe, or the experiment that settles it. | Some rows have no answer yet. | Pick the likelier side. |
| Follow the SDK note in treating the repository docs as authoritative over the v1 pages on docs.github.com. | If the repository docs are wrong, so is this document. | Treat both as unverified. |
| Flags seen only in the development machine's older CLI help (`--idle-timeout`, `--user-data-dir`, `--server-data-dir`) were labelled Unverified for 1.148; after the help of the staged 1.148.0 build was read (2026-11-28) they are Documented with that build named as the source and "not run as a host" stated. | Help text of a build that is not installed stands in for the installed one until the update applies; the live gates re-check it on every run. | Keep them Unverified until 1.148 is installed. |
| The development machine's VS Code version was written as "behind 1.148; exact version confirmed in preflight" until preflight confirmed 1.142.0 with 1.148.0 staged. | None now. | Choose 1.142.0 or 1.144.1 before preflight. |
| Facts observed in the proof of concept's runs carry "Verified by run" with the date and the run id; the research rows they confirm or contradict keep their own label, and the contradiction is listed under conflicts. | Two rows can describe one fact (documented and observed). | Rewrite the research rows in place. |
| Evaluate every "other documented mechanism" found in the notes, including ones clearly unsuitable, in the PRD 22.2 table. | A longer table. | List only the plausible ones. |
| Group references by publishing vendor (Microsoft VS Code, Microsoft AHP, Microsoft SDK and other, GitHub, registries, others) and list source files under their short prefixes instead of building URLs. | Some source files have no clickable link. | Construct raw URLs for each file. |
| Keep "Existing tools and overlap" and "Other harnesses and portability" after the official references, as the document order requires. | References are not the last section. | Move references to the end. |
| The VS Code Server licence is reported by section, in paraphrase with one short quote, with what it does not mention, and no legal conclusion; the owner decides (decision D12 in [00](00-overview-and-decisions.md)). | A paraphrase can lose nuance, so readers must open the source for exact wording. | Quote whole clauses; or interpret them for the owner. |
| The project licence (AGPL v3) is recorded as the owner's choice, and each planned dependency's licence only as far as the research notes record it (decision D16 in [00](00-overview-and-decisions.md)). | Most dependency licences stay "Unverified: not researched". | Research every licence now; or give a compatibility opinion. |
| Observed outbound connections are Verified by run for the addresses and ports only; their purpose stays Unverified. | The record says little about why the server calls out. | Guess the purpose (telemetry is plausible, not shown). |
| The rejection in run `20261129T171145Z-P0-6` is recorded as a rejection of a `subscribe` raced ahead of `createSession`, not as proof that `ahp-session:` is the wrong form. | The session form stays open one more run. | Read it as the host rejecting the spec's form. |

## Open until the proof of concept

| Open question | Settled by | Default assumed meanwhile |
|---|---|---|
| Does `code agent host` 1.148 run Copilot sessions for an external client, with our agent selected per message? | E1 | Yes, as documented. |
| Which token may an external client pass to `authenticate`, and does it work on the personal Pro plan, including expiry? | [E2](12-proof-of-concept-plan.md#e2-sign-in-on-the-personal-plan); the owner signs in with the personal account. A second account and a pooled plan wait for the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) | The token from VS Code's GitHub sign-in, passed in memory. |
| Does a standalone host enforce enterprise managed settings as the editor's host does? | The enterprise readiness check, not the proof of concept; full propagation needs a policy administrator | Unknown; never silently fall back to the SDK on a policy block. |
| Confirmation option ids, two-client arbitration, `editedToolInput`, `turnResume` behaviour on the Copilot harness. | E3 | As specified; first answer wins. |
| Practical concurrency ceiling and credit use on the personal Pro plan. | E4 | Four concurrent sessions. |
| `isolation`, `branch`, `sandboxEnabled` on Windows, the shape and mutability of `permissions`. | E5 | Our own worktrees with `isolation: 'folder'`; config fixed at creation. |
| Active-client grace period; survival of a dedicated host after VS Code quits. | E6 | Shorter than a coordinator restart is possible; plan for MCP as the tool fallback. |
| Attach to our host from native chat; deep links; effect on the active client. | E7 | Attach through the remote-agent-host settings; opening natively is a takeover. |
| Whether generated agent and rules files, client plugins or `resourceWrite` deliver instructions, with `github.copilot.chat.cli.customAgents.enabled` on and off. | E8 | Generated files in the worktree. |
| Whether host session tools are present on a dedicated host and can be denied. | E9 | Present; denied best-effort by tool name. |
| Whether SDK sessions are viable as a fallback, and visible in native chat. | E11 | Viable; not visible. |
| Behaviour of `code agent host` on first run. Partly settled on 2026-11-29: 1.148.0 is installed, its help matches the staged build's, and a first start without authentication is recorded above (Verified by run). Still open: whether the owner accepts the VS Code Server licence terms ([Software licences](#software-licences)); whether the owner allows `VSCODE_AGENT_FOLDER`, and if so whether it keeps the supervisor's log out of `%USERPROFILE%\.vscode-server`; what `--idle-timeout` does. | Preflight step 6 repeated after the owner's decisions | Neither the runner nor the operator accepts terms, and runs stop until the owner accepts the exact text; `VSCODE_AGENT_FOLDER` is not set; the log location is checked on every run. |
| What the host tree's outbound connections are for. | E1 records the remote address and port of each connection, never content | Unknown; nothing of ours is sent on them. |
| Can several hosts share one `--cli-data-dir`, so the server is downloaded once per user? | E2's second host (decision D15 in [00](00-overview-and-decisions.md)) | One CLI data folder per host. |
| Is the account label VS Code reports the GitHub login, and do the other `vscode.authentication` members behave as the token bridge assumes? | E2 | Assumed; a mismatch stops the run before `authenticate`. |
| Which client-chosen session address form a 1.148.0 host accepts (`copilotcli:/<uuid>`, `ahp-session:/<uuid>` or `copilot:/<uuid>`), and whether the model list arrives after sign-in. | Preflight step 8, repeated after run `20261129T171145Z-P0-6` | The forms are tried in that order with one UUID, a rejection creating no session; the model list is awaited up to 30 s and never blocks. |
