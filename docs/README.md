# co-team planning documents

`co-team` is the working name for the AI Engineering Team Manager, a VS Code extension that manages persistent AI engineering teams on top of GitHub Copilot.

**Status: planning phase.** Nothing has been built. The proof of concept's preflight has started: on 2026-11-29 VS Code was updated to 1.148.0 and a dedicated agent host was started once without signing in (P0 step 6, [poc/README.md](../poc/README.md#first-host-start-2026-11-29)), and the first signed-in run (P0 step 8) failed at session creation and is being repeated with fixes ([12](12-proof-of-concept-plan.md#before-the-first-run-preflight-p0)); no experiment has run. Research was done on 2026-11-27/28 against VS Code 1.148, Agent Host Protocol (AHP) 1.1.0 and Microsoft Copilot SDK 2.0.4. The product owner delegated the design decisions on 2026-11-28, so every decision here is made, recorded with its trade-off and its alternative, and open to review. **Start with [00-overview-and-decisions.md](00-overview-and-decisions.md).**

The requirements these documents answer are in [source/prd.md](source/prd.md), kept verbatim. "PRD 22.2" means section 22.2 of that file.

## Summary

### Recommended architecture

```mermaid
flowchart TB
  subgraph windows["VS Code windows (thin extension)"]
    views["Tree views, webviews, commands, sign-in"]
  end
  coord["Coordinator, one per user<br/>scheduler, journal, organization knowledge,<br/>instruction resolver, worktrees, tools"]
  host["Agent host, one per organization<br/>started with: code agent host"]
  runtime["Copilot agent runtime<br/>(the harness native chat uses)"]
  views -- "JSON-RPC over a named pipe" --> coord
  coord -- "Agent Host Protocol" --> host
  host --> runtime
  coord -- "Git CLI" --> repos["Registered project repositories and worktrees"]
  coord --> orgrepo["Organization repository (Git)"]
```

- The extension connects to Copilot as a **client of the Agent Host Protocol**, against an agent host it starts with the documented `code agent host` command. This is the same harness native Copilot chat uses.
- A **coordinator process**, one per user, owns scheduling, state and knowledge. VS Code windows are thin clients of it.
- Role instructions are delivered as **native custom agents**; project instructions stay in each repository's own native files.
- Organization configuration and knowledge live in **one Git repository per organization**. Runtime state is an **append-only journal** on the local machine.
- The **Microsoft Copilot SDK** is the fallback integration, behind the same provider interface.

Details: [04-system-architecture.md](04-system-architecture.md).

### What is established, and how firmly

Almost nothing has been verified by running it. The exceptions are the first host start (2026-11-29, no sign-in): a host started with `code agent host` listened on loopback TCP behind our connection token, accepted an AHP 1.1.0 client and listed the Copilot harness as provider `copilotcli`; and the failed signed-in run the same day, in which the host accepted VS Code's GitHub token and rejected a session `subscribe` addressed as `ahp-session:/<uuid>` ([02](02-technical-research.md#running-a-host-code-agent-host)). The following is documented in official docs, the published AHP spec, or the open source:

- VS Code has no stable extension API for creating, listing, observing or steering Copilot sessions.
- An AHP client can create sessions with a chosen harness, working directory, approval mode and per-tool rules; contribute its own tools; select a model and custom agent per message; approve or deny tool calls; answer agent questions; queue, steer, cancel and resume turns; read status, token usage and file changes; and reconnect with replay.
- AHP has no system-prompt field. Role instructions must travel as a custom agent definition.
- The Copilot SDK v2 embeds the same runtime and offers more enforceable control, with very recent breaking changes.

Details and sources: [02-technical-research.md](02-technical-research.md), [03-capability-feasibility-matrix.md](03-capability-feasibility-matrix.md).

### Remaining assumptions

