# Product requirements

This document restates the product requirements in [source/prd.md](source/prd.md) in condensed form, so that the other planning documents can refer to them by id instead of repeating them. It defines the capability ids `MVP-01` to `MVP-35` (PRD section 26) and `M0-01` to `M0-24` (PRD Milestone 0), the use cases `UC-01` to `UC-19`, and the acceptance steps `AC-01` to `AC-38` (PRD section 30), and it records every requirement the design challenges together with the decision taken. Where this document and the PRD differ in wording, the PRD is the requirement and this document is our reading of it. It answers PRD item 31.1.

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

## Product vision

co-team (working name; the PRD calls it the AI Engineering Team Manager) is a VS Code extension that gives a developer a visual way to manage, coordinate and orchestrate AI software engineering teams on top of GitHub Copilot (PRD 1, 3).

- **What it is for.** A developer creates reusable AI agents, organizes them into persistent engineering teams, assigns work across several projects, coordinates parallel development, and keeps organizational engineering knowledge. Agents should behave like members of an established engineering department, not like assistants that only know their current assignment or repository.
- **Levels of management.** Work is managed at four levels: assignment, team, project and organization. The developer stops hand-coordinating many separate agent conversations.
- **What a team carries between projects.** Organizational engineering standards, team practices, each agent's responsibilities, existing systems, project architectures, system inputs and outputs, internal and external integrations, shared libraries and components, previous architectural decisions, institutional knowledge, and project-specific requirements and standards.
- **What persists and what does not.** The persistent element is the team's configuration, responsibilities, standards and knowledge. Individual agent sessions may be temporary or disposable; the team keeps existing and becomes more useful with each assignment.
- **Behaviours it should encourage.** Consistency, collaboration, parallel development, appropriate reuse, and accumulation of useful engineering knowledge.
- **Scale of work.** Both individual assignments and substantial objectives that need several agents working together.
- **Harnesses and platforms.** GitHub Copilot is the first coding harness; Claude Code, Codex and others may follow. VS Code is the first host; the core must allow Visual Studio and a standalone desktop application later.

