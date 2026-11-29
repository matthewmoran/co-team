# Plan: AI Engineering Team Manager — findings, recommended architecture, and next step

## Context

You asked for the planning phase of a VS Code extension that manages persistent AI engineering teams on top of GitHub Copilot: evaluate the requirements, research the current integration mechanisms, recommend an architecture, design a proof of concept, and produce a phased plan. No production code, and the proof of concept does not run until the planning documents are reviewed.

This plan does two things:

1. Reports what the research found and what I recommend, so you can correct the direction before it is written up at length.
2. Asks approval for one action: writing the planning document set your requirements call for (section 31) into `C:\Repos\co-team\docs`. **Approving this plan does not start the proof of concept or any product code.**

Research was done on 2026-11-27/28 against VS Code 1.148, Agent Host Protocol 1.1.0 and Microsoft Copilot SDK 2.0.4. "Documented" below means stated in official docs, the published spec, or the open source. Nothing has been run yet; the proof of concept is what turns "documented" into "verified by running".

Constraints you gave me during planning:

- Personal / open-source first; Marketplace only if it proves out.
- Windows is the platform we design and test on. Build cross-platform by default, but never add macOS- or Linux-specific design; drop them wherever they would need it.
- Testable Copilot access: an individual plan and an Enterprise seat, without rights to change Copilot policies.

## 1. What the research found

| Your integration priority (PRD 22.2) | Finding | Status |
|---|---|---|
| 1. Native Copilot sessions through the VS Code extension API | No stable API creates, lists, observes or steers Copilot sessions. The session APIs are "proposed" and reserved for an allowlist (Microsoft, GitHub, OpenAI). Chat participants are deprecated. | Unsupported |
| 2. Agent Host Protocol (AHP) | Open Microsoft protocol (MIT), spec 1.1.0, official TypeScript and .NET clients, third-party clients explicitly invited. Since VS Code 1.143 new Copilot sessions run in a separate "agent host" process that speaks it; the older in-editor harness is announced for removal in February 2027. `code agent host` starts a host of our own. | Supported, young (1.0 is two months old) |
| 3. Microsoft Copilot SDK v2 | Generally available, MIT, embeds the same agent runtime and gives the most control. v2 shipped 11 days ago with heavy churn, and its sessions are not known to appear in native chat. | Supported, kept as fallback |

**What a protocol client can do (documented):**

- Create a session for a chosen harness and working directory, with an approval mode and per-tool allow/deny rules.
- Register our own tools per session; calls are routed back to us.
- Supply role instructions as a native custom agent, published to the session as a plugin, and pick model and agent per message. There is no system-prompt field.
- Approve or deny each tool call with a reason, answer agent questions, queue or steer messages, cancel and resume turns.
- Read status (idle, in progress, input needed, error), token usage and file changes, and reconnect with replay after a disconnect.

**Not yet known (the proof of concept settles these):**

- Whether a host we start enforces the same enterprise managed settings as the editor's own host. This is only partly testable without policy admin rights.
- Whether client-published agent plugins load. Custom agents in Copilot-harness sessions sit behind a VS Code setting that is off by default.
- Which sign-in an external client may use. Passing on the GitHub token from VS Code's own sign-in is the likely path, and is undocumented for third parties.
- Whether VS Code can attach to our host and open a specific session in native chat. A setting and a link format exist; neither is confirmed in the released build.
- Concurrency ceilings and credit consumption for parallel sessions on an individual plan.