1. A host we start enforces the same enterprise managed settings as the editor's own host.
2. Generated custom agents load in Copilot-harness sessions (a VS Code setting that gates custom agents is off by default).
3. An external client may authenticate with the GitHub token from VS Code's own sign-in.
4. VS Code can attach to our host and continue one of our sessions in native chat.
5. Several sessions can run in parallel on the personal Pro plan at acceptable credit cost.

Assumptions 2 to 5 map to experiments in [12-proof-of-concept-plan.md](12-proof-of-concept-plan.md). Assumption 1 cannot be tested in the proof of concept, which uses no Enterprise seat; the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check), run when the owner brings the tool to the job, settles it.

### Critical risks

1. Platform churn: AHP 1.0 is two months old, SDK v2 eleven days old, VS Code ships weekly.
2. First-party overlap is growing (VS Code Agents window, GitHub Copilot app Projects).
3. Enterprise policy on a host we start is unverified; the proof of concept cannot test it at all (no Enterprise seat may be used); the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check), when the owner brings the tool to the job, is the first test.
4. A shell cannot be confined without a sandbox, so several restrictions are advisory or checked after the fact.
5. Multi-agent runs consume Copilot credits quickly.
6. GitHub's terms neither forbid nor explicitly permit third-party orchestrators.
7. The MVP is 35 capabilities (PRD section 26) for one developer.
8. `code agent host` downloads and runs the VS Code Server, whose licence neither expressly permits nor expressly forbids a third-party client driving it, and one of its clauses could matter once co-team is given to other people ([02](02-technical-research.md#software-licences)). The owner accepted the terms on 2026-11-29 for the proof of concept on the owner's own machine; whether a finished tool may rely on the server when other people use it is still the owner's decision ([00](00-overview-and-decisions.md#needs-you)).

### Significant decisions

| ADR | Decision | Review first |
|---|---|---|
| [0001](adr/0001-integration-route.md) | AHP client on a dedicated agent host; Copilot SDK as fallback | Yes |
| [0002](adr/0002-built-in-host-binding.md) | VS Code's built-in host only as an opt-in, experimental binding | Yes |
| [0003](adr/0003-coordinator-process.md) | One local coordinator process per user | Yes |
| [0004](adr/0004-provider-port.md) | Provider port with capability levels and delivery receipts | |
| [0005](adr/0005-runtime-persistence.md) | Journal files with snapshots, no database | Yes |
| [0006](adr/0006-organization-repository.md) | Organization configuration as a Git repository, one entity per file | |
| [0007](adr/0007-task-completion-and-state.md) | Completion requires an explicit report plus our own checks; six state dimensions | |
| [0008](adr/0008-worktrees-and-handoffs.md) | We own Git worktrees; handoffs are commits | |
| [0009](adr/0009-instruction-delivery.md) | Instructions through native custom agents; enforcement class shown on every control | |
| [0010](adr/0010-mediated-communication.md) | Mediated messaging; native cross-session tools excluded for teams | Yes |
| [0011](adr/0011-designer-scope.md) | Team canvas and plan editor; no free-form workflow designer in the MVP | Yes |
| [0012](adr/0012-milestone-order.md) | Move handoff, worktree and recovery mechanisms earlier | Yes |
| [0013](adr/0013-platform-policy.md) | Windows first, cross-platform by default, no platform special-casing | |
| [0014](adr/0014-account-binding.md) | A GitHub account binding per organization | Yes |

### Proposed proof of concept

Twelve experiments (E1 to E12) as plain Node scripts against a small demo repository. E1 to E4, E6 and E8 must pass on one host binding or on the SDK before any product code is written. See [12-proof-of-concept-plan.md](12-proof-of-concept-plan.md).

### Recommended implementation sequence

Milestone 0 (proof of concept), then 1 (foundation), then 2 (organization and project awareness) and 3 (agents and teams) in parallel, then 4 (orchestration), 5 (institutional knowledge), 6 (stabilization). See [13-implementation-plan.md](13-implementation-plan.md).

### Where your review matters most

The eight decisions marked "Review first" above. ADR 0002 is the one the PRD says needs explicit approval, because it relies on an undocumented endpoint: it is decided as opt-in, off by default and labelled experimental, and the proof of concept tests it.

What stays open on purpose is listed at the end of [00-overview-and-decisions.md](00-overview-and-decisions.md): choices that need proof-of-concept evidence, and steps only the owner can take.

## Index

| Document | PRD item | Answers |
|---|---|---|
| [00-overview-and-decisions.md](00-overview-and-decisions.md) | 32 (closing summary) | Plain-language overview, every decision with its trade-off and alternative, what is left open |
| [01-product-requirements.md](01-product-requirements.md) | 31.1 | What we are building, for whom, and which requirements are challenged |
| [02-technical-research.md](02-technical-research.md) | 31.2 | What VS Code, AHP and the Copilot SDK can do today, with sources |
| [03-capability-feasibility-matrix.md](03-capability-feasibility-matrix.md) | 31.3 | For each capability: mechanism, status, limits, alternatives, MVP impact |
| [04-system-architecture.md](04-system-architecture.md) | 31.4 | Components, processes, provider abstraction, data flow, trade-offs |
| [05-domain-and-persistence.md](05-domain-and-persistence.md) | 31.5 | Entities, schemas, the three storage tiers, versioning, isolation |
| [06-execution-and-orchestration.md](06-execution-and-orchestration.md) | 31.6 | State machines, scheduling, lead agent, messaging, gates, recovery |
| [07-organizational-knowledge.md](07-organizational-knowledge.md) | 31.7 | Standards, instruction precedence, project catalog, discovery, knowledge lifecycle |
| [08-user-experience.md](08-user-experience.md) | 31.8 | Navigation, screens, wireframes |
| [09-git-and-workspaces.md](09-git-and-workspaces.md) | 31.9 | Worktrees, branches, handoffs, manual edits, cleanup |
| [10-security-and-enterprise.md](10-security-and-enterprise.md) | 31.10 | Authentication, policy, isolation, threat model |
| [11-testing-strategy.md](11-testing-strategy.md) | 31.11 | Test layers, provider doubles, live tests, security and recovery tests |
| [12-proof-of-concept-plan.md](12-proof-of-concept-plan.md) | 31.12 | The twelve experiments and the go/no-go rule |
| [13-implementation-plan.md](13-implementation-plan.md) | 31.13 | Repository layout, milestones, tasks, acceptance criteria |
| [adr/](adr/README.md) | 31 (closing) | One record per significant decision |

**Traceability rule.** Each numbered document uses the bullets of its PRD section 31 item as its top-level headings, in the PRD's order, so every required topic can be found by name. Extra sections follow those.

## Conventions

### Labels on claims about external technology

| Label | Meaning |
|---|---|
| Documented | Stated in official documentation, the published spec, or open source. Not run by us. |
| Experimental | The vendor labels it preview, experimental or proposed. |
| Unverified | Not found, or sources conflict. |
| Unsupported | Confirmed not available. |
| Verified by run | Observed when the proof of concept ran it, with the date and the run id whose evidence shows it. Since 2026-11-29 only facts from the first host start (preflight P0 step 6) and from the failed signed-in run P0-6 (`20261129T171145Z-P0-6`: sign-in, the root and session configuration it returned, and the rejected session `subscribe`) carry it. |

The feasibility matrix additionally uses the six classes PRD Milestone 0 prescribes.

### Enforcement classes

Every control the product offers is shown with one of these, in the documents and in the UI:

| Class | Meaning |
|---|---|
| Enforced by our code | The coordinator decides; an agent cannot bypass it through the harness. |
| Enforced by the harness | The Copilot runtime or agent host applies it from configuration or policy. |
| Checked after the fact | We detect a violation afterwards (for example by a diff check) and block the next step. |
| Advisory | An instruction to the model. Never presented as a guarantee. |

### Canonical names

Use these spellings everywhere.

**Entities:** Organization, AccountBinding, Project, ProjectProfile, Standard, KnowledgeItem, KnowledgeProposal, AgentProfile, Team, TeamMember, Workflow, Assignment, Plan, Execution, Task, Attempt, Session, Workspace, Handoff, Gate, Approval, Message, DeliveryReceipt.

**Task state dimensions** (independent fields, not one enum):

| Dimension | Values | Source of truth |
|---|---|---|
| schedule | `blocked`, `ready`, `queued`, `dispatched`, `closed`; flags `held`, `cancelled`, `stale` | Coordinator |
| work | `not_started`, `running`, `human_driving`, `idle_unreported`, `reported_done`, `reported_blocked`, `reported_failed`, `abandoned` | Coordinator |
| session (per Attempt) | `creating`, `idle`, `in_progress`, `input_needed`, `error`, `disconnected`, `unknown`, `disposed` | Provider |
| validation | `not_required`, `pending`, `running`, `passed`, `failed`, `waived` | Coordinator |
| acceptance | `not_requested`, `awaiting`, `accepted`, `changes_requested` | Human |
| integration | `none`, `ready`, `integrated`, `conflicted` | Git |

**Execution states:** `draft`, `planning`, `awaiting_plan_approval`, `running`, `paused_scheduling`, `completed`, `failed`, `cancelled`.

**Agent tools:** knowledge tools `search_projects`, `get_project_profile`, `search_knowledge`, `get_standard`, `read_reference`, `propose_knowledge`; coordination tools `report_task_result`, `propose_plan`, `propose_plan_change`, `message_teammate`, `get_handoff`.

**Packages:** `domain`, `protocol`, `persistence`, `providers`, `provider-ahp`, `provider-copilot-sdk`, `git`, `tools`, `knowledge`, `coordinator`, `ui`, `vscode-extension`, `e2e`.

**Experiments:** E1 dedicated host runs native sessions; E2 sign-in on the personal plan; E3 interaction without a window; E4 concurrency; E5 workspace isolation; E6 reconnect and survival; E7 native chat interoperability; E8 tools and instructions delivery; E9 mediated messaging; E10 diamond handoff; E11 SDK fallback; E12 detached coordinator on Windows.

**Milestones:** M0 proof of concept; M1 foundation; M2 organization and project awareness; M3 agents and teams; M4 orchestration; M5 institutional knowledge; M6 stabilization.

**Paths (Windows; other platforms use the equivalent per-user directory):**

| What | Where |
|---|---|
| Machine-local configuration | `%LOCALAPPDATA%\co-team\config.json` |
| Runtime state | `%LOCALAPPDATA%\co-team\state\orgs\<orgId>\` |
| Worktrees | `%USERPROFILE%\.ct\w\<repo6>\<exec6>\<task>` (configurable) |
| Task branches | `coteam/<exec6>/<taskKey>-<slug>` |
| Integration branch | `coteam/<exec6>/integration` |
| Generated role agent in a worktree | `.github/agents/coteam-<member>.agent.md`, git-excluded |
| Generated organization rules in a worktree | `.github/instructions/coteam-org.instructions.md`, git-excluded |
| Fallback completion report | `.coteam/report.json`, git-excluded |

### Glossary

| Term | Meaning |
|---|---|
| Harness | The agent runtime that runs the model loop and tools (Copilot's, Claude's, Codex's). We never implement one. |
| Agent host | VS Code's separate process that runs harnesses and exposes sessions over AHP. |
| AHP | Agent Host Protocol, Microsoft's open protocol between agent hosts and their clients. |
| Dedicated host | An agent host we start with `code agent host`, separate from the editor's own. |
| Built-in host | The agent host VS Code starts for its own chat. |
| Binding | Which host a provider instance talks to (dedicated or built-in) and for which GitHub account. |
| Coordinator | Our single local process per user that schedules work and owns state. |
| Provider | Our adapter to one harness integration (AHP, or the Copilot SDK). |
| Active client | In AHP, the client that owns a session's contributed tools and customizations. |
| Attempt | One try at a Task, bound to exactly one Session. |
| Delivery receipt | A stored record of how each control was applied to a session and its enforcement class. |
| Handoff | Commits plus a manifest passed from a finished Task to a dependent Task. |
| Takeover | A human (in our UI or in native chat) driving a session; we send no turns until hand-back. |

## Owner constraints

Recorded from the product owner on 2026-11-28; changed or added on 2026-11-29 where dated:

- Personal / open-source first; a Marketplace release only if the product proves out.
- Windows is the platform designed for and fully tested. Build cross-platform by default; never add macOS- or Linux-specific design, and drop those platforms wherever they would need it.
- Copilot access for testing: one personal GitHub account on Copilot Pro (1,500 credits a month), active since 2026-11-29. The owner's job has a Copilot seat on a pooled Enterprise plan; it is never used for testing. The tool is meant to reach the job later, so enterprise behaviour is a product goal that the proof of concept cannot verify (changed 2026-11-29; until then this read 'an individual plan and an Enterprise seat'). Later that day the owner approved building support for the job's seat, locked until he fills in the machine-local details, and ruled that the personal and the work account are never mixed: the tool is built with the personal account on his computer and used with the work account on the work computer, where he runs it himself ([decision D67](00-overview-and-decisions.md#changed-on-2026-11-29)).
- Solo developer working with AI coding agents. No remote backend.
- Licence: GNU AGPL v3, chosen by the owner when creating the public GitHub repository, 2026-11-29.
- The repository is public on GitHub since 2026-11-29; agents and operators never commit, push or change branches (the orchestrator does that when the owner asks), and evidence is committed only after the token scan finds no token, account login, profile path, machine name or user SID.

## Refinements since the approved plan

The independent design pass sent a revised report after the plan was approved. These refinements are folded into the documents and flagged here because they differ from the plan's wording:

1. **Instruction delivery order.** Generated agent and rules files in the worktree (git-excluded) are the baseline, because they survive a change of active client and a coordinator restart. A client-published plugin replaces them once experiment E8 proves the host loads it. The plan listed these in the opposite order.
2. **Organization rules are split from the role agent.** In AHP the custom agent is chosen per message, so a follow-up typed in native chat may run without it. Mandatory organization rules therefore go in an instructions file that loads on every turn.
3. **Native interaction is a takeover.** A session's tools belong to its active client. When VS Code's own chat becomes active, the task enters `human_driving` and we send no turns until hand-back.
4. **Dashboard approvals are a convenience, not a control boundary.** Any attached client can answer a confirmation first. Hard limits go into harness configuration (permission rules, sandbox, mode).
5. **A new threat is recorded:** an agent with a shell, running as the same user, could read the host's connection token and approve its own tool calls. See [10-security-and-enterprise.md](10-security-and-enterprise.md).
6. **A fourteenth decision record** was added for the account binding, which the plan listed as a decision without numbering it.
7. **Decisions are made, not pending.** After approving the plan, the owner asked for the design decisions to be made without further questions and reviewed afterwards. Everything the plan listed as "needs your approval" is decided as the plan recommended, with the two rulings below.
8. **Designer scope ruling (replaces the plan's item).** The node-based team designer in PRD section 11 is in the MVP in full: nodes for agent members, human participants and approval gates; three separately styled edge kinds for execution dependencies, communication and context sharing; lead designation; workspace strategy per member; save and reuse. The plan editor for a specific execution reuses the same canvas component, with dependencies edited on the graph and task details in a side form. What is left out of the MVP is a third, general-purpose workflow editor: a reusable workflow is a team's saved dependency layer or a saved plan.
9. **Built-in host ruling.** The binding to VS Code's built-in agent host ships as opt-in, off by default and labelled experimental, and the proof of concept tests it. This is the one decision the PRD says needs explicit owner approval, so it leads the review list.
10. **One agent host per organization.** Each organization has one AccountBinding and gets its own dedicated agent host with its own data folder, even when two organizations use the same GitHub account. This makes isolation of session discovery between organizations structural. The cost is an extra host process when two organizations are active at once. The plan said "one per GitHub account".