**Where the product spends its depth.** Research found that parallel-session dashboards, approvals, worktree isolation and goal decomposition already exist in first-party tools (Documented, some parts Experimental, checked 2026-11-28; details in [02](02-technical-research.md#existing-tools-and-overlap)). Four things are not clearly served and are this product's identity: persistent teams reusable across projects; organization knowledge held locally and isolated between organizations; cross-project discovery; and separate states for execution complete, validated, accepted and integrated. See [RC-03](#rc-03-depth-allocation-against-first-party-overlap).

The vision is met when the PRD section 30 scenario passes end to end ([Acceptance criteria](#acceptance-criteria)).

## Product positioning

### Complementary to native Copilot (PRD 4.1)

co-team does not replace conversational AI-assisted development. It adds a task-oriented experience next to it.

| Native Copilot stays responsible for | co-team is responsible for |
|---|---|
| Conversational software development | Agent management |
| Iterative implementation | Engineering team management |
| Code generation and editing | Task assignment and delegation |
| Debugging | Parallel execution |
| Context management | Dependency management |
| Model interactions | Agent coordination |
| Tool execution | Organizational awareness |
| Fine-tuning implementations | Cross-project discovery |
| Direct developer-agent collaboration | Context handoffs, execution monitoring, human approval and intervention, institutional knowledge management |

Copilot performs the software engineering work; co-team manages and coordinates it. Two consequences run through every document: we never implement a harness (see the glossary in [README](README.md#glossary)), and the harness stays authoritative for conversation and execution state (PRD 6.8).

### Developer control (PRD 4.2)

After assigning work, the developer can monitor execution, interrupt or redirect agents, give more instructions, answer questions, review implementations, accept or reject completed work, open the native Copilot conversation where supported, continue conversationally, open the agent's workspace and edit code, and assign further development or verification work. Humans take part directly in implementation.

An agent finishing does not mean its work is accepted. The PRD's four stages map onto independent task state dimensions (names in [README](README.md#canonical-names), transitions in [06](06-execution-and-orchestration.md)):

| PRD stage | Task state dimension | Decided by |
|---|---|---|
| Execution completion | work (`reported_done`) | The agent's report plus our checks |
| Validation | validation | Our validation run |
| Developer acceptance | acceptance | The developer |
| Code integration | integration | Git |

### Primary identity (PRD 4.3)

The product is an AI engineering team manager first and a workflow orchestrator second. The normal path is: assemble a team, give an objective, approve the proposed plan, let the team coordinate. More deterministic configuration is available when needed, through a team's dependency layer or a saved plan ([ADR 0011](adr/0011-designer-scope.md)).

### Position relative to first-party tools

VS Code's Agents window (Documented), the GitHub Copilot app's Projects feature (Experimental: public preview) and the Copilot CLI's `/fleet` (Documented) overlap with session monitoring and goal decomposition (checked 2026-11-28; sources in [02](02-technical-research.md#existing-tools-and-overlap)). co-team keeps those surfaces thin and complements them: our sessions run in the same Copilot harness, and native chat can be used on them where supported (MVP-28). The owner positions the product as personal and open source first ([Owner constraints](#owner-constraints)).

## Functional requirements

One table per PRD area. Each row restates a requirement in one or two sentences; the PRD section is the reference, and the last column names the document that designs it. A requirement that the design challenges points to its entry under [Requirements challenged](#requirements-challenged) (`RC-nn`). Capability ids for the MVP are defined under [MVP scope](#mvp-scope).

### Planning-phase instructions (PRD 2, 31, 32)

| PRD | Requirement | Addressed in |
|---|---|---|
| 2 | Plan, research and design only; no production functionality until the planning documents are reviewed and approved. | [00](00-overview-and-decisions.md), [README](README.md) |
| 2 | Use current official documentation and source; challenge requirements; never silently change the product; distinguish verified, assumed, experimental and unverified. | [02](02-technical-research.md), [03](03-capability-feasibility-matrix.md), this document |
| 31 | One Markdown document per planning area in `/docs`, a central index, and decision records for significant decisions. | [README](README.md), [adr/](adr/README.md) |
| 32 | Resolve risks in the given order, starting with preserving the native harness; validate real session interaction and concurrency before substantial UI work; end with a concise summary. | [12](12-proof-of-concept-plan.md), [00](00-overview-and-decisions.md) |

### Core principles (PRD 5)

| PRD | Requirement | Addressed in |
|---|---|---|
| 5 | Preserve and reuse the native Copilot harness; never build a replacement reasoning loop, context management or tool execution. | [04](04-system-architecture.md), [ADR 0001](adr/0001-integration-route.md) |
| 5 | Use existing Copilot authentication and subscriptions where permitted; no separate model API keys for normal use. | [10](10-security-and-enterprise.md) |
| 5 | Respect enterprise security policies, permissions and model restrictions. | [10](10-security-and-enterprise.md) |
| 5 | Prefer graphical configuration over files and complex prompting; support manual, assisted and automated coordination. | [08](08-user-experience.md), [06](06-execution-and-orchestration.md) |
| 5 | Keep the developer in control of architecture, implementation, validation and integration; prefer deterministic controls; distinguish enforceable restrictions from advisory instructions. | [06](06-execution-and-orchestration.md), [10](10-security-and-enterprise.md), [ADR 0009](adr/0009-instruction-delivery.md) |
| 5 | Keep organizations and projects isolated. | [05](05-domain-and-persistence.md), [10](10-security-and-enterprise.md) |
| 5 | Avoid unnecessary infrastructure; no central hosting or remote backend in the MVP; design for portability beyond VS Code. | [04](04-system-architecture.md) |

### Domain model (PRD 6)

| PRD | Requirement | Addressed in |
|---|---|---|
| 6 | Separate reusable configuration, persistent organizational knowledge and runtime execution state. | [05](05-domain-and-persistence.md) |
| 6.1 | An Organization is an independent engineering environment holding standards, knowledge, projects, shared components, agent profiles, teams, configuration, approved patterns and governance policies. Several organizations are supported and never share context unintentionally. | [05](05-domain-and-persistence.md), [10](10-security-and-enterprise.md) |
| 6.2 | A Project is a registered application, repository, library or service that references one or more authorized directories, has its own profile and standards, and belongs to one organization. | [05](05-domain-and-persistence.md), [07](07-organizational-knowledge.md) |
| 6.3 | An AgentProfile is a reusable configuration (identity, responsibilities, instructions, model preferences, harness, capabilities, permission preferences, default environment, knowledge). It is not a session, and several instances may run at once. | [05](05-domain-and-persistence.md) |
| 6.4 | A Team is a reusable set of profiles, possibly with several instances of one profile, an optional lead, communication rules, group instructions, execution policies and reusable workflows. It exists independently of projects and can override permitted profile defaults without changing the profile. | [05](05-domain-and-persistence.md) |
| 6.5 | An Assignment is an objective directed to an agent, a team, a lead or a human, with requirements, criteria, dependencies, context, preferences and approval requirements. | [05](05-domain-and-persistence.md), [06](06-execution-and-orchestration.md) |
| 6.6 | An Execution is one run of an assignment with its own state, sessions, dependencies, artifacts, approvals and completion; several may exist for one configuration. | [05](05-domain-and-persistence.md), [06](06-execution-and-orchestration.md) |
| 6.7 | A Task is an actionable unit in an execution, created by a human, proposed by an agent or generated by a lead, with dependencies, participants, criteria, workspace and validation requirements; assignable to an agent or a human. | [05](05-domain-and-persistence.md), [06](06-execution-and-orchestration.md) |
| 6.8 | A Session belongs to the harness, which stays authoritative for conversation and execution state; we keep identifiers, relationships, metadata and observable status. | [05](05-domain-and-persistence.md), [06](06-execution-and-orchestration.md) |
| 6.9 | A KnowledgeItem is persistent engineering information with organization or project scope, provenance, review status, verification dates and source references. | [05](05-domain-and-persistence.md), [07](07-organizational-knowledge.md) |

### Organizational awareness (PRD 7)

| PRD | Requirement | Addressed in |
|---|---|---|
| 7 | Organizational awareness is a foundational MVP capability: teams can find out whether similar functionality exists elsewhere and are encouraged to evaluate reuse first. | [07](07-organizational-knowledge.md) |
| 7.1 | A central place for organizational standards (architecture, conventions, naming, project layout, technology, security, auth, infrastructure, observability, errors, integration, data, testing, review, documentation, deployment, methodology), with mandatory requirements and overridable defaults, reusable across teams and projects. | [07](07-organizational-knowledge.md), [05](05-domain-and-persistence.md) |
| 7.2 | Six instruction layers (organization, team, agent, project, assignment, runtime follow-up) with explicit precedence and conflict rules. Projects may override defaults where permitted; mandatory security and governance cannot be overridden; provider-enforced policy stays authoritative; a prompt is never presented as an enforced restriction; conflicts are reported, not silently merged. | [07](07-organizational-knowledge.md); challenged in [RC-07](#rc-07-per-agent-model-and-persistent-instructions-are-per-message), [RC-09](#rc-09-conflict-detection-between-instruction-layers) |
| 7.3 | Project-specific instructions stay in the repository in native formats (`.github/copilot-instructions.md`, `AGENTS.md`, `.github/instructions/`, native custom agents, existing docs). Investigate the real formats and precedence; do not build a competing mechanism; keep native discovery working. | [07](07-organizational-knowledge.md), [02](02-technical-research.md#custom-agent-support) |
| 7.4 | Register projects by picking repositories or folders, independent of the open workspace; a catalog per organization; assign a team without reconfiguring it; machine-specific paths separate from portable configuration; a project may be known without a local copy. | [05](05-domain-and-persistence.md), [07](07-organizational-knowledge.md) |
| 7.5 | A structured, high-level ProjectProfile (purpose, capabilities, stack, architecture, boundaries, inputs, outputs, APIs, events, file interfaces, integrations, dependencies, data ownership, auth, infrastructure, shared libraries, reusable components, decisions, patterns, limitations, documentation, repositories) that explains the project without reading its source. | [05](05-domain-and-persistence.md), [07](07-organizational-knowledge.md) |
| 7.6 | A native coding agent can generate an initial profile from the repository; it is reviewable and editable before it becomes authoritative; source references, revisions and dates are kept; updates can be proposed manually or automatically and never silently overwrite approved content. | [07](07-organizational-knowledge.md); challenged in [RC-11](#rc-11-evidence-for-ai-generated-project-profiles) |
| 7.7 | Agents can discover functionality elsewhere in the organization (integrations, auth, shared libraries, observability, data ownership, contracts, decisions, approved implementations, limitations), evaluate it rather than assume it is approved, and read other projects read-only by default; modifying another project needs a separate assignment or explicit approval. | [07](07-organizational-knowledge.md), [10](10-security-and-enterprise.md) |
| 7.8 | Layered access: persistent instructions, a compact discoverable catalog, and on-demand investigation; never inject the whole knowledge base or all source. Investigate native tools and MCP; the PRD's tool names are illustrative; prefer structured metadata and Markdown; no vector database unless research shows a need. | [07](07-organizational-knowledge.md), [02](02-technical-research.md#tool-and-mcp-integration) |

### Institutional knowledge (PRD 8)

| PRD | Requirement | Addressed in |
|---|---|---|
| 8 | Teams accumulate knowledge across projects and assignments without relying on ever-growing conversation histories. | [07](07-organizational-knowledge.md) |
| 8.1 | Knowledge categories include external API behaviour, integration constraints, domain rules, limitations, infrastructure requirements, reusable patterns, shared library capabilities, decisions, common problems, approved solutions and patterns to avoid. | [07](07-organizational-knowledge.md) |
| 8.2 | Agents propose new items or corrections; developers review, edit, approve, reject, choose scope and see the source. Agents never modify authoritative standards or approved knowledge. | [07](07-organizational-knowledge.md) |
| 8.3 | Provenance: originating project and assignment, sources, repository revision, creation and verification dates, approval status, reviewer, superseded or deprecated status. Verified knowledge is distinguished from observations and unverified conclusions; outdated items can be identified. | [05](05-domain-and-persistence.md), [07](07-organizational-knowledge.md) |
| 8.4 | Knowledge must not hold secrets, credentials, tokens, sensitive customer data, restricted source or another organization's information. Investigate validation, access control and redaction; approval is not a security control. | [07](07-organizational-knowledge.md), [10](10-security-and-enterprise.md) |

### Agent management (PRD 9)

| PRD | Requirement | Addressed in |
|---|---|---|
| 9 | A graphical interface to create, edit, duplicate, delete, import and organize reusable agent profiles. | [08](08-user-experience.md) |
| 9.1 | Profile fields: name, description, role, harness, model, persistent instructions, context references, knowledge sources, tools, tool restrictions where supported, permission preferences, approval requirements, default environment, ability to delegate, ability to create agents, default validation. Roles (architect, backend, frontend, integration, infrastructure, test, security reviewer, code reviewer, writer, lead, generalist) are configurable, not hard-coded. Model availability comes from the provider and policy. | [05](05-domain-and-persistence.md), [08](08-user-experience.md); challenged in [RC-07](#rc-07-per-agent-model-and-persistent-instructions-are-per-message) |
| 9.2 | Discover, import, edit and reference native custom agents (`.agent.md`); prefer native functionality; support organization, personal and repository levels; allow team or assignment overrides of permitted defaults. | [07](07-organizational-knowledge.md), [05](05-domain-and-persistence.md), [02](02-technical-research.md#custom-agent-support) |

### Team management (PRD 10)

| PRD | Requirement | Addressed in |
|---|---|---|
| 10 | Create, edit, duplicate, delete and reuse persistent teams assignable to different projects, with name, members, several instances of one profile, team instructions, optional lead, coordination, communication and context-sharing strategies, dependencies, workspace strategy, maximum concurrent sessions, approval requirements, dynamic agent preferences, default validation and member overrides. | [05](05-domain-and-persistence.md), [08](08-user-experience.md) |
| 10 | Teams work with predefined members; a lead may propose extra runtime participants. Dynamic agent creation is off by default and subject to limits and permissions. | [06](06-execution-and-orchestration.md) |

### Visual team and workflow designer (PRD 11)

| PRD | Requirement | Addressed in |
|---|---|---|
| 11 | A node-based designer to add and create agents, configure members, arrange nodes, designate a lead, define communication, dependency and context-sharing relationships, see parallel opportunities, add approval gates and human tasks, set workspace strategies, and save and reuse teams. | [08](08-user-experience.md); scope in [RC-04](#rc-04-visual-designer-scope) |
| 11 | Dependencies, communication and context sharing are separate concepts in the model and the interface. Execution graphs reject cycles; communication may be bidirectional and cyclic. A team does not need a full workflow graph, and nobody has to write JSON or complex prompts. | [05](05-domain-and-persistence.md), [06](06-execution-and-orchestration.md), [08](08-user-experience.md) |

### Coordination strategies (PRD 12)

| PRD | Requirement | Addressed in |
|---|---|---|
| 12.1 | Manual coordination: the developer assigns and starts tasks, sets the order, adds context, transfers work, intervenes and starts dependent work. | [06](06-execution-and-orchestration.md) |
| 12.2 | Workflow coordination: sequential, parallel and hybrid execution, dependency scheduling, approval gates, human tasks and validation steps, scheduled deterministically by the application; nothing starts before its dependencies; failures, cancellations, rejections and changed dependencies have defined downstream effects. | [06](06-execution-and-orchestration.md) |
| 12.3 | Lead-agent coordination: the lead investigates, discovers knowledge, evaluates existing implementations, plans, identifies dependencies, splits and assigns work, coordinates communication, handles issues, proposes tasks and (where permitted) agents, consolidates, coordinates validation and reports open issues. It proposes structured tasks the application validates and schedules; it cannot override permissions, limits, gates or workspace restrictions. Leverage native delegation where possible. | [06](06-execution-and-orchestration.md); challenged in [RC-05](#rc-05-native-delegation-and-cross-session-tools) |

### Assignment management (PRD 13)

| PRD | Requirement | Addressed in |
|---|---|---|
| 13.1 | Individual assignments: organization, project, agent profile, model override, environment, instructions, context, files, acceptance criteria, validation; save as draft or start. | [08](08-user-experience.md), [06](06-execution-and-orchestration.md) |
| 13.2 | Group assignments to a team with an objective, by manual, assisted (an agent proposes the work) or delegated (the lead distributes it within permissions) strategy. | [06](06-execution-and-orchestration.md), [08](08-user-experience.md) |
| 13.3 | Planning and review: review the plan, change requirements, edit tasks, change agents, add or remove tasks, change dependencies, add approvals, change environments, approve, or reject with a revision request; save and resume drafts. | [06](06-execution-and-orchestration.md), [08](08-user-experience.md) |
| 13.4 | Assignments evolve during execution (follow-ups, changed instructions, extra tasks, revisions); downstream effects are visible and reflected in state; completed or active work is never silently invalidated. | [06](06-execution-and-orchestration.md) |

### Agent interaction (PRD 14)

| PRD | Requirement | Addressed in |
|---|---|---|
| 14 | The product is assignment-oriented, but developers can talk to agents naturally once work has started. | [08](08-user-experience.md) |
| 14.1 | Each session shows the original assignment, message history, execution activity, responses, clarification and permission requests, errors, status, and a follow-up input. Repeated follow-ups go to the same session, without an artificial limit; the view is optimized for quick replies, not a copy of Copilot Chat. | [08](08-user-experience.md), [06](06-execution-and-orchestration.md) |
| 14.2 | Preferably, a managed session can be opened and continued in native Copilot Chat, with state synchronized afterwards. If that is not supported, document it and offer alternatives; never assume a new native conversation carries the history. | [02](02-technical-research.md#native-session-interoperability), [03](03-capability-feasibility-matrix.md), [06](06-execution-and-orchestration.md); see [RC-01](#rc-01-native-session-integration-is-not-a-supported-mechanism) |
| 14.3 | The developer can open the agent's working directory or worktree and edit it as a normal workflow, coordinated with the running agent to reduce conflicting edits, then ask the agent to review, continue or validate. | [09](09-git-and-workspaces.md) |

### Agent communication (PRD 15)

| PRD | Requirement | Addressed in |
|---|---|---|
| 15.1 | Communication modes: independent, through the lead, direct between members, and restricted to defined relationships. Independent mode keeps reviews and competing investigations uninfluenced; collaborative modes resolve shared interface questions. | [06](06-execution-and-orchestration.md) |
| 15.2 | Inter-agent communication is visible as history: sender, receiver, task, content or summary, timestamp, status. | [06](06-execution-and-orchestration.md), [08](08-user-experience.md) |
| 15.3 | Investigate native cross-session communication, session discovery, session creation, delegation, tool and communication restrictions. Unenforceable restrictions are labelled advisory; no unrestricted cross-session capability that reaches unrelated projects or organizations. | [02](02-technical-research.md#cross-session-communication), [10](10-security-and-enterprise.md); see [RC-05](#rc-05-native-delegation-and-cross-session-tools), [RC-08](#rc-08-communication-and-workspace-restrictions-are-not-guaranteed-against-a-shell) |

### Context sharing and task handoffs (PRD 16)

| PRD | Requirement | Addressed in |
|---|---|---|
| 16 | Agents receive relevant context from other participants and completed tasks (requirements, standards, plans, decisions, contracts, summaries, files, commits, code changes, validation results, criteria, known issues), as targeted, structured and traceable artifacts rather than whole conversation histories. Dependent implementation tasks receive the code changes themselves. Define how commits, worktree changes, documents and artifacts reach dependents, and keep provenance. | [09](09-git-and-workspaces.md), [06](06-execution-and-orchestration.md) |

### Execution and session management (PRD 17)

| PRD | Requirement | Addressed in |
|---|---|---|
| 17 | One central interface to monitor assignments, team executions and sessions. | [08](08-user-experience.md) |
| 17.1 | State machines for tasks, assignments, executions, sessions, validation and approval, covering states such as draft, planning, awaiting plan approval, queued, waiting on dependencies, running, waiting for input or permission or validation, awaiting acceptance, completed, failed, cancelled, disconnected and unknown. Decide which states come from the harness and which are ours; no fabricated progress and no completion inferred from a conversational reply. | [06](06-execution-and-orchestration.md) |
| 17.2 | Controls: inspect sessions, send instructions, answer questions, approve or deny actions where supported, cancel, retry, pause scheduling, intervene, inspect workspaces, review changes, open native conversations, approve or reject work. Never claim to pause an execution if the harness cannot suspend; pausing scheduling is distinct from interrupting an agent. | [06](06-execution-and-orchestration.md), [08](08-user-experience.md); see [RC-06](#rc-06-approvals-from-our-ui-are-not-exclusive) |
| 17.3 | Configurable concurrency limits per organization, team, execution and provider; no uncontrolled agent creation; retry and execution limits. Investigate usage data; never present estimates as provider billing. | [06](06-execution-and-orchestration.md); see [RC-12](#rc-12-usage-and-credit-reporting) |
| 17.4 | Recover execution metadata after reloads, restarts, disconnects and crashes; define reconciliation when our state and the harness disagree; never repeat assignments or tool executions; stable identifiers and idempotency. | [06](06-execution-and-orchestration.md), [05](05-domain-and-persistence.md) |

### Git and workspace management (PRD 18)

| PRD | Requirement | Addressed in |
|---|---|---|
| 18.1 | Workspace types: current shared workspace, isolated worktree per agent or task, isolated worktree per group, existing directory, custom authorized workspace. Safe defaults by kind of work: read-only investigation may share; concurrent implementation is isolated. | [09](09-git-and-workspaces.md) |
| 18.2 | Workspace metadata: project, repository, directory, branch, base commit, execution, session, ownership, modification status. | [05](05-domain-and-persistence.md), [09](09-git-and-workspaces.md) |
| 18.3 | Lifecycle: create worktrees, associate them, prepare environments, open them in VS Code, inspect changes, identify conflicts, keep finished work for review, clean up. Configurable setup that considers dependencies, ignored config, uncommitted changes, private feeds, ports, databases and containers. Worktrees are not security sandboxes. | [09](09-git-and-workspaces.md), [10](10-security-and-enterprise.md) |
| 18.4 | Controlled handoffs of changes between dependent tasks; inspect and approve with Git and IDE tools; never merge without developer approval; advanced merging deferred; never delete a worktree holding unrecoverable work without confirmation. | [09](09-git-and-workspaces.md) |

### Human participation and approval (PRD 19)

| PRD | Requirement | Addressed in |
|---|---|---|
| 19 | Humans are first-class participants (architectural decisions, manual implementation, clarification, manual testing, security approval, code review, acceptance, knowledge approval, integration approval). The domain and scheduler handle human tasks; for the MVP, manually completed tasks and approval gates suffice. Approval decisions keep context, timestamps and identifiers. | [06](06-execution-and-orchestration.md), [05](05-domain-and-persistence.md); see [RC-13](#rc-13-human-roles-in-a-single-user-tool) |

### User interface (PRD 20)

| PRD | Requirement | Addressed in |
|---|---|---|
| 20 | Feel native to VS Code: usable, dense, consistent, quick access to active work; respect themes and accessibility. | [08](08-user-experience.md) |
| 20.1 | An activity bar entry and sidebar covering organizations, standards, project catalog, knowledge, agent profiles, teams, assignments, active executions, history and settings, organized to avoid crowding; the active organization and target project always visible. | [08](08-user-experience.md); see [RC-15](#rc-15-the-agents-window-cannot-host-our-views) |
| 20.2 | Use native tree views, commands, command palette, context menus, notifications, editor tabs, file navigation, Git, diff viewers, workspace selection and output channels; contextual commands such as assigning a selected file or folder. | [08](08-user-experience.md) |
| 20.3 | Editor-tab webviews for organization management, profile editing, agent configuration, team designer, assignment planning, execution dashboard and knowledge review, reusable on future platforms. | [08](08-user-experience.md), [04](04-system-architecture.md) |
| 20.4 | Assignment flow: organization and project, agent or team, objective, context, coordination preference, review, approval; no hand-written prompt per agent in assisted or delegated modes. | [08](08-user-experience.md) |
| 20.5 | Dashboard: active teams and agents, queued and blocked tasks, dependencies, pending approvals, unanswered questions, completed assignments, workspaces and branches, activity; intervention requests easy to spot; actual state only. | [08](08-user-experience.md) |

### Security and enterprise (PRD 21)

| PRD | Requirement | Addressed in |
|---|---|---|
| 21.1 | Investigate existing Copilot authentication, Business and Enterprise subscriptions, managed model restrictions, usage limits, permission policies and SDK or Agent Host access restrictions. Never bypass authentication or enterprise controls; no separate model API keys; identify where SDK sessions differ from native sessions in licensing, billing, models or policy. | [02](02-technical-research.md#authentication), [10](10-security-and-enterprise.md) |
| 21.2 | Isolate organizations across catalogs, agents, standards, session discovery, knowledge retrieval, communication, history, caches, credentials and repository access. The active organization is explicit at launch; no automatic discovery of unrelated organizations' repositories. | [10](10-security-and-enterprise.md), [05](05-domain-and-persistence.md); see [RC-10](#rc-10-organizations-versus-github-accounts) |
| 21.3 | Investigate enforceable restrictions on filesystem, repositories, file changes, terminal, network, external tools, cross-session communication and agent creation; document what cannot be enforced; advisory instructions are never security guarantees; validate changes against modification scopes. | [10](10-security-and-enterprise.md); see [RC-08](#rc-08-communication-and-workspace-restrictions-are-not-guaranteed-against-a-shell) |
| 21.4 | Store secrets and sensitive source only when necessary, in secure credential storage; no custom telemetry or cloud sync in the MVP; define what histories, activity, profiles and knowledge may hold; retention and deletion. | [10](10-security-and-enterprise.md), [05](05-domain-and-persistence.md) |
| 21.5 | Treat repository content, documentation, agent messages, tool results and retrieved knowledge as untrusted; investigate prompt injection; retrieved content cannot override permissions; validate structured agent requests before consequential actions. | [10](10-security-and-enterprise.md) |

### Technical direction (PRD 22)

| PRD | Requirement | Addressed in |
|---|---|---|
| 22.1 | Preferred stack: TypeScript, the VS Code extension API, React, React Flow or equivalent, webviews, AHP or the Copilot SDK, the Git CLI, versioned JSON, local persistence, VSIX. Add dependencies only when needed. | [04](04-system-architecture.md), [13](13-implementation-plan.md) |
| 22.2 | Investigate in order: native Copilot sessions, AHP, the Copilot SDK, other documented mechanisms. Validate endpoints, authentication, session visibility, native tools and versions. Never silently fall back to a raw model API or build a competing harness; never rely on undocumented internals without documenting the risk and obtaining approval. | [02](02-technical-research.md#copilot-integration-mechanisms), [ADR 0001](adr/0001-integration-route.md), [ADR 0002](adr/0002-built-in-host-binding.md); see [RC-01](#rc-01-native-session-integration-is-not-a-supported-mechanism) |
| 22.3 | A provider abstraction for Copilot now and Claude Code, Codex and others later, with capability discovery rather than a forced common model, handling missing capabilities gracefully. | [04](04-system-architecture.md), [ADR 0004](adr/0004-provider-port.md) |

### Architecture (PRD 23)

| PRD | Requirement | Addressed in |
|---|---|---|
| 23 | Core logic independent of VS Code UI; separate modules for domain, organizations, projects, configuration, knowledge, profiles, teams, providers, sessions, planning, coordination, scheduling, communication, context, approvals, workspaces, persistence, validation and UI; no unnecessary distributed services; justify any separate local process with benefits, complexity, security and alternatives. | [04](04-system-architecture.md), [ADR 0003](adr/0003-coordinator-process.md) |

### Configuration and persistence (PRD 24)

| PRD | Requirement | Addressed in |
|---|---|---|
| 24.1 | Shared organizational configuration (identity, standards, profiles, approved knowledge, agent profiles, teams, reusable workflows, shared policies), possibly in a dedicated Git repository. | [05](05-domain-and-persistence.md), [ADR 0006](adr/0006-organization-repository.md) |
| 24.2 | Machine-specific configuration (local paths, preferences, environment setup, provider references, active organization, workspace settings) kept separate from shared configuration. | [05](05-domain-and-persistence.md) |
| 24.3 | Runtime persistence of assignments, execution ids, task state, session ids, dependencies, approvals, handoffs, workspaces, history and knowledge proposals, chosen for reliability, portability, queries, concurrency and recovery, with schema versioning and migrations; no duplicated native session histories without reason. | [05](05-domain-and-persistence.md), [ADR 0005](adr/0005-runtime-persistence.md) |

### Future portability (PRD 25)

| PRD | Requirement | Addressed in |
|---|---|---|
| 25 | Later support for Visual Studio, standalone desktop apps and other harnesses by reusing domain, orchestration, configuration, knowledge, providers, persistence and web UI; IDE-specific code behind interfaces; investigate Visual Studio through supported extensibility and WebView2; no extra platforms in the MVP and no premature abstractions. | [04](04-system-architecture.md), [02](02-technical-research.md#other-harnesses-and-portability); see [RC-14](#rc-14-visual-studio-reuse-boundary) |

### Milestones and testing (PRD 28, 29)

| PRD | Requirement | Addressed in |
|---|---|---|
| 28 | Internal milestones are distinct from the external MVP, which is complete only when its capabilities work together. Each milestone has deliverables, dependencies, acceptance criteria, automated tests and security considerations. Milestone 0 classifies 24 capabilities before production architecture proceeds. | [13](13-implementation-plan.md), [12](12-proof-of-concept-plan.md), [03](03-capability-feasibility-matrix.md); see [RC-02](#rc-02-milestone-order) |
| 29 | Tests for domain, configuration, instruction resolution, graphs, scheduler, concurrency, state machines, approvals, providers, events, recovery, Git, isolation, cross-project permissions, knowledge approval, persistence and migration, webviews and end-to-end; deterministic provider doubles; separate live-provider tests; no paid calls in routine tests; security and failure scenarios. | [11](11-testing-strategy.md) |

## User roles

co-team is a single-user local tool: one interactive person per installation, no accounts and no backend ([RC-13](#rc-13-human-roles-in-a-single-user-tool)). Other people take part only through Git, for example by changing the organization repository or reviewing a pull request outside co-team.

| Role | Who | What they do in co-team | Not in scope |
|---|---|---|---|
| Developer | The person using the extension | Everything interactive: configures organizations, projects, agents and teams; launches assignments; approves plans, tool calls, work, integration and knowledge; answers agents; takes over sessions and edits code | Acting as anyone else; delegating approvals to another person inside the product |
| Human participant | A Task assignee or Gate approver who is a person; in the MVP, the developer | Completes human tasks and approval gates; each decision records time, task and execution ids and the Git identity | Notifications to other people, per-person queues, multi-user review |
| Organization maintainer | Anyone with write access to an organization repository | Edits shared configuration through co-team or plain Git; changes reach other machines by pull | Real-time synchronization (PRD 27) |
| Enterprise administrator | Outside the product | Sets Copilot and VS Code policies that the harness enforces and co-team respects and displays | Any policy change made by co-team |
| Lead agent | A team member designated lead, running in the Copilot harness | Investigates, proposes a structured plan and plan changes, messages teammates, consolidates and reports | Creating sessions, changing limits, gates or permissions |
| Team member agent | An instance of an AgentProfile in a Team | Does one Task per Attempt in its workspace, uses our knowledge and coordination tools, reports its result | Accepting or integrating its own work |
| Planning agent | A session that proposes work for an assisted group assignment | Proposes tasks, dependencies, assignees and criteria for the developer to edit | Starting work |
| Analysis agent | A session that analyses a registered repository | Proposes a ProjectProfile with evidence references | Making the profile authoritative |
| Reviewer agent | An optional session in a validation step | Gives a verdict that is recorded and labelled as judgement | Replacing validation commands or developer acceptance |

All agent roles are sessions in the Copilot harness started through the provider ([ADR 0001](adr/0001-integration-route.md)); none is a model loop of our own. The coordinator and the agent host are processes, not roles ([04](04-system-architecture.md)).

## Core use cases

Use cases are drawn from PRD 12 (coordination), 13 (assignments), 14 (interaction) and 30 (the end-to-end scenario). Each lists the MVP capabilities it exercises. Flows are summaries; states and rules are in [06](06-execution-and-orchestration.md) and screens in [08](08-user-experience.md).

### Coordination strategies (PRD 12)

**UC-01 Coordinate work manually** (PRD 12.1). *Actor:* developer. The developer assigns tasks to individual agents, starts them independently, decides the order, adds context, transfers work from one agent to another, intervenes directly, and starts dependent assignments when ready. *Outcome:* loosely structured parallel work whose state is still tracked per task. *Capabilities:* MVP-12, MVP-13, MVP-17, MVP-26.

**UC-02 Run a predefined workflow** (PRD 12.2). *Actor:* developer. The developer starts an execution from a team whose dependency layer, or from a saved plan, defines the tasks. The scheduler dispatches tasks sequentially or in parallel as dependencies allow, holds the graph at approval gates and human tasks, and runs validation steps. *Outcome:* a deterministic order; a failure blocks only its dependents, with a reason. *Capabilities:* MVP-16, MVP-17, MVP-18, MVP-23, MVP-35.

**UC-03 Let a lead agent coordinate** (PRD 12.3). *Actors:* developer, lead agent. The lead receives the objective, investigates the project and organizational knowledge, evaluates existing implementations and proposes a structured plan. The coordinator validates it and the developer approves it. During execution the lead receives progress digests, proposes plan changes, messages teammates, consolidates results and reports unresolved issues. *Outcome:* the lead decides the work; the application enforces permissions, limits, gates and workspaces. *Capabilities:* MVP-15, MVP-07, MVP-19.

### Assignments (PRD 13)

**UC-04 Create an individual assignment** (PRD 13.1). *Actor:* developer. The developer picks organization, project, agent profile, model override, working environment, instructions, context, files, acceptance criteria and validation, possibly starting from a file or folder context command (PRD 20.2), then saves a draft or starts it. *Outcome:* one Execution with one Task. *Capabilities:* MVP-12.

**UC-05 Create a manual group assignment** (PRD 13.2). *Actor:* developer. The developer picks a team and an objective and writes the task instructions for each member, with dependencies. *Outcome:* an execution whose plan the developer wrote. *Capabilities:* MVP-13.

**UC-06 Create an assisted group assignment** (PRD 13.2). *Actors:* developer, planning agent. A planning agent proposes tasks, dependencies, assignees and criteria; the developer reviews and changes them before anything runs. *Outcome:* an approved plan. *Capabilities:* MVP-14.

**UC-07 Create a delegated group assignment** (PRD 13.2). *Actors:* developer, lead agent. The developer gives the team's lead the objective; the lead decides how to distribute it within the organization's permissions and approval requirements. The coordination that follows is UC-03. *Capabilities:* MVP-15.

**UC-08 Review and approve a plan** (PRD 13.3). *Actor:* developer. On the plan canvas the developer reviews the proposal, changes requirements, edits tasks, swaps agents, adds or removes tasks, changes dependencies, adds approval requirements and environments, then approves or rejects with a revision request. Drafts can be saved and resumed. *Outcome:* a new plan version with each element's origin recorded. *Capabilities:* MVP-14, MVP-11, MVP-23.

**UC-09 Change an assignment during execution** (PRD 13.4). *Actor:* developer. The developer adds follow-up requirements, changes instructions, adds tasks or requests revisions. *Outcome:* a new plan version; running and completed work is untouched, and tasks that consume changed inputs are flagged stale and shown. *Capabilities:* MVP-26, MVP-18.

### Interaction (PRD 14)

**UC-10 Interact with a running session** (PRD 14.1). *Actor:* developer. The developer opens a session view showing the original assignment, message history, activity, responses, clarification and permission requests, errors and status, and sends as many follow-ups as needed to the same session. *Capabilities:* MVP-24, MVP-25, MVP-26.

**UC-11 Continue a managed session in native Copilot Chat** (PRD 14.2). *Actor:* developer. Where supported, the developer opens the session in native chat; the task enters `human_driving` and co-team sends no turns until the developer hands it back, then synchronizes state. Where not supported, the product shows the limitation and opens the worktree for a new native conversation, without claiming the history carries over. *Capabilities:* MVP-28.

**UC-12 Develop manually in an agent's workspace** (PRD 14.3). *Actor:* developer. The developer opens the task's worktree, takes over, edits and commits, then hands back and asks the agent to review, continue or validate. *Capabilities:* MVP-27, MVP-22.

### End-to-end scenario (PRD 30)

**UC-13 Set up an organization.** *Actor:* developer. Create an organization, bind it to a GitHub account, create its organization repository and define mandatory and default standards. *Capabilities:* MVP-01, MVP-02.

**UC-14 Register projects and approve their profiles** (also PRD 7.4 to 7.6). *Actors:* developer, analysis agent. Register existing repositories; an analysis agent proposes each profile; the developer edits and approves it; later revisions produce update proposals. *Capabilities:* MVP-03, MVP-04, MVP-05, MVP-06.

**UC-15 Build agent profiles and a team.** *Actor:* developer. Create or import profiles, assemble them on the team canvas with a lead, relationship edges and workspace strategies, and save the team. *Capabilities:* MVP-09, MVP-10, MVP-11.

**UC-16 Deliver a substantial objective with a team.** *Actors:* developer, lead and member agents. A delegated assignment leads to a lead plan, developer review and approval, concurrent execution in worktrees, mediated messages and code handoffs, dependents starting only after their prerequisites, and developer intervention as needed. *Capabilities:* MVP-15 to MVP-22, MVP-24 to MVP-28, MVP-30.

**UC-17 Review, validate and accept work** (also PRD 4.2). *Actor:* developer. Validation runs; the developer inspects changes in the native diff viewer, accepts or requests changes, and approves integration into the execution's integration branch. *Capabilities:* MVP-35, MVP-29.

**UC-18 Review knowledge proposals** (also PRD 8.2). *Actors:* member agent, developer. An agent proposes an item or correction; the developer edits it, chooses its scope, and approves or rejects it; provenance is kept. *Capabilities:* MVP-32, MVP-33, MVP-34.

**UC-19 Reuse a team and its knowledge on another project.** *Actor:* developer. The developer assigns the same team to a different project; its new sessions find the approved knowledge through tools, without the earlier conversation. *Capabilities:* MVP-10, MVP-31, MVP-07.

## MVP scope

PRD 26 requires foundational agent management, automated coordination, organizational awareness and persistent institutional knowledge, and says a basic interface for parallel Copilot sessions is not enough. The MVP is complete only when these capabilities work together (PRD 28), demonstrated by the [acceptance criteria](#acceptance-criteria).

The ids below follow PRD 26 exactly, in order and wording. Other documents use them. Feasibility, status and MVP impact for each are in [03](03-capability-feasibility-matrix.md#mvp-capabilities-mvp-01-to-mvp-35); this table says what "complete" means in this plan and where it is designed. No capability is removed; the challenges column points to where the design differs from the PRD's wording.

| ID | Capability (PRD 26) | Complete means | Designed in | Challenges |
|---|---|---|---|---|
| MVP-01 | Multiple organizations. | Several organizations, each with its own repository, runtime state and GitHub account binding; no cross-organization reads through our stores or tools. | [05](05-domain-and-persistence.md), [10](10-security-and-enterprise.md) | [RC-10](#rc-10-organizations-versus-github-accounts) |
| MVP-02 | Organizational engineering standards. | Mandatory and default standards in the organization repository, resolved into every session's instructions with provenance. | [07](07-organizational-knowledge.md) | [RC-07](#rc-07-per-agent-model-and-persistent-instructions-are-per-message), [RC-09](#rc-09-conflict-detection-between-instruction-layers) |
| MVP-03 | Project registration. | Repositories or folders registered to one organization; local paths kept machine-local; a project may be known without a local copy. | [05](05-domain-and-persistence.md), [07](07-organizational-knowledge.md) | |
| MVP-04 | AI-assisted project profile generation. | A native Copilot session analyses a repository and proposes a structured profile with evidence references. | [07](07-organizational-knowledge.md) | [RC-11](#rc-11-evidence-for-ai-generated-project-profiles) |
| MVP-05 | Project profile review and updates. | Profiles are edited and approved before use; later changes arrive as proposals and never overwrite approved content. | [07](07-organizational-knowledge.md), [08](08-user-experience.md) | |
| MVP-06 | Project-specific standards. | The repository's own native instruction files apply in every session in that project, untouched by us. | [07](07-organizational-knowledge.md) | |
| MVP-07 | Cross-project discovery. | Agents find related projects, components and integrations in the same organization through our knowledge tools. | [07](07-organizational-knowledge.md) | |
| MVP-08 | On-demand access to authorized reference information. | Agents retrieve excerpts of documents, contracts and source from authorized projects, read-only, when relevant. | [07](07-organizational-knowledge.md), [10](10-security-and-enterprise.md) | [RC-08](#rc-08-communication-and-workspace-restrictions-are-not-guaranteed-against-a-shell) |
| MVP-09 | Reusable agent profiles. | Profiles stored as native `.agent.md` plus a sidecar, created, edited, duplicated, imported and deleted in the UI. | [05](05-domain-and-persistence.md), [08](08-user-experience.md) | [RC-07](#rc-07-per-agent-model-and-persistent-instructions-are-per-message) |
| MVP-10 | Persistent engineering teams. | Teams stored in the organization repository, reusable across projects without change. | [05](05-domain-and-persistence.md) | |
| MVP-11 | Visual team configuration. | The node-based team designer in full, as ruled in [RC-04](#rc-04-visual-designer-scope). | [08](08-user-experience.md) | [RC-04](#rc-04-visual-designer-scope) |
| MVP-12 | Individual assignments. | One agent, one task, saved as draft or started. | [06](06-execution-and-orchestration.md), [08](08-user-experience.md) | |
| MVP-13 | Manual group assignments. | The developer writes each member's task and dependencies. | [06](06-execution-and-orchestration.md) | |
| MVP-14 | AI-assisted assignment planning. | An agent proposes a structured plan that the developer edits and approves. | [06](06-execution-and-orchestration.md) | |
| MVP-15 | Lead-agent delegation. | The lead plans and coordinates through our tools; the coordinator validates and schedules. | [06](06-execution-and-orchestration.md) | [RC-05](#rc-05-native-delegation-and-cross-session-tools) |
| MVP-16 | Sequential execution. | A dependent task starts only after its predecessor satisfies the dependency level. | [06](06-execution-and-orchestration.md) | |
| MVP-17 | Parallel execution. | Independent tasks run in concurrent sessions within configured caps. | [06](06-execution-and-orchestration.md) | |
| MVP-18 | Dependency-based scheduling. | A deterministic scheduler over an acyclic dependency graph. | [06](06-execution-and-orchestration.md) | |
| MVP-19 | Configurable inter-agent communication. | The four PRD 15.1 modes on our messaging tool, logged. | [06](06-execution-and-orchestration.md) | [RC-05](#rc-05-native-delegation-and-cross-session-tools), [RC-08](#rc-08-communication-and-workspace-restrictions-are-not-guaranteed-against-a-shell) |
| MVP-20 | Automatic context handoffs. | Predecessor commits and a manifest reach the dependent's worktree before it starts. | [09](09-git-and-workspaces.md) | |
| MVP-21 | Shared workspaces. | Tasks may run in an existing working directory, with one writer at a time. | [09](09-git-and-workspaces.md) | [RC-08](#rc-08-communication-and-workspace-restrictions-are-not-guaranteed-against-a-shell) |
| MVP-22 | Isolated Git worktrees. | A worktree and branch per task or per group, created, opened, inspected and cleaned up by us. | [09](09-git-and-workspaces.md) | |
| MVP-23 | Human tasks and approval gates. | Manually completed tasks and gates in plans and the scheduler, with recorded decisions. | [06](06-execution-and-orchestration.md) | [RC-13](#rc-13-human-roles-in-a-single-user-tool) |
| MVP-24 | Active session monitoring. | A dashboard showing actual task dimensions and session status. | [08](08-user-experience.md), [06](06-execution-and-orchestration.md) | [RC-03](#rc-03-depth-allocation-against-first-party-overlap) |
| MVP-25 | Questions and quick follow-up responses. | Agent questions answered and follow-ups sent to the same session from our UI. | [08](08-user-experience.md) | |
| MVP-26 | Developer intervention. | Steer, cancel, retry, approve or deny tool calls, pause scheduling, change the plan. | [06](06-execution-and-orchestration.md) | [RC-06](#rc-06-approvals-from-our-ui-are-not-exclusive) |
| MVP-27 | Manual development. | Take over, edit in the worktree, hand back with the diff reported to the agent. | [09](09-git-and-workspaces.md) | |
| MVP-28 | Native Copilot interoperability where supported. | Our sessions can be continued in native chat as a takeover where a binding supports it; otherwise the documented alternative. | [06](06-execution-and-orchestration.md), [08](08-user-experience.md) | [RC-01](#rc-01-native-session-integration-is-not-a-supported-mechanism) |
| MVP-29 | Execution history. | Past executions, decisions and handoffs browsable from the journal; no transcripts duplicated. | [05](05-domain-and-persistence.md), [08](08-user-experience.md) | |
| MVP-30 | Session recovery where supported. | After a restart or disconnect, sessions are reattached and reconciled with no repeated turn. | [06](06-execution-and-orchestration.md) | |
| MVP-31 | Persistent institutional knowledge. | Approved knowledge items in the organization repository, retrievable by later sessions. | [07](07-organizational-knowledge.md) | |
| MVP-32 | Agent-generated knowledge proposals. | Agents propose items or corrections through a tool; provenance filled in from the session. | [07](07-organizational-knowledge.md) | |
| MVP-33 | Human review and approval of knowledge. | Proposals edited, scoped, approved or rejected; nothing unapproved is served to agents. | [07](07-organizational-knowledge.md), [08](08-user-experience.md) | |
| MVP-34 | Knowledge provenance and versioning. | Every item keeps its provenance; Git history versions it; superseded and outdated items are marked. | [07](07-organizational-knowledge.md), [05](05-domain-and-persistence.md) | |
| MVP-35 | Basic validation and implementation acceptance. | Validation commands per task, optional reviewer verdict labelled judgement, developer acceptance, integration after approval. | [06](06-execution-and-orchestration.md), [09](09-git-and-workspaces.md) | |

### Milestone 0 capabilities

PRD Milestone 0 lists 24 capabilities the proof of concept must investigate and classify. The ids follow the PRD's order and wording. Their classification and the experiment that will verify each are in [03](03-capability-feasibility-matrix.md#milestone-0-capabilities-m0-01-to-m0-24); the experiments are in [12](12-proof-of-concept-plan.md).

| ID | Capability (PRD Milestone 0) | Main MVP capabilities that depend on it |
|---|---|---|
| M0-01 | Supported Copilot authentication. | All |
| M0-02 | Enterprise subscription compatibility. | MVP-01 |
| M0-03 | Model discovery and selection. | MVP-09, MVP-12 |
| M0-04 | Programmatic session creation. | MVP-12 to MVP-17 |
| M0-05 | Existing session discovery. | MVP-28, MVP-30 |
| M0-06 | Concurrent agent sessions. | MVP-17 |
| M0-07 | Initial assignment submission. | MVP-12 to MVP-15 |
| M0-08 | Follow-up messages within an existing session. | MVP-25, MVP-26 |
| M0-09 | Real-time session events. | MVP-24 |
| M0-10 | Permission and approval requests. | MVP-26 |
| M0-11 | User clarification requests. | MVP-25 |
| M0-12 | Session cancellation. | MVP-26 |
| M0-13 | Session reconnection. | MVP-30 |
| M0-14 | Session persistence. | MVP-29, MVP-30 |
| M0-15 | Working directory selection. | MVP-21, MVP-22 |
| M0-16 | Independent worktrees. | MVP-22, MVP-20 |
| M0-17 | Native custom agent definitions. | MVP-09 |
| M0-18 | Organizational instruction injection. | MVP-02 |
| M0-19 | Native tool availability. | All implementation tasks |
| M0-20 | Custom tool or MCP integration. | MVP-07, MVP-08, MVP-15, MVP-18, MVP-32 |
| M0-21 | Cross-session communication. | MVP-19 |
| M0-22 | Lead-agent delegation. | MVP-15 |
| M0-23 | Native Copilot Chat interoperability. | MVP-28 |
| M0-24 | Applicable enterprise restrictions. | MVP-01, MVP-26 |

## Deferred functionality

PRD 27 lists what the architecture must allow for but the first release does not need. Each stays out of the MVP; the second column says how the design leaves room for it.

| Deferred item (PRD 27) | Room left in the design | Where |
|---|---|---|
| Claude Code runtime integration | Provider port with capability levels; VS Code's agent host already runs a Claude harness (Documented, checked 2026-11-28), so the same adapter may reach it | [04](04-system-architecture.md), [ADR 0004](adr/0004-provider-port.md) |
| Codex runtime integration | Same as above | [04](04-system-architecture.md) |
| Visual Studio extension | The coordinator is a separate process; a Visual Studio UI would be another pipe client hosting the web UI in WebView2 | [04](04-system-architecture.md), [RC-14](#rc-14-visual-studio-reuse-boundary) |
| Standalone desktop application | Same process boundary; the UI package is transport-agnostic | [04](04-system-architecture.md) |
| Jira integration | Assignments are our own entities; an importer can create them later | [05](05-domain-and-persistence.md) |
| External issue tracker integration | Same as above | [05](05-domain-and-persistence.md) |
| Advanced automated branch merging | Integration is a developer-approved merge into an execution branch; nothing merges automatically | [09](09-git-and-workspaces.md) |
| Advanced merge conflict resolution | A conflict blocks the dependent task and goes to the developer | [09](09-git-and-workspaces.md) |
| Sophisticated automated code repair pipelines | Failed validation produces a new attempt or a human decision, nothing more | [06](06-execution-and-orchestration.md) |
| Advanced engineering productivity analytics | The journal keeps the raw events such analytics would need | [05](05-domain-and-persistence.md) |
| Detailed financial or AI consumption reporting | Provider-reported token counters only ([RC-12](#rc-12-usage-and-credit-reporting)) | [06](06-execution-and-orchestration.md) |
| Centralized enterprise hosting | No backend; organization configuration is a Git repository | [ADR 0006](adr/0006-organization-repository.md) |
| Real-time enterprise-wide configuration synchronization | Sharing is by Git push and pull | [05](05-domain-and-persistence.md) |
| Advanced organizational architecture visualization | Profiles hold structured dependency data a later view can draw | [07](07-organizational-knowledge.md) |
| Vector databases | Lexical search over structured metadata and Markdown | [07](07-organizational-knowledge.md) |
| Semantic search across large repository collections | On-demand investigation through excerpt tools | [07](07-organizational-knowledge.md) |
| Complex retrieval-augmented generation infrastructure | Same as above | [07](07-organizational-knowledge.md) |
| Distributed or remote agent execution infrastructure | Hosts are local; AHP itself supports remote hosts over WebSocket (Documented, checked 2026-11-28), which a later binding could use | [04](04-system-architecture.md) |

**Excluded or deferred by decision (not in PRD 27).** None of these removes a PRD 26 capability.

| Item | Status | Reason | Record |
|---|---|---|---|
| A third, general-purpose workflow editor | Deferred | Reusable workflows are a team's saved dependency layer or a saved plan on the same canvas | [ADR 0011](adr/0011-designer-scope.md) |
| Multi-user review, per-person queues and notifications | Out of scope | Single-user local tool | [RC-13](#rc-13-human-roles-in-a-single-user-tool) |
| macOS- or Linux-specific design | Dropped where needed | Windows first, cross-platform by default | [ADR 0013](adr/0013-platform-policy.md) |
| Marketplace publication | Deferred | Personal and open source first | [Owner constraints](#owner-constraints) |
| Our views in VS Code's Agents window | Not possible | The window does not host extension views | [RC-15](#rc-15-the-agents-window-cannot-host-our-views) |
| VS Code's native cross-session tools for team coordination | Excluded | They bypass our scheduler, limits and isolation | [ADR 0010](adr/0010-mediated-communication.md) |
| Shipping the Copilot SDK fallback in the VSIX | Deferred until needed | Kept passing contract tests; added if AHP fails | [ADR 0001](adr/0001-integration-route.md) |

## Acceptance criteria

The PRD section 30 scenario, broken into checkable steps. The MVP is accepted when AC-01 to AC-38 pass in one scripted run on Windows. Milestone-level acceptance criteria are in [13](13-implementation-plan.md) and the end-to-end test harness in [11](11-testing-strategy.md).

**Set-up.** A clean organization; at least three small, non-sensitive demonstration repositories, one of which contains an integration the target project could reuse; the developer signed in to GitHub. The demonstration fixtures are defined in [11](11-testing-strategy.md).

**How AI steps are checked.** Steps AC-09 to AC-18 describe what the lead agent does. They are checked from structured evidence: the plan payload, the journal of tool calls, and the session's delivery receipt. They are not checked by judging the quality of the model's reasoning.

| ID | Step (PRD 30) | Check | MVP |
|---|---|---|---|
| AC-01 | The developer creates an organization. | The organization has its own organization repository, runtime state directory and GitHub account binding, and is shown as the active organization. | MVP-01 |
| AC-02 | The developer configures its engineering standards. | At least one mandatory standard and one overridable default exist as files in the organization repository and appear, with their level and provenance, in the resolved instructions for a test assignment. | MVP-02 |
| AC-03 | The developer registers several existing projects. | At least three projects appear in the organization's catalog; their local paths are stored only in machine-local configuration; none is visible from another organization. | MVP-03, MVP-01 |
| AC-04 | AI agents analyse the projects and propose structured profiles. | Each project gets a profile proposal from a native Copilot session; each section has an evidence reference or is marked unverified; the repository revision is recorded; no knowledge tool returns the proposal yet. | MVP-04 |
| AC-05 | The developer reviews and approves the profiles. | Review edits are kept; approval commits the profile to the organization repository with revision and verification date; knowledge tools now return it. | MVP-05 |
| AC-06 | The developer creates reusable profiles for an architect, backend engineers, frontend engineers, a test engineer and a reviewer. | Five profiles exist, each a native `.agent.md` with a sidecar, created through the UI without editing files by hand. | MVP-09 |
| AC-07 | The developer assembles them into a persistent team. | The team has the architect as lead, at least two instances of the backend profile and two of the frontend profile, and separate dependency, communication and context-sharing edges; it is unchanged after a VS Code restart. | MVP-10, MVP-11 |
| AC-08 | The developer selects a target project and assigns a substantial objective to the team. | The launch names the organization explicitly; an Execution enters `planning`; the lead's planning session runs in the target project's shared workspace. The objective is chosen so that it needs at least two independent implementation tasks and one dependent task. | MVP-15, MVP-21 |
| AC-09 | The lead reviews relevant organizational standards. | The delivery receipt shows the organization rules delivered to the lead's session, and the plan cites standards by id. | MVP-02 |
| AC-10 | The lead investigates project-specific instructions. | The target repository's native instruction files are present and unmodified in the lead's working directory; the plan cites at least one project-level standard or states that none exists. | MVP-06 |
| AC-11 | The lead discovers related projects. | The journal records project search and profile tool calls by the lead, all scoped to the active organization. | MVP-07 |
| AC-12 | The lead identifies reusable implementations. | The plan names at least one reuse candidate in another registered project, with a reference returned by our tools. | MVP-07, MVP-08 |
| AC-13 | The lead evaluates existing integrations. | For each reuse candidate the plan records adopt or reject and why, citing reference or knowledge tool results. | MVP-08 |
| AC-14 | The lead proposes an architecture. | The plan proposal contains an architecture section. | MVP-15 |
| AC-15 | The lead defines implementation tasks. | The plan proposal passes schema validation; every task has instructions, a workspace and a modification scope. | MVP-15 |
| AC-16 | The lead identifies dependencies. | Dependencies are execution edges with a dependency level, and the coordinator accepted the graph as acyclic. | MVP-18 |
| AC-17 | The lead assigns appropriate team members. | Every task's assignee is an existing team member or a human; any extra agent the lead asks for appears as a request, not as a created agent. | MVP-15 |
| AC-18 | The lead establishes acceptance criteria. | Every task carries at least one acceptance criterion and a validation requirement. | MVP-35 |
| AC-19 | The developer reviews and modifies the plan. | At least one edit to a task, an assignee or a dependency, plus one added approval gate or human task, produces a new plan version; each element shows whether the lead, the developer or policy created it; mandatory gates cannot be removed. | MVP-14, MVP-23 |
| AC-20 | After approval, the application starts eligible tasks. | The plan approval is journaled before the first dispatch; only tasks whose dependencies are satisfied are dispatched. | MVP-18 |
| AC-21 | Independent implementation tasks run concurrently in appropriate workspaces. | At least two sessions are in progress at the same time, each in its own worktree on its own task branch; no concurrency cap is exceeded. | MVP-17, MVP-22 |
| AC-22 | Agents communicate where permitted. | A message along a permitted relationship is delivered and logged with sender, receiver, task, time and status; one along a relationship that is not permitted is refused and logged. | MVP-19 |
| AC-23 | Agents transfer relevant context and artifacts. | The dependent task's worktree contains the predecessor commits before its session starts; a handoff manifest is recorded and retrievable by the dependent agent. | MVP-20 |
| AC-24 | Dependent tasks begin only when their prerequisites are satisfied. | No dependent dispatch in the journal precedes the point where its predecessors met their dependency level. | MVP-16, MVP-18 |
| AC-25 | During execution the developer observes activity. | The dashboard shows each task's state dimensions and each session's actual status, with no progress percentage. | MVP-24 |
| AC-26 | The developer responds to questions. | An agent's question appears as an intervention request; the answer reaches the same session and its turn continues. | MVP-25 |
| AC-27 | The developer submits follow-up instructions. | At least two follow-ups, one queued and one steering, reach the same session. | MVP-25 |
| AC-28 | The developer opens native Copilot interactions where supported. | Either the session opens in native chat, the task enters `human_driving` and we send no turns until hand-back; or the product shows the limitation and opens the worktree instead. The run records which path applied. | MVP-28 |
| AC-29 | The developer modifies code manually. | Take over stops our turns; manual commits in the worktree are detected at hand-back and reported to the agent, which then reviews or continues. | MVP-27 |
| AC-30 | The developer approves or rejects proposed actions. | One tool confirmation is approved and another denied with a reason from our UI, and the harness applies both. | MVP-26 |
| AC-31 | The developer redirects or cancels work. | A steering message changes a running task; cancelling another task ends its turn; that task's dependents stay blocked with a reason and are not cancelled automatically. | MVP-26 |
| AC-32 | Completed implementation work is reviewed and validated. | A task reaches `reported_done` only after a schema-valid report and our checks; its validation commands run and record the result; a reviewer agent's verdict, if any, is labelled judgement. | MVP-35 |
| AC-33 | The developer accepts or rejects the resulting changes. | Acceptance and rejection are recorded with time and task id; integration into the execution's integration branch happens only after approval; the developer's own branches are untouched. | MVP-35 |
| AC-34 | Agents propose additions or corrections to knowledge. | At least one proposal is created through our tool, with provenance (project, assignment, revision, sources) filled from the session; a proposal containing a seeded secret is blocked. | MVP-32, MVP-34 |
| AC-35 | The developer reviews and approves appropriate proposals. | Approval writes exactly one commit to the organization repository and rejection writes none; unapproved proposals are never returned to other sessions. | MVP-33, MVP-31 |
| AC-36 | The same team is assigned to a different project. | The team needs no change (no diff in its files in the organization repository) and a new execution starts on another registered project. | MVP-10 |
| AC-37 | The team discovers and reuses the approved knowledge without the original conversation history. | A new session in the second project retrieves the approved item through our knowledge tools; no transcript from the first execution is given to it. | MVP-31, MVP-07 |
| AC-38 | The product behaves like a persistent, organization-aware team. | AC-01 to AC-37 pass in one run; the first execution remains browsable in history; a coordinator restart during the first execution caused no duplicated turn and no lost report. | MVP-29, MVP-30 |

MVP capabilities that the scenario touches only lightly (MVP-12 individual assignments, MVP-13 manual group assignments, MVP-14 assisted planning as distinct from delegation) are accepted at milestone level in [13](13-implementation-plan.md).

## Owner constraints

Recorded from the product owner on 2026-11-28, changed or added on 2026-11-29 where dated ([README](README.md#owner-constraints)), with what each means for the requirements.

| Constraint | Effect on the requirements |
|---|---|
| Personal / open-source first; a Marketplace release only if the product proves out. | Nothing may depend on proposed VS Code APIs, which should not be used in published extensions (Documented, checked 2026-11-28; [02](02-technical-research.md#current-vs-code-capabilities)); Marketplace publication is deferred, and distribution first needs the owner's decision on the VS Code Server licence ([00](00-overview-and-decisions.md#needs-you)). |
| Windows is designed for and fully tested. Cross-platform by default; never macOS- or Linux-specific design; drop those platforms where they would need it. | Acceptance runs on Windows; paths in [README](README.md#canonical-names); [ADR 0013](adr/0013-platform-policy.md). |
| Copilot access for testing: one personal GitHub account on Copilot Pro; the job's Enterprise seat is never used for testing; enterprise behaviour is a product goal (changed 2026-11-29; until then an individual plan and an Enterprise seat). | Enterprise compatibility and restrictions (PRD 5, 21.1) stay requirements, but the proof of concept cannot verify them: M0-02 and the enterprise part of M0-24 end it "Requiring further investigation" and are classified by the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) when the owner brings the tool to the job; propagation of a changed policy needs policy admin rights even then ([03](03-capability-feasibility-matrix.md)). |
| Licence: GNU AGPL v3, the owner's choice (2026-11-29). | The project's own licence; the SPDX identifier (`AGPL-3.0-only` or `AGPL-3.0-or-later`) is the owner's to choose ([00](00-overview-and-decisions.md#needs-you)); dependency licences are in [02](02-technical-research.md#software-licences). |
| The repository is public on GitHub (2026-11-29); agents and operators never commit, push or change branches. | Nothing committed may hold tokens or personal identifiers; proof-of-concept evidence is scrubbed and scanned before the orchestrator commits it ([12](12-proof-of-concept-plan.md)). |
| Solo developer working with AI coding agents. No remote backend. | Single-user product ([RC-13](#rc-13-human-roles-in-a-single-user-tool)); the 35-capability MVP is a schedule risk, handled in [13](13-implementation-plan.md). |
| Design decisions delegated (after approving the plan). | Every decision is made and recorded with its trade-off and alternative, and stays open to review. The one decision the PRD says needs explicit approval, the built-in host binding, leads the review list ([ADR 0002](adr/0002-built-in-host-binding.md)). |

## Requirements challenged

PRD section 2 asks for impractical or unsupported requirements to be challenged openly. Each entry below gives what the PRD says, the problem found, the decision taken, and what is kept. The entries merge the challenges in `research-notes/design-report.md` section 10 (DR 10.n) and `research-notes/approved-plan.md` section 3 (AP 3.n), which overlap; each entry names its sources. Two owner rulings recorded in [README](README.md#refinements-since-the-approved-plan) replace the plan's wording on designer scope and the built-in host. None of these entries shrinks the MVP: all 35 capabilities remain.

### RC-01 Native session integration is not a supported mechanism

*Sources:* DR 10.1, AP 3.1, built-in host ruling (README refinement 9).

- **PRD says (22.2, 14.2):** investigate supported integration with native Copilot sessions first, then AHP, then the Copilot SDK, then other documented mechanisms; prefer managing the very sessions native VS Code uses; do not rely on undocumented internals without documenting the risks and obtaining approval.
- **Problem:** VS Code has no stable extension API that creates, lists, observes or steers Copilot sessions (Unsupported, checked 2026-11-28); the session APIs are proposed and allowlisted (Experimental, checked 2026-11-28; [02](02-technical-research.md#copilot-integration-mechanisms)). The sessions native chat uses live in VS Code's built-in agent host, which an external client can reach only through a local endpoint described in a design note in the VS Code source with no stability statement (Documented, source only, checked 2026-11-28).
- **Decision:** the primary route is an AHP client on a dedicated agent host started with the documented `code agent host` command, with the Copilot SDK as the fallback behind the same provider port ([ADR 0001](adr/0001-integration-route.md)). The binding to the built-in host ships as opt-in, off by default and labelled experimental, and the proof of concept tests it ([ADR 0002](adr/0002-built-in-host-binding.md)). This is the one decision the PRD says needs explicit owner approval, so it leads the review list.
- **Kept:** MVP-28. Our sessions run in the same Copilot harness native chat uses, VS Code can attach to our host (tested in E7), and typing in native chat is treated as a takeover (README refinement 3). If neither binding allows native continuation, the alternative (open the worktree, start a new native conversation, no history transfer assumed) is shown in place as a limitation.

### RC-02 Milestone order

*Sources:* DR 10.2, AP 3.2.

- **PRD says (28):** worktree lifecycle, dependency-aware handoffs, developer intervention, execution recovery and native interoperability are completed in Milestone 6; organizational knowledge in Milestone 5.
- **Problem:** the Milestone 3 and 4 demonstrations need worktrees and code handoffs; idempotent dispatch decides the Milestone 1 journal format; the organization repository and knowledge store are the product's identity but would start last.
- **Decision:** build the mechanisms in Milestones 1, 3 and 4 and leave hardening in Milestone 6; start the organization repository format and knowledge store in Milestone 2 ([ADR 0012](adr/0012-milestone-order.md), plan in [13](13-implementation-plan.md)).
- **Kept:** every PRD milestone deliverable; Milestone 6 still validates the complete MVP scenario.

### RC-03 Depth allocation against first-party overlap

*Sources:* DR 10.3, AP 3.9.

- **PRD says (26, 4.1):** a basic interface for parallel sessions is not sufficient; monitoring, parallel execution and intervention are the extension's job.
- **Problem:** parallel-session dashboards, approvals, worktree isolation and goal decomposition now exist first-party (Documented, some parts Experimental, checked 2026-11-28; [02](02-technical-research.md#existing-tools-and-overlap)).
- **Decision:** keep session monitoring thin (status, quick reply, open in native chat) and spend design depth on persistent teams across projects, locally held organization knowledge isolated between organizations, cross-project discovery, and the four separate completion stages ([08](08-user-experience.md), [13](13-implementation-plan.md)).
- **Kept:** every capability, including MVP-17 and MVP-24. Only the allocation of effort changes.

### RC-04 Visual designer scope

*Sources:* DR 10.4, AP 3.3, designer scope ruling (README refinement 8), which replaces both.

- **PRD says (11, 26):** a graphical, node-based team designer with members, lead, communication, dependency and context-sharing relationships, parallel opportunities, approval gates, human tasks, workspace strategies, save and reuse; MVP-11 "Visual team configuration".
- **Problem:** the design report proposed a form editor with a relationship graph and a read-only plan graph; the plan proposed a team canvas, a plan editor and no separate workflow designer. Both narrowed PRD 11 more than the owner accepted.
- **Decision:** the node-based team designer is in the MVP in full: nodes for agent members, human participants and approval gates; three separately styled edge kinds for execution dependencies, communication and context sharing; lead designation; workspace strategy per member; save and reuse. The plan editor for an execution reuses the same canvas component, with dependencies edited on the graph and task details in a side form. Left out of the MVP: a third, general-purpose workflow editor; a reusable workflow is a team's saved dependency layer or a saved plan ([ADR 0011](adr/0011-designer-scope.md)).
- **Kept:** every PRD 11 bullet and MVP-11 in full; workflow coordination (PRD 12.2) through saved dependency layers and plans.

### RC-05 Native delegation and cross-session tools

*Sources:* DR 10.5, AP 3.4.

- **PRD says (12.3, 15.3):** where possible, leverage native harness delegation and cross-session communication; avoid unrestricted cross-session capabilities that could reach unrelated projects or organizations.
- **Problem:** VS Code's agent host offers session tools to agents (create a session, send a message and others). They belong to VS Code's host, not to AHP; each message to another session asks the user for confirmation; and the protocol records no parent-child relationship between sessions (Documented, checked 2026-11-28; [02](02-technical-research.md#cross-session-communication)). Used for team coordination, they would bypass our scheduler, limits and organization isolation.
- **Decision:** exclude them for team coordination. Agents talk through our `message_teammate` tool, delivered as queued messages with provenance, and the lead proposes plans through `propose_plan` and never creates sessions ([ADR 0010](adr/0010-mediated-communication.md)). Native subagents inside a single task remain available.
- **Kept:** MVP-15 and MVP-19, with the topology enforced by our code.

### RC-06 Approvals from our UI are not exclusive

*Sources:* DR 10.6, README refinements 4 and 5.

- **PRD says (17.2, 4.2):** developers can approve or deny agent actions where supported.
- **Problem:** any client attached to a session can answer a tool confirmation (Documented, checked 2026-11-28), and the specification does not say who wins; the first accepted answer appears to (Unverified, inference from the spec, checked 2026-11-28). An agent with a shell running as the same user could read the host's connection token, which sits in an owner-readable discovery file, and approve its own calls ([10](10-security-and-enterprise.md)).
- **Decision:** approvals in our dashboard are a convenience, not a control boundary. Hard limits go into harness configuration (permission rules, sandbox, approval mode with manual as the default), and our automation never chooses a standing grant ([10](10-security-and-enterprise.md), [ADR 0009](adr/0009-instruction-delivery.md)).
- **Kept:** approve and deny from the dashboard (MVP-26), shown with its enforcement class.

### RC-07 Per-agent model and persistent instructions are per message

*Sources:* DR 10.7, README refinements 1 to 3.

- **PRD says (9.1, 6.3, 7.2):** a profile defines its model and persistent instructions, applied at the appropriate points in execution.
- **Problem:** in AHP the model and the custom agent are chosen per message, and there is no system-prompt field (Documented, checked 2026-11-28; [02](02-technical-research.md#agent-host-protocol)). A follow-up typed in native chat may therefore run with the user's model picker and without our agent.
- **Decision:** the profile's model and role agent are set on every turn we send. Mandatory organization rules go into an instructions file in the worktree that loads on every turn. The model actually used is recorded per turn from usage reports. Native interaction is a takeover ([ADR 0009](adr/0009-instruction-delivery.md), [07](07-organizational-knowledge.md)).
- **Kept:** MVP-02 and MVP-09. The UI says that native follow-ups may use a different model or agent.

### RC-08 Communication and workspace restrictions are not guaranteed against a shell

*Sources:* DR 10.8; the enforcement table in AP section 2.

- **PRD says (15.3, 21.3):** investigate enforceable restrictions on filesystem, repositories, file changes, terminal, network, tools, cross-session communication and agent creation; label what cannot be enforced as advisory; validate changes against modification scopes.
- **Problem:** an agent with a shell running as the user can read and write outside its workspace, use shared files as a side channel, and reach other repositories. Confinement needs the harness sandbox, whose behaviour on Windows is Unverified (checked 2026-11-28).
- **Decision:** every control carries one of the four enforcement classes in [README](README.md#enforcement-classes), in the documents and the UI; no lock icon on an advisory control. Writes outside a task's scope are checked after the fact and block the next step ([ADR 0009](adr/0009-instruction-delivery.md); enforcement table in [10](10-security-and-enterprise.md)).
- **Kept:** every control the PRD lists exists; only its guarantee is stated honestly.

### RC-09 Conflict detection between instruction layers

*Sources:* DR 10.9, AP 3.6.

- **PRD says (7.2):** identify conflicting requirements where practical rather than silently combining them.
- **Problem:** contradictions in free text cannot be detected reliably.
- **Decision:** the instruction resolver detects conflicts only on declared topic keys; a lower layer that overrides a mandatory key is dropped and the drop is shown. The product never claims to detect contradictions in prose ([07](07-organizational-knowledge.md), [ADR 0009](adr/0009-instruction-delivery.md)).
- **Kept:** explicit precedence, non-overridable mandatory rules, and a visible conflict report.

### RC-10 Organizations versus GitHub accounts

*Sources:* DR 10.10, AP 3.5.

- **PRD says (6.1, 21.1, 21.2):** several organizations, isolated including credentials, using existing Copilot authentication.
- **Problem:** separate organizations often mean separate GitHub identities and Copilot plans, such as a personal plan and a corporate seat; the PRD does not tie an organization to an account.
- **Account kinds (the owner, 2026-11-29):** Both kinds of account are supported, an individual plan and an enterprise seat, so that the tool can be built against a personal plan and then used on an enterprise seat (the owner, 2026-11-29). A machine or an organization is bound to one account and is never switched silently: changing the account is an explicit act, journaled, and the UI names the account the binding expects.
- **Decision:** each organization has one AccountBinding; dispatch is refused when the signed-in account does not match; each organization gets its own dedicated agent host with its own data folder, even when two organizations use the same GitHub account, so session discovery is isolated between organizations by construction ([ADR 0014](adr/0014-account-binding.md)). One host per GitHub account, as the approved plan said, was rejected: organizations sharing an account would then share a session registry.
- **Kept:** MVP-01; this adds a requirement and removes none. The proof of concept exercises the binding with one personal account and two organizations (E2); a second account and a pooled plan are first tested by the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check).

### RC-11 Evidence for AI-generated project profiles

*Sources:* DR 10.11, AP 3.7.

- **PRD says (7.6):** generated profiles are reviewable and editable and keep source references, revisions and dates.
- **Problem:** an analysis agent can produce plausible claims the repository does not support.
- **Decision:** each profile section carries an evidence reference or is marked unverified ([07](07-organizational-knowledge.md)).
- **Kept:** MVP-04 and MVP-05, with a stricter review aid.

### RC-12 Usage and credit reporting

*Sources:* DR 10.12, AP 3.8.

- **PRD says (17.3):** investigate consumption data; never present estimates as authoritative billing.
- **Problem:** AHP reports token counts only, with no cost or credit field; credit budgets and cost multipliers exist only on the Copilot SDK route (Documented, checked 2026-11-28; [02](02-technical-research.md#licensing)). Since run `20261129T202203Z-P0-9` it is known that the 1.148.0 VS Code host adds fields of its own in the protocol's `_meta` of each `chat/usage` ("provider-specific metadata"): a `cost` per model call, `copilotUsage.totalNanoAiu` and `quotaSnapshots` with the plan's premium entitlement and the share used (Verified by run). They are host-specific, not protocol fields, may change with any VS Code release, and their unit against billed credits is Unverified.
- **Decision:** show provider-reported counters only and never cost figures ([06](06-execution-and-orchestration.md), [08](08-user-experience.md)). Where a host reports the `_meta` extras, they may be shown as host-reported counters (for example "premium requests used: 12 of 1,500, as reported by the host"), never converted into money and never relied on for limits; the proof of concept uses them only for its own budget gate ([12](12-proof-of-concept-plan.md#credits)).
- **Kept:** concurrency, retry and execution limits, enforced by our code. Detailed consumption reporting is already deferred by PRD 27.

### RC-13 Human roles in a single-user tool

*Sources:* DR 10.13, AP 3.10 (second part).

- **PRD says (19, 4.2):** humans are first-class participants in decisions, implementation, testing, security approval, review, acceptance and integration approval.
- **Problem:** the product is a local single-user tool without a backend or user accounts, so there is no one else to route work to inside it.
- **Decision:** one interactive user per installation completes human tasks and approval gates; the reviewer of a decision is the Git identity recorded with it; multi-user review is out of scope ([06](06-execution-and-orchestration.md)).
- **Kept:** MVP-23 in the form PRD 19 itself allows for the MVP (manually completed tasks and approval gates).

### RC-14 Visual Studio reuse boundary

*Sources:* DR 10.14.

- **PRD says (25):** maximize reuse of domain, orchestration, configuration, knowledge, providers, persistence and web UI; investigate Visual Studio through supported extensibility and WebView2.
- **Problem:** research found no Visual Studio extensibility API for driving Copilot agent sessions (Unverified: none found, checked 2026-11-28; [02](02-technical-research.md#other-harnesses-and-portability)), and sharing an in-process TypeScript core with Visual Studio would mean hosting Node inside it.
- **Decision:** the reuse boundary is the coordinator process, which a Visual Studio or desktop UI would join as another pipe client, plus the web UI hosted in WebView2 ([ADR 0003](adr/0003-coordinator-process.md), [04](04-system-architecture.md)).
- **Kept:** PRD 25 as written: no Visual Studio work in the MVP.

### RC-15 The Agents window cannot host our views

*Sources:* DR 10.15, AP 3.10 (first part).

- **PRD says (20.1, 20.3):** an activity bar entry, sidebar navigation and editor-tab webviews.
- **Problem:** VS Code's Agents window has no Activity Bar and its sidebar hosts only its own session views; extension code runs there only with an explicit declaration, an allowlist entry or a user override (Documented, checked 2026-11-28; [02](02-technical-research.md#current-vs-code-capabilities)).
- **Decision:** our UI lives in regular VS Code windows only ([08](08-user-experience.md)).
- **Kept:** every PRD 20 requirement, in editor windows.

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| `MVP-01` to `MVP-35` and `M0-01` to `M0-24` follow the PRD's order and wording exactly. | Ids do not group by area or milestone. | Area-prefixed ids. |
| Functional requirements use the PRD section number as their reference, with no separate requirement ids. | A section with several rows is referenced as a whole. | Ids such as `FR-7.2-a`. |
| Use cases `UC-01` to `UC-19` come only from PRD 12, 13, 14 and 30; UC-03 and UC-07 both cover lead delegation, from the coordination and the assignment side. | Some overlap between use cases. | Merge them into one use case. |
| The PRD 30 scenario is split into 38 steps, one per checkable action; the lead's ten activities each get a step checked from structured evidence. | AI quality is not judged by the acceptance run. | Fewer, coarser steps checked by a human reviewer. |
| "Several existing projects" in PRD 30 means at least three; the demonstration fixtures include one reusable integration. | Fixtures must be built deliberately. | Two projects, or real repositories. |
| The acceptance team has five profiles and seven members: architect as lead, two backend instances, two frontend instances, a test engineer and a reviewer. | Larger team than the plan may use; caps keep cost bounded. | One instance per profile. |
| AC-38 adds a coordinator restart during the scenario to cover MVP-29 and MVP-30, which PRD 30 does not name. | The run is longer and harder to script. | Leave recovery to milestone-level tests only. |
| Challenges from the design report and the approved plan are merged into 15 entries (`RC-01` to `RC-15`), each naming its sources. | A reader must follow the source tags to see the original numbering. | 25 entries, with duplicates. |
| Four human roles and five agent roles; the product has a single interactive user. | No multi-user workflows. | Per-person roles and permissions. |
| Deferred items are split into PRD 27 items and items deferred or excluded by decision. | One more table. | Mix them in one list. |
| The working name co-team is used for the product; "AI Engineering Team Manager" is noted once. | Two names in circulation. | Use only the PRD's name. |
| Enterprise compatibility (M0-02) and enterprise restrictions (M0-24) stay in scope although the proof of concept, which uses no Enterprise seat, cannot verify them; the enterprise readiness check classifies them later. | Milestone 0 closes with two capabilities open, and corporate use carries the "policy parity unverified" caveat until then. | Drop enterprise support from the MVP until the tool reaches the job. |

## Open until the proof of concept

| Open question | Evidence or action needed | Default assumed meanwhile |
|---|---|---|
| Is MVP-28 met by continuing our sessions in native chat, or by the open-worktree alternative? | E7 native chat interoperability ([12](12-proof-of-concept-plan.md)). | The takeover form described in RC-01; AC-28 accepts either path and records which applied. |
| Do role agents and organization rules reach sessions on a dedicated host? | E1 and E8. | Generated files in the worktree are the delivery path (README refinement 1); if they fail, the Copilot SDK fallback. |
| Does a host we start enforce an Enterprise seat's managed settings? | Not testable in the proof of concept (the job's Enterprise seat is never used for testing). The [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) compares a dedicated host with the built-in host on the job's seat when the owner brings the tool to the job; full propagation needs a policy administrator, which the owner is not. | Unverified: Enterprise-bound organizations show "policy parity unverified" until the enterprise readiness check's comparison passes; if it shows a gap, Enterprise-bound organizations use the built-in host binding or are blocked, never silently moved to the SDK. |
| Can the AC run afford seven concurrent members on the personal Pro plan? | E4 concurrency and credit use. | Concurrency cap of two to three for the acceptance run; the lead may leave members idle. |
| Owner actions before any experiment. | Sign in with the personal Copilot Pro account and give the runner its login; the VS Code Server licence terms were accepted for the proof of concept on 2026-11-29 ([00](00-overview-and-decisions.md#needs-you)). VS Code was updated to 1.148.0 on 2026-11-29. | None: the experiments cannot start without them. |
