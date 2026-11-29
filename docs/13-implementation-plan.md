# 13 Implementation plan

This document turns the design into work. It owns the repository layout, the package organization and dependency rules, the milestones M0 to M6, the task list that coding agents implement, and the measurable acceptance criteria that close each milestone. It does not restate the design: components are in [04-system-architecture.md](04-system-architecture.md), schemas in [05-domain-and-persistence.md](05-domain-and-persistence.md), state and scheduling rules in [06-execution-and-orchestration.md](06-execution-and-orchestration.md), the instruction resolver and knowledge in [07-organizational-knowledge.md](07-organizational-knowledge.md), screens in [08-user-experience.md](08-user-experience.md), worktrees and handoffs in [09-git-and-workspaces.md](09-git-and-workspaces.md), the threat model in [10-security-and-enterprise.md](10-security-and-enterprise.md), test layers in [11-testing-strategy.md](11-testing-strategy.md), and the experiments in [12-proof-of-concept-plan.md](12-proof-of-concept-plan.md).

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

Ids used here: milestone tasks `M1-T01`; acceptance criteria `AC-M1-01`; capability ids `MVP-01` to `MVP-35` and `M0-01` to `M0-24` as defined in [01-product-requirements.md](01-product-requirements.md). The end-to-end MVP criteria AC-01 to AC-38 belong to document 01 and are run at Milestone 6.

## Proposed repository structure