**Landscape.** Parallel-session dashboards, approvals, worktree isolation and goal decomposition now exist first-party (VS Code's Agents window, the GitHub Copilot app's "Projects" preview, the CLI's fleet mode). Nobody clearly serves: persistent teams reusable across projects, locally held organization knowledge isolated between organizations, cross-project discovery, and separate finished / validated / accepted / integrated states. Those four are where this product should spend its depth.

## 2. Recommended architecture

```
VS Code window(s)             thin extension: views, webviews, commands, sign-in
      |  JSON-RPC over a named pipe
Coordinator (one per user)    scheduler, journal, org knowledge, instruction resolver, git worktrees, tools
      |  Agent Host Protocol (WebSocket over a named pipe, connection token)
Agent host                    started with `code agent host`; one per GitHub account
      |
Copilot agent runtime         the same harness native chat uses (later Claude and Codex through the same host)
```

| Area | Recommendation | Why | What would change it |
|---|---|---|---|
| Integration | AHP client on a dedicated host started with the documented `code agent host` (new-instance mode), using the official `@microsoft/agent-host-protocol` client (2 MB, no native code). | Documented path and same harness. The host outlives windows and weekly VS Code updates. One stable client for tool routing. The same transport later reaches Claude and Codex. A host per GitHub account keeps personal and corporate organizations on separate seats. | See the two fallbacks below. |
| Fallback A | VS Code's built-in host as an opt-in, labelled-experimental binding of the same adapter. | Its sessions are literally the native ones. | Used if the dedicated host ignores a restriction the editor enforces, or native chat cannot attach. **Needs your explicit approval**: its connection details are an undocumented design note that has already changed format once. |
| Fallback B | Copilot SDK with a spawned runtime behind the same provider interface; kept passing contract tests, not shipped until needed. | Most enforceable control (structured permission requests, pre-tool hooks, credit budgets). | Used if AHP cannot deliver instructions, tools or approvals, or breaks repeatedly. |
| Provider interface | One small port (`probe`, `createSession`, `attach`, `listSessions`). Capabilities are levels, not booleans. Each session stores a delivery receipt recording how every control was applied. | Providers differ; the UI must show what was really enforced. | — |
| Process model | One coordinator process per user; VS Code windows are thin clients. | PRD 23 asks for a compelling reason. There are four: opening an agent's worktree opens another window running the same extension, and one scheduler needs one owner; sessions outlive windows, so whatever receives task reports must too; the protocol routes our tools to one client; Visual Studio or a desktop app later become extra pipe clients. | If a detached process proves unsafe on Windows (experiment E12), the same coordinator runs inside one "leader" window. |
| Tools | One handler library, bound as AHP client tools (primary) or MCP (fallback). Organization, execution and task come from the session's identity, never from tool arguments. Every write-type tool only proposes. | Isolation by construction; works with any harness. | — |
| Instructions | A resolver merges organization, team, agent, project, assignment and follow-up layers into ordered sections with provenance. Organization/team/agent layers ship as a generated native custom agent; the project layer stays the repository's own files, untouched; the assignment is the first-turn brief. | Uses native formats; nothing organization-specific is written under `~/.copilot` or into tracked files. | If plugins don't load: git-excluded files in the worktree, then first-turn brief only (advisory). |
| Persistence | Organization config: one Git repository per organization, one entity per file (Markdown with frontmatter; unmodified `.agent.md` plus a sidecar). Machine-local config: `%LOCALAPPDATA%\co-team`. Runtime: append-only JSONL journal with snapshots, per organization. No database. | Single writer, audit trail by construction, no native modules. Built-in SQLite is still a release candidate. | Add a rebuildable SQLite index only if history queries outgrow in-memory projections. |
| Completion | Six independent state dimensions per task: schedule, work, session, validation, acceptance, integration. A task is "reported" only when its session calls `report_task_result` and our own checks pass (turn ended, commits descend from base, tree clean, changes in scope). | PRD 17.1 forbids inferring completion from conversation. Idle without a report is shown as "idle, unreported". | — |
| Scheduling | A pure function from state and limits to actions. Dispatch is two-phase (journal the intent, create and bind the session, then send) so recovery never repeats a turn. | Deterministic and testable; ambiguity goes to you, not to a retry. | — |
| Lead agent | The lead proposes a structured plan through a tool; the coordinator validates it; you approve. The lead never creates sessions and cannot see or edit limits or mandatory gates. | PRD 12.3: decisions by the lead, controls by the application. | — |
| Git | We own worktrees through the Git CLI, outside the repository at a short path. Handoffs are commits. Several predecessors are merged into the dependent's worktree before it starts; a conflict blocks the task. Integration goes to an execution-level branch after your approval; your branch is never touched. | PRD 16 requires code, not summaries, to reach dependents. | — |
| UI | Activity-bar container with three tree views (Work, Teams and Agents, Organization), React webviews in editor tabs, `@xyflow/react` for the team canvas, native diff and Git for review. The UI package talks to a transport interface, not to VS Code. | Reusable later in WebView2. | — |

**Repository layout** (pnpm workspaces, TypeScript, esbuild, vitest; a lint rule forbids `vscode` imports outside the extension package):

```
docs/   poc/
packages/domain          types, schemas, state machines, scheduler, instruction resolver (no I/O)
packages/protocol        coordinator API: commands, events, reducers
packages/persistence     journal, snapshots, organization repository, migrations
packages/providers       provider port, capability model, fake provider, contract tests
packages/provider-ahp    AHP adapter and host supervisor
packages/provider-copilot-sdk   fallback adapter
packages/git             Git CLI wrapper, worktrees, handoffs
packages/tools           tool handlers and their bindings
packages/knowledge       catalog, lexical search, proposals, secret scan
packages/coordinator     process entry and pipe server
packages/ui              React components, transport-agnostic
packages/vscode-extension
packages/e2e
```

**Enforced versus advisory** (the UI shows one of these three badges on every control and never a lock icon on an advisory one):

| Control | Class |
|---|---|
| Dependency gating, concurrency and retry limits, plan / acceptance / integration gates | Enforced by our code |
| Organization scope of every tool call; knowledge is authoritative only after approval | Enforced by our code |
| Who may message whom, through our messaging tool | Enforced by our code |
| Tool allow-list, model choice, approval mode, enterprise policy | Enforced by the harness |
| Writes stay inside a task's scope | Checked afterwards by our diff check; prevented only with a harness sandbox |
| A shell command reading outside the workspace | Not enforceable without a sandbox |
| Following instructions, at every layer | Advisory |

## 3. Requirements I am challenging

None of these shrinks the MVP silently; each is a proposal for you to accept or reject.

1. **Priority 1 in PRD 22.2 does not exist as a supported mechanism.** The honest top option is AHP on the documented host. Attaching to VS Code's built-in host needs the explicit approval the PRD itself requires.
2. **Milestone order.** Code handoffs, worktree lifecycle and idempotent recovery are scheduled for Milestone 6, but the Milestone 3 and 4 demos depend on them. Move the mechanisms into Milestones 1, 3 and 4 and leave hardening in 6. Start the organization repository and knowledge store in Milestone 2, since they are the product's identity.
3. **Visual designer scope (PRD 11).** Build a team canvas (members, lead, and three separately toggled edge layers for dependencies, communication and context sharing) plus a plan editor (task list with a live dependency graph) and "save this plan as a workflow". Leave a separate free-form workflow designer until after the MVP.
4. **"Leverage native delegation" (PRD 12.3).** VS Code's built-in cross-session tools bypass our scheduler, limits and organization isolation, and ask for confirmation on every message. Exclude them for team coordination and use our own mediated messaging; native subagents inside a single task remain available.
5. **Organizations versus accounts.** Separate organizations often mean separate GitHub identities and plans. Add an account binding per organization and refuse to dispatch on a mismatch.
6. **Conflict detection (PRD 7.2).** Only conflicts on declared topic keys can be detected reliably. The product should not imply it detects contradictions in free text.
7. **AI-generated project profiles (PRD 7.6).** Require an evidence reference per section and mark unsupported sections unverified.
8. **Usage reporting (PRD 17.3).** The protocol reports tokens only. Show provider-reported counters, never cost figures; credit budgets exist only on the SDK route.
9. **Depth allocation.** Keep session monitoring thin (quick reply plus "open in native chat") and put the effort into the four unserved areas listed in section 1.
10. **Stated limitations.** VS Code's Agents window cannot host our views, so the UI lives in regular windows. Human approval is single-user; multi-user review is out of scope.

## 4. Proof of concept (Milestone 0)

Plain Node scripts under `poc/` against a small demo repository, ordered by the PRD's risk order.

| # | Question | Pass means |
|---|---|---|
| E1 | Does a dedicated host run native Copilot sessions for an external client? | A file edit made by native tools; the session config schema captured |
| E2 | Does existing sign-in work on both plans? | Sessions run on the individual plan and the Enterprise seat; model list matches native chat |
| E3 | Is full interaction possible with no VS Code window? | Follow-up, queued and steering messages, cancel, question and approval all scripted |
| E4 | How many sessions run at once? | Four clean on the individual plan; the ceiling documented |
| E5 | Do sessions stay in their worktree for ordinary work? | Behaviour for sibling writes and outside reads classified |
| E6 | Is reconnect lossless, and do sessions survive VS Code quitting? | No gaps and no silently repeated tool call |
| E7 | Are our sessions usable in native chat? | A message typed in native chat is seen by our client, on either host |
| E8 | Do our tools and role instructions reach sessions? | One tool path that works with no window; one instruction path that persists past the first turn |
| E9 | Does mediated messaging work, and can native cross-session tools be excluded? | A logged round trip between two sessions |
| E10 | Does a report-driven diamond (A and B, then C) hand code forward? | C contains both commits; a forced conflict blocks C |
| E11 | Is the SDK fallback viable? (two-day limit) | Three sessions with permission callbacks |
| E12 | Is a detached coordinator safe on Windows? | Survives reload, close and quit; does not block the VS Code updater |

- **Go / no-go:** E1 to E4, E6 and E8 must pass on one host binding or on the SDK.
- **Cannot be verified without policy admin rights:** whether a *changed* policy (model disable, MCP deny, shell rules, remote-control restriction) propagates to a standalone host. Only a side-by-side comparison of native and standalone behaviour on the existing Enterprise seat is possible, and the documents will say so.
- **Needed on this machine before it runs:** VS Code updated to 1.148 or later (it is currently behind), PowerShell 7 installed, and a decision on Windows long paths (currently off). The experiments consume real Copilot credits; prompts will be kept small.

## 5. Implementation sequence

| Milestone | Delivers | Acceptance (testable) |
|---|---|---|
| 0 | Proof of concept, capability matrix, decision records | All 24 PRD Milestone-0 items classified with evidence; E10 passes five times running; go/no-go recorded |
| 1 | Domain, coordinator protocol, journal, provider port and AHP adapter, minimal tree and session panel | Scripted live flow (create, follow-up, permission, cancel); killing the coordinator mid-turn gives zero duplicate turns in 20 runs; two windows converge within a second |
| 2 | Organizations, organization repository, standards, resolver, project registration and AI-assisted profiles, discovery tools | A token for organization A gets zero successes on organization B's ids and paths; a profile is invisible to tools until approved; an agent in project X identifies an integration in project Y through tool calls only |
| 3 | Agent profiles and native import, teams and overrides, team canvas, individual and manual group assignments, worktrees | An unmodified `.agent.md` round-trips byte-identical; the same team runs on two projects with no change to the organization repository; a concurrency cap of two queues the third task |
| 4 | Plan proposal and validation, lead protocol, scheduler, messaging, commit handoff, human tasks, gates, retry | 10,000 random dependency graphs never dispatch early or exceed a cap; five classes of invalid plan are rejected with structured errors; live diamond run passes |
| 5 | Knowledge store, proposals, review, provenance, staleness | Unapproved items are never returned to other sessions; seeded secrets are blocked; knowledge from project A is reused in project B by a new session |
| 6 | Cleanup, takeover, recovery hardening, native interop, acceptance and integration UI, packaging, user docs | The PRD section 30 scenario passes on Windows; kill tests at eight journal points give zero duplicate turns and zero lost reports; clean install on a fresh Windows 11 machine |

Milestones 2 and 3 are independent of each other once Milestone 1's contracts are fixed. An internal "first usable slice" (one agent, one project, organization knowledge) exists at the end of Milestone 2 for your own daily use; the external MVP remains everything in PRD section 26.

## 6. Critical risks

1. **Platform churn.** AHP 1.0 is two months old, SDK v2 is eleven days old, and VS Code ships weekly. Mitigation: a thin adapter, contract tests, pinned versions, and a capability probe at startup.
2. **First-party overlap is growing.** The Copilot app's Projects feature could reach further into this space.
3. **Enterprise policy on a host we start is unverified** and cannot be fully tested with your access.
4. **The instruction delivery path is unproven** (custom-agent setting off by default).
5. **A shell cannot be confined without a sandbox.** Several PRD restrictions can only be advisory or checked after the fact.
6. **Credit consumption.** Multi-agent runs on an individual plan (1,500 credits a month) will be expensive.
7. **GitHub's terms are silent** on third-party orchestrators: not forbidden, not explicitly permitted.
8. **Breadth versus one developer.** The MVP is 36 capabilities across six milestones.

## 7. Decisions that need your approval

1. Integration route: AHP client on a dedicated `code agent host`, with the SDK as fallback (section 2).
2. Whether the proof of concept may also test VS Code's built-in host through its undocumented local endpoint, and whether that binding may ship as an opt-in.
3. A separate coordinator process per user (section 2, process model).
4. Journal files instead of a database for runtime state.
5. The milestone reordering (section 3, item 2).
6. The designer scope (section 3, item 3).
7. Excluding native cross-session tools for team coordination (section 3, item 4).
8. An account binding per organization (section 3, item 5).

Approving this plan accepts these as the working direction for the documents. Each is written up as a decision record with status "Proposed", so any of them can still be reversed after you read the full reasoning or after the proof of concept.

## 8. On approval: the documents I will write

All in `C:\Repos\co-team\docs`. No code, no proof-of-concept run, and no Git commits unless you ask.

| File | Covers (PRD section) |
|---|---|
| `README.md` | Index, reading order, status legend, table mapping every PRD section 31 item to a document |
| `source/prd.md` | Your requirements document, verbatim, so the set is self-contained (it currently exists only in a temporary file) |
| `01-product-requirements.md` | 31.1, plus your constraints and the challenges in section 3 |
| `02-technical-research.md` | 31.2, with source links, versions and verification dates |
| `03-capability-feasibility-matrix.md` | 31.3, every MVP capability and all 24 Milestone-0 items |
| `04-system-architecture.md` | 31.4, with diagrams |
| `05-domain-and-persistence.md` | 31.5 |
| `06-execution-and-orchestration.md` | 31.6, with state machine and sequence diagrams |
| `07-organizational-knowledge.md` | 31.7 |
| `08-user-experience.md` | 31.8, with wireframes |
| `09-git-and-workspaces.md` | 31.9 |
| `10-security-and-enterprise.md` | 31.10, with the threat model |
| `11-testing-strategy.md` | 31.11 |
| `12-proof-of-concept-plan.md` | 31.12, the twelve experiments in full |
| `13-implementation-plan.md` | 31.13 |
| `adr/0001` to `adr/0013` | One record per significant decision, status "Proposed" |

Every factual claim about VS Code, AHP or the SDK is labelled Documented, Experimental, Unverified or Unsupported, with its source and date. Diagrams are Mermaid so they render in VS Code's Markdown preview.

Building blocks the design reuses rather than rebuilds: the `@microsoft/agent-host-protocol` client (including its multi-host reconnect supervisor), the `code agent host` CLI, the Git CLI, native `.agent.md` and instruction files, VS Code's native diff, and `@xyflow/react`.

## Verification

How to check the document set once written:

- **Coverage.** The index table maps each PRD section 31 item to a document heading; every MVP capability in PRD section 26 appears in the feasibility matrix with a status; each of the 24 Milestone-0 capabilities maps to at least one experiment.
- **Honesty of claims.** A search of the documents for "Verified" finds no claim that depends on something not yet run; each external claim carries a source link and date.
- **Consistency.** Entity names, state names and package names are identical across documents (checked by search); each decision in section 7 has exactly one decision record.
- **Rendering.** Open the folder in VS Code and confirm the Mermaid diagrams and internal links work in Markdown preview.
- **Your review.** You read the summary at the top of `README.md` (recommended architecture, verified capabilities, remaining assumptions, critical risks, decisions, proof of concept, sequence, approvals needed), then approve or redirect before the proof of concept is run.