One Git repository, a pnpm workspace of TypeScript packages, bundled with esbuild and tested with vitest, with fast-check for the property tests [11](11-testing-strategy.md#property-tests-for-the-scheduler-and-graphs) relies on (the toolchain the design report chose, plus fast-check from 11; versions are pinned in the lockfile by M1-T01 and were not researched).

```
co-team/
  docs/                      planning documents, ADRs, and later the user documentation
  poc/                       Milestone 0 only; frozen when Milestone 0 closes
    lib/                     runner, evidence writer, AHP and SDK helpers
    e01-ahp-dedicated-host.mjs ... e12-detached-coordinator.mjs
    demo/                    demo repository generator (reused as a test fixture)
    token-bridge/  coord-ext/  coord-stub/  mcp-echo/
    evidence/  results/
  packages/
    domain/  protocol/  persistence/  providers/  provider-ahp/  provider-copilot-sdk/
    git/  tools/  knowledge/  coordinator/  ui/  vscode-extension/  e2e/
  scripts/                   build, package, dependency-rule check
  package.json  pnpm-workspace.yaml  tsconfig.base.json
  eslint and vitest workspace configuration
  LICENSE  .gitignore  .gitattributes      the owner's files, kept as they are
```

Each package has `package.json` (name `@co-team/<package>`, private), `tsconfig.json`, `src/` and `test/` (fixtures in `test/fixtures/`). Generated code and bundles go to `dist/`, never committed. Product runtime paths (machine-local configuration, runtime state, worktrees, branches) are the canonical ones in [README.md](README.md#canonical-names).

**The repository as it is (2026-11-29).** `C:\Repos\co-team` is a public Git repository on GitHub. The owner added the licence, GNU AGPL v3 (`LICENSE`, the licence text alone; "only" or "or later" not stated, see [What ships](#what-ships)), a root `.gitignore` (the .NET template plus Node rules) and a root `.gitattributes` (LF line endings everywhere, CRLF for `*.cmd` and `*.bat`). Operators and agents never commit, push or change branches; the orchestrator does, when the owner asks. The repository is published, so continuous integration can run the same scripts on a Windows machine once a CI service is chosen (not researched); until then they run locally.

**Names the `.gitignore` swallows.** It ignores, anywhere in the tree, folders named `bin`, `obj`, `log` and `logs` (case-insensitive), `Debug`, `Release`, `Releases`, `x64`, `x86`, `Win32`, `ARM`, `ARM64`, `bld`, `artifacts`, `CodeCoverage`, `TestResult*`, `node_modules`, `dist`, `out` and `coverage`, plus `*.vsix`, `*.tsbuildinfo`, `.env` and `.env.*`; `poc/.gitignore` adds `evidence/.raw/`. `dist/` is ignored as intended. A folder meant to be committed under one of those names would be silently left out: for example `test/fixtures/logs/` for recorded host logs (E3's payload corpus), a `bin/` folder for a package's command-line entry point, or an evidence folder named `logs`. Decision: such folders get other names (`test/fixtures/host-log/`, `cli/`), and the owner's `.gitignore` is not changed (decision D17 in [00](00-overview-and-decisions.md)). The M6 `win32-x64` staging of `node.exe` is a build output and may stay ignored.

## Project and package organization

### Packages

| Package | Responsibility | PRD 23 responsibilities |
|---|---|---|
| `domain` | Types and schemas of every entity, the six task state dimensions and their transitions, plan validation, the scheduler as a pure function, the instruction resolver, path rules. No I/O | Domain models, agent profiles, team definitions, assignment planning, dependency scheduling, approval management (rules), validation (rules) |
| `protocol` | The coordinator API: commands, events, snapshot plus sequenced actions, shared reducers, handshake and roles | Interfaces between processes |
| `persistence` | Journal, snapshots, upcasters, machine-local configuration, organization repository store, path canonicalisation | Persistence, configuration management |
| `providers` | Provider port, capability report, delivery receipt, normalized events and permission requests, tool grants, fake provider, contract suite | Provider integration (contract) |
| `provider-ahp` | AHP adapter, host supervisor, built-in host binding (M6), tool-input parsers, instruction file delivery; registers the client tools produced by the AHP client-tool binding in the session's active client and routes their calls to the tool router | Provider integration, session lifecycle (harness side) |
| `provider-copilot-sdk` | SDK adapter behind the same port; wraps the SDK binding's tool definitions with `defineTool`; not shipped until needed | Provider integration (fallback) |
| `git` | Git CLI wrapper, worktrees, handoff merges, integration branch, commit port for the organization repository | Workspace management, context handoffs (code) |
| `tools` | The tool handler library ([04](04-system-architecture.md#component-responsibilities)): handlers `(context, args) => result`, their specifications, and the three bindings, AHP client tool, MCP (built only if the proof of concept requires it) and SDK `defineTool`. A binding produces one integration's tool definitions and call dispatch as plain data and imports no provider package or vendor SDK | Agent communication, knowledge access, completion reports |
| `knowledge` | Catalog, lexical search, proposals, approval, staleness, secret scan | Knowledge management, project registration (catalog) |
| `coordinator` | Process entry, pipe server, composition of all services: organizations, projects, sessions, executions, messaging, approvals, validation | Organization management, session lifecycle, execution coordination, approval management |
| `ui` | React components and webview applications (session panel, dashboards, canvas, editors), transport interface, theme-token layer, browser development harness | User interface (reusable) |
| `vscode-extension` | Activation, tree views, commands, webview hosting, sign-in, Workspace Trust, opening worktrees, native diff | User interface (VS Code) |
| `e2e` | End-to-end, live-provider, recovery, security and performance suites | Validation of the whole |

### Dependency rules

An arrow means "may import". Anything not shown is forbidden. The rules are checked by lint and by a script that compares each `package.json` with this table (M1-T01).

```mermaid
flowchart BT
  protocol["protocol"] --> domain["domain"]
  persistence["persistence"] --> domain
  providers["providers"] --> domain
  git["git"] --> domain
  ahp["provider-ahp"] --> providers
  sdk["provider-copilot-sdk"] --> providers
  tools["tools"] --> domain
  knowledge["knowledge"] --> persistence
  coordinator["coordinator"] --> protocol
  coordinator --> ahp
  coordinator --> sdk
  coordinator --> git
  coordinator --> tools
  coordinator --> knowledge
  ui["ui"] --> protocol
  ext["vscode-extension"] --> ui
  ext --> protocol
```

| Package | May depend on | I/O allowed | Must not |
|---|---|---|---|
| `domain` | One runtime schema library (zod) | None: no file system, network, processes, environment, clock or randomness; time and ids are injected | Any other package; Node built-ins; `vscode` |
| `protocol` | `domain` | None | Everything else |
| `persistence` | `domain` | File system | `git` (commits go through a port the coordinator supplies), providers, `vscode` |
| `providers` | `domain` | None; the fake provider is in memory | Provider packages, `vscode` |
| `provider-ahp` | `providers`, `domain`, `@microsoft/agent-host-protocol` | Processes (`code agent host`), pipes and sockets, files under its binding folder, generated instruction files through a workspace port | `coordinator`, `git`, `ui`, `vscode` |
| `provider-copilot-sdk` | `providers`, `domain`, `@microsoft/copilot-sdk` | Processes (spawned runtime), files under its binding folder | Same as `provider-ahp` |
| `git` | `domain` | Processes (Git CLI), file system | Providers, `vscode` |
| `tools` | `domain`; service interfaces the coordinator injects | None directly; services arrive through injected ports | `providers` and the provider packages, `@microsoft/agent-host-protocol`, `@microsoft/copilot-sdk`, `persistence`, `knowledge`, `vscode` |
| `knowledge` | `persistence`, `domain` | Through `persistence` | Providers, `vscode` |
| `coordinator` | Every package above | Named pipe server, processes | `ui`, `vscode-extension`, `vscode` |
| `ui` | `protocol`, `domain` (types), React, `@xyflow/react` | None (runs in a webview or browser) | Node built-ins, `vscode`, `coordinator` |
| `vscode-extension` | `protocol`, `ui` (built assets), `domain` (types) | VS Code API; spawns the coordinator | `coordinator` source (it talks over the pipe), provider packages |
| `e2e` | Everything | Everything | Being shipped |

Only `vscode-extension` imports the VS Code API. Only `domain` is guaranteed free of I/O, which is what makes the scheduler, resolver and state machines testable as pure functions.

### What ships

The VSIX contains the `vscode-extension` bundle, the `coordinator` bundle and the `ui` webview assets. `provider-copilot-sdk` (about 217 MB with its Windows runtime package, Documented, design report section 0, checked 2026-11-28) stays out until a route decision needs it. Through M5 the coordinator runs on Node 22.12 or later from PATH; at M6 a `win32-x64` VSIX bundles `node.exe` (design report section 2). The minimum VS Code engine is 1.148, revisited at G1.

**Licence.** co-team is licensed under the GNU AGPL v3, the owner's choice (2026-11-29). Manifests carry no SPDX identifier until the owner chooses "AGPL-3.0-only" or "AGPL-3.0-or-later" (decision D16 in [00](00-overview-and-decisions.md)). What the research notes record about each dependency's licence is in [02](02-technical-research.md#software-licences); for what ships, in short: the AHP client is MIT; the SDK is MIT, but whether its platform runtime binaries fall under the proprietary GitHub Copilot CLI License is unverified, which matters only once `provider-copilot-sdk` ships; the VS Code Server is never shipped, since each user's VS Code CLI downloads it (its licence is a critical risk, [10](10-security-and-enterprise.md#vs-code-server-licence)); the licences of React, `@xyflow/react`, the build tools and the bundled `node.exe` were not researched and are checked before any build is given to someone else.

## Development milestones

Internal milestones are not releases. The external MVP is all 35 capabilities of PRD section 26 working together, accepted by the PRD section 30 scenario at the end of M6 (PRD 28). The order follows [ADR 0012](adr/0012-milestone-order.md): the handoff, worktree and recovery mechanisms move earlier than the PRD places them, hardening stays in M6, and the organization repository and knowledge store start in M2.

```mermaid
flowchart LR
  M0["M0 Proof of concept"] -->|"G1 go"| M1["M1 Foundation"]
  M0 -->|"G2 closes M0"| M1
  M1 --> M2["M2 Organization and project awareness"]
  M1 --> M3["M3 Agents and teams"]
  M2 -->|"registration, for the M3 demo"| M3
  M2 --> M4["M4 Orchestration"]
  M3 --> M4
  M2 --> M5["M5 Institutional knowledge"]
  M3 --> M5
  M4 --> M6["M6 Integration and stabilization"]
  M5 --> M6
```

Gates G1 and G2 are defined in [12-proof-of-concept-plan.md](12-proof-of-concept-plan.md#go-or-no-go-decision-criteria). M2 and M3 run in parallel. M5 may overlap M4, since it depends only on M2 and M3; the default sequence is M4 then M5.

### M0 Proof of concept

- **Goal:** settle the integration route with evidence before product code.
- **Deliverables:** the scripts and evidence in `poc/`; the 24 Milestone-0 capabilities classified per route in [03-capability-feasibility-matrix.md](03-capability-feasibility-matrix.md); decision records confirmed or revised; the go/no-go record `poc/results/go-no-go.md`; E3's payload corpus and the configuration dumps as fixtures for M1.
- **Demonstration (PRD Milestone 0):** each of the 24 capabilities investigated and demonstrated against a small, non-sensitive demonstration repository, and classified into the six classes the PRD prescribes.
- **Dependencies:** the owner's review of the planning documents (PRD 32); the owner-only preflight steps in [12](12-proof-of-concept-plan.md#required-environments).
- **Security:** the PoC safety rules in [12](12-proof-of-concept-plan.md#safety-rules-for-the-proof-of-concept): demo repository only, never `--replace`, tokens by file and never logged, manual approval mode, nothing under `%USERPROFILE%\.copilot`, built-in host read-only; only the owner's confirmed personal account, never the job's Enterprise seat; no commits, pushes or branch changes by operators or agents; evidence free of tokens and identifiers before the orchestrator commits it.

### M1 Foundation

- **Goal:** reliable creation, monitoring of and interaction with individual agent sessions, through one coordinator that survives windows.
- **Deliverables:** the workspace and toolchain; domain foundations and the six task dimensions; the coordinator protocol; journal, snapshots and machine-local configuration; the provider port, fake provider and contract suite; the AHP adapter and host supervisor on the route chosen at G1; the generated agent and rules files (instruction baseline); the tool library with `report_task_result`; the coordinator process with pipe security and roles; two-phase idempotent dispatch and reconciliation (the recovery mechanism, moved from PRD Milestone 6); the activity-bar container, Work tree and session panel; execution history from the journal; the end-to-end and live-test harness; a minimal SDK adapter if E11 passed.
- **Demonstration (PRD Milestone 1):** reliable creation, monitoring and interaction with individual agent sessions: a scripted live flow of create, follow-up, confirmation, typed question and cancel, then a coordinator kill mid-turn with no repeated turn.
- **Dependencies:** G1 for provider and coordinator work; G2 for the hosting mode (E12) and the SDK adapter (E11).
- **Security:** the GitHub token passes from the extension to the coordinator in memory only; the host connection token is passed by file; the coordinator API has no TCP listener; pipe clients authenticate by challenge-response and carry a role, and human-only commands need the UI role; sessions start in manual approval mode and our automation never selects a standing grant; generated files are git-excluded; nothing is written under `%USERPROFILE%\.copilot`; the journal holds no transcripts; every control shows its enforcement class.

### M2 Organization and project awareness

- **Goal:** sessions know the organization they work for, and agents can find what exists elsewhere in it.
- **Deliverables:** organizations with an account binding each and one host per binding ([ADR 0014](adr/0014-account-binding.md)); the organization repository format and store (PRD Milestone 5 "shared organizational configuration", moved earlier); standards; the instruction resolver and its delivery; project registration and catalog; AI-assisted profiles with review and approval; the knowledge store's read side and the knowledge tools (moved earlier from PRD Milestone 5); the secret scan; the Organization tree view; a development VSIX for the first usable slice.
- **Demonstration (PRD Milestone 2):** an agent working on one project identifies relevant functionality in another authorized project, through tool calls only.
- **Dependencies:** M1.
- **Security:** every store and tool API takes an organization scope and there is no cross-organization query; project roots are canonicalised and belong to one organization; other projects are read through the excerpt tool, read-only; no automatic discovery of unregistered repositories; registering a repository is shown as a trust decision, because its hooks and customizations run unprompted; dispatch is refused when the signed-in account does not match the organization's binding; profiles are invisible to tools until approved; profile drafts pass the secret scan.

### M3 Agents and teams

- **Goal:** reusable agent profiles and persistent teams that run on any registered project.
- **Deliverables:** agent profiles stored as native `.agent.md` plus a sidecar, native import; teams with member overrides; the team designer in full ([ADR 0011](adr/0011-designer-scope.md), README refinement 8); individual and manual group assignments; parallel sessions under caps (scheduler admission); the worktree lifecycle mechanism (moved from PRD Milestone 6); workspace strategies; opening a worktree and detecting manual edits; dashboard v1.
- **Demonstration (PRD Milestone 3):** the same engineering team is assigned to multiple registered projects.
- **Dependencies:** M1; M2-T01 (domain types) and M2-T06 (registration) for the demonstration. Everything else runs in parallel with M2.
- **Security:** worktrees are not sandboxes and the UI says so; worktrees live outside the repository; generated files stay git-excluded; dynamic agent creation is off by default and capped when enabled; caps are enforced by our code; opened worktrees go through Workspace Trust; importing agents never writes to user-level folders.

### M4 Orchestration

- **Goal:** a team carries out an approved plan with dependencies, communication and code handoffs, under the developer's control.
- **Deliverables:** plans and plan validation; the lead protocol; assisted assignment; the full scheduler; mediated messaging; commit handoffs (moved from PRD Milestone 6) and a basic integration branch; completion checks; the validation runner and acceptance states (the mechanism of PRD Milestone 6 "implementation review and acceptance", moved earlier because dependency levels need it); human tasks and approval gates; execution limits; failure, cancel, retry and pause; dashboard v2.
- **Demonstration (PRD Milestone 4):** a multi-agent development assignment with dependent and independent tasks.
- **Dependencies:** M2 (knowledge tools for the lead), M3 (teams, assignments, worktrees).
- **Security:** limits and mandatory gates are not plan fields, so a lead cannot change them; every plan is validated before scheduling; changed paths are checked against the task's scope after the fact; messages follow the team's topology with per-pair rate limits; host session tools are denied or the restriction is shown as advisory (E9); agent tool calls only propose; approvals require the UI role.

### M5 Institutional knowledge

- **Goal:** knowledge found during work is proposed, reviewed and reused by later sessions.
- **Deliverables:** knowledge proposals with automatic provenance; the review interface; approval as one commit; versioning from Git; supersede and deprecate; staleness detection; profile update proposals; the remaining shared configuration (`workflows/`, `policies/`, user-triggered migrations).
- **Demonstration (PRD Milestone 5):** knowledge discovered during one project assignment is approved and reused during a subsequent assignment.
- **Dependencies:** M2 (store), M3 (assignments). May overlap M4.
- **Security:** the secret scan runs at proposal and at approval, and high-confidence hits block; payloads are redacted before journaling; unapproved items are never served to other sessions; approval is not treated as a security control; the organization repository is pushed only by the developer.

### M6 Integration and stabilization

- **Goal:** the MVP as one cohesive, installable experience.
- **Deliverables:** worktree cleanup hardening; takeover and hand-back; native interoperability as E7 allows, and the built-in host binding as opt-in and experimental ([ADR 0002](adr/0002-built-in-host-binding.md)); recovery hardened by the chaos matrix; the review and integration interface; security validation; performance and accessibility; error handling; retention and deletion of runtime history; packaging; user documentation.
- **Demonstration (PRD Milestone 6):** the complete MVP acceptance scenario of PRD section 30.
- **Dependencies:** M4, M5.
- **Security:** the full security suite of PRD 29; a review of the threat model in [10](10-security-and-enterprise.md); the packaged product opens no TCP listener and leaves no process after uninstall; the built-in binding is off by default and labelled experimental.

### First usable slice and the external MVP

At the end of M2 the owner gets an internal **first usable slice** for daily use: one organization bound to one account, a registered project with an approved profile, organization standards delivered into the session, the knowledge tools, and one agent session with follow-ups, questions and approvals from the session panel. It is a development build, not a release. The external MVP remains all 35 capabilities of PRD section 26 and is complete only when AC-M6-01 passes.

### Where every PRD milestone item lands

PRD Milestone 0 lists capabilities to investigate. M0 classifies them; the table shows where each is built.

| Id | PRD Milestone 0 item | Built in |
|---|---|---|
| M0-01 | Supported Copilot authentication | M1 (dedicated host), M2 (per-organization binding) |
| M0-02 | Enterprise subscription compatibility | M2 (binding and policy block shown), M6 (validation once the enterprise readiness check has run; until then "policy parity unverified") |
| M0-03 | Model discovery and selection | M1 (model per turn), M3 (profile model) |
| M0-04 | Programmatic session creation | M1 |
| M0-05 | Existing session discovery | M1 (our sessions, for reconciliation), M6 (built-in binding) |
| M0-06 | Concurrent agent sessions | M3 |
| M0-07 | Initial assignment submission | M1 (first-turn brief), M3 (assignment forms) |
| M0-08 | Follow-up messages within an existing session | M1 |
| M0-09 | Real-time session events | M1 |
| M0-10 | Permission and approval requests | M1 |
| M0-11 | User clarification requests | M1 |
| M0-12 | Session cancellation | M1 (session), M4 (task and execution) |
| M0-13 | Session reconnection | M1 |
| M0-14 | Session persistence | M1 (mechanism), M6 (hardening) |
| M0-15 | Working directory selection | M1 |
| M0-16 | Independent worktrees | M3 |
| M0-17 | Native custom agent definitions | M1 (generated agent), M3 (import and round trip) |
| M0-18 | Organizational instruction injection | M1 (mechanism), M2 (resolved content) |
| M0-19 | Native tool availability | M1 (passed through; nothing to build) |
| M0-20 | Custom tool or MCP integration | M1 (client tools), M2 (knowledge tools) |
| M0-21 | Cross-session communication | M4 |
| M0-22 | Lead-agent delegation | M4 |
| M0-23 | Native Copilot Chat interoperability | M1 (takeover detection), M6 (opening natively) |
| M0-24 | Applicable enterprise restrictions | M2 (block shown per binding), M6 (validation; the enterprise part once the enterprise readiness check has run) |

PRD Milestones 1 to 6:

| PRD milestone | Item | Lands in | Change |
|---|---|---|---|
| 1 | VS Code extension infrastructure | M1 | |
| 1 | Core domain models | M1 | Entities grow per milestone |
| 1 | Provider abstraction | M1 | |
| 1 | Copilot integration | M1 | Route from G1 |
| 1 | Configuration management | M1 (machine-local), M2 (organization repository) | |
| 1 | Local persistence | M1 | |
| 1 | Session lifecycle management | M1 | |
| 1 | Event handling | M1 | |
| 1 | Basic native navigation | M1 | Work tree; other trees in M2 and M3 |
| 1 | Automated testing infrastructure | M1 | |
| 2 | Organization management | M2 | |
| 2 | Organizational isolation | M2 | |
| 2 | Engineering standards | M2 | |
| 2 | Instruction hierarchy | M2 | |
| 2 | Project registration | M2 | |
| 2 | Project profiles | M2 | |
| 2 | AI-assisted project analysis | M2 | |
| 2 | Project profile review | M2 | |
| 2 | Context resolution | M2 | |
| 2 | Project-specific instruction integration | M2 | |
| 2 | Cross-project discovery tools | M2 | |
| 2 | Authorized reference access | M2 | |
| 3 | Reusable agent profiles | M3 | |
| 3 | Native custom agent integration | M1 (generated agent), M3 (import) | Partly earlier |
| 3 | Engineering team management | M3 | |
| 3 | Team-specific overrides | M3 | |
| 3 | Visual team designer | M3 | In full, per README refinement 8 |
| 3 | Individual assignment management | M3 | |
| 3 | Manual group assignments | M3 | |
| 3 | Parallel agent sessions | M3 | |
| 3 | Basic execution monitoring | M1 (session panel), M3 (dashboard v1) | Partly earlier |
| 3 | Shared and isolated workspace configuration | M3 | |
| 4 | Structured assignment planning | M4 | |
| 4 | AI-assisted task decomposition | M4 | |
| 4 | Lead-agent delegation | M4 | |
| 4 | Dependency-based scheduling | M4 | |
| 4 | Sequential and parallel execution | M3 (parallel under caps), M4 | Partly earlier |
| 4 | Configurable agent communication | M4 | |
| 4 | Context handoffs | M4 | |
| 4 | Human tasks | M4 | |
| 4 | Approval gates | M4 | |
| 4 | Execution limits | M3 (caps), M4 | Partly earlier |
| 4 | Failure handling | M4 | |
| 4 | Cancellation and retry behavior | M1 (session cancel), M4 | Partly earlier |
| 5 | Organizational and project knowledge | M2 (store, read side), M5 (proposals) | Moved earlier |
| 5 | Knowledge discovery tools | M2 | Moved earlier |
| 5 | Agent-generated knowledge proposals | M5 | |
| 5 | Knowledge review interfaces | M5 | |
| 5 | Approval and rejection | M2 (profiles), M5 | Partly earlier |
| 5 | Knowledge provenance | M2 (profiles), M5 | Partly earlier |
| 5 | Versioning | M2 (Git history of the organization repository), M5 | Partly earlier |
| 5 | Project profile update proposals | M5 | |
| 5 | Identification of potentially outdated knowledge | M5 | |
| 5 | Shared organizational configuration | M2 (format and store), M5 (workflows, policies) | Moved earlier |
| 6 | Worktree lifecycle management | M3 (mechanism), M6 (hardening) | Mechanism earlier |
| 6 | Dependency-aware artifact handoffs | M4 (mechanism), M6 (hardening) | Mechanism earlier |
| 6 | Developer intervention | M1 (takeover detection), M4 (controls), M6 (takeover experience) | Mechanism earlier |
| 6 | Manual development workflows | M3 (open worktree, edit detection), M6 (hand back) | Mechanism earlier |
| 6 | Execution recovery | M1 (idempotent dispatch, reconciliation), M6 (chaos matrix) | Mechanism earlier |
| 6 | Native Copilot interoperability | M1 (takeover detection), M6 | Detection earlier |
| 6 | Implementation review and acceptance | M4 (validation and acceptance states), M6 (review interface) | Mechanism earlier |
| 6 | Security validation | Every milestone, M6 (full suite) | |
| 6 | End-to-end integration testing | M1 (harness), M6 (scenario) | |
| 6 | Performance testing | M6 | |
| 6 | Accessibility | M3 onward (checks), M6 (gate) | |
| 6 | Error handling | Every milestone, M6 (hardening) | |
| 6 | Installation and packaging | M2 (development build), M6 | |
| 6 | User documentation | M6 | |

## Implementation tasks

### Execution model

Tasks are implemented by coding agents under an orchestrator that briefs and reviews.

- **Brief.** For each task the orchestrator writes: the task id and goal; the package it touches; the interfaces it consumes and must not change; links to the owning documents; the definition of done from the table; the tests required at the layers in [Testing requirements](#testing-requirements); and what is out of scope.
- **One agent, one task, one branch.** The orchestrator creates the task's branch and worktree; the agent edits files there and never commits, pushes or changes branches. The orchestrator reviews the diff against the brief, runs build, lint, dependency check and the routine tests, then commits and merges or returns findings; it pushes only when the owner asks. At most four coding agents run at once, so that every diff gets a real review.
- **Contract tasks first.** Tasks marked "(contract)" define an interface between packages. They merge before any task that consumes the interface, and later changes to it need a new contract task.
- **Baseline definition of done** for every task, in addition to its row: it builds; lint and dependency rules pass; the required tests exist and pass; no routine test calls a paid model; public exports carry TSDoc; any changed documented behaviour is updated in its owning document; no new external dependency outside [Dependencies](#dependencies).
- **Live tasks.** A row saying "live" needs a run against a real host, which the orchestrator performs with the credit guard. Coding agents do not spend credits.
- **Never:** change a decision record, weaken a test to make it pass, or edit another package's public interface outside a contract task.

### M0 tasks

The operator runs the scripts in the order of [12](12-proof-of-concept-plan.md#run-order); running them is not a coding task.

| Task | Work | Package | Depends on | Done when |
|---|---|---|---|---|
| M0-T01 | Preflight script P0: read-only environment record, registry listing without tokens, `.copilot` snapshot | `poc` | | Produces P0's evidence on PowerShell 5.1 and writes nothing outside `poc/evidence/` |
| M0-T02 | PoC library: runner with token pipe, evidence writer with redaction (tokens, and for the public repository logins, machine name, Windows account name, user SIDs and profile paths), account guard, usage recorder, budget guard, safety checks, `--plan` mode | `poc` | | Unit tests show seeded tokens and identifiers redacted on every write path, a turn past budget refused, a seeded `.copilot` change detected, a token for another account refused before `authenticate` |
| M0-T03 | Token bridge extension (`github` provider only; the account label travels with the token) | `poc` | T02 | Sends the token after consent and again after a runner restart; a scan finds no token on disk |
| M0-T04 | Demo repository generator | `poc` | | Creates the repository specified in 12, idempotently; reused later as an `e2e` fixture |
| M0-T05 | AHP helpers for procedures C1 to C4 | `poc` | T02 | Starting and stopping a host twice leaves other registry entries unchanged |
| M0-T06 | E1 script | `poc` | T03 to T05 | Implements E1's method and evidence; `--plan` prints its steps and budget |
| M0-T07 | [E2](12-proof-of-concept-plan.md#e2-sign-in-on-the-personal-plan) script on the personal plan, including the second dedicated host for a second organization (isolation check and the shared CLI data folder trial); the policy differential belongs to the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check), not to M0 | `poc` | T06 | As T06, for E2 |
| M0-T08 | E3 script, including the payload corpus writer | `poc` | T05 | As T06, for E3 |
| M0-T09 | E8 script, plugin synthesiser and `mcp-echo` server | `poc` | T05 | As T06, for E8 |
| M0-T10 | E6 script | `poc` | T05 | As T06, for E6 |
| M0-T11 | E4 script | `poc` | T05 | As T06, for E4 |
| M0-T12 | E12 stub coordinator and helper extension | `poc` | T02 | As T06, for E12, both variants |
| M0-T13 | E5 script, including decoys | `poc` | T05 | As T06, for E5 |
| M0-T14 | E7 script and its Desktop checklist | `poc` | T05 | As T06, for E7 |
| M0-T15 | E9 script | `poc` | T05 | As T06, for E9 |
| M0-T16 | E10 script | `poc` | T04, T05 | As T06, for E10, both variants |
| M0-T17 | E11 script and the PoC library's SDK helper (also used by E11-extended) | `poc` | T02 | As T06, for E11 |
| M0-T18 | Results: classifications into document 03, ADR status updates, go/no-go record, update of document 00 | `docs`, `poc/results` | All runs | AC-M0-01 to AC-M0-07 hold |

### M1 tasks

| Task | Work | Package | Depends on | Done when |
|---|---|---|---|---|
| M1-T01 | Workspace scaffold: pnpm workspace, base TypeScript configuration, esbuild bundles, vitest workspace, lint rules (no `vscode` outside the extension; no Node built-ins in `domain`, `protocol`, `ui`), dependency-rule script; the owner's `LICENSE`, `.gitignore` and `.gitattributes` left unchanged; no folder meant to be committed under a name the `.gitignore` ignores | root, `scripts` | G1 | Build, test and lint pass on empty packages; a seeded forbidden import fails lint; every source and fixture file of the scaffold shows as tracked or untracked, none as ignored |
| M1-T02 | Domain foundations (contract): ids, organization scope type, `kind` and `schema` envelope, injected clock and id source, schemas for Execution, Task, Attempt, Session, DeliveryReceipt | `domain` | T01 | Unit tests; lint proves no I/O imports |
| M1-T03 | Task dimensions: types for all six; transitions for the session and work dimensions | `domain` | T02 | Every state and event pair tested |
| M1-T04 | Coordinator protocol (contract): commands, events, snapshot plus sequenced actions, reducers, handshake, roles | `protocol` | T02 | Property test: snapshot plus replayed actions equals live state |
| M1-T05 | Journal: segments, append, fsync on consequential events, torn-tail truncation, snapshots written temp then renamed with retry on Windows `EPERM`, upcasters, per-organization folders | `persistence` | T02 | File-system tests including a torn tail and a version-1 fixture (AC-M1-07) |
| M1-T06 | Machine-local configuration at `%LOCALAPPDATA%\co-team\config.json` | `persistence` | T02 | Tests, including read-only behaviour on a newer `schema` |
| M1-T07 | Provider port (contract): `Provider`, `SessionSpec`, `TurnRequest`, capability levels, `DeliveryReceipt`, normalized events and permission requests, tool grants; fake provider; contract suite | `providers` | T02 | Contract suite green on the fake; the fake can emit every event kind |
| M1-T08 | Host supervisor: one dedicated host per binding started with `--new-instance`, token file, own data folders and (per E1) `COPILOT_HOME`; endpoint lookup; liveness; restart; stop by PID | `provider-ahp` | T07 | Live test without turns: start, find, connect, stop; other registry entries unchanged |
| M1-T09 | AHP adapter: initialize, authenticate, create with a URI derived from the attempt id, subscribe, turns with model, agent and turn key, queued and steering messages, cancel, resume, confirmations, questions, client tool routing, event normalisation, reconnect with replay | `provider-ahp` | T07, T08, T25 | Unit tests over recorded E3 traffic; contract suite green against the scripted AHP host on every change, and live |
| M1-T10 | Tool-input parsers (shell, edit, read, URL, MCP) with confidence, from the E3 corpus | `provider-ahp` | T07 | Golden tests over the corpus; unknown input yields low confidence |
| M1-T11 | Instruction delivery baseline: generated agent and organization rules files written through the workspace port, delivery receipt entries | `provider-ahp` | T09, T14 | `git status` clean after writing; receipt names mechanism and enforcement class per control |
| M1-T12 | Tool library (contract): handler interface, the AHP client-tool binding and the SDK binding, and the `report_task_result` handler with the report-file fallback reader | `tools` | T02 | Identity comes only from session context; an invalid report returns a structured error; the package imports no provider package |
| M1-T13 | Coordinator process: entry, named pipe with random suffix recorded under `%LOCALAPPDATA%\co-team\run\`, single instance, handshake, drain and respawn on a newer client, idle exit, attached mode | `coordinator` | T04, T05 | Integration tests: a second start connects instead; idle exit fires |
| M1-T14 | Git wrapper basics: serialized per common Git directory, optional locks off for status, `info/exclude`, rev-parse, status; implements the workspace port | `git` | T02 | Integration tests on temporary repositories |
| M1-T15 | Pipe security: challenge-response on a secret the spawning window keeps in `SecretStorage`; UI and session-tool roles; human-only commands | `coordinator`, `vscode-extension` | T13 | AC-M1-10's pipe and role checks pass |
| M1-T16 | Session lifecycle: two-phase dispatch, at-most-once sends, reconciliation table at start, `human_driving` on active-client loss, `idle_unreported` | `coordinator` | T03, T05, T09 | Fake-provider test for every reconciliation row; AC-M1-04 and AC-M1-06 on the fake |
| M1-T17 | Detached hosting as E12 decided (Node from PATH), surviving window reload and close; leader-hosted fallback switch | `coordinator`, `vscode-extension` | T13, G2 | E12's four checks scripted against the real coordinator |
| M1-T18 | Extension shell: activation, activity-bar container, Work tree view, commands, sign-in through `vscode.authentication` with the token handed over in memory, coordinator spawn and connect | `vscode-extension` | T13, T15 | Extension end-to-end test shows the tree filled from coordinator state |
| M1-T19 | UI foundation: transport interface, theme tokens, browser harness with fake transport, session panel (assignment, messages, activity, questions, permission requests, errors, status, token usage, follow-up input, enforcement badges) | `ui` | T04 | Component tests for each panel state |
| M1-T20 | Session panel webview hosting and message bridge | `vscode-extension` | T18, T19 | AC-M1-08 |
| M1-T21 | Execution history projection and view | `coordinator`, `ui` | T05, T19 | AC-M1-09 |
| M1-T22 | End-to-end and live harness: extension test runner (package chosen here; not researched), fake fixtures, live tag with credit guard, demo repository fixture | `e2e` | T18 | Routine test runs make no live call; the live run refuses to start without an explicit budget |
| M1-T23 | Recovery and security checks: kill-mid-turn harness, token scan, `.copilot` snapshot check | `e2e` | T16, T22 | AC-M1-04, AC-M1-10, AC-M1-12 (live) |
| M1-T24 | Minimal SDK adapter passing the core contract subset; not bundled; dropped if E11 failed | `provider-copilot-sdk` | T07, G2 | Core contract subset green live |
| M1-T25 | Scripted AHP host ([11](11-testing-strategy.md#scripted-ahp-host)) in `provider-ahp`'s test code, replaying E3 frames and hand-written frames; the provider contract suite for the AHP adapter wired to run against it on every change | `provider-ahp` | T07 | Contract run against the scripted host is part of the routine test command and makes no network or paid call |

### M2 tasks

| Task | Work | Package | Depends on | Done when |
|---|---|---|---|---|
| M2-T01 | Organization and project types (contract): Organization, AccountBinding, Project, ProjectProfile, Standard, KnowledgeItem read model; pure path rules (case folding, containment) | `domain` | M1-T02 | Unit tests |
| M2-T02 | Organization repository store: one entity per file, Markdown with YAML frontmatter, unknown fields preserved, newer schema read-only, commit port | `persistence` | T01 | AC-M2-11 |
| M2-T03 | Commit operations for the organization repository (init, commit, history of a path), implementing the commit port | `git` | M1-T14, T02 | Integration tests |
| M2-T04 | Path canonicalisation (real path, junction escape rejection) and the one-organization-per-root check | `persistence` | T01 | AC-M2-02 |
| M2-T05 | Organization management: create, list, delete, active organization per window, runtime state per organization, account binding, host per binding, dispatch refused on mismatch | `coordinator`, `provider-ahp` | T02, M1-T08 | AC-M2-03 |
| M2-T06 | Project registration and catalog, including the "not available locally" state | `coordinator` | T02, T04 | AC-M2-06 |
| M2-T07 | Instruction resolver: layers, ordered sections with provenance, conflicts on declared topic keys, mandatory overrides dropped and reported | `domain` | T01 | AC-M2-04 golden tests |
| M2-T08 | Resolver delivery: organization rules file per worktree, team and agent layers in the agent body, project layer untouched, receipt | `provider-ahp` | T07, M1-T11 | AC-M2-05 |
| M2-T09 | Standards management: mandatory and default standards with topic keys, edited as Markdown in an editor tab, commands | `coordinator`, `vscode-extension` | T02 | Each save is one commit; standards appear in the resolver output |
| M2-T10 | Knowledge read side: catalog and lexical search over approved items and profiles | `knowledge` | T02 | Unit tests over fixture repositories |
| M2-T11 | Knowledge tools `search_projects`, `get_project_profile`, `search_knowledge`, `get_standard`, `read_reference`, scoped by session identity | `tools` | T10, M1-T12 | AC-M2-10 |
| M2-T12 | Secret scan library (patterns and entropy) | `knowledge` | T01 | Detects the seeded corpus; AC-M2-13 |
| M2-T13 | AI-assisted analysis: a read-only analysis session returns a profile draft with per-section evidence, through the payload defined in [07](07-organizational-knowledge.md); secret scan applied | `coordinator`, `tools` | T11, T12 | AC-M2-07 (live) |
| M2-T14 | Profile review webview: sections, evidence, edit, approve as a commit with revision and date | `ui`, `vscode-extension` | T13, T03 | AC-M2-08 |
| M2-T15 | Organization tree view; active organization and target project always visible | `vscode-extension`, `ui` | T05, T06 | Extension end-to-end test |
| M2-T16 | Isolation and security tests | `e2e` | T05, T06, T11 | AC-M2-01, AC-M2-02, AC-M2-10, AC-M2-12 |
| M2-T17 | Cross-project discovery demo | `e2e` | T08, T11 | AC-M2-09 (live) |
| M2-T18 | First usable slice development build | `vscode-extension` | T15, T17 | Installs on the owner's machine and runs the slice described above |

### M3 tasks

| Task | Work | Package | Depends on | Done when |
|---|---|---|---|---|
| M3-T01 | Agent and team types (contract): AgentProfile, Team, TeamMember with overrides, three edge arrays, validation (execution edges acyclic, communication cycles allowed), dynamic-agent preference off by default | `domain` | M1-T02 | Unit tests; AC-M3-14 |
| M3-T02 | Agent and team files: untouched `.agent.md` plus `.coteam.json` sidecar; team files | `persistence` | T01, M2-T02 | AC-M3-01 |
| M3-T03 | Native agent import from repository and user-level locations, read-only, into the organization repository unchanged | `coordinator` | T02 | Import test over fixtures |
| M3-T04 | Agent profile editor webview with PRD 9.1 fields, Copilot as the only harness, enforcement badge per field | `ui`, `vscode-extension` | T02 | AC-M3-02 |
| M3-T05 | Team overrides applied through the resolver | `domain` | T01, M2-T07 | AC-M3-05 |
| M3-T06 | Team canvas: agent, human and gate nodes; three separately styled edge kinds; lead; workspace strategy per member; cycle prevention; save | `ui` | T01 | AC-M3-06 component tests |
| M3-T07 | Team management: create, edit, duplicate, delete; Teams and Agents tree view; canvas hosting | `coordinator`, `vscode-extension` | T02, T06 | Extension end-to-end test |
| M3-T08 | Worktree lifecycle: create under the short root, branch naming, base commit, metadata, repo-local `core.longpaths` with consent, file-lock retry, cleanup that refuses dirty trees and writes an archive ref | `git` | M1-T14 | AC-M3-09, AC-M3-12 |
| M3-T09 | Workspace strategies (shared, per task, per group, existing directory, custom authorized) and the one-writer rule | `domain`, `coordinator` | T01, T08 | AC-M3-10 |
| M3-T10 | Scheduler admission: caps at provider, organization, team and execution level, one writer per workspace, total order | `domain` | M1-T03 | Property tests; AC-M3-08 on the fake |
| M3-T11 | Individual assignment form with PRD 13.1 fields; draft save and resume; start | `ui`, `coordinator` | T09, T10 | AC-M3-07 |
| M3-T12 | Manual group assignment: per-member instructions, parallel start under caps | `ui`, `coordinator` | T11 | AC-M3-08 |
| M3-T13 | Dashboard v1 | `ui`, `vscode-extension` | M1-T19, T12 | AC-M3-13 |
| M3-T14 | Open a worktree in VS Code; detect manual edits at turn boundaries | `vscode-extension`, `coordinator`, `git` | T08 | AC-M3-11 |
| M3-T15 | Milestone tests | `e2e` | T03, T08, T12, M2-T06 | AC-M3-03 and AC-M3-04 (live), the rest on the fake |

### M4 tasks

| Task | Work | Package | Depends on | Done when |
|---|---|---|---|---|
| M4-T01 | Plan model (contract): plans and versions, dependency levels, element origin, policy-injected gates, validation of the five invalid-plan classes | `domain` | M3-T01 | Unit tests for each class |
| M4-T02 | Full scheduler: eligibility, stale flags, failure propagation, retry bounds | `domain` | T01, M3-T10 | AC-M4-01 |
| M4-T03 | `propose_plan` and `propose_plan_change` with structured errors and at most three revisions | `tools` | T01 | AC-M4-03 |
| M4-T04 | Lead protocol: planning posture, knowledge and plan tools, progress digests, no session creation, re-bootstrap from the journal | `coordinator` | T03, M2-T11 | AC-M4-05 (live) |
| M4-T05 | Plan editor on the shared canvas, task side form, draft save and resume, approve or reject with a revision request | `ui`, `vscode-extension` | T01, M3-T06 | AC-M4-06 |
| M4-T06 | Assisted assignment for manual groups | `coordinator` | T03, T05 | AC-M4-06 |
| M4-T07 | Mediated messaging: `message_teammate`, mode and edge checks, queued delivery with a provenance header, per-pair rate limit, loop breaker, journal record | `tools`, `coordinator` | M3-T01 | AC-M4-08 |
| M4-T08 | Host session tool denial as E9 decided, with its badge | `provider-ahp` | T07 | AC-M4-09 |
| M4-T09 | Commit handoffs: single and multiple predecessors merged in order before the dependent starts, conflict prediction, `handoff_conflict`, manifest, `get_handoff` | `git`, `tools`, `coordinator` | M3-T08 | AC-M4-07 |
| M4-T10 | Completion checks on a report from the bound attempt, and the idle-unreported nudge | `coordinator`, `git` | M1-T16, T09 | AC-M4-11 |
| M4-T11 | Validation runner; optional reviewer verdict labelled as judgement | `coordinator` | T10 | AC-M4-12 |
| M4-T12 | Acceptance commands and states | `coordinator`, `ui` | T11 | AC-M4-13 |
| M4-T13 | Human tasks and approval gates with Approval records | `domain`, `coordinator`, `ui` | T01 | AC-M4-14 |
| M4-T14 | Execution controls: pause scheduling, cancel, retry, bounded resume of resumable errors | `coordinator` | T02 | AC-M4-15 |
| M4-T15 | Execution limits configurable at organization, team and execution level; plan versions and stale flags | `domain`, `coordinator` | T02 | AC-M4-16 |
| M4-T16 | Integration branch and developer-approved merge, integration state from reachability | `git`, `coordinator` | T09 | Integration tests on temporary repositories |
| M4-T17 | Dashboard v2 | `ui` | T02, T13 | AC-M4-17 |
| M4-T18 | Milestone tests | `e2e` | T04, T07, T09 | AC-M4-02, AC-M4-05, AC-M4-07 (live); the rest on the fake |

### M5 tasks

| Task | Work | Package | Depends on | Done when |
|---|---|---|---|---|
| M5-T01 | Knowledge lifecycle (contract): KnowledgeProposal, states, verified/observation/suggestion labels, superseded and deprecated, provenance fields | `domain` | M2-T01 | Unit tests |
| M5-T02 | `propose_knowledge` with provenance from session identity | `tools` | T01, M2-T11 | AC-M5-01 |
| M5-T03 | Proposal store, secret scan at proposal and approval, redaction before journaling | `knowledge` | T01, M2-T12 | AC-M5-03 |
| M5-T04 | Review webview: list, diff, edit, scope, approve, reject, source | `ui`, `vscode-extension` | T03 | AC-M5-04 |
| M5-T05 | Approval as exactly one commit with reviewer and date; rejection none | `knowledge` | T03, M2-T03 | AC-M5-04 |
| M5-T06 | Staleness from Git changes since `verifiedAt` | `knowledge` | T05 | AC-M5-05 |
| M5-T07 | Profile update proposals, manual and on new commits, never overwriting | `coordinator`, `knowledge` | T03, M2-T14 | AC-M5-06 |
| M5-T08 | History from Git; supersede and deprecate | `knowledge` | T05 | AC-M5-09 |
| M5-T09 | Remaining shared configuration: `workflows/` (saved plans and team dependency layers), `policies/`, user-triggered migration commits | `persistence` | M2-T02, M4-T01 | Migration tests over fixtures |
| M5-T10 | Knowledge tree view and search | `ui`, `vscode-extension` | T04 | Extension end-to-end test |
| M5-T11 | Milestone tests | `e2e` | T02 to T06 | AC-M5-02, AC-M5-03, AC-M5-08 (live) |

### M6 tasks

| Task | Work | Package | Depends on | Done when |
|---|---|---|---|---|
| M6-T01 | Cleanup hardening: file locks, `cleanup_pending`, archive refs, itemized confirmation | `git` | M3-T08 | AC-M6-06 |
| M6-T02 | Takeover and hand-back, with the diff reported to the agent | `coordinator`, `ui` | M1-T16 | AC-M6-03 |
| M6-T03 | Native interoperability as E7 decided, or the open-worktree alternative; state sync after native turns | `vscode-extension`, `provider-ahp` | T02 | AC-M6-04 |
| M6-T04 | Built-in host binding, opt-in, off by default, labelled experimental | `provider-ahp` | M1-T09 | Contract suite green on it, run against an isolated VS Code instance |
| M6-T05 | Chaos matrix harness: four kill types at eight journal points | `e2e`, `coordinator` | M4, M5 | AC-M6-02 |
| M6-T06 | Review and integration interface: native diff per task, acceptance, integration approval, conflict display | `ui`, `vscode-extension` | M4-T16 | AC-M6-05 |
| M6-T07 | Security validation suite and threat-model review | `e2e` | M5 | AC-M6-09 |
| M6-T08 | Performance tests | `e2e` | M4 | AC-M6-07 |
| M6-T09 | Accessibility gate on every webview; keyboard operation of the canvas | `ui` | M5-T10 | AC-M6-08 |
| M6-T10 | Error handling: error catalogue, user messages, redacted output channel (one sub-task per package) | all | | Every error path in the chaos and security suites shows a defined message |
| M6-T11 | Packaging: `win32-x64` VSIX with `node.exe`, coordinator bundle, clean uninstall | `vscode-extension`, `scripts` | T10 | VSIX builds reproducibly |
| M6-T12 | Clean Windows 11 install test | `e2e` | T11 | AC-M6-10 |
| M6-T13 | Retention and deletion of runtime history per organization | `coordinator`, `persistence` | | AC-M6-12 |
| M6-T14 | User documentation | `docs` | T03, T06 | AC-M6-13 |
| M6-T15 | PRD section 30 scripted acceptance run on Windows | `e2e` | All | AC-M6-01 |

## Dependencies

### Between milestones and tasks

The diagram in [Development milestones](#development-milestones) shows milestone order. In addition:

- Milestone 1 provider work waits for G1; M1-T17 (hosting mode) and M1-T24 (SDK adapter) wait for G2.
- The M3 demonstration needs M2-T01 and M2-T06. The M4 lead needs M2-T11. M5-T09 needs M4-T01.
- If E10 failed, the handoff redesign and a passing E10 rerun are prerequisites of M4-T09.
- Contract tasks (M1-T02, T04, T07, T12; M2-T01; M3-T01; M4-T01; M5-T01) gate every task that consumes their interface.

### External dependencies

Labels follow [README.md](README.md#labels-on-claims-about-external-technology), checked 2026-11-28. Versions not in the research are pinned when first added and recorded in [02-technical-research.md](02-technical-research.md).

| Dependency | Version | Used by | Label and source |
|---|---|---|---|
| `@microsoft/agent-host-protocol` | 1.1.0, pinned | `provider-ahp` | Documented; zero dependencies, about 2 MB (design report section 0). Licence MIT |
| `code agent host` (VS Code CLI) | VS Code 1.148 or later | `provider-ahp` | Documented (https://code.visualstudio.com/docs/agents/concepts/agent-host); flags Documented in source only. It downloads and runs the VS Code Server under that server's own licence, a critical risk ([10](10-security-and-enterprise.md#vs-code-server-licence)); not shipped by us |
| `@microsoft/copilot-sdk` and `@microsoft/copilot-sdk-win32-x64` | 2.0.4, pinned | `provider-copilot-sdk` | Documented; heavy churn since v2 (https://github.com/microsoft/copilot-sdk). Licence MIT; whether the runtime binaries fall under the GitHub Copilot CLI License is Unverified |
| Node | 22.12 or later | `coordinator` | Documented engine range of the SDK (`^20.19.0 \|\| >=22.12.0`); 22.23.4 installed. Licence of the bundled `node.exe` Unverified: not researched |
| Git CLI | Supports `merge-tree --write-tree` | `git` | Unverified: not researched (minimum version) |
| React, `@xyflow/react` | Pinned at first use | `ui` | Named in the approved plan; versions and licences Unverified: not researched |
| pnpm, TypeScript, esbuild, vitest, fast-check, eslint, zod | Pinned at M1-T01 | All (fast-check in test code only) | Versions and licences Unverified: not researched |
| VS Code extension test runner, accessibility checker (axe) | Pinned at first use | `e2e`, `ui` | Package names, versions and licences Unverified: not researched |

Licences are as the research notes record them ([02](02-technical-research.md#software-licences)); no compatibility opinion with the project's AGPL v3 is given.

### Owner-provided items

| Item | Needed by |
|---|---|
| Preflight actions, consents, and the sign-in and expected login of the personal Copilot Pro account; never the job's account or its Enterprise seat | M0 ([12](12-proof-of-concept-plan.md#open-until-the-proof-of-concept)) |
| A decision on the VS Code Server licence terms ([10](10-security-and-enterprise.md#vs-code-server-licence)): accepted on 2026-11-29 for the proof of concept on the owner's own machine; still open for a tool other people use | Done for M0; again before co-team is distributed |
| Permission for proof-of-concept round R2, if a route rule selects the built-in host | G1 |
| The SPDX identifier for the manifests, "AGPL-3.0-only" or "AGPL-3.0-or-later" | Any manifest that should carry one; none does meanwhile |
| A published repository: done 2026-11-29 (public). A CI service, if continuous integration is wanted | Any time; local scripts until then |
| The decision to bring the tool to the job, which starts the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) | Only when the owner chooses; not part of M0 or its go/no-go |
| A clean Windows 11 virtual machine | M6-T12 |
| The decision to publish on the Marketplace | After M6, and only if the product proves out |

## Parallel development opportunities

| When | Parallel tracks |
|---|---|
| M0 | Scripts M0-T06 to M0-T17 are written in parallel once M0-T02 and M0-T05 exist; runs stay sequential because of shared credits and the run order |
| M1, after the contract tasks T02, T04, T07 and T12 merge | Track A, provider: T25, T08, T09, T10, T11, T24. Track B, coordinator: T13, T15, T16, T17. Track C, UI against the fake transport: T19, T21. Track D, storage and Git: T05, T06, T14 |
| M2 and M3 | Run side by side. Within M2: organizations and registration (T04 to T06), resolver (T07, T08), knowledge (T10 to T12). Within M3: profiles (T02 to T05), canvas (T06, T07), worktrees and scheduling (T08 to T10) |
| M4 | Scheduler and plans (T01 to T03, T13 to T15), handoffs and completion (T09 to T12, T16), messaging (T07, T08), UI (T05, T17) |
| M4 and M5 | M5-T01 to T08 and T10 can run during M4 |
| M6 | Hardening (T01, T05), interop (T02 to T04), quality (T07 to T09), shipping (T10 to T14) |

The binding limit is review capacity: at most four coding agents at once.

## Risks

### Per milestone

| Milestone | Risk | Mitigation |
|---|---|---|
| M0 | Credits run out before the gating set completes | Ceilings and cut order in 12; gating set first; cheap prompts |
| M0 | Model behaviour makes results inconclusive | Canary rule; up to two reruns; inconclusive gating checks count as failures |
| M0 | AHP or VS Code changes during the PoC | Versions recorded per run; stop condition S5 |
| M0 | Owner-only steps delay runs | Owner steps grouped in P0 and E2 |
| M1 | AHP adapter breadth and churn | Contract suite, pinned 1.1.0, capability probe at start, fixtures from real traffic |
| M1 | Coordinator lifecycle on Windows | E12 result; attached mode first; leader-hosted fallback switch |
| M1 | Journal damage on crash | fsync, torn-tail truncation, snapshot by rename, kill tests from M1 |
| M1 | A coordinator restarted with no window has no GitHub token | Sessions continue on the host; reconnection waits for a window; the UI says so |
| M1 | Pipe security only guards against other OS users | Challenge-response and roles; the limit stated in [10](10-security-and-enterprise.md) |
| M2 | Weak AI-generated profiles | Evidence per section, unverified sections marked, human approval |
| M2 | Isolation bugs | Organization scope on every API, property tests with traversal and junction cases |
| M2 | Secrets in profiles | Secret scan before review |
| M3 | Canvas complexity | Proven graph library, component tests, accessibility checks from M3 |
| M3 | Long paths and Windows file locks | Short worktree root, repo-local `core.longpaths` with consent, retries |
| M3 | Agent file fidelity | Byte-identical round-trip test; our data only in the sidecar |
| M4 | Scheduler errors | Pure function, 10,000-graph property tests, deterministic order |
| M4 | Poor lead plans | Validation, at most three revisions, human approval by default |
| M4 | Handoff merge conflicts | Prediction before start; blocked task; developer resolves |
| M4 | Cost of live multi-agent tests | Small demo tasks; live budget per milestone |
| M5 | Secret scan misses | Approval is not a control; manual push; push protection recommended |
| M5 | Outdated knowledge | Staleness flags; verification dates |
| M5 | Organization repository diverging across machines | Manual push and pull; conflicts surface as Git conflicts |
| M6 | Recovery defects found late | Kill tests from M1; M6 only widens the matrix |
| M6 | Bundled `node.exe` size and signing | Measured at M6-T11 (Unverified: not researched) |
| M6 | Clean-install surprises | Virtual machine test before acceptance |

### Cross-cutting

The critical risks in [README.md](README.md#critical-risks), and the VS Code Server licence recorded on 2026-11-29:

| Risk | Mitigation |
|---|---|
| Platform churn: AHP 1.0 is two months old, SDK v2 eleven days, VS Code ships weekly | Thin adapters behind the port; pinned versions; capability probe at start; the live contract suite runs at least weekly and after every observed VS Code update, and a failure becomes a task |
| First-party overlap is growing | Depth goes to persistent teams, local isolated knowledge, cross-project discovery and the separate completion states; monitoring stays thin; each milestone review checks first-party releases against the remaining plan |
| Enterprise policy on a host we start is unverified, and the proof of concept cannot test it (no Enterprise seat may be used) | The [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check), when the owner brings the tool to the job, is the first test, and rule F1 applies to what it finds; until then Enterprise-bound organizations show "policy parity unverified"; a policy block is shown, never bypassed |
| VS Code Server licence (critical; the owner decides): the text neither expressly permits nor expressly forbids a third-party client driving the server that `code agent host` runs | The owner accepted the terms for the proof of concept on the owner's own machine on 2026-11-29 (a changed text stops runs again); before co-team is distributed the owner asks Microsoft or seeks advice, or switches route; ADR 0001 stands meanwhile ([10](10-security-and-enterprise.md#vs-code-server-licence)) |
| A shell cannot be confined without a sandbox | Enforcement class on every control; manual approval by default; post-hoc scope checks; sandbox where E5 shows it works |
| Multi-agent runs consume credits quickly | Caps at four levels; token usage per turn shown; no cost claims; routine tests never call a paid model; live budgets per milestone |
| GitHub's terms are silent on third-party orchestrators | Personal and open-source first; no token sharing; no excessive automation; terms re-checked before any Marketplace release |
| 35 capabilities for one developer | Coding agents under an orchestrator; small tasks; parallel tracks; the first usable slice at M2; no general workflow editor in the MVP |

## Acceptance criteria

Each criterion is true or false from a test or a scripted demonstration. The "Shown by" column names the test layer defined in [11](11-testing-strategy.md) (unit, integration, contract, live, end-to-end), with the kind of test in brackets. "Live" means against a real host; everything else runs with the fake provider, the scripted AHP host, or real Git and file system. The MVP column lists the capabilities a criterion covers.

### M0

| Id | Criterion | Shown by | MVP |
|---|---|---|---|
| AC-M0-01 | All 24 capabilities M0-01 to M0-24 carry one of the six classes per route in document 03, each with an evidence link | Review against `poc/evidence/` | |
| AC-M0-02 | E1 (with canary), E2, E3, E4, E6 (reconnect) and E8 pass on one route; G1 recorded | Go/no-go record | |
| AC-M0-03 | E10 passes 5 of 5 clean runs and 5 of 5 conflict runs | E10 evidence | |
| AC-M0-04 | An E2 run on the personal plan is recorded, with the second host's isolation check and the shared CLI data folder result; M0-02 and the enterprise part of M0-24 are recorded as "Requiring further investigation", left to the enterprise readiness check | E2 evidence; go/no-go record | |
| AC-M0-05 | The items left to the enterprise readiness check, and those not verifiable without policy admin rights, are listed in the go/no-go record | Go/no-go record | |
| AC-M0-06 | ADRs 0001 to 0004, 0007 to 0010, 0013 and 0014 show confirmed or revised status with evidence links | ADR files | |
| AC-M0-07 | Every counted run has clean safety checks: zero token-scan hits, `.copilot` unchanged by our processes, other agent hosts unchanged | Safety evidence | |

### M1

| Id | Criterion | Shown by | MVP |
|---|---|---|---|
| AC-M1-01 | Provider contract suite green on every change for the fake provider and for the AHP adapter against the scripted AHP host of [11](11-testing-strategy.md#scripted-ahp-host), and green on the AHP adapter against a dedicated host (live) | Contract; live | 24, 25, 30 |
| AC-M1-02 | Scripted live flow driven by the coordinator with no window: create, queued and steering follow-ups, a confirmation approved and one denied with a message, a typed question answered, cancel mid-tool | Live | 24, 25, 26 |
| AC-M1-03 | Every turn the coordinator sends carries model and agent, and each session has a persisted delivery receipt naming mechanism and enforcement class per control | Live (journal inspection) | 24 |
| AC-M1-04 | Coordinator killed at random points mid-turn: 0 duplicate turns and 0 duplicate tool executions in 20 of 20 fake runs and 3 of 3 live runs | Integration (recovery, fake provider); live | 30 |
| AC-M1-05 | Two windows on one coordinator show the same state within 1 s of a change (p95 over 100 changes) | Integration | 24 |
| AC-M1-06 | When another client becomes a session's active client, the task's work state is `human_driving` within 2 s and no turn is sent until hand-back | Integration (fake provider); live | 26, 28 |
| AC-M1-07 | A version-1 journal fixture loads under version 2 without rewriting the file; a torn tail is truncated and the rest loads | Integration (persistence) | 29 |
| AC-M1-08 | The session panel shows assignment, messages, activity, questions, permission requests, errors, status and token usage; 25 follow-ups all reach the same session | Unit (component); end-to-end | 24, 25 |
| AC-M1-09 | After a coordinator restart, the history view lists every recorded transition of a session, in order | End-to-end | 29 |
| AC-M1-10 | A pipe client without the secret is rejected; a session-tool identity calling a human-only command is rejected; after the live flow, no GitHub or connection token is found in state, logs or journal; the journal holds no message deltas | Integration (security); live (token scan) | |
| AC-M1-11 | Over E3's payload corpus, the confirmation answer builder never selects a standing-grant option | Unit | 26 |
| AC-M1-12 | Nothing is written under `%USERPROFILE%\.copilot` during the live flow | Live (snapshot comparison) | |

### M2

| Id | Criterion | Shown by | MVP |
|---|---|---|---|
| AC-M2-01 | Over 10,000 generated requests, a session identity of organization A gets 0 successes on organization B's ids, paths and traversal variants (`..`, junctions, case) | Integration (property) | 01 |
| AC-M2-02 | Registering a root already registered by another organization, directly, by case variant or through a junction, is rejected | Integration (security) | 01, 03 |
| AC-M2-03 | With two organizations bound to different accounts, dispatch under the wrong account is refused with the reason shown, and each binding has its own host | Live | 01 |
| AC-M2-04 | Resolver golden tests: six layers ordered with provenance; an override of a mandatory key is dropped and reported; conflicts only on declared topic keys | Unit (golden files) | 02, 06 |
| AC-M2-05 | The generated rules file leaves `git status` clean; the project's own instruction files are byte-identical before and after a session and its project canary still appears | Live | 02, 06 |
| AC-M2-06 | A project registered from a folder not open in VS Code is in the catalog; with the folder moved, it shows "not available locally" and stays listed | End-to-end | 03 |
| AC-M2-07 | A generated profile draft has an evidence reference (file and revision) for every section, or the section is marked unverified | Live | 04 |
| AC-M2-08 | A profile is invisible to knowledge tools until approved; approval makes one commit with repository revision and verification date; a later edit makes a new commit | Integration | 04, 05, 34 |
| AC-M2-09 | Demonstration: an agent in project X identifies an integration implemented in project Y through `search_projects`, `get_project_profile` and `read_reference` only, with Y never a working directory | Live (demonstration, journal) | 07, 08 |
| AC-M2-10 | `read_reference` returns read-only excerpts from same-organization projects only, and a path outside registered roots returns a structured error | Integration (security) | 08 |
| AC-M2-11 | Organization repository files: one entity per file; unknown fields preserved on rewrite; a newer `schema` opens read-only | Unit and integration (configuration validation) | 34 |
| AC-M2-12 | Nothing is written under `%USERPROFILE%\.copilot` during the M2 live demonstration | Live (snapshot comparison) | |
| AC-M2-13 | A profile draft containing a seeded high-confidence secret is blocked before review | Integration (security) | |

### M3

| Id | Criterion | Shown by | MVP |
|---|---|---|---|
| AC-M3-01 | An unmodified `.agent.md` imported, saved and exported is byte-identical | Integration (round trip) | 09 |
| AC-M3-02 | Create, edit, duplicate and delete a profile from the UI; each is one file change in the organization repository | End-to-end | 09 |
| AC-M3-03 | Two instances of one profile run concurrently in two worktrees | Live | 09, 17 |
| AC-M3-04 | Demonstration: the same team is assigned to two registered projects and runs in both, with an empty organization-repository diff | Live (demonstration) | 10 |
| AC-M3-05 | A team override changes a member's model without changing the profile's files | Integration (byte comparison) | 10 |
| AC-M3-06 | On the canvas, an execution-dependency cycle is rejected and a communication cycle accepted; agent, human and gate nodes, the lead, workspace strategies and the three edge kinds survive save and reload unchanged | Unit (component) | 11 |
| AC-M3-07 | An individual assignment with every PRD 13.1 field is saved as a draft, reopened unchanged and started | End-to-end | 12 |
| AC-M3-08 | A manual group assignment with per-member instructions starts; with a cap of 2 the third task queues until one finishes | Integration (fake provider) | 13, 17 |
| AC-M3-09 | A worktree is created under the short root with long paths off at OS level, and its metadata (project, repository, path, branch, base commit, execution, session, ownership, modification status) is recorded | Integration (Git) | 22 |
| AC-M3-10 | Read-only tasks share the project folder; two writing tasks on one shared workspace are never admitted together | Unit (property) | 21 |
| AC-M3-11 | A worktree opens in VS Code, and a manual edit between turns is detected at the next turn boundary and shown as an advisory lock | End-to-end | 27 |
| AC-M3-12 | Cleanup refuses a worktree with uncommitted or untracked changes and lists them | Integration (Git) | 22 |
| AC-M3-13 | Dashboard v1 shows active agents, queued tasks and workspace and branch per session, matching journal state | Unit (component) | 24 |
| AC-M3-14 | Dynamic agent creation is off by default and cannot be enabled without a limit | Unit | 15 |

### M4

| Id | Criterion | Shown by | MVP |
|---|---|---|---|
| AC-M4-01 | Over 10,000 random dependency graphs, no task is dispatched before its dependencies reach their levels, no cap is exceeded, and the same input gives the same order | Unit (property) | 16, 17, 18 |
| AC-M4-02 | In a chain A, B, C, B's dispatch follows A's report and C's follows B's in the journal | Live | 16 |
| AC-M4-03 | Five invalid-plan classes (cycle, unknown assignee, too many tasks, scope outside authorized roots, disallowed dynamic agent) are each rejected with a structured error, and the lead may revise at most three times | Unit; integration (fake provider) | 14, 15 |
| AC-M4-04 | `PlanApproved` precedes the first dispatch of every execution, across all test runs | Integration and live (journal check) | 14 |
| AC-M4-05 | Delegated assignment: the lead proposes a plan, the developer changes a dependency in the plan editor and approves, and no session is created by the lead | Live | 14, 15 |
| AC-M4-06 | An assisted plan opens in the plan editor and can be edited, saved as a draft, resumed, approved, or rejected with a revision request | End-to-end | 14 |
| AC-M4-07 | Live diamond: C's worktree contains both predecessors' commits before C starts; with a predicted conflict C stays blocked with `handoff_conflict` and has no session | Live | 20 |
| AC-M4-08 | Independent mode grants no message tool; via-lead mode routes members only to the lead; explicit mode rejects a message without an edge; every relayed message is journaled with sender, receiver, task, content, timestamp and status | Integration (fake provider) | 19 |
| AC-M4-09 | Host session tools are denied by the harness, or the restriction is shown as Advisory, as E9 decided | Live | 19 |
| AC-M4-10 | A forced failure blocks only the failed task's dependents, with a reason; independent tasks finish; nothing is cancelled automatically | Integration (fake provider) | 18 |
| AC-M4-11 | A session idle without a report is never marked completed; it receives one nudge, then waits for the developer | Integration (fake provider) | 35 |
| AC-M4-12 | Validation commands run by the coordinator record exit codes; a dependency at level `validated` waits for a pass | Integration | 35 |
| AC-M4-13 | Accept and request-changes are recorded with timestamps; reported, validated, accepted and integrated are shown as separate states | End-to-end | 35 |
| AC-M4-14 | A human task blocks its dependents until completed from the UI role; a gate records an Approval with context, timestamp and ids; a session-tool identity cannot approve | Integration (security, fake provider) | 23 |
| AC-M4-15 | Pause stops admissions while running sessions continue and are shown as running; cancel ends the turn and leaves dependents blocked with a reason; retry creates a new Attempt within the retry limit | Integration (fake provider) | 26 |
| AC-M4-16 | A plan change creates a new plan version; running work is untouched and tasks consuming changed inputs are flagged stale | Integration (fake provider) | 26 |
| AC-M4-17 | Dashboard v2 shows dependencies, blocked tasks with reasons, pending approvals and unanswered questions | Unit (component) | 24 |

### M5

| Id | Criterion | Shown by | MVP |
|---|---|---|---|
| AC-M5-01 | `propose_knowledge` fills provenance (project, assignment, source files, repository revision, date) from the session identity, and arguments cannot override it | Unit | 32, 34 |
| AC-M5-02 | Unapproved proposals are never returned by knowledge tools to any session | Integration (property) | 31, 33 |
| AC-M5-03 | Every item of a seeded high-confidence secret corpus is blocked at proposal and at approval, and redacted before journaling | Integration (security) | 32 |
| AC-M5-04 | In the review interface a proposal can be edited, scoped, approved or rejected with its source shown; approval makes exactly one commit with reviewer and date; rejection makes none | End-to-end | 33, 34 |
| AC-M5-05 | An item whose sources changed since `verifiedAt` is flagged outdated; superseded and deprecated items are marked and left out of default results | Integration | 34 |
| AC-M5-06 | A profile update proposal never overwrites the approved profile, and the reviewer sees a diff | End-to-end | 05 |
| AC-M5-07 | Items carry a verified, observation or suggestion label, and tools return it | Unit | 31 |
| AC-M5-08 | Demonstration: knowledge proposed during an assignment on project A is approved and found by a new session on project B with no earlier conversation | Live (demonstration) | 31 |
| AC-M5-09 | An item's version history is listed from Git | Integration | 34 |

### M6

| Id | Criterion | Shown by | MVP |
|---|---|---|---|
| AC-M6-01 | The PRD section 30 scenario passes in one scripted run on Windows (AC-01 to AC-38 of document 01) | Live acceptance run | All |
| AC-M6-02 | Chaos matrix, four kill types (coordinator, agent host, VS Code, coordinator and host together) at eight journal points: 0 duplicate turns and 0 lost reports | Integration (recovery, fake provider); live | 30 |
| AC-M6-03 | No turn is sent during a takeover; hand-back reports the diff to the agent | Live | 26, 27, 28 |
| AC-M6-04 | Where the route supports it, a session opens in native chat and native turns are reflected; otherwise the open-worktree alternative states that history does not carry over | Live | 28 |
| AC-M6-05 | Integration is a developer-approved merge into `coteam/<exec6>/integration`; the developer's branches are untouched; integration state is recomputed from reachability after a native merge | Integration (Git) | 20, 35 |
| AC-M6-06 | Cleanup refuses dirty worktrees; an archive ref exists before removal; locked files end in `cleanup_pending`, never in lost work | Integration (Git) | 22 |
| AC-M6-07 | With 10 sessions on the fake provider, UI update latency p95 is under 500 ms and replaying 50,000 journal events takes under 2 s | End-to-end (performance) | 24, 29 |
| AC-M6-08 | Zero serious accessibility violations on every webview; the canvas is operable by keyboard | Unit (component, axe rules); end-to-end (accessibility) | 11 |
| AC-M6-09 | The PRD 29 security and failure scenarios pass: unrelated organization, unauthorized repository, restricted tool, unapproved knowledge, invalid structured output, unsupported operation, conflicting plans | Integration and live (security suite) | |
| AC-M6-10 | On a clean Windows 11 machine the VSIX installs and runs the first-run flow, and uninstalling leaves no co-team or agent host process | End-to-end (installation on a clean virtual machine) | |
| AC-M6-11 | Completed executions, with their decisions and handoffs, can be browsed after a restart | End-to-end | 29 |
| AC-M6-12 | Deleting an organization's runtime history removes its state folder and leaves its organization repository untouched | Integration | |
| AC-M6-13 | User documentation covers setup, every MVP capability and the meaning of each enforcement class | Review | |

### MVP coverage

| MVP | Capability | Milestones | Criteria |
|---|---|---|---|
| MVP-01 | Multiple organizations | M2 | AC-M2-01, AC-M2-02, AC-M2-03 |
| MVP-02 | Organizational engineering standards | M2 | AC-M2-04, AC-M2-05 |
| MVP-03 | Project registration | M2 | AC-M2-02, AC-M2-06 |
| MVP-04 | AI-assisted project profile generation | M2 | AC-M2-07, AC-M2-08 |
| MVP-05 | Project profile review and updates | M2, M5 | AC-M2-08, AC-M5-06 |
| MVP-06 | Project-specific standards | M2 | AC-M2-04, AC-M2-05 |
| MVP-07 | Cross-project discovery | M2 | AC-M2-09 |
| MVP-08 | On-demand access to authorized reference information | M2 | AC-M2-09, AC-M2-10 |
| MVP-09 | Reusable agent profiles | M3 | AC-M3-01, AC-M3-02, AC-M3-03 |
| MVP-10 | Persistent engineering teams | M3 | AC-M3-04, AC-M3-05 |
| MVP-11 | Visual team configuration | M3, M6 | AC-M3-06, AC-M6-08 |
| MVP-12 | Individual assignments | M3 | AC-M3-07 |
| MVP-13 | Manual group assignments | M3 | AC-M3-08 |
| MVP-14 | AI-assisted assignment planning | M4 | AC-M4-03, AC-M4-04, AC-M4-05, AC-M4-06 |
| MVP-15 | Lead-agent delegation | M3, M4 | AC-M3-14, AC-M4-03, AC-M4-05 |
| MVP-16 | Sequential execution | M4 | AC-M4-01, AC-M4-02 |
| MVP-17 | Parallel execution | M3, M4 | AC-M3-03, AC-M3-08, AC-M4-01 |
| MVP-18 | Dependency-based scheduling | M4 | AC-M4-01, AC-M4-10 |
| MVP-19 | Configurable inter-agent communication | M4 | AC-M4-08, AC-M4-09 |
| MVP-20 | Automatic context handoffs | M4, M6 | AC-M4-07, AC-M6-05 |
| MVP-21 | Shared workspaces | M3 | AC-M3-10 |
| MVP-22 | Isolated Git worktrees | M3, M6 | AC-M3-09, AC-M3-12, AC-M6-06 |
| MVP-23 | Human tasks and approval gates | M4 | AC-M4-14 |
| MVP-24 | Active session monitoring | M1, M3, M4, M6 | AC-M1-01, AC-M1-02, AC-M1-03, AC-M1-05, AC-M1-08, AC-M3-13, AC-M4-17, AC-M6-07 |
| MVP-25 | Questions and quick follow-up responses | M1 | AC-M1-01, AC-M1-02, AC-M1-08 |
| MVP-26 | Developer intervention | M1, M4, M6 | AC-M1-02, AC-M1-06, AC-M1-11, AC-M4-15, AC-M4-16, AC-M6-03 |
| MVP-27 | Manual development | M3, M6 | AC-M3-11, AC-M6-03 |
| MVP-28 | Native Copilot interoperability where supported | M1, M6 | AC-M1-06, AC-M6-03, AC-M6-04 |
| MVP-29 | Execution history | M1, M6 | AC-M1-07, AC-M1-09, AC-M6-07, AC-M6-11 |
| MVP-30 | Session recovery where supported | M1, M6 | AC-M1-01, AC-M1-04, AC-M6-02 |
| MVP-31 | Persistent institutional knowledge | M5 | AC-M5-02, AC-M5-07, AC-M5-08 |
| MVP-32 | Agent-generated knowledge proposals | M5 | AC-M5-01, AC-M5-03 |
| MVP-33 | Human review and approval of knowledge | M5 | AC-M5-02, AC-M5-04 |
| MVP-34 | Knowledge provenance and versioning | M2, M5 | AC-M2-08, AC-M2-11, AC-M5-01, AC-M5-04, AC-M5-05, AC-M5-09 |
| MVP-35 | Basic validation and implementation acceptance | M4, M6 | AC-M4-11, AC-M4-12, AC-M4-13, AC-M6-05 |

Every capability is also covered by AC-M6-01.

## Testing requirements

The strategy, layer definitions and test doubles are in [11-testing-strategy.md](11-testing-strategy.md), which owns the layer names: **unit**, **integration**, **contract**, **live** and **end-to-end**. Property, golden-file and component tests are unit or integration tests; the security, recovery, performance and accessibility suites run inside those layers. This table says which layers must exist and pass before each milestone closes; each row adds to the one above.

| Milestone | Required before it closes |
|---|---|
| M0 | Unit: the PoC library (redaction, budget guard, safety checks). No product tests |
| M1 | Unit: domain state machines and reducers; property tests of reducer replay and the journal; component tests of the session panel. Contract: the provider contract suite on the fake provider and on the AHP adapter against the scripted AHP host, on every change. Integration: persistence on the real file system, migration fixtures, the coordinator over the pipe, recovery (kill mid-turn) and security (pipe, roles, token scan). End-to-end: the extension with the fake provider. Live: the contract suite on the AHP adapter against a dedicated host |
| M2 | Unit: golden-file tests of the resolver; configuration validation of organization repository files. Integration: isolation property tests; Git on temporary repositories; security (cross-organization, cross-project, traversal, junctions, secret scan). Live: the demonstration |
| M3 | Unit: component tests (canvas, forms) with accessibility rules on new webviews, where serious violations block; scheduler admission property tests. Integration: round trips; worktrees with long paths off. Live: concurrency |
| M4 | Unit: scheduler property tests (10,000 graphs); plan validation; approval enforcement. Integration: communication modes; handoffs on Git (diamond, conflict); invalid structured output and conflicting plans with the fake provider. Live: chain, diamond and delegated plan |
| M5 | Integration: knowledge approval; the secret corpus; staleness; migrations of shared configuration. Live: the reuse demonstration |
| M6 | Integration and live: the recovery chaos matrix and the full security suite. End-to-end: performance, the accessibility gate, the clean-install test. Live: the PRD section 30 scripted acceptance run |

Routine runs never call a paid model (PRD 29). Live tests run only on an explicit command with a credit budget: at most 150 credits on the personal Pro plan for a milestone's closing live set, and at most 20 for the weekly live contract run. The job's Enterprise seat is never used for testing (owner constraint, 2026-11-29); the enterprise policy checks wait for the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check).

## Architectural decisions requiring approval

All fourteen decisions were made under owner delegation on 2026-11-28 and are open to review ([adr/](adr/README.md)). The eight marked "Review first" lead, with ADR 0002 first because the PRD requires explicit approval for relying on an undocumented endpoint (PRD 22.2). The last column is where reversing the decision starts to cost rework; a review before that point is cheap.

| ADR | Decision | Review first | Reversal becomes expensive at | Because |
|---|---|---|---|---|
| [0002](adr/0002-built-in-host-binding.md) | VS Code's built-in host only as an opt-in, experimental binding | Yes | M6 (M6-T04 builds it), or M1 if a route rule selects it at G1 | Until then no code depends on it |
| [0001](adr/0001-integration-route.md) | AHP client on a dedicated host; SDK as fallback | Yes | End of M1 | Supervisor, adapter, receipts and contract suite are built on it |
| [0003](adr/0003-coordinator-process.md) | One local coordinator process per user | Yes | End of M1 | Protocol, pipe security, roles and lifecycle assume it |
| [0005](adr/0005-runtime-persistence.md) | Journal files with snapshots, no database | Yes | End of M1; more so from M4 | Journal format and recovery are fixed in M1; scheduler state grows in M4 |
| [0010](adr/0010-mediated-communication.md) | Mediated messaging; native cross-session tools excluded for teams | Yes | M4 | The messaging tool and topology checks are built there |
| [0011](adr/0011-designer-scope.md) | Full team designer; plan editor on the same canvas; no general workflow editor in the MVP | Yes | M3 | The canvas is built there and reused in M4 |
| [0012](adr/0012-milestone-order.md) | Handoff, worktree and recovery mechanisms earlier | Yes | M1 | Idempotent dispatch shapes the M1 journal; M3 and M4 demonstrations depend on the moves |
| [0014](adr/0014-account-binding.md) | A GitHub account binding per organization | Yes | M2 | Organization registry and host-per-binding are built there |
| [0004](adr/0004-provider-port.md) | Provider port with capability levels and delivery receipts | | M1 | Every adapter and the UI badges depend on it |
| [0006](adr/0006-organization-repository.md) | Organization configuration as a Git repository, one entity per file | | M2 | The store and file format are built there |
| [0007](adr/0007-task-completion-and-state.md) | Completion needs an explicit report plus our checks; six state dimensions | | M1 (dimensions in the journal); M4 (scheduler) | Both depend on the dimensions |
| [0008](adr/0008-worktrees-and-handoffs.md) | We own worktrees; handoffs are commits | | M3 (worktrees); M4 (handoffs) | Git package and scheduler levels depend on it |
| [0009](adr/0009-instruction-delivery.md) | Instructions through native custom agents; enforcement class on every control | | M2 | The resolver's output and delivery are fixed there |
| [0013](adr/0013-platform-policy.md) | Windows first, cross-platform by default | | M6 | Packaging is per platform; earlier the policy costs little |

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| pnpm workspace, TypeScript, esbuild, vitest with fast-check, one repository | Tooling chosen before versions were researched | Separate repositories per package |
| Package scope `@co-team/<package>`, all private | Renaming needed for a public npm release | Unscoped names |
| The dependency matrix above, checked by lint and a script | Some convenience imports are forbidden | Convention only |
| `domain` has no I/O; time and ids are injected | More parameters to pass | Allow clock and randomness in domain |
| zod as the only runtime schema library | One dependency inside `domain` | Hand-written validators |
| `persistence` reaches Git only through a commit port | One more interface | `persistence` imports `git` |
| Tool handlers and all three bindings (AHP client tool, MCP, SDK `defineTool`) in `tools`, as [04](04-system-architecture.md#component-responsibilities) and the design report have it; bindings emit plain data, and the provider adapters register it with their harness | `tools` must describe each integration's tool shape without importing its types | Bindings in the provider packages, splitting one tool's definition across three packages |
| Instruction files are written by `provider-ahp` through a workspace port implemented in `git` | One more port | `provider-ahp` imports `git` |
| A minimal SDK adapter in M1, not bundled, dropped if E11 failed | One task of insurance work | Build the SDK adapter only on a flip |
| The validation and acceptance mechanisms move to M4; the review interface stays in M6 | M4 grows | Keep all of it in M6, leaving dependency levels untestable in M4 |
| The knowledge read side and tools land in M2; proposals in M5 | M2 grows | Everything in M5, as the PRD lists it |
| The M3 demonstration waits for M2 registration (M2-T01, M2-T06) | M3 is not fully independent of M2 | Assign teams to unregistered folders |
| Gates: provider work after G1; hosting mode and SDK adapter after G2 | Some M1 tasks wait | Start M1 only at G2 |
| Acceptance criterion ids `AC-M<n>-<nn>`; task ids `M<n>-T<nn>` | Two id schemes besides document 01's AC-01 to AC-38 | Reuse document 01's ids |
| Kill-mid-turn criterion: 20 of 20 fake runs plus 3 of 3 live runs | Fewer live repetitions than the design report implies | 20 live runs |
| The AHP adapter runs the provider contract suite against the scripted AHP host on every change (M1-T25), and against a dedicated host only in live runs | The scripted host must track the spec | Contract runs for the AHP adapter only when live |
| Acceptance criteria and testing requirements name 11's five layers, with the kind of test in brackets | Longer cells | Free-form test names per criterion |
| Live-test budgets on the personal Pro plan: 150 credits per milestone close, 20 per weekly run; never the job's Enterprise seat | Some live checks may wait for the next month; no enterprise check before the enterprise readiness check | No budget |
| At most four coding agents at once | Slower throughput | More agents, shallower review |
| Continuous integration on Windows once a CI service is chosen; the repository is published (2026-11-29); local scripts until then | No automatic CI meanwhile | Choose a CI service now, unresearched |
| Coding agents never commit, push or change branches; the orchestrator creates each task's branch and worktree, commits after review and pushes only when the owner asks (decision D18 in [00](00-overview-and-decisions.md), applied to M1 onwards) | An agent cannot keep intermediate commits; the orchestrator commits every task | Let each agent commit on its own task branch |
| Folders to be committed never carry a name the root `.gitignore` ignores (`test/fixtures/host-log/`, `cli/`); the owner's `.gitignore` and `.gitattributes` stay unchanged (decision D17 in [00](00-overview-and-decisions.md)) | Slightly less conventional names | Narrow the owner's `.gitignore` |
| The project licence is the owner's AGPL v3; manifests carry no SPDX identifier until the owner picks "only" or "or later" (decision D16 in [00](00-overview-and-decisions.md)) | Manifests have no licence field meanwhile | Write one of the two identifiers ourselves |
| Dependency licences are recorded only as the research notes give them, in [02](02-technical-research.md#software-licences); the unresearched ones are checked before any build is given to someone else | Several licences stay unknown through the milestones | Research every licence before M1 |
| Enterprise behaviour is a product goal tested only by the enterprise readiness check, outside M0 and its go/no-go; M0-02 and the enterprise part of M0-24 close M0 as "Requiring further investigation" (decision D11 in [00](00-overview-and-decisions.md)) | Corporate use carries the "policy parity unverified" caveat for longer | Drop enterprise testing from the plan |
| The VS Code Server licence is a cross-cutting critical risk; the route stays until the owner decides (decision D12 in [00](00-overview-and-decisions.md)) | Distribution waits on the owner (the proof of concept may proceed: terms accepted for it on 2026-11-29) | Switch route now |
| Minimum VS Code engine 1.148, revisited at G1 | Excludes older installations | The 1.143 agent-host default |
| Node 22.12 or later from PATH through M5, bundled `node.exe` at M6 | Users need Node until M6 builds | Bundle from M1 |
| Retention and deletion of runtime history in M6 | Earlier builds keep all history | Build in M1 |
| Accessibility checks start in M3 and block serious violations; the gate is M6 | Earlier UI work carries some cost | Check only at M6 |
| The first usable slice is a development build at the end of M2 | Not a release | No slice before the MVP |
| Default sequence M4 then M5, with M5 allowed to overlap | Less overlap than possible | Run M4 and M5 fully in parallel |

## Open until the proof of concept

| Item | Decided by | Default assumed meanwhile |
|---|---|---|
| Route, and the binding for Enterprise-bound organizations | G1; rules F1 to F7 in [12](12-proof-of-concept-plan.md#what-flips-the-integration-route), with F1 applying only to what the enterprise readiness check finds | Dedicated host for every organization; Enterprise-bound ones show "policy parity unverified" |
| The answer needed before distribution: may a third-party client drive the VS Code Server when other people use co-team? (Accepted for the proof of concept on the owner's own machine, 2026-11-29.) | Owner decision ([10](10-security-and-enterprise.md#vs-code-server-licence)) | Nothing is distributed |
| Whether hosts share one `--cli-data-dir` | E2's second host (decision D15 in [00](00-overview-and-decisions.md)) | One CLI data folder per host |
| Coordinator hosting mode | E12 | Detached, Node from PATH |
| Instruction path | E8 | Generated files in the worktree |
| Tool path | E6, E8 | Client tools, with the report file as completion fallback |
| Who owns worktrees | E5 | We do, with folder isolation |
| Default provider concurrency cap | E4 | 4 |
| How host session tools are denied | E9 | Denied by tool name at confirmation, labelled best-effort |
| Native interoperability path | E7 | Takeover detection plus the open-worktree alternative |
| Whether the SDK adapter is built in M1 | E11 | Built, minimal, not bundled |
| Per-binding `COPILOT_HOME` and user data folders for hosts | E1 safety snapshot | One set per binding |
| A CI service (the repository is published since 2026-11-29); a Windows 11 virtual machine for M6-T12 | Owner action | Local scripts; M6-T12 waits |
| The SPDX identifier for the manifests | Owner action | No licence field in manifests |
