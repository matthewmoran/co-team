# Domain and persistence

This document defines co-team's domain entities and their fields, the file formats of the organization repository and the machine-local configuration, the runtime journal and its event catalogue, and how all of it is versioned, migrated, isolated between organizations and retained. Other documents refer to entities, fields and events by the names chosen here. State transitions and scheduling rules are in [06-execution-and-orchestration.md](06-execution-and-orchestration.md), knowledge lifecycle and instruction precedence in [07-organizational-knowledge.md](07-organizational-knowledge.md), worktree mechanics in [09-git-and-workspaces.md](09-git-and-workspaces.md), and the security analysis of what is stored in [10-security-and-enterprise.md](10-security-and-enterprise.md).

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

All JSON, YAML and TypeScript in this document is illustrative: it fixes field names and meaning, not exact syntax.

## Domain entities

### Categories and storage tiers

PRD 6 asks the architecture to distinguish reusable configuration, persistent organizational knowledge and runtime execution state. Every entity belongs to exactly one category and lives in one storage tier.

| Category | Meaning | Changes by |
|---|---|---|
| **Configuration** | How work is done: organizations, projects, agents, teams, workflows, standards, policies. Reusable and shared | A human edit, committed to the organization repository |
| **Local configuration** | Machine-specific settings: paths, the GitHub account per organization, preferences. Never shared | A human edit, written to the machine-local file |
| **Knowledge** | What is known about the world: approved project profiles and knowledge items | Approval of a proposal, committed to the organization repository |
| **Runtime state** | What happened and is happening: assignments, executions, tasks, sessions, decisions, proposals | Journal events written by the coordinator |

| Tier | Location | Holds |
|---|---|---|
| Organization repository | One Git repository per organization, at a path the user chooses | Configuration and approved knowledge ([ADR 0006](adr/0006-organization-repository.md)) |
| Machine-local configuration | `%LOCALAPPDATA%\co-team\config.json` | Local configuration |
| Runtime state | `%LOCALAPPDATA%\co-team\state\orgs\<orgId>\` | Runtime state ([ADR 0005](adr/0005-runtime-persistence.md)) |

Conversation history is a fourth store that is not ours: the harness keeps it, and it stays authoritative for conversation and execution inside a session (PRD 6.8).

| Entity | Category | Tier | Stored as |
|---|---|---|---|
| Organization | Configuration | Organization repository | `org.json` |
| AccountBinding | Local configuration | Machine-local | `config.json`, `organizations[].account` |
| Project | Configuration (paths: local configuration) | Organization repository; local paths in machine-local | `projects/<id>/project.json`; `config.json` path map |
| ProjectProfile | Knowledge | Organization repository (approved only) | `projects/<id>/profile.md` |
| Standard | Configuration | Organization repository | `standards/<id>.md` |
| KnowledgeItem | Knowledge | Organization repository | `knowledge/org/<id>.md`, `knowledge/projects/<projectId>/<id>.md` |
| KnowledgeProposal | Runtime state | Runtime | Journal events plus `artifacts\proposals\<id>.md` |
| AgentProfile | Configuration | Organization repository | `agents/<id>.agent.md` (native) plus `agents/<id>.coteam.json` (sidecar) |
| Team | Configuration | Organization repository | `teams/<id>.json` |
| TeamMember | Configuration | Organization repository | Inside `teams/<id>.json` |
| Workflow | Configuration | Organization repository | `workflows/<id>.json` |
| Assignment | Runtime state | Runtime | Journal |
| Plan | Runtime state | Runtime | Journal |
| Execution | Runtime state | Runtime | Journal |
| Task | Runtime state | Runtime | Journal |
| Attempt | Runtime state | Runtime | Journal |
| Session | Runtime state (our record; the conversation is the harness's) | Runtime | Journal plus `checkpoints\sessions.json` |
| Workspace | Runtime state | Runtime, plus the worktree in Git | Journal |
| Handoff | Runtime state | Runtime, plus commits in Git | Journal plus `artifacts\<executionId>\handoffs\` |
| Gate | Runtime state (templates are configuration) | Runtime; templates in team, workflow and policy files | Journal |
| Approval | Runtime state | Runtime | The `approval` object embedded in decision events |
| Message | Runtime state | Runtime | Journal |
| DeliveryReceipt | Runtime state | Runtime | Journal |

One more file kind is configuration but not a domain entity: the **policy file** (`policies/<id>.json`), which holds the organization's shared approval and execution policies (PRD 24.1).

### Field conventions

| Convention | Rule |
|---|---|
| Organization ids and runtime ids | UUID v4, lowercase. Random, so any six-character prefix is uniformly distributed; [09](09-git-and-workspaces.md) derives `exec6` from the execution id |
| Configuration ids | Slugs matching `^[a-z0-9][a-z0-9-]{0,47}$`, unique per kind within an organization, equal to the file name stem, immutable. `name` is the editable display name |
| Member, task and gate keys | Slugs unique within their team or execution |
| Rule ids and topic keys | Rule ids such as `LOG-1`, unique within the organization. Topic keys are dotted lowercase names such as `logging.format`, registered in `topics.json` ([07](07-organizational-knowledge.md#engineering-standards)) |
| Enumerated values owned elsewhere | Task, gate, message and assignment states come from [06](06-execution-and-orchestration.md); knowledge levels, categories and proposal states from [07](07-organizational-knowledge.md); workspace strategies and states from [09](09-git-and-workspaces.md). This document carries them verbatim |
| Timestamps | ISO 8601 UTC with milliseconds |
| Actor | `{kind: 'human', gitName, gitEmail, osUser}`, `{kind: 'agent', attemptId, memberId}`, `{kind: 'coordinator'}` or `{kind: 'policy', policyId}`. A single local user: "human" is the Git identity of the organization repository, not an authenticated identity |
| File header | Every file we own has `kind` and `schema` (an integer). Markdown files carry them in YAML frontmatter |
| Enforcement class values | `ours`, `harness`, `after-the-fact`, `advisory`, `not-delivered` ([README](README.md#enforcement-classes)) |

### Organization

Configuration. `org.json` at the root of the organization repository. The organization "contains or references" (PRD 6.1): standards (`standards/`), knowledge (`knowledge/`), projects (`projects/`), shared libraries and components and approved patterns (knowledge items of those categories, and project profile sections), agent profiles (`agents/`), teams (`teams/`), organizational configuration (`org.json`) and governance policies (`policies/`).

| Field | Type | Notes |
|---|---|---|
| `kind`, `schema` | `"organization"`, integer | |
| `layout` | integer | Version of the repository's directory layout ([Versioning](#versioning)) |
| `id` | UUID | Also the name of the runtime state directory |
| `name`, `description` | string | |
| `createdAt` | timestamp | |
| `expectedAccount` | `{githubHost, loginHint?}`, optional | Pre-selects the account when a user binds this organization. Not an enforcement; the binding is |
| `defaults` | `{workspaceStrategy, model?}` | Organization-wide defaults, overridable by teams and assignments within policy |

### AccountBinding

Local configuration. One per organization on each machine, in `config.json` ([ADR 0014](adr/0014-account-binding.md)); each organization's binding has its own dedicated agent host. Both kinds of account are supported, an individual plan and an enterprise seat, so that the tool can be built against a personal plan and then used on an enterprise seat (the owner, 2026-11-29). A machine or an organization is bound to one account and is never switched silently: changing the account is an explicit act, journaled, and the UI names the account the binding expects. A changed `accountId` is a new binding, recorded as such, never an edit in place. The coordinator refuses to dispatch when the host's account does not match the binding (C-54 in [10](10-security-and-enterprise.md#copilot-sign-in)): when the token the host was authenticated with does not belong to this account, or when a VS Code window signed in with another account is attached to the organization's host, because VS Code pushes that window's credentials to the host (C-66).

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | The binding id; part of the provider id and the host's directory names |
| `orgId` | UUID | |
| `githubHost` | string | `github.com` in the MVP |
| `accountId`, `accountLabel` | string | As reported by VS Code's GitHub sign-in |
| `kind` | `"dedicated"` \| `"builtIn"` \| `"sdk"` | Which binding ([04](04-system-architecture.md#bindings)); `builtIn` only when the experimental setting is on |
| `boundAt` | timestamp | |

Derived, not stored: `providerId`, for example `ahp:copilot@dedicated/<id>`. Live status is runtime state, recorded by `BindingStatusChanged` and held in the projection as the binding's host record:

| Runtime field | Values | Notes |
|---|---|---|
| `status` | `connected`, `auth_required` (shown as "sign-in needed"), `account_mismatch` (shown as "account mismatch"), `blocked` (by policy), `unavailable`, `unknown` | Admission on the binding runs only while `connected` |
| `authenticatedAccountId` | string, optional | The account whose token the host connection was last authenticated with |
| `mismatch` | `{source: "host-token" \| "attached-window", accountLabel, windowId?}`, optional | Set with `account_mismatch`: the host was authenticated with another account, or a window signed in with another account reports that it is attached to this host. Cleared when that window signs in with the bound account or the attach entry is removed |

The token itself is never stored: it is held in memory only, so after a coordinator restart with no window connected the status is `auth_required` until a window supplies the token ([10](10-security-and-enterprise.md#copilot-sign-in), [06](06-execution-and-orchestration.md#recovery)).

### Project

Configuration, with machine paths in local configuration. A project may be known to the organization while no repository is available locally (PRD 7.4): its profile and knowledge are served, and reference excerpts are not.

| Field | Type | Notes |
|---|---|---|
| `kind`, `schema`, `id`, `name`, `description` | | |
| `type` | `"application"` \| `"service"` \| `"library"` \| `"tool"` \| `"infrastructure"` \| `"documentation"` | The catalog's project types ([07](07-organizational-knowledge.md#project-catalog)) |
| `tags` | string[] | Used by standards' `appliesTo` and policy gates |
| `repositories` | `[{id, remoteUrl?, defaultBranch, primary}]` | One or more; `id` is a slug |
| `referenceAccess` | `"catalog-and-excerpts"` (default) \| `"catalog-only"` \| `"restricted"` | How other projects' agents may read it. `restricted` excludes it from cross-project discovery ([10](10-security-and-enterprise.md#sensitive-information-handling)) |
| `restrictedPaths` | string[] | Globs `read_reference` never serves, in addition to the policy's denied paths ([07](07-organizational-knowledge.md#read_reference)) |
| `ruleOverrides` | Rule[] (level `default` only) | Layer 4b, declared project overrides of organization defaults ([07](07-organizational-knowledge.md#the-six-layers)); Rule shape under [Standard](#standard) |
| `validation.commands` | `[{name, run, cwd?, timeoutSeconds}]` | The approved list of validation commands: named and human-authored. Teams, agent profiles and plans refer to them by name only, and an agent can never supply command text ([10](10-security-and-enterprise.md) C-16) |
| `setup` | `{script?, copyIgnored[], timeoutSeconds}` | Environment setup inputs; `timeoutSeconds` defaults to 600. The script is read from the project's default branch, never from a task branch; the coordinator sets `COTEAM_WORKTREE`, `COTEAM_TASK` and `COTEAM_PORT_OFFSET`, whose names are fixed ([09](09-git-and-workspaces.md#environment-setup)) |
| `workspace.defaultStrategy` | workspace strategy | One of the six values in [09](09-git-and-workspaces.md#workspace-strategies) |

Local: `config.json` maps `projects[<projectId>].repositories[<repoId>]` to a canonical path ([Organizational isolation](#organizational-isolation)), and holds the machine-local part of setup (`projects[<projectId>].setup`: environment variable values and an alternative interpreter).

### ProjectProfile

Knowledge. Only approved profiles are in the organization repository. A generated or updated profile is a KnowledgeProposal until a human approves it (PRD 7.6), and tools never return it before then.

| Field (frontmatter) | Type | Notes |
|---|---|---|
| `kind`, `schema`, `projectId` | | |
| `version` | integer | Increases with every approved change ([07](07-organizational-knowledge.md#provenance)) |
| `sourceRevisions` | `{<repoId>: sha}` | The revisions the profile describes |
| `generatedBy` | `{executionId, attemptId, agentProfileId}`, optional | When produced by AI-assisted analysis |
| `verifiedAt`, `verifiedBy` | timestamp, Git identity | The latest section verification |
| `sections` | `{<sectionKey>: {assurance, evidence[], structured?, version, verifiedAt, verifiedRevision, verifiedBy}}` | `assurance`: `verified` or `unverified` ([07](07-organizational-knowledge.md#project-profiles)); `evidence`: `[{repoId, path, revision, lines?: [start, end]}]`; `structured`: the section's search fields listed in 07. A section without valid evidence is `unverified`. Only approved sections are in the file; a section not yet approved exists only in a proposal |

The body has one `##` heading per section key, covering the PRD 7.5 list: `identity`, `business-purpose`, `capabilities`, `technology-stack`, `architecture`, `boundaries`, `inputs`, `outputs`, `api-contracts`, `events`, `file-interfaces`, `internal-integrations`, `external-integrations`, `dependencies`, `data-ownership`, `authentication`, `infrastructure`, `shared-libraries`, `reusable-components`, `architectural-decisions`, `approved-patterns`, `limitations`, `documentation`, `repository-references`.

### Standard

Configuration: prescriptive rules. A standard is a list of rules; the rule is the unit the instruction resolver works on, and conflict detection works only on rules that declare a topic key ([07](07-organizational-knowledge.md#engineering-standards)).

| Field (frontmatter) | Type | Notes |
|---|---|---|
| `kind`, `schema`, `id`, `title` | | |
| `version` | integer | Increases with every approved change |
| `category` | enum | The PRD 7.1 areas, values from [07](07-organizational-knowledge.md#engineering-standards): `architecture`, `coding-conventions`, `naming`, `project-organization`, `technology`, `security`, `authn-authz`, `infrastructure`, `logging-observability`, `error-handling`, `integration`, `data-management`, `testing`, `code-review`, `documentation`, `deployment`, `methodology` |
| `rules` | Rule[] | Each rule's text is the Markdown section of the body headed by its id |
| `appliesTo` | `{projectIds?, projectTags?, agentProfileIds?}`, optional | Absent means every project and member |
| `status` | `"draft"` \| `"active"` \| `"deprecated"` \| `"superseded"` | Only `active` standards are resolved and served |
| `supersedes` | id, optional | |
| `updatedAt` | timestamp | History is the Git log |

The **Rule** shape is shared by standards, team files, agent sidecars, project overrides and assignment overrides:

| Rule field | Type | Notes |
|---|---|---|
| `id` | string | For example `LOG-1` |
| `topic` | topic key, optional | Without a topic the rule is guidance: delivered, never compared |
| `level` | `"mandatory"` \| `"default"` | Only standards (layer 1) and team files (layer 2) may declare `mandatory` (PRD 7.2) |
| `overridableBy` | (`"team"` \| `"agent"` \| `"project"` \| `"assignment"`)[], optional | Only for `default`; absent means every later layer |
| `controls` | policy control ids, optional | Controls that enforce the same intent, shown with their enforcement class |
| `text` | Markdown | Inline in JSON files; in a standard it is the body section |

The **topic registry** `topics.json` lists the organization's topic keys: `{kind: "topic-registry", schema, topics: [{key, description}]}`. Editors offer only registered keys ([07](07-organizational-knowledge.md#engineering-standards)).

### KnowledgeItem

Knowledge. Carries every provenance field PRD 8.3 lists.

| Field (frontmatter) | Type | Notes |
|---|---|---|
| `kind`, `schema`, `id`, `title` | | |
| `version` | integer | Increases with every approved change |
| `category` | enum | The union of PRD 6.9 and 8.1, values from [07](07-organizational-knowledge.md#search_knowledge): `external_api_behavior`, `integration_constraint`, `business_domain_rule`, `business_terminology`, `known_limitation`, `infrastructure_requirement`, `reusable_pattern`, `reusable_component`, `shared_library_capability`, `architectural_decision`, `common_problem`, `approved_solution`, `pattern_to_avoid`, `lesson_learned` |
| `scope` | `{level: "organization"}` \| `{level: "project", projectId}` | Must match the directory the file is in. Tools render it as `organization` or `project:<id>` |
| `assurance` | `"verified"` \| `"observation"` \| `"suggestion"` | The knowledge level, set by the reviewer; distinguishes verified knowledge from observations and recommendations (PRD 8.3). Agents' unapproved conclusions are never items ([07](07-organizational-knowledge.md#lifecycle)) |
| `status` | `"active"` \| `"deprecated"` \| `"superseded"` | Only `active` items are served unless a tool asks for deprecated ones |
| `supersedes`, `supersededBy` | id, optional | |
| `topics`, `tags` | string[] | |
| `provenance` | `{originProjectId?, originAssignmentId?, originExecutionId?, originAttemptId?, proposedBy: Actor, proposalId?, sources: [{repoId?, path?, url?, revision?, lines?, verifiedRevision?}], createdAt}` | Filled automatically from the proposing attempt, never from tool arguments |
| `review` | `{approvedBy, approvedAt, approvalId}` | Reviewer, approval date and the Approval id |
| `verifiedAt`, `verifiedBy` | timestamp, Git identity | Last verification; `sources[].verifiedRevision` records each source's revision at that time |
| `reviewAfterDays` | integer, optional | Overrides the organization's age rule (policy `knowledge.staleAfterDays`, default 180) for "potentially outdated" flags ([07](07-organizational-knowledge.md#verification-and-updates)) |

### KnowledgeProposal

Runtime state until decided (PRD 24.3 lists knowledge proposals as runtime persistence). Covers new items, corrections, deprecations, verifications, profiles and profile updates, and standard changes. The wire payload of `propose_knowledge` and the lifecycle are owned by [07](07-organizational-knowledge.md#knowledge-proposals).

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | Derived deterministically from `(attemptId, toolCallId)` when proposed by an agent, so a replayed tool call cannot create a second proposal |
| `kind` | `"new_item"` \| `"correction"` \| `"deprecation"` \| `"verification"` \| `"profile"` \| `"standard_change"` | `profile` covers new profiles and section updates |
| `target` | `{kind: "knowledge-item" \| "project-profile" \| "standard", id, sections?, ruleId?}`, optional | Required except for `new_item` |
| `contentRef`, `contentHash` | artifact path, SHA-256 | The full file as it would be committed |
| `rationale` | string | |
| `proposer` | Actor | |
| `provenance` | `{projectId, assignmentId, executionId, taskId, attemptId, repoRevisions, sources, model?}` | Filled by the coordinator, not by the agent; `model` as reported for the proposing turn |
| `scan` | `{atProposal: {result, rules[]}, atApproval?: {result, rules[]}}` | `result`: `clean`, `flagged` or `blocked`. Rule ids only, never the matched text. A `blocked` proposal's content is quarantined with every high-confidence match already replaced by a marker and the rule id, so the matched text is never stored |
| `status` | `"screening"` \| `"blocked"` \| `"pending_review"` \| `"approved"` \| `"committed"` \| `"rejected"` \| `"superseded"` | Lifecycle in [07](07-organizational-knowledge.md#lifecycle) |
| `decision` | `{approval, editedByReviewer, reason?}`, optional | |
| `commitSha` | sha, optional | Set when the approved content is committed (`ConfigCommitted` with this `proposalId`) |
| `createdAt`, `decidedAt` | timestamp | |

### AgentProfile

Configuration. Two files per profile ([ADR 0006](adr/0006-organization-repository.md)):

- `agents/<id>.agent.md` is a pure native custom agent file. We read its frontmatter (`name`, `description`, `tools`, `model`, `model-policy`, `reasoning-effort`, `user-invocable`, `disable-model-invocation`, `target`, `hooks`, and the Copilot-only `skills`, `github`, `mcp-servers`, `deferred-tool-loading`, `strict-tools-list`, `include-custom-instructions`) and its body, which is the role's persistent instructions (Documented, [custom agent file reference][vsc-agent-file], checked 2026-11-28). We never rewrite it except to save the user's own edit, so an imported file round-trips byte-identical.
- `agents/<id>.coteam.json` is our sidecar for what the native format cannot express. It never repeats a native field.

| Sidecar field | Type | PRD 9.1 item |
|---|---|---|
| `kind`, `schema`, `id`, `agentFile` | | Identity |
| `harness` | `"copilot"` | Harness selection |
| `responsibilities` | string[] | Role and responsibilities (the native body holds the full role text) |
| `rules` | Rule[], optional | Topic-keyed rules of the role (layer 3 in [07](07-organizational-knowledge.md#the-six-layers)); never `mandatory` |
| `contextRefs` | `[{kind: "standard" \| "knowledge" \| "project" \| "path", ref}]` | Context references |
| `knowledgeFocus` | `{categories?, tags?, projects?}` | Relevant knowledge sources |
| `toolGrants` | `{knowledge: string[], coordination: string[]}` | Which of our tools the profile gets |
| `permissions` | `{approvalLevel: "manual" \| "assisted", denyRules: string[]}` | Permission preferences and tool restrictions; clamped by policy |
| `approvals` | `{requiresAcceptance: boolean}` | Approval requirements |
| `workspace` | `{strategy}` | Default working environment; a workspace strategy from [09](09-git-and-workspaces.md#workspace-strategies) |
| `delegation` | `{canLead: boolean, canRequestAgents: boolean}` | Ability to delegate; ability to propose additional agents |
| `validation` | `{commands: string[], reviewerProfileId?}` | Default validation expectations; command names from the project |
| `overridable` | string[] | Which fields a team or assignment may override ([Overrides](#team-overrides-without-touching-the-profile)) |
| `source` | `{origin: "created" \| "imported", importedFrom?: {kind: "repository" \| "user" \| "file", projectId?, path}, importedAt?}` | Organizational, personal and repository-level origins (PRD 9.2) |

Model and native tool lists come from the native file. The effective model for a turn is resolved per attempt ([Overrides](#team-overrides-without-touching-the-profile)).

### Team and TeamMember

Configuration. A team exists independently of projects. Its graph has three node kinds (agent members, human participants, approval gates) and three separate edge arrays (README refinement 8, [ADR 0011](adr/0011-designer-scope.md)). Execution edges must be acyclic; communication edges may be bidirectional and may form cycles; context edges are independent of both. A team does not need execution edges at all: a lead-coordinated team usually has none, and its lead's plan supplies the dependencies.

| Team field | Type | PRD 10 item |
|---|---|---|
| `kind`, `schema`, `id`, `name`, `description` | | Name and description |
| `instructions` | Markdown string | Team-specific instructions (guidance) |
| `rules` | Rule[], optional | Team rules with topic keys (layer 2 in [07](07-organizational-knowledge.md#the-six-layers)); may be `mandatory` |
| `members` | TeamMember[] | Multiple members, multiple instances of one profile |
| `humans` | `[{id, label, role}]` | Human participants (PRD 19) |
| `gates` | `[{id, label, approver: "developer"}]` | Gate templates; become Gates in an execution |
| `lead` | member id, optional | Designated lead; the member's profile must have `delegation.canLead` |
| `coordination` | `"manual"` \| `"workflow"` \| `"lead"` | Coordination strategy |
| `communication` | `"independent"` \| `"via-lead"` \| `"direct"` \| `"explicit"` | Communication strategy; `explicit` uses the communication edges ([06](06-execution-and-orchestration.md)) |
| `edges.execution` | `[{from, to, level}]` | Execution dependencies; `level`: `reported`, `validated`, `accepted` or `integrated` |
| `edges.communication` | `[{from, to, direction: "one-way" \| "both"}]` | Communication relationships |
| `edges.context` | `[{from, to, share[]}]` | Context-sharing rules; `share` from `plan`, `report`, `commits`, `artifacts`, `validation` |
| `workspaceStrategy` | workspace strategy | Default for members |
| `limits` | `{maxConcurrentSessions, maxTasksPerPlan, maxRetriesPerTask, maxFixTurns, maxPlanChanges}` | Maximum concurrent sessions and the other team-level limits of [06](06-execution-and-orchestration.md#default-limits); absent values take the policy's; clamped by policy |
| `messaging` | `{perPairPer10Minutes, perExecutionPerHour, loopBreakerAlternations}`, optional | Message rate limits and loop breaker ([06](06-execution-and-orchestration.md#default-limits)); clamped by policy |
| `planAutoApproval` | boolean, default `false` | Whether plans and plan changes that meet the conditions in [06](06-execution-and-orchestration.md#plan-versions-and-approval) are approved by policy; organization policy can forbid it |
| `dynamicAgents` | `{enabled: false, max: 2, allowedProfiles: []}` | Off by default (PRD 10); `max` applies once enabled |
| `approvals` | `{plan, acceptance, integration}` each `"required"` | Human approval requirements; policy may add, never remove |
| `validation` | `{commands: string[], reviewerMemberId?}` | Default validation requirements |
| `layout` | `{positions: {<nodeId>: {x, y}}}` | Designer positions only |

| TeamMember field | Type | Notes |
|---|---|---|
| `id` | slug | Unique in the team, for example `backend-2` |
| `agentProfileId` | id | The same profile may appear several times |
| `displayName` | string, optional | |
| `overrides` | object, optional | Group-specific overrides; see below |

### Workflow

Configuration. A reusable workflow is a team's saved dependency layer or a saved plan (README refinement 8). It is a plan template, not a separate graph language.

| Field | Type | Notes |
|---|---|---|
| `kind`, `schema`, `id`, `name`, `description` | | |
| `teamId` | id, optional | |
| `source` | `"team-layer"` \| `"plan"` | |
| `parameters` | `[{name, description}]` | Placeholders such as `{objective}` in task instructions |
| `tasks` | `[{key, title, instructions, assignee: {memberId} \| {human}, dependsOn: [{key, level}], acceptanceCriteria[], validation?: {commands[]}, workspace?, modificationScope?}]` | Same shape as plan tasks |
| `gates` | `[{key, label, after[], before[]}]` | |

### Assignment

Runtime state. Drafts are saved here too (PRD 13.1).

| Field | Type | Notes |
|---|---|---|
| `id`, `orgId`, `revision` | | A draft is edited in place; starting it freezes revision 1, and each edit after that creates the next revision. Each execution pins the revision it started from ([06](06-execution-and-orchestration.md#assignment-lifecycle)) |
| `projectId` | id | Target project; required |
| `target` | `{kind: "agent", agentProfileId}` \| `{kind: "team", teamId}` \| `{kind: "lead", teamId}` \| `{kind: "human", label}` | PRD 6.5 |
| `strategy` | `"individual"` \| `"manual"` \| `"assisted"` \| `"delegated"` | PRD 13.2 |
| `objective`, `requirements` | Markdown | |
| `acceptanceCriteria` | `[{id, text}]` | |
| `contextRefs` | `[{kind: "file" \| "directory" \| "knowledge" \| "standard" \| "project", ref}]` | |
| `preferences` | `{model?, workspaceStrategy?, coordination?, maxConcurrentSessions?, tokenBudget?}` | Execution preferences, including the PRD 13.1 model override, the per-execution session cap and the optional token budget ([06](06-execution-and-orchestration.md#default-limits)) |
| `ruleOverrides` | Rule[] (level `default` only), optional | Assignment rule overrides with topic keys (layer 5 in [07](07-organizational-knowledge.md#the-six-layers)) |
| `approvals`, `validation` | as on Team | Assignment-level additions |
| `dependsOn` | assignment ids | Shown to the developer in manual coordination; the scheduler enforces dependencies only between tasks |
| `status` | `"draft"` \| `"active"` \| `"finished"` \| `"archived"` | Lifecycle in [06](06-execution-and-orchestration.md#assignment-lifecycle); `active` and `finished` are derived from its executions |
| `createdAt`, `createdBy` | | |

### Plan

Runtime state. Every edit creates a new version; running work is not changed by a new version ([06](06-execution-and-orchestration.md)). The `propose_plan` payload is owned by [06](06-execution-and-orchestration.md); this is what is stored.

| Field | Type | Notes |
|---|---|---|
| `executionId`, `version` | UUID, integer | |
| `origin` | `"lead"` \| `"assisted"` \| `"human"` | |
| `proposedBy` | Actor | |
| `summary`, `architecture` | Markdown | From the `propose_plan` payload |
| `reuse` | `[{candidate, decision: "adopt" \| "adapt" \| "reject", reason, ref}]` | Reuse decisions, each citing a knowledge tool result |
| `evidence` | `[{kind, ref, note?}]` | Standards, knowledge, projects and files the plan relies on |
| `tasks` | PlanTask[] | `{key, title, instructions, purpose, assignee: {memberId} \| {requestedAgent} \| {human}, dependsOn: [{key, level}], contextFrom: key[], acceptanceCriteria: [{id, text}], validation: {commands?: string[], reviewTask?, none?}, acceptance: "required" \| "not_required", workspace: {strategy, posture: "read" \| "write"}, modificationScope: {repos, paths}, exclusiveResources: string[], references: string[], priority, origin: "lead" \| "human" \| "policy"}`. `validation.commands` are names from the project's approved list; `exclusiveResources` are named locks such as `db:local` ([06](06-execution-and-orchestration.md#the-scheduling-function)) |
| `gates` | `[{key, label, after[], before[], origin}]` | Gates with `origin: "policy"` are injected and cannot be edited |
| `requestedAgents` | `[{key, profileId, reason}]` | Dynamic agents; only when policy and team allow |
| `openQuestions` | `[{id, text, blocking}]` | |
| `status` | `"proposed"` \| `"edited"` \| `"approved"` \| `"rejected"` \| `"superseded"` | |
| `approval` | Approval, optional | |

Limits and mandatory gates are deliberately not plan fields, so a lead cannot propose to change them (PRD 12.3).

### Execution

Runtime state. One instance of an assignment being performed (PRD 6.6).

| Field | Type | Notes |
|---|---|---|
| `id`, `orgId`, `assignmentId`, `projectId`, `teamId?` | | |
| `coordination` | `"manual"` \| `"workflow"` \| `"lead"` | |
| `state` | `draft`, `planning`, `awaiting_plan_approval`, `running`, `paused_scheduling`, `completed`, `failed`, `cancelled` | Derived except planning, approval, pause and cancel ([06](06-execution-and-orchestration.md)) |
| `currentPlanVersion` | integer | |
| `bindingId` | UUID | The account binding at start |
| `configPin` | `{orgRepoHead: sha}` | Organization repository commit the approved plan resolved against. Re-pinned on each plan approval |
| `limits` | `{maxConcurrentSessions, maxRetriesPerTask, maxTasksPerPlan, maxFixTurns, maxPlanChanges, messaging}` | Resolved at plan approval as the minimum of policy, team and assignment values; defaults in [06](06-execution-and-orchestration.md#default-limits) |
| `integrationBranch` | string | `coteam/<exec6>/integration` |
| `leadTaskId` | UUID, optional | |
| `createdAt`, `startedAt?`, `endedAt?` | | |

### Task

Runtime state. The six state dimensions are independent fields ([README](README.md#canonical-names), [ADR 0007](adr/0007-task-completion-and-state.md)).

| Field | Type | Notes |
|---|---|---|
| `id`, `executionId`, `key`, `planVersion` | | `key` from the plan; used in branch names |
| `kind` | `"agent"` \| `"human"` \| `"lead"` | Task kinds from [06](06-execution-and-orchestration.md#roles-and-the-lead-task). A `lead` task is created with the execution, outside the dependency graph; the others are created by `PlanApproved` |
| `title`, `instructions`, `purpose` | | `purpose`: `plan`, `lead`, `implement`, `review`, `analyze` or `other`; `plan` and `lead` occur only on kind `lead` |
| `assignee` | `{kind: "agent", memberId}` \| `{kind: "human", humanId}` | PRD 6.7 |
| `dependsOn` | `[{taskId, level}]` | |
| `acceptanceCriteria`, `validation`, `acceptanceRequired`, `workspace`, `modificationScope`, `exclusiveResources`, `contextFrom`, `references`, `priority`, `origin` | | From the plan task |
| `schedule` | `{state, held, cancelled, stale, reasons[]}` | Coordinator. `reasons`: for `blocked`, the reason codes in [06](06-execution-and-orchestration.md#schedule); for `queued`, the cap or exclusive resource that holds it |
| `work` | work value | Coordinator |
| `validationState` | validation value | Coordinator |
| `acceptance` | acceptance value | Human |
| `integration` | `{state, sha?}` | Derived from Git |
| `currentAttemptId`, `attemptCount` | | |
| `report` | TaskReport, optional | The accepted report, stored as the `report_task_result` payload owned by [06](06-execution-and-orchestration.md#report_task_result-payload) after redaction: `{outcome: "done" \| "blocked" \| "failed", summary, changes: {kind: "commits", commits[]} \| {kind: "no_changes", reason}, criteria: [{id, status: "met" \| "not_met" \| "not_applicable", evidence?}], blockedOn?, verdict?: {decision: "approve" \| "request_changes", reasons}, openIssues[], suggestedFollowUps[], artifacts[]}`, plus `via` (`tool`, `report-file`, `human`) |
| `validationResult` | `{runId, result, commands: [{name, exitCode, durationMs, logRef}], reviewerVerdict?}`, optional | `reviewerVerdict` is the review task's `verdict.decision` (`approve` or `request_changes`), stored labelled as judgement |

### Attempt

Runtime state. One try at a task, bound to exactly one session.

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | Also the id part of the session channel (in the address form the host accepted, [Session](#session)) and the SDK `sessionId` |
| `taskId`, `executionId`, `number` | | `number` counts from 1 |
| `memberId`, `agentProfileId` | | |
| `providerId`, `bindingId` | | |
| `workspaceId` | UUID | |
| `turnKeys` | string[] | Every turn key we sent |
| `resolvedConfigHash` | SHA-256 | Of the effective member configuration and instruction layers |
| `reportNonce` | random string | Issued per attempt in the first-turn brief; a fallback report file `.coteam/report.json` must carry it, and a file with another attempt's nonce or none is rejected as stale or forged ([06](06-execution-and-orchestration.md#report_task_result-payload), [10](10-security-and-enterprise.md#tool-execution)) |
| `session` | session value | Provider dimension, latest observed |
| `outcome` | `"active"` \| `"reported"` \| `"failed"` \| `"abandoned"` \| `"superseded"` \| `"cancelled"` | |
| `failure` | `{kind, resumable, message}`, optional | |
| `resumeCount`, `nudgeCount` | integer | Bounded by policy |
| `usage` | `{inputTokens, outputTokens, cacheReadTokens, byModel}` | Sums of what the provider reported; never cost |
| `startedAt`, `endedAt?` | | |

### Session

Runtime state: our record of a harness session. The harness stays authoritative for its conversation and execution state.

| Field | Type | Notes |
|---|---|---|
| `channel` | string | The address we chose and the host accepted: for AHP the Attempt id in the form the adapter settled for that host connection (`<provider>:/<attemptId>`, `ahp-session:/<attemptId>` or `copilot:/<attemptId>`; which one a 1.148.0 host accepts is Unverified, [04](04-system-architecture.md#dedicated-host-binding-default)) |
| `channelForm` | string | Which of those forms it is, so recovery can rebuild channels after a host restart |
| `resource` | string | The session URI the host reports, which may differ in form |
| `attemptId`, `providerId`, `bindingId` | | |
| `hostInstanceId` | string, optional | |
| `status` | session value | Latest normalized status |
| `activeClient` | `"us"` \| `"other"` \| `"none"` | Drives takeover |
| `takeover` | `{by: "native-client" \| "developer", since}`, optional | |
| `nativeLink` | string, optional | Only when E7 confirms deep links |
| `createdAt`, `disposedAt?` | | |

The AHP reconnect cursor (`lastSeenServerSeq`) is kept in `checkpoints\sessions.json`, rewritten at most once a second, not in the journal. Losing it costs a snapshot instead of a replay.

### Workspace

Runtime state. Covers every PRD 18.2 field. Values and lifecycle are owned by [09](09-git-and-workspaces.md).

| Field | Type | Notes |
|---|---|---|
| `id`, `orgId`, `projectId`, `repoId` | | Project, repository |
| `strategy` | `"shared_current"` \| `"task_worktree"` \| `"agent_worktree"` \| `"group_worktree"` \| `"existing_directory"` \| `"custom_authorized"` | PRD 18.1, six values for five types ([09](09-git-and-workspaces.md#workspace-strategies)) |
| `posture` | `"read"` \| `"write"` | |
| `path` | canonical path | Working directory |
| `branch` | string, optional | Task branch `coteam/<exec6>/<taskKey>-<slug>`, group branch `coteam/<exec6>/group`, or absent when detached |
| `baseCommit`, `startCommit` | sha | The execution's base commit, and the current task's start commit |
| `executionId`, `taskIds`, `attemptIds` | | Associated execution and sessions |
| `ownership` | `"coteam"` \| `"developer"` | `developer` for `shared_current`, `existing_directory` and `custom_authorized`; we never remove a `developer` workspace |
| `writer` | `{kind: "attempt", attemptId}` \| `{kind: "developer"}`, optional | The writer lock, derived from dispatch, takeover and human-task events |
| `setup` | `{status: "not_required" \| "running" \| "succeeded" \| "failed", scriptCommit?, logRef?, portSlot?}` | `COTEAM_PORT_OFFSET` is `portSlot` times 10 |
| `modification` | `{clean, modified, untracked, conflicted, ahead, observedAt}` | Current modification status, last observed; `ahead` counts commits ahead of the start commit |
| `lifecycle` | `"planned"` \| `"creating"` \| `"setting_up"` \| `"blocked_conflict"` \| `"ready"` \| `"in_use"` \| `"retained"` \| `"cleanup_pending"` \| `"removed"` \| `"failed"` | Lifecycle rules in [09](09-git-and-workspaces.md#worktree-lifecycle) |
| `archiveRef` | string, optional | `refs/coteam/archive/<exec6>/<taskKey>/<attempt>` |
| `snapshotRefs` | string[] | `refs/coteam/snap/<exec6>/<taskKey>/<n>`, made at takeover, hand-back and "archive and remove" |
| `createdAt`, `retainedAt?`, `removedAt?` | | |

### Handoff

Runtime state. Commits plus a manifest passed from a finished task to a dependent task ([ADR 0008](adr/0008-worktrees-and-handoffs.md)).

| Field | Type | Notes |
|---|---|---|
| `id`, `executionId`, `planVersion`, `fromTaskId`, `fromAttemptId`, `toTaskId`, `edgeLevel` | | One handoff per dependency edge |
| `commitSha` or `noChanges` | | Always a commit, never a patch |
| `startSha`, `baseSha` | sha | The source task's start commit and the execution's base commit |
| `stat` | `{files, additions, deletions}` | |
| `changedPaths` | string[] | At most 500 |
| `checkpoint` | boolean | Whether the coordinator made a checkpoint commit ([09](09-git-and-workspaces.md#branch-management)) |
| `reportRef`, `validationRef` | artifact paths | |
| `artifacts` | `[{name, path, bytes, sha256}]` | Non-code artifacts the agent listed from the worktree's `.coteam/artifacts/`, copied at completion; at most 10 of 1 MB each; served by `get_handoff` |
| `applied` | `{workspaceId, order, mergeCommit?}`, optional | |
| `resolution` | `{commitSha, by: "developer" \| "task", taskId?}`, optional | A handoff conflict resolved by hand or by a conflict-resolution task ([09](09-git-and-workspaces.md#conflict-handling)) |
| `status` | `"prepared"` \| `"applied"` \| `"conflicted"` \| `"superseded"` | |
| `createdAt` | timestamp | |

### Gate

Runtime state; templates come from teams, workflows, plans and policy.

| Field | Type | Notes |
|---|---|---|
| `id`, `executionId`, `key`, `label` | | |
| `after`, `before` | task ids | The decision is requested (`GateOpened`) when `after` tasks reach their level; blocks `before` tasks until approved |
| `origin` | `"team"` \| `"workflow"` \| `"plan"` \| `"policy"` | |
| `mandatory` | boolean | True when `origin` is `policy`; cannot be removed or waived by a plan |
| `status` | `"pending"` \| `"approved"` \| `"rejected"` | Gate states from [06](06-execution-and-orchestration.md#approval-gates) |
| `approvalId` | UUID, optional | |

### Approval

Runtime state. A human governance decision, recorded as an `approval` object inside the event that carries the decision (`PlanApproved`, `PlanRejected`, `PlanChangeDecided`, `GateDecided`, `AcceptanceDecided`, `IntegrationApproved`, `KnowledgeProposalDecided`, `ReportOverridden`, `ValidationWaived`, `ValidationRunApproved`, `StaleKept`, `DynamicAgentAdded`, `WorkspaceRemoved`, `ArchiveRefsPurged`). The Approval entity is the projection of those objects. Tool-call confirmations are not Approvals: they are `PermissionResolved` events.

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | |
| `subject` | `{kind, id, version?}` | `kind`: `plan`, `plan-change`, `gate`, `acceptance`, `integration`, `knowledge`, `report-override`, `validation-waiver`, `validation-run`, `stale-keep`, `dynamic-agent`, `workspace-removal`, `archive-purge`. `version`: plan version, handoff commit or proposal content hash |
| `decision` | `"approved"` \| `"rejected"` \| `"changes_requested"` \| `"waived"` \| `"overridden"` | |
| `decidedBy` | Actor | `human`, or `policy` for an automatic plan or plan-change approval ([06](06-execution-and-orchestration.md#plan-versions-and-approval)) |
| `channel` | `"ui"` \| `"policy"` | The UI role on the coordinator pipe, or policy |
| `decidedAt` | timestamp | |
| `context` | `{executionId?, taskId?, planVersion?, diffRef?, shownHash}` | `shownHash` is the SHA-256 of exactly what the UI displayed |
| `comment` | string, optional | |
| `supersedes` | Approval id, optional | An earlier Approval on the same subject, when re-decided |

### Message

Runtime state. Every message we deliver into a session: relayed teammate messages, lead digests, briefs, developer follow-ups, nudges and hand-back notes. We store what we sent, never what the agent answered.

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | Derived from `(attemptId, toolCallId)` for agent-sent messages |
| `executionId`, `taskId?` | | Associated task: the payload's `about` task if given, else the sender's |
| `kind` | `"teammate"` \| `"lead-digest"` \| `"brief"` \| `"follow-up"` \| `"fix"` \| `"nudge"` \| `"handback"` | `fix` is an automatic fix turn after a failed validation, verdict or check |
| `teammate` | `{intent: "question" \| "answer" \| "info", replyTo?, subject?}`, optional | For `teammate` messages, from the `message_teammate` payload's `kind`, `replyTo` and `subject` ([06](06-execution-and-orchestration.md#message_teammate-payload)) |
| `from` | Actor | Sending agent or human |
| `to` | `{attemptId?, memberId}` | Receiving agent; `attemptId` is set once the recipient's task is dispatched |
| `body` | string, at most 16 KiB after redaction | Message content |
| `summary` | string, optional | |
| `status` | `"queued"` \| `"delivered"` \| `"held"` \| `"refused"` \| `"rate_limited"` \| `"expired"` | Message states from [06](06-execution-and-orchestration.md#message-record-prd-152); refusal reason in the event |
| `delivery` | `{pendingMessageId?, turnKey?}` | |
| `createdAt`, `deliveredAt?`, `readAt?` | | Timestamps; `readAt` is when the recipient's next turn started |

### DeliveryReceipt

Runtime state. The port type is defined in [04](04-system-architecture.md#delivery-receipt); the stored fields are the same.

| Field | Type | Notes |
|---|---|---|
| `id`, `attemptId`, `providerId`, `capabilityReportHash` | | |
| `items` | `[{intent, mechanism, class, coverage, evidence, note?}]` | `class` is an enforcement class value; `coverage`: `every-turn`, `our-turns`, `first-turn` or `session` |
| `supersedes` | receipt id, optional | A receipt is re-issued after a hand-back |
| `createdAt` | timestamp | |

## Entity relationships

```mermaid
erDiagram
  Organization ||--|| AccountBinding : "bound through"
  Organization ||--o{ Project : registers
  Organization ||--o{ Standard : defines
  Organization ||--o{ KnowledgeItem : holds
  Organization ||--o{ AgentProfile : defines
  Organization ||--o{ Team : defines
  Organization ||--o{ Workflow : saves
  Organization ||--o{ Assignment : scopes
  Project ||--o| ProjectProfile : "described by"
  Project ||--o{ KnowledgeItem : "scopes"
  Team ||--|{ TeamMember : has
  AgentProfile ||--o{ TeamMember : "instantiated as"
  Team ||--o{ Workflow : "saved as"
  Assignment }o--|| Project : targets
  Assignment }o--o| Team : "directed to"
  Assignment ||--o{ Execution : "performed as"
  Execution ||--|{ Plan : versions
  Execution ||--o{ Task : contains
  Execution ||--o{ Gate : has
  Execution ||--o{ Message : relays
  Plan ||--o{ Task : defines
  TeamMember ||--o{ Task : "assigned"
  Task ||--o{ Attempt : "tried by"
  Attempt ||--o| Session : "bound to"
  Attempt }o--|| Workspace : "runs in"
  Attempt ||--o{ DeliveryReceipt : records
  Session }o--|| AccountBinding : "runs under"
  Workspace }o--|| Project : "checks out"
  Task ||--o{ Handoff : produces
  Handoff }o--|| Task : "consumed by"
  Gate ||--o| Approval : "decided by"
  Plan ||--o| Approval : "decided by"
  Task ||--o{ Approval : "decided by"
  Attempt ||--o{ KnowledgeProposal : proposes
  KnowledgeProposal }o--o| KnowledgeItem : "creates or amends"
  KnowledgeProposal }o--o| ProjectProfile : "creates or amends"
  Attempt ||--o{ Message : sends
```

References that cross tiers:

- Runtime entities refer to configuration by id, and every execution pins the organization repository commit its approved plan resolved against (`Execution.configPin`). Editing a team or profile does not change running work; a new plan version re-pins.
- Policy is the exception: it is re-read at every admission and dispatch, so a tightened policy applies to the next attempt without re-planning. Whether it can also change a running session depends on the host's config mutability ([04](04-system-architecture.md#capability-report)).
- Knowledge items record the runtime ids of the proposal and the attempt that produced them in `provenance`, so the link survives after the runtime records are purged.

## Configuration schemas

### Organization repository layout

```text
<organization repository>/
  org.json
  topics.json
  standards/<id>.md
  knowledge/org/<id>.md
  knowledge/projects/<projectId>/<id>.md
  projects/<id>/project.json
  projects/<id>/profile.md
  agents/<id>.agent.md
  agents/<id>.coteam.json
  teams/<id>.json
  workflows/<id>.json
  policies/<id>.json
```

One entity per file, so changes diff and merge per entity in Git. No file in the repository may contain a machine path, an account id or a credential; the writer rejects them ([Shared versus local configuration](#shared-versus-local-configuration)).

### `org.json`

```json
{
  "kind": "organization",
  "schema": 1,
  "layout": 1,
  "id": "3f2b6c1e-8d4a-4f0e-9a51-2c7d9e0b4a11",
  "name": "Acme Engineering",
  "description": "Corporate work for Acme. Kept apart from personal projects.",
  "createdAt": "2026-12-01T09:00:00.000Z",
  "expectedAccount": { "githubHost": "github.com", "loginHint": "_acme" },
  "defaults": {
    "workspaceStrategy": "task_worktree",
    "model": { "preferred": ["<a model id from the provider's list>"], "policy": "preferred" }
  }
}
```

### The topic registry: `topics.json`

```json
{
  "kind": "topic-registry",
  "schema": 1,
  "topics": [
    { "key": "logging.format", "description": "Shape of log records" },
    { "key": "logging.secrets", "description": "What must never be logged" },
    { "key": "logging.library", "description": "Which logging library services use" }
  ]
}
```

### A standard: `standards/structured-logging.md`

```markdown
---
kind: standard
schema: 1
id: structured-logging
title: Structured logging
version: 2
category: logging-observability
appliesTo:
  projectTags: [service]
status: active
rules:
  - { id: LOG-1, topic: logging.format, level: mandatory }
  - { id: LOG-2, topic: logging.secrets, level: mandatory, controls: [] }
  - { id: LOG-3, topic: logging.library, level: default, overridableBy: [project, assignment] }
updatedAt: 2026-12-01T09:00:00.000Z
---
## LOG-1 JSON lines
All services log JSON lines with `timestamp`, `level`, `service` and `traceId`.

## LOG-2 No secrets in logs
Never log tokens, passwords or full request bodies.

## LOG-3 Logging library
Use the shared `acme-log` package unless the project declares another.
```

### A knowledge item: `knowledge/org/payments-gateway-rate-limit.md`

```markdown
---
kind: knowledge-item
schema: 1
id: payments-gateway-rate-limit
title: The payments gateway rejects bursts above 20 requests per second
version: 1
category: external_api_behavior
scope: { level: organization }
assurance: verified
status: active
topics: [integration.payments-gateway]
tags: [payments, rate-limit]
provenance:
  originProjectId: billing-api
  originAssignmentId: 5b0e2c4a-1f3d-4a6b-8c9e-0d1f2a3b4c5d
  originExecutionId: 9a7c1e2d-3b4f-4a5c-9d6e-7f8a9b0c1d2e
  originAttemptId: 77ab0c1d-2e3f-4a5b-8c6d-9e0f1a2b3c4d
  proposedBy: { kind: agent, memberId: integration-1, attemptId: 77ab0c1d-2e3f-4a5b-8c6d-9e0f1a2b3c4d }
  proposalId: 0d41e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f
  sources:
    - { repoId: main, path: src/payments/client.ts, revision: 4be81c2, lines: [40, 72], verifiedRevision: 4be81c2 }
  createdAt: 2026-12-03T14:02:11.000Z
review: { approvedBy: "Dev Name <dev@acme.example>", approvedAt: 2026-12-03T16:20:00.000Z, approvalId: 6e1f2a3b-4c5d-4e6f-8a7b-9c0d1e2f3a4b }
verifiedAt: 2026-12-03T16:20:00.000Z
verifiedBy: "Dev Name <dev@acme.example>"
reviewAfterDays: 180
---
The gateway answers bursts with HTTP 429 and no `Retry-After` header.
Use the shared `RateLimitedClient` in `acme-http`, which spaces requests at 50 ms.
```

### A project profile: `projects/billing-api/project.json` and `profile.md`

```json
{
  "kind": "project",
  "schema": 1,
  "id": "billing-api",
  "name": "Billing API",
  "description": "Invoices, payments and refunds.",
  "type": "service",
  "tags": ["service", "dotnet"],
  "repositories": [
    { "id": "main", "remoteUrl": "https://github.com/acme/billing-api.git", "defaultBranch": "main", "primary": true }
  ],
  "referenceAccess": "catalog-and-excerpts",
  "restrictedPaths": ["deploy/secrets/**"],
  "ruleOverrides": [
    { "id": "BILL-1", "topic": "logging.library", "level": "default", "text": "This service logs through Serilog." }
  ],
  "validation": {
    "commands": [
      { "name": "build", "run": "dotnet build --nologo", "timeoutSeconds": 600 },
      { "name": "test", "run": "dotnet test --nologo", "timeoutSeconds": 1200 }
    ]
  },
  "setup": { "script": "scripts/dev-setup.ps1", "copyIgnored": [".env.example"], "timeoutSeconds": 600 },
  "workspace": { "defaultStrategy": "task_worktree" }
}
```

```markdown
---
kind: project-profile
schema: 1
projectId: billing-api
version: 1
sourceRevisions: { main: 4be81c2 }
generatedBy: { executionId: 1c9e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f, attemptId: 2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a, agentProfileId: project-analyst }
verifiedAt: 2026-12-02T11:00:00.000Z
verifiedBy: "Dev Name <dev@acme.example>"
sections:
  business-purpose: { assurance: verified, version: 1, verifiedAt: 2026-12-02T11:00:00.000Z, verifiedRevision: 4be81c2, verifiedBy: "Dev Name <dev@acme.example>", evidence: [{ repoId: main, path: README.md, revision: 4be81c2 }] }
  external-integrations: { assurance: verified, version: 1, verifiedAt: 2026-12-02T11:00:00.000Z, verifiedRevision: 4be81c2, verifiedBy: "Dev Name <dev@acme.example>", evidence: [{ repoId: main, path: src/payments/client.ts, revision: 4be81c2 }], structured: [{ service: "Payments gateway", purpose: "card payments", mechanism: "REST" }] }
  data-ownership: { assurance: unverified, version: 1, verifiedAt: 2026-12-02T11:00:00.000Z, verifiedRevision: 4be81c2, verifiedBy: "Dev Name <dev@acme.example>", evidence: [] }
---
## Business purpose
Issues invoices and takes card payments for Acme subscriptions.

## External integrations
Payments gateway over HTTPS; see knowledge item `payments-gateway-rate-limit`.

## Data ownership
Not established from the code. Marked unverified.
```

### An agent profile: native file plus sidecar

`agents/backend-engineer.agent.md`, kept exactly as the user wrote or imported it:

```markdown
---
name: backend-engineer
description: Implements and tests server-side features in .NET services.
tools: ['read', 'edit', 'search', 'execute']
model: <a model id from the provider's list>
---
You are a backend engineer. Extend existing services before adding new ones,
keep public contracts backward compatible, and add tests for every change.
```

`agents/backend-engineer.coteam.json`:

```json
{
  "kind": "agent-profile",
  "schema": 1,
  "id": "backend-engineer",
  "agentFile": "backend-engineer.agent.md",
  "harness": "copilot",
  "responsibilities": ["Server-side features", "Unit and integration tests", "API contracts"],
  "contextRefs": [{ "kind": "standard", "ref": "structured-logging" }],
  "knowledgeFocus": { "categories": ["integration_constraint", "external_api_behavior", "shared_library_capability"] },
  "toolGrants": {
    "knowledge": ["search_projects", "get_project_profile", "search_knowledge", "get_standard", "read_reference", "propose_knowledge"],
    "coordination": ["report_task_result", "message_teammate", "get_handoff"]
  },
  "permissions": { "approvalLevel": "manual", "denyRules": ["Shell(git push *)"] },
  "approvals": { "requiresAcceptance": true },
  "workspace": { "strategy": "task_worktree" },
  "delegation": { "canLead": false, "canRequestAgents": false },
  "validation": { "commands": ["build", "test"] },
  "overridable": ["displayName", "model", "instructionsAppend", "tools", "toolGrants", "permissions", "workspace", "validation"],
  "source": { "origin": "created" }
}
```

The tool aliases `read`, `edit`, `search` and `execute` are the Copilot harness's (Documented, [custom agent file reference][vsc-agent-file], checked 2026-11-28). The deny rule uses the rule syntax VS Code's host uses in permission option ids, such as `Shell(git *)` (Documented in source, [AHP client capabilities](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28); whether the host accepts the same syntax in session `permissions` config is Unverified (E5).

### A team: `teams/feature-squad.json`

```json
{
  "kind": "team",
  "schema": 1,
  "id": "feature-squad",
  "name": "Feature squad",
  "description": "Architect-led team for service features.",
  "instructions": "Prefer extending shared libraries. Raise interface changes with the lead before implementing them.",
  "coordination": "lead",
  "communication": "explicit",
  "lead": "architect",
  "members": [
    { "id": "architect", "agentProfileId": "software-architect" },
    { "id": "backend-1", "agentProfileId": "backend-engineer" },
    { "id": "backend-2", "agentProfileId": "backend-engineer",
      "overrides": {
        "model": "<another model id allowed by policy>",
        "instructionsAppend": "Own the persistence layer and database migrations."
      } },
    { "id": "tester", "agentProfileId": "test-engineer",
      "overrides": { "workspace": { "strategy": "agent_worktree" } } },
    { "id": "reviewer", "agentProfileId": "code-reviewer",
      "overrides": { "permissions": { "denyRules": ["Edit(**)"] } } }
  ],
  "humans": [{ "id": "dev", "label": "Developer", "role": "implementer and approver" }],
  "gates": [{ "id": "security-signoff", "label": "Security sign-off", "approver": "developer" }],
  "edges": {
    "execution": [
      { "from": "backend-1", "to": "tester", "level": "reported" },
      { "from": "backend-2", "to": "tester", "level": "reported" },
      { "from": "tester", "to": "reviewer", "level": "validated" },
      { "from": "reviewer", "to": "security-signoff", "level": "reported" }
    ],
    "communication": [
      { "from": "backend-1", "to": "backend-2", "direction": "both" },
      { "from": "backend-1", "to": "architect", "direction": "both" },
      { "from": "backend-2", "to": "architect", "direction": "both" },
      { "from": "tester", "to": "architect", "direction": "both" }
    ],
    "context": [
      { "from": "architect", "to": "backend-1", "share": ["plan"] },
      { "from": "architect", "to": "backend-2", "share": ["plan"] },
      { "from": "backend-1", "to": "tester", "share": ["commits", "report"] },
      { "from": "backend-2", "to": "tester", "share": ["commits", "report"] }
    ]
  },
  "workspaceStrategy": "task_worktree",
  "limits": { "maxConcurrentSessions": 3, "maxTasksPerPlan": 12, "maxRetriesPerTask": 1 },
  "planAutoApproval": false,
  "dynamicAgents": { "enabled": false, "max": 2, "allowedProfiles": [] },
  "approvals": { "plan": "required", "acceptance": "required", "integration": "required" },
  "validation": { "commands": ["build", "test"] },
  "layout": { "positions": { "architect": { "x": 0, "y": 0 }, "backend-1": { "x": -160, "y": 140 }, "backend-2": { "x": 160, "y": 140 } } }
}
```

### Team overrides without touching the profile

A member's effective configuration is computed in memory for each attempt and never written back to the profile. Precedence, lowest to highest: agent profile, team member `overrides`, assignment or plan-task preferences (for example the PRD 13.1 model override), then policy clamps. Harness policy, such as enterprise model restrictions, stays authoritative above all of these. The generated worktree agent file `.github/agents/coteam-<member>.agent.md` carries the result, so the profile file in the organization repository is unchanged ([ADR 0009](adr/0009-instruction-delivery.md)).

| Field | Comes from | Overridable by team or assignment | Merge rule | Clamp |
|---|---|---|---|---|
| `displayName` | Sidecar or native `name` | Yes | Replace | — |
| `model` | Native `model` | Yes, if listed in `overridable` | Replace | Must be in the policy's allowed list, if any, and offered by the provider |
| Role instructions | Native body | Append only, through `instructionsAppend` | Appended as a "Team member notes" section after the body | The body cannot be removed; mandatory organization rules are a separate file |
| Native `tools` | Native `tools` | Narrow only | Intersection | Cannot widen the profile's list |
| `toolGrants` | Sidecar | Narrow; widen only within the organization's tool list | Replace | Coordination tools a lead needs are added by the `lead` designation, not by override |
| `permissions.approvalLevel` | Sidecar | Stricter always; looser only up to the policy's `maxApprovalLevel` | Replace | Policy maximum |
| `permissions.denyRules` | Sidecar | Add only | Union | Policy deny rules are always included |
| `workspace.strategy` | Sidecar | Yes | Replace | Policy may forbid `shared_current` for implementation tasks; a write posture on a developer-owned workspace needs the assignment's authorization ([09](09-git-and-workspaces.md#defaults-by-kind-of-work)) |
| `rules` | Sidecar | No; team, project and assignment rules are their own layers | — | Resolved by layer ([07](07-organizational-knowledge.md#precedence-and-conflict-rules)) |
| `validation.commands` | Sidecar | Yes | Replace | Names must exist in the project's `validation.commands` |
| `harness`, `id`, `agentFile`, `responsibilities`, `delegation` | Sidecar | No | — | — |

Effective configuration of `backend-2` above, for one attempt (journaled only as `resolvedConfigHash` on the attempt):

```jsonc
{
  "memberId": "backend-2",
  "agentProfileId": "backend-engineer",
  "model": "<another model id allowed by policy>",       // team override
  "instructions": [
    "<body of backend-engineer.agent.md>",               // unchanged
    "Team member notes: Own the persistence layer and database migrations."
  ],
  "tools": ["read", "edit", "search", "execute"],         // from the native file
  "toolGrants": { "knowledge": ["..."], "coordination": ["report_task_result", "message_teammate", "get_handoff"] },
  "permissions": { "approvalLevel": "manual", "denyRules": ["Shell(git push *)", "<policy deny rules>"] },
  "workspace": { "strategy": "task_worktree" },
  "validation": { "commands": ["build", "test"] }
}
```

### A saved workflow: `workflows/api-change.json`

```json
{
  "kind": "workflow",
  "schema": 1,
  "id": "api-change",
  "name": "API change with review",
  "teamId": "feature-squad",
  "source": "plan",
  "parameters": [{ "name": "objective", "description": "What the change must achieve" }],
  "tasks": [
    { "key": "design", "title": "Design the contract change", "assignee": { "memberId": "architect" },
      "instructions": "Propose the contract change for: {objective}", "dependsOn": [],
      "acceptanceCriteria": ["Contract documented in docs/api.md"] },
    { "key": "implement", "title": "Implement", "assignee": { "memberId": "backend-1" },
      "instructions": "Implement the accepted contract change.",
      "dependsOn": [{ "key": "design", "level": "accepted" }],
      "validation": { "commands": ["build", "test"] },
      "modificationScope": { "repos": ["main"], "paths": ["src/**", "tests/**"] } },
    { "key": "smoke-test", "title": "Manual smoke test", "assignee": { "human": "dev" },
      "dependsOn": [{ "key": "implement", "level": "validated" }] }
  ],
  "gates": [{ "key": "integration-approval", "label": "Approve for integration", "after": ["smoke-test"], "before": [] }]
}
```

### A policy file: `policies/default.json`

The limit values below are the defaults the product ships, set in [06](06-execution-and-orchestration.md#default-limits); the security values are set in [10](10-security-and-enterprise.md). Several policy files merge strictest-wins: the minimum of every limit, the union of deny rules and mandatory gates, and `required` over anything weaker. `creditBudgetPerSession` applies only on the SDK route, which is the only one with a credit budget ([04](04-system-architecture.md#capability-report)). The per-binding cap is machine-local (`config.json`), the per-team caps are in the team file, and the per-execution cap can be lowered in the assignment's preferences.

```json
{
  "kind": "policy",
  "schema": 1,
  "id": "default",
  "description": "Acme baseline",
  "execution": {
    "maxConcurrentSessions": 4,
    "maxSessionsPerExecution": 3,
    "maxRetriesPerTask": 2,
    "maxResumesPerAttempt": 2,
    "idleNudges": 1,
    "idleNudgeAfterSeconds": 60,
    "maxFixTurns": 1,
    "maxPlanRevisions": 3,
    "maxPlanChanges": 10,
    "maxTasksPerPlan": 20,
    "leadDigestWindowSeconds": 60,
    "planAutoApproval": "team-decides",
    "creditBudgetPerSession": null
  },
  "messaging": { "perPairPer10Minutes": 5, "perExecutionPerHour": 60, "loopBreakerAlternations": 6, "expiryHours": 24 },
  "approvals": { "plan": "required", "acceptance": "required", "integration": "required", "knowledge": "required" },
  "mandatoryGates": [
    { "key": "security-review", "label": "Security review", "before": "integration", "when": { "projectTags": ["service"] } }
  ],
  "permissions": {
    "defaultApprovalLevel": "manual",
    "maxApprovalLevel": "assisted",
    "autoApproveInScope": { "reads": true, "edits": true },
    "denyRules": ["Shell(git push *)", "Read(<co-team state directory>/**)", "Read(<agent host endpoint directory>/**)"],
    "sandbox": "prefer"
  },
  "crossProject": { "reads": "excerpts", "writes": "separate-assignment", "deniedPaths": ["**/.env*", "**/*.pem", "**/*.pfx", "**/*.key", "**/id_rsa*", "**/secrets/**"] },
  "dynamicAgents": { "allowed": false, "max": 2 },
  "models": { "allowed": [] },
  "knowledge": { "secretScan": { "block": "high", "flag": "medium" }, "staleAfterDays": 180, "autoReanalysis": false },
  "validation": { "requireConfirmation": false },
  "retention": { "closedExecutionDays": 90, "rejectedProposalDays": 30 }
}
```

### Machine-local configuration: `%LOCALAPPDATA%\co-team\config.json`

```json
{
  "kind": "local-config",
  "schema": 1,
  "organizations": [
    {
      "orgId": "3f2b6c1e-8d4a-4f0e-9a51-2c7d9e0b4a11",
      "repoPath": "C:\\Users\\dev\\orgs\\acme-engineering",
      "account": {
        "id": "8c1d2e3f-4a5b-4c6d-9e7f-8a9b0c1d2e3f",
        "githubHost": "github.com",
        "accountId": "<id reported by VS Code sign-in>",
        "accountLabel": "dev_acme",
        "kind": "dedicated",
        "boundAt": "2026-12-01T09:05:00.000Z"
      },
      "projects": {
        "billing-api": {
          "repositories": { "main": "C:\\src\\acme\\billing-api" },
          "setup": { "env": { "DOTNET_ENVIRONMENT": "Development" }, "interpreter": null }
        }
      },
      "limits": { "maxSessionsPerBinding": 4 },
      "retention": { "closedExecutionDays": 60 }
    }
  ],
  "worktreeRoot": "%USERPROFILE%\\.ct\\w",
  "runtime": { "nodePath": null },
  "experimental": { "builtInHostBinding": false, "sdkBinding": false },
  "preferences": { "notifications": "attention-only" }
}
```

The active organization is not stored here. It is per-window state in VS Code's workspace state and a required parameter of every launch, so no global default can send work to the wrong organization.

## Persistence strategy

### The three tiers

| Tier | Location | Format | Writer | Shared | Durability |
|---|---|---|---|---|---|
| Organization repository | User-chosen path, one Git repository per organization | One entity per file: JSON, or Markdown with YAML frontmatter | The coordinator, as commits with the user's Git identity; the user, directly | Yes, through the user's Git remote, pushed and pulled by hand | Git |
| Machine-local configuration | `%LOCALAPPDATA%\co-team\config.json` | JSON | The coordinator, on the UI's behalf | No | Written temp, fsync, rename; one backup copy |
| Runtime state | `%LOCALAPPDATA%\co-team\state\orgs\<orgId>\` | JSONL journal segments, JSON snapshots, artifact files | The coordinator only | No, and never synced (PRD 21.4) | Journal with fsync on consequential events |

Runtime state directory:

```text
%LOCALAPPDATA%\co-team\state\orgs\<orgId>\
  .lock                                  single-writer lock: pid and process start time
  journal\000001.jsonl ...               segments, rolled at 8 MiB
  journal\manifest.json                  segment list with first and last seq, SHA-256 of closed segments
  snapshots\snapshot-<seq>.json          the newest two are kept
  checkpoints\sessions.json              AHP reconnect cursors
  artifacts\<executionId>\reports\       accepted task reports
  artifacts\<executionId>\handoffs\      handoff manifests
  artifacts\<executionId>\validation\    validation logs, truncated to 1 MiB
  artifacts\<executionId>\files\<taskId>\  files agents listed from .coteam/artifacts/, copied at completion
  artifacts\<executionId>\setup\         environment setup logs
  artifacts\proposals\<proposalId>.md    proposal content until decided; blocked proposals quarantined here, matches redacted
```

Other per-user directories the coordinator uses are described in [04](04-system-architecture.md#process-boundaries): `run\` (coordinator and host records, host connection tokens), `hosts\<bindingId>\` (host data), `sdk\<bindingId>\` (SDK configuration directory) and `logs\`.

### Why a journal with snapshots, not a database

Decision: an append-only JSONL journal per organization, with snapshots and in-memory projections; no database as the source of truth ([ADR 0005](adr/0005-runtime-persistence.md)).

| Criterion (PRD 24.3) | Journal with snapshots | Database (SQLite) |
|---|---|---|
| Reliability | Append plus fsync; a torn tail is detectable and truncatable | WAL is robust, but needs a native module or `node:sqlite`, which is a release candidate in the Node line we target ([design-report.md](research-notes/design-report.md)) |
| Portability | Plain files, no native code, readable by any language a future client uses | Native binary per platform |
| Query needs | Small: current state of open executions plus history browsing; projections in memory cover both | Strong, but unneeded at this volume |
| Concurrent access | One writer by design: the coordinator | Multi-writer, which we do not have |
| Recovery | Event sourcing gives approvals, provenance and replay by construction | A separate audit table would be needed |

Volume is small because response text and deltas are never journaled. Two flip criteria are recorded: add a rebuildable `node:sqlite` index as a cache when history queries outgrow projections (replay of an organization's journal exceeds 2 seconds, or a history query needs more than the projections hold); move the source of truth to SQLite in WAL mode only if the single-writer assumption fails.

### Write mechanics on Windows

- **Single writer.** The coordinator is a single instance per user ([04](04-system-architecture.md#lifecycle-on-windows)), and each organization's state directory has a `.lock` file holding the writer's pid and process start time. A coordinator that finds a live lock owned by another process opens the organization read-only.
- **Append.** Each event is one line of JSON terminated by `\n`, appended to the open segment.
- **Fsync.** A consequential event ([catalogue](#journal-event-catalogue)) is fsynced before the coordinator performs the external effect that depends on it or acknowledges it to an agent or a human. Events queued in the same tick share one fsync. Everything else is fsynced at least once a second.
- **Segments.** A segment closes at 8 MiB; its SHA-256 goes into `manifest.json`, which is written temp, fsync, rename.
- **Snapshots.** Every 5,000 events and on drain or clean shutdown: write `snapshot-<seq>.json.tmp`, fsync, rename. Windows renames fail transiently with `EPERM`, `EBUSY` or `EACCES` while antivirus or the indexer holds the file, so the rename retries with backoff from 50 ms, capped at 2 s per wait, up to 10 times; if it still fails, the previous snapshot stays in use. Directory fsync is not available on Windows and is not needed: snapshots are caches, and the journal is the truth.
- **Paths.** State paths are short and use ids only, so they stay under the legacy path limit with long paths off.

### Recovery mechanics

1. Read the manifest; check closed segments against their recorded hashes.
2. Read the open segment. If its last line lacks a terminating newline or is not valid JSON, truncate to the last newline and journal `JournalRepaired` with the byte count.
3. A sequence gap, a hash mismatch, or an invalid line anywhere other than the tail means the journal was damaged or edited. The organization opens read-only with a banner; no dispatch happens until the user exports and resets its state. We never guess.
4. Load the newest snapshot whose schema is supported and whose `seq` is not beyond the journal; replay later events through upcasters and reducers.
5. Reconcile with each provider ([06](06-execution-and-orchestration.md)).

### What is deliberately not stored

| Not stored | Why | Where it lives instead |
|---|---|---|
| Transcripts: agent responses, reasoning, tool output text | PRD 24.3; the harness is authoritative and keeps them | The host's session data, viewable in native chat while the session exists |
| Streaming deltas | Volume; no product use after the turn | Nowhere |
| Raw tool input | May contain secrets and file contents | A redacted summary: tool name, kind, paths, command text truncated to 500 characters after redaction |
| File contents | Git has them | Commits; handoffs store commit ids and stats |
| GitHub tokens | Credentials | VS Code's sign-in; coordinator and host memory |
| Host connection tokens | Credentials | The per-host token file only |
| Full validation logs | Size and possible secrets | Truncated to the first and last 512 KiB, redacted |

What is stored: references, state transitions, tool-call summaries, structured payloads (reports, plans, proposals), messages we delivered, decisions with their context, delivery receipts, and per-turn token usage as reported.

### Retention and deletion (PRD 21.4)

| Data | Default retention | Deletion |
|---|---|---|
| Open executions | Until closed | — |
| Closed executions | 90 days (policy `retention.closedExecutionDays`; local configuration may shorten, never lengthen) | Compaction drops their detailed events and artifacts and keeps one `ExecutionPurged` summary: ids, objective title, outcome, dates, approval decisions and commit shas |
| Rejected proposal content, including rejected blocked proposals | 30 days | Artifact deleted; the decision event stays. Pending proposals are never deleted automatically; after 90 days they are flagged ([07](07-organizational-knowledge.md#lifecycle)) |
| Coordinator logs | 14 days | Rotated daily |
| Harness sessions | While their execution is open, for review | Disposed (AHP `disposeSession`, SDK `deleteSession`) when the user deletes the execution or at compaction |
| An organization's local state | Until the user removes the organization | "Remove organization from this machine" deletes its state directory after the worktree cleanup checks in [09](09-git-and-workspaces.md), and its entry in `config.json`. The organization repository is the user's and is never deleted by us |
| Approved knowledge | Permanent, in Git | Deprecated or superseded rather than deleted. Removing a committed secret from Git history is a manual history rewrite; the secret scan at approval exists to prevent the need |

Compaction runs during idle exit or on demand, only when no attempt in that organization is dispatched. It writes new segments to `journal.new\`, copying retained events byte-for-byte, fsyncs, swaps the manifest by rename, and deletes the old segments after the next successful start.

## Versioning

| What | Version marker | Rule |
|---|---|---|
| Every file we own | `kind` plus integer `schema` | A reader that does not support a file's `schema` treats that file as read-only and shows it |
| Organization repository layout | `org.json` `layout` | Readers support the current and previous layout |
| Journal events | Per-type `v` in the envelope | Upcast on read, never rewritten |
| Snapshots | `schema` in the snapshot | A snapshot with an unsupported schema is discarded and rebuilt from the journal |
| Machine-local configuration | `schema` | Migrated on load |
| Pipe protocol | `protocolVersion`, `coreVersion` in the handshake | See [04](04-system-architecture.md#lifecycle-on-windows) |
| Capability reports | Stored with host and protocol version | Re-probed on every connection |
| Configuration and knowledge content | Git commits | Each approval is one commit whose message carries the proposal id; per-file history is the Git log |
| Plans | Integer `version` per execution | Every edit is a new version |

Readers preserve unknown fields when they write a file, including frontmatter key order, so a newer client's fields survive an older client's edit.

Journal envelope:

```json
{"seq":1042,"ts":"2026-12-03T10:15:22.481Z","type":"DispatchIntended","v":1,"org":"3f2b6c1e-8d4a-4f0e-9a51-2c7d9e0b4a11","exec":"9a7c1e2d-3b4f-4a5c-9d6e-7f8a9b0c1d2e","task":"c4d5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f","attempt":"77ab0c1d-2e3f-4a5b-8c6d-9e0f1a2b3c4d","actor":{"kind":"coordinator"},"data":{}}
```

`org` must equal the directory's organization id; a mismatch is treated as damage.

## Schema migrations

| Store | Migration | When | Safety |
|---|---|---|---|
| Journal | Upcasters: pure functions from `(type, v)` to `(type, v + 1)`, chained, in `persistence` | On every read | Segments are never rewritten for a version change; golden fixtures of every past version load under the current reader ([11](11-testing-strategy.md)) |
| Snapshots | None | — | Discarded and rebuilt when their schema changes |
| Machine-local configuration | Forward migration function per schema step | On load | Writes `config.json.bak-s<old schema>` first |
| Organization repository | Explicit migration per layout or file schema step | Only when the user runs "Upgrade organization repository" | Previewed as a diff, applied as one commit `co-team: migrate layout <n> to <n+1>`; never automatic on open; collaborators on older versions see the files read-only until they update |
| Native `.agent.md` files | None by us | — | They belong to the native format; only sidecars migrate |

A downgraded coordinator that meets events newer than it understands opens that organization read-only and asks for an update. Downgrade is not otherwise supported.

## Organizational isolation

Isolation is structural: the shapes of the stores and APIs make cross-organization access impossible through our code, rather than relying on a filter that could be forgotten. The security analysis, per PRD 21.2 item with enforcement classes and residual risk, is in [10](10-security-and-enterprise.md#organizational-isolation).

1. **Per-organization state directories.** Each organization's runtime state is physically separate under `state\orgs\<orgId>\`, and its configuration is a separate Git repository. Every journal record carries `org`, checked on read.
2. **A scope handle on every store and tool API.** Every store method and every tool handler takes an `OrgScope`. Only the org registry can mint one. There is no cross-organization query and no API that accepts a bare path.

   ```ts
   // Illustrative only. packages/persistence
   declare const orgScopeBrand: unique symbol;
   export interface OrgScope {
     readonly [orgScopeBrand]: true;          // cannot be constructed outside the org registry
     readonly orgId: string;
     readonly stateDir: string;               // %LOCALAPPDATA%\co-team\state\orgs\<orgId>
     readonly repoRoot: CanonicalPath;
     projectPath(projectId: string, repoId: string, relative: string): CanonicalPath; // throws outside the root
   }
   export interface ToolContext {             // minted by the session manager from a session binding
     readonly scope: OrgScope;
     readonly executionId: string;
     readonly taskId: string;
     readonly attemptId: string;
     readonly memberId: string;
     readonly grants: ReadonlySet<string>;
   }
   ```

3. **Canonicalized project roots that belong to one organization.** On registration and on every load, each local path is resolved with the native realpath (expanding 8.3 short names, junctions and symbolic links), separators normalized, and case-folded for comparison on Windows. Device paths (`\\?\`, `\\.\`), alternate data streams and UNC paths are rejected. A root equal to, inside, or containing a root registered by another organization is rejected. Every path a tool resolves must still be inside its root after resolution, so a junction inside a repository cannot escape it.
4. **One agent host per organization.** Each organization has exactly one AccountBinding and its own dedicated host, so two organizations never share a host's session registry, even on the same GitHub account ([04](04-system-architecture.md#agent-host-processes)). The opt-in built-in binding shares VS Code's host and says so.
5. **Context from the session, not the arguments.** A tool call's organization, execution and task come from the `ToolContext` bound to the session, so an agent cannot name another organization's ids.
6. **Organization-named UI topics.** Every CoreApi subscription names its organization; there is no "all organizations" topic. The org registry lists only names and ids.
7. **No shared caches.** Projections, search indexes and catalogs are held per organization object and keyed by `OrgScope`, never by path alone.

## Shared versus local configuration

| Item | Tier | Reason |
|---|---|---|
| Organization identity | Shared | PRD 24.1 |
| Engineering standards | Shared | PRD 24.1 |
| Project definitions and approved profiles | Shared | PRD 24.1; the project is known even where it is not cloned |
| Approved organizational knowledge | Shared | PRD 24.1 |
| Agent profiles | Shared | PRD 24.1 |
| Team definitions | Shared | PRD 24.1 |
| Reusable workflows | Shared | PRD 24.1 |
| Approval and execution policies | Shared | PRD 24.1 |
| Local repository paths | Local | PRD 24.2, 7.4: machine-specific mappings separate from portable configuration |
| GitHub account per organization (AccountBinding) | Local | An account is a person's, not the organization's |
| Provider configuration references (binding kind, experimental flags, Node path) | Local | PRD 24.2 |
| Personal preferences, local retention shortening | Local | PRD 24.2 |
| Local environment setup (worktree root) | Local | PRD 24.2; setup inputs per project are shared in `project.json` |
| Active organization | Per window, in VS Code workspace state | PRD 24.2 lists it as local; per window prevents cross-organization launches by default |
| Proposals, executions and all other runtime entities | Runtime | PRD 24.3 |

Rules:

- **No machine data in shared files.** The writer rejects a shared file containing a drive-letter or UNC path, an account id or a credential pattern. Shared files refer to repositories by remote URL and id.
- **No organization content in local files.** Local configuration holds ids, paths and preferences only.
- **Writes to the organization repository are commits.** Each user action that changes configuration, and each approval, is one commit authored with the user's Git identity and journaled as `ConfigCommitted`. Before writing, the coordinator checks that the file's blob still matches what it read, so it never overwrites an edit made outside co-team.
- **Authoritative content is the last acknowledged commit.** Instructions, policy and knowledge are read from committed content, not from the working tree, so an uncommitted edit (by the user or by anything else running as the user) is shown as a pending local change and has no effect until committed. Commits not made through co-team are allowed, since the repository is the user's, and are listed as external changes, journaled as `ExternalConfigChangeDetected`; every one of them takes effect only after the developer acknowledges it (`ExternalConfigChangeAcknowledged`), so until then co-team reads the last acknowledged commit. That is `HEAD` whenever every external commit has been acknowledged. A changed mandatory standard also holds the next dispatch until acknowledged (C-65 in [10](10-security-and-enterprise.md#local-persistence)).
- **Sharing is the user's Git workflow.** Pull is a user action (fast-forward only); push is manual. No real-time synchronization (PRD 27).
- **Repository-level and personal agents** (PRD 9.2). A project's own `.github/agents/*.agent.md` stays in the project; importing it creates a sidecar whose `source` points at it. A personal agent from `~/.copilot/agents` is imported by copying it into the organization repository with explicit consent.

## Runtime state management

### Sources of truth

| State | Source of truth | Held in |
|---|---|---|
| Schedule, work and validation dimensions; execution states that are not derived | Coordinator | Journal, projected in memory |
| Session dimension | Provider | Projection refreshed from host events; re-read on reconnect |
| Acceptance dimension | Human | Journal |
| Integration dimension | Git (reachability from the integration branch) | Derived on demand, cached in the projection, journaled as `IntegrationObserved` on change |
| Conversation and tool execution inside a session | Harness | Host session data |
| Configuration and approved knowledge | Organization repository at its last acknowledged commit (pinned per execution, except policy) | Git |

When the journal and the provider disagree, the journal wins for our states and the provider wins for session state; the reconciliation table is in [06](06-execution-and-orchestration.md).

### Projections and ephemeral state

The coordinator keeps one in-memory projection per open organization: assignments, executions, plans, tasks, attempts, sessions, workspaces, gates, approvals, pending proposals, recent messages and receipts. Closed executions older than the snapshot are read lazily from their segments. Ephemeral state is never persisted: streaming text, in-flight tool progress, UI view state, and live session status between events, which is re-read from the host on reconnect.

### Idempotency keys

| Key | Prevents | Mechanism |
|---|---|---|
| Attempt id as session channel | A second session for one attempt | The host rejects a duplicate channel (`SessionAlreadyExists`); recovery adopts the existing session |
| Turn key | A repeated turn | `TurnSent` after sending; on recovery, `findTurn(turnKey)` on the host before sending again |
| Tool call id | A repeated tool effect | Write-type tool events carry `toolCallId`; a repeated call returns the stored result |
| Proposal and message ids derived from `(attemptId, toolCallId)` | Duplicate proposals and relays | Deterministic ids |
| Workspace path derived from repository, execution and task key | Orphaned worktrees after a crash | A worktree found at the derived path on the expected branch is adopted ([09](09-git-and-workspaces.md#steps)) |
| Validation run id | Re-running a finished validation after a crash | `ValidationStarted` and `ValidationFinished` are consequential; a run started but not finished is marked interrupted and run again ([06](06-execution-and-orchestration.md#reconciliation-table)) |

### Journal event catalogue

**Consequential** events are fsynced before the coordinator acts on them or acknowledges them. An event is consequential when losing it in a crash could (a) repeat an external effect: a session, a turn, a relayed message, a resume or a validation run; (b) lose a human decision; or (c) lose an agent's report or proposal after the agent was told it was accepted. Every other event is fsynced within one second and can be lost without harm, because it is recomputed from the host, from Git or from the remaining events.

The envelope (`seq`, `ts`, `type`, `v`, `org`, `exec`, `task`, `attempt`, `actor`) is on every event and not repeated below. All events start at `v` 1. `approval` is an Approval object as defined above.

**Organization, binding and provider**

| Event | Payload | Fsync | Why |
|---|---|---|---|
| `OrgRegistered` | `name`, `repoHead`, `layout` | Yes | Establishes the state directory's identity |
| `AccountBound` | `bindingId`, `kind`, `githubHost`, `accountId`, `accountLabel`, `previousBindingId?` | Yes | Routes every new attempt; a binding change must not be lost |
| `BindingStatusChanged` | `bindingId`, `status` (`connected`, `auth_required`, `account_mismatch`, `blocked`, `unavailable`, `unknown`), `authenticatedAccountId?`, `mismatch?`, `reason?`, `hostInstanceId?` | No | Diagnostic; re-established on connect, and a mismatch is re-detected from the windows' reports |
| `DispatchRefused` | `bindingId`, `reason` (`account_mismatch`, `auth_required`, `blocked`, `unavailable`), `taskIds[]`, `mismatch?` | No | Records each refusal of admission on a binding (C-54); the tasks stay `blocked` with reason `account_mismatch` or are not admitted. Recomputed by the scheduler |
| `ProviderProbed` | `providerId`, `hostInstanceId?`, `hostVersion?`, `protocolVersion?`, `levels`, `unknown[]`, `reportHash` | No | Re-probed on every connection |
| `ConfigCommitted` | `commitSha`, `paths[]`, `action`, `proposalId?` | No | Git holds the change durably; a proposal's commit is re-detected by its `Coteam-Proposal` trailer, so an approval never produces a second commit. Moves a proposal from `approved` to `committed` |
| `ExternalConfigChangeDetected` | `fromSha`, `toSha`, `paths[]`, `mandatoryStandardsChanged` | No | Re-detected from Git |
| `ExternalConfigChangeAcknowledged` | `toSha` | Yes | Human decision. Every commit made to the organization repository outside co-team takes effect only after it: until then knowledge is served and instructions and policy are built from the last acknowledged commit ([07](07-organizational-knowledge.md#index-and-search)); when a mandatory standard changed, the next dispatch in the organization also waits for it (C-65 in [10](10-security-and-enterprise.md#local-persistence)) |

**Assignments and plans**

| Event | Payload | Fsync | Why |
|---|---|---|---|
| `AssignmentSaved` | `assignmentId`, `revision`, `projectId`, `target`, `strategy`, `objective`, `requirements`, `acceptanceCriteria`, `contextRefs`, `preferences`, `approvals`, `validation`, `dependsOn` | No | A draft; at most a second of typing is lost |
| `AssignmentSubmitted` | `assignmentId`, `revision`, `executionId` | Yes | Starts work; the assignment becomes `active` |
| `AssignmentArchived` | `assignmentId` | No | Display only; no work depends on it |
| `ExecutionCreated` | `executionId`, `assignmentId`, `coordination`, `teamId?`, `bindingId`, `leadTaskId?` | Yes | Parent of all later work; creates the `lead` task for assisted and delegated executions |
| `ExecutionStateChanged` | `from`, `to`, `reason` | Yes | Pause and cancel are human decisions; derived transitions are cheap to keep |
| `PlanProposed` | `planVersion`, `origin`, `attemptId?`, `toolCallId?`, `summary`, `architecture`, `reuse[]`, `evidence[]`, `tasks[]`, `gates[]`, `requestedAgents[]`, `openQuestions[]`, `warnings[]` | Yes | An agent's report, acknowledged to the agent |
| `PlanRejectedByValidation` | `attemptId`, `toolCallId`, `errors[]`, `revision` | No | The structured errors were returned to the agent, which can propose again |
| `PlanEdited` | `planVersion`, `baseVersion`, `changes` | No | Human draft edits |
| `PlanApproved` | `planVersion`, `approval`, `tasks: [{taskId, key, kind}]`, `gates: [{gateId, key}]`, `configPin`, `limits`, `baseCommit`, `integrationBranch` | Yes | Must precede the first dispatch; creates the `agent` and `human` tasks |
| `PlanRejected` | `planVersion`, `approval`, `reason` | Yes | Human decision |
| `PlanChangeProposed` | `changeId`, `toolCallId?`, `basedOnVersion`, `reason`, `operations[]` | Yes | A lead's `propose_plan_change`, acknowledged to the agent |
| `PlanChangeDecided` | `changeId`, `approval`, `decision` (`approved`, `rejected`), `newVersion?` | Yes | Human or policy decision; an approved change creates a new plan version |
| `TaskMarkedStale` | `cause: {planVersion?, handoffId?, rejectedTaskId?}` | No | Derived from plan versions and decisions |
| `StaleKept` | `approval` | Yes | Human "keep as is" decision; clears the `stale` flag |

**Tasks, dispatch and sessions**

| Event | Payload | Fsync | Why |
|---|---|---|---|
| `TaskStateChanged` | `dimension`, `from`, `to`, `flags?`, `reason`, `derived` | No | History; derivable from other events |
| `TaskHeld` / `TaskReleased` | `reason` | Yes | Human decision |
| `TaskCancelled` | `reason` | Yes | Human decision |
| `DispatchIntended` | `attemptId`, `attemptNumber`, `memberId`, `agentProfileId`, `providerId`, `bindingId`, `sessionChannel`, `turnKey`, `workspaceId`, `resolvedConfigHash`, `reportNonce` | Yes | Intent before the external effect |
| `WorkspacePrepared` | `workspaceId`, `projectId`, `repoId`, `strategy`, `posture`, `ownership`, `path`, `branch?`, `baseCommit`, `startCommit`, `handoffsApplied[]` | Yes | Records a created worktree before a session uses it |
| `SessionBound` | `sessionChannel`, `resource`, `providerId`, `hostInstanceId?`, `existed` | Yes | Prevents a second session for the attempt |
| `SessionCreateFailed` | `error`, `retriable` | Yes | Counts toward the retry limit |
| `DeliveryReceiptRecorded` | `receiptId`, `items[]`, `capabilityReportHash`, `supersedes?` | No | Rebuilt from the session spec and probe if lost |
| `TurnSent` | `turnKey`, `messageId`, `kind` (the Message kind), `delivery`, `model?`, `agentRef?` | Yes | Prevents a repeated turn |
| `TurnEnded` | `hostTurnId`, `turnKey?`, `origin` (`us`, `other`), `state`, `resumable?`, `error?`, `usage?` | No | Re-read with `fetchTurns` |
| `TurnResumeRequested` | `hostTurnId`, `count` | Yes | Bounds resumes |
| `SessionStatusObserved` | `status`, `activeClient` | No | On change only; re-read on reconnect |
| `TakeoverStarted` | `by` (`native-client`, `developer`), `clientId?`, `head`, `snapshotRef`, `turnCancelled` | Yes | No turns may be sent from here on; the writer lock moves to the developer |
| `TakeoverEnded` | `snapshotRef`, `commits[]`, `changedPaths[]`, `diffStat`, `followUp?` (`review`, `continue`, `validate`), `receiptId` | Yes | Resumes our turns; the change summary goes to the agent with the follow-up ([09](09-git-and-workspaces.md#manual-intervention)) |
| `SessionDisposed` | `reason` | Yes | Ends the attempt's session |
| `AttemptEnded` | `outcome`, `reason` | Yes | Counts toward the retry limit |
| `ReconciliationResolved` | `journalState`, `providerState`, `action`, `decidedBy` (`rule`, `human`) | Yes | Records an ambiguity a human resolved |

**Tools, confirmations and questions**

| Event | Payload | Fsync | Why |
|---|---|---|---|
| `ToolCallHandled` | `toolCallId`, `tool`, `argsSummary`, `outcome` (`ok`, `rejected`, `error`), `errorCode?`, `servedRefs[]`, `resultBytes` | No | Audit of read-only tools: arguments and result sizes, and which knowledge was served, never the returned content |
| `PermissionRequested` | `toolCallId`, `kind`, `toolName`, `summary`, `confidence`, `standingOptionsOffered` | No | Re-read from the host's pending input |
| `PermissionResolved` | `toolCallId`, `approved`, `by` (`human`, `rule`, `other-client`, `setting`, `policy`), `optionId?`, `reason?` | Yes when `by` is `human` or `rule` | Our decision must not be repeated or lost |
| `InputRequested` | `requestId`, `questions: [{id, kind, label}]` | No | Re-read from the host |
| `InputAnswered` | `requestId`, `response`, `answers` (at most 16 KiB) | Yes | Human decision |

**Completion, validation, handoffs and integration**

| Event | Payload | Fsync | Why |
|---|---|---|---|
| `TaskReportReceived` | `toolCallId?`, `via` (`tool`, `report-file`, `human`), `report` | Yes | An agent's or human's report, acknowledged. A report file is accepted only with the attempt's `reportNonce` |
| `CompletionChecked` | `checks: {turnEnded, branchCheckedOut, descendsFromStart, treeClean, checkpointSha?, inScope, outOfScopePaths[], commitsReachable}`, `passed` | No | Recomputed from Git |
| `ReportOverridden` | `approval`, `reason` | Yes | Human decision |
| `ValidationRunApproved` | `runId`, `approval` | Yes | Human decision; only when policy `validation.requireConfirmation` is on |
| `ValidationStarted` | `runId`, `commitSha`, `commands[]` (names from the project's approved list) | Yes | Intent before an external effect; an unfinished run is marked interrupted on recovery |
| `ValidationFinished` | `runId`, `result`, `commands: [{name, exitCode, durationMs, logRef}]`, `reviewerVerdict?` (`approve`, `request_changes`) | Yes | Prevents re-running validation |
| `ValidationWaived` | `approval`, `reason` | Yes | Human decision |
| `AcceptanceDecided` | `approval`, `decision` (`accepted`, `changes_requested`), `comment?` | Yes | Human decision |
| `HandoffPrepared` | `handoffId`, `planVersion`, `fromTaskId`, `fromAttemptId`, `toTaskId`, `edgeLevel`, `commitSha` or `noChanges`, `startSha`, `baseSha`, `stat`, `changedPaths[]`, `checkpoint`, `reportRef`, `validationRef?`, `artifacts[]` | Yes | Fixes what a dependent receives; the provenance manifest ([09](09-git-and-workspaces.md#context-and-artifact-handoffs)) |
| `HandoffApplied` | `handoffId`, `workspaceId`, `order`, `mergeCommit?` | Yes | Prevents a double merge |
| `HandoffConflicted` | `handoffId`, `workspaceId`, `paths[]`, `commits[]` | Yes | Blocks the dependent (`handoff_conflict`) |
| `HandoffConflictResolved` | `handoffId`, `workspaceId`, `resolutionCommit`, `by` (`developer`, `task`), `taskId?` | Yes | Records the verified resolution, human-authored or by a visible task; the dependent becomes eligible |
| `IntegrationApproved` | `taskIds[]`, `approval`, `targetBranch` | Yes | Human decision |
| `IntegrationObserved` | `state`, `sha` | No | Derived from Git |
| `WorkspaceStateChanged` | `lifecycle`, `modification?`, `setup?: {status, exitCode?, logRef?, scriptCommit?}`, `reason?` | No | Re-observed |
| `ExternalEditDetected` | `workspaceId`, `when` (`between_turns`, `within_turn`), `paths[]` | No | Best-effort detection of edits not made by the agent's edit tools ([09](09-git-and-workspaces.md#manual-intervention)) |
| `GitTamperDetected` | `repo`, `refs[]`, `hooksChanged`, `configChanged` | No | `coteam/*` refs or hook configuration differ from the journal; re-detected at the next check |
| `WorkspaceRemoved` | `archiveRef?`, `approval?` | Yes | A removal must not be retried on a path that now holds something else |
| `ArchiveRefsPurged` | `refs[]`, `approval` | Yes | Human decision; makes commits unrecoverable |

**Gates, messages, knowledge, limits and maintenance**

| Event | Payload | Fsync | Why |
|---|---|---|---|
| `GateOpened` | `gateId` | No | Derived: the gate's `after` tasks reached their level and its decision is shown to the developer; the gate stays `pending` |
| `GateDecided` | `gateId`, `approval`, `decision` (`approved`, `rejected`) | Yes | Human decision |
| `MessageRequested` | `messageId`, `toolCallId?`, `kind`, `teammate?`, `from`, `to`, `body`, `summary?` | Yes | An agent action acknowledged to the agent; status `queued` |
| `MessageRejected` | `messageId`, `reason` (`not_permitted`, `unknown_recipient`, `recipient_closed`, `rate_limited`, `loop_suspended`, `too_large`), `retryAfterSeconds?` | No | The rejection was returned to the agent; status `rate_limited` for `rate_limited`, else `refused` |
| `MessageHeld` | `messageId`, `reason` (`not_dispatched`, `human_driving`) | No | Re-derived from the recipient's task state |
| `MessageDelivered` | `messageId`, `toAttemptId`, `pendingMessageId`, `turnKey` | Yes | Prevents a repeated relay |
| `MessageExpired` | `messageId` | No | Undelivered after 24 hours |
| `MessagePairResumed` | `fromMemberId`, `toMemberId` | Yes | Human decision lifting a loop-breaker suspension (the suspension itself is derived from the messages) |
| `KnowledgeProposed` | `proposalId`, `toolCallId?`, `kind`, `target?`, `contentRef`, `contentHash`, `rationale`, `provenance`, `scan` | Yes | An agent, system or developer proposal, acknowledged; status `pending_review` after screening |
| `KnowledgeProposalBlocked` | `proposalId`, `toolCallId?`, `rules[]`, `quarantineRef` | Yes | Screening found a high-confidence secret: status `blocked`; the content is quarantined with the matches replaced by markers, never served |
| `KnowledgeProposalReleased` | `proposalId`, `contentRef`, `contentHash` | Yes | Human decision: the developer reviewed the redacted content and released it to `pending_review` |
| `KnowledgeProposalEdited` | `proposalId`, `contentRef`, `contentHash` | No | Reviewer draft |
| `KnowledgeProposalDecided` | `proposalId`, `approval`, `decision` (`approved`, `rejected`), `supersedes[]`, `scanAtApproval` | Yes | Human decision, journaled before the commit; `ConfigCommitted` then moves it to `committed`. Proposals in `supersedes` (pending on the same target) become `superseded` |
| `LimitReached` | `scope` (`org`, `team`, `execution`, `provider`), `cap`, `value` | No | Recomputed by the scheduler |
| `DynamicAgentAdded` | `memberId`, `agentProfileId`, `approval` | Yes | Human decision |
| `JournalRepaired` | `segment`, `truncatedBytes` | Yes | Records damage |
| `ExecutionPurged` | `executionId`, `summary` | Yes | Retention action |

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| Four categories: configuration, local configuration, knowledge, runtime state | A fourth category beyond PRD 6's three | Treat local configuration as runtime state |
| Organization and runtime ids are UUID v4; configuration ids are immutable slugs equal to file names | Renaming means a new id | UUIDs everywhere; ULIDs |
| Timestamps are ISO 8601 UTC with milliseconds | — | Epoch numbers |
| A Session stores its `channel` with the address form the host accepted (`channelForm`), not a fixed `ahp-session:` form (decision D29 in [00](00-overview-and-decisions.md)) | One more field | Hard-code `ahp-session:/<attemptId>`, which a 1.148.0 host may not accept |
| `kind` and integer `schema` in every file; `layout` in `org.json` | — | Semantic version strings |
| `project.json` separate from `profile.md` | Two files per project | Profile frontmatter holds configuration too |
| Only approved profiles and knowledge are in the organization repository; drafts are proposals in runtime state | Drafts are not shared through Git | A `draft` status in the repository |
| Knowledge paths `knowledge/org/<id>.md` and `knowledge/projects/<projectId>/<id>.md` | One extra directory level | A single `knowledge/<scope>/` level |
| `assurance` separate from lifecycle `status` on knowledge items | Two fields to set | One combined status |
| AgentProfile is the native `.agent.md`, untouched, plus a sidecar that never repeats native fields | Two files per profile | Our own agent format |
| Team overrides are computed per attempt and written only to the generated worktree agent file | Effective configuration is not visible in the repository | Copy the profile per team |
| The overridable-field list lives in the profile sidecar; narrowing is always allowed, widening only within policy | Profiles must list what teams may change | All fields overridable |
| Team graph: agent members, humans and gates as nodes; three separate edge arrays; execution edges optional | Lead teams carry empty arrays | A required workflow graph |
| Workflows are plan templates with the same task shape | No second graph language | A dedicated workflow schema |
| Policy is a file kind in `policies/`, merged strictest-wins | Several files can be harder to read | One policy per organization |
| Validation commands are named in `project.json`; everything else refers to them by name | A new command needs a project edit | Free-text commands in plans |
| Enumerated values owned by [06](06-execution-and-orchestration.md), [07](07-organizational-knowledge.md) and [09](09-git-and-workspaces.md) (task, gate, message, assignment, workspace and proposal states; task kinds; blocked reasons; workspace strategies; knowledge levels and categories) are carried verbatim | Their snake_case values sit beside our kebab-case ones | Our own value names, mapped per document |
| A standard is a list of rules, each with an optional topic key and its own level; one Rule shape for standards, teams, agent sidecars, project and assignment overrides; topic keys registered in `topics.json` | Authors write rule ids and pick topics | One level and topic list per standard (cannot express mixed levels) |
| Blocked knowledge proposals are quarantined with every high-confidence match replaced by a marker, so the developer can review and release them | A redacted copy of flagged content stays in local state until decided | Discard the content outright |
| A proposal's approval and its commit are separate events (`KnowledgeProposalDecided`, then `ConfigCommitted`) | One more step to reconcile after a crash | Commit inside the decision |
| Limit field names follow the limits in [06](06-execution-and-orchestration.md#default-limits) (`maxRetriesPerTask`, `maxResumesPerAttempt`, `maxFixTurns`, `maxPlanChanges`, `messaging`), and the policy example carries the shipped defaults | Renamed fields from the first draft | Attempt counts that differ from the retry counts by one |
| Setup environment variable names (`COTEAM_WORKTREE`, `COTEAM_TASK`, `COTEAM_PORT_OFFSET`) are fixed, not configurable | A project cannot rename them | A configurable variable name per project |
| One Handoff per dependency edge, with the full provenance manifest of [09](09-git-and-workspaces.md#context-and-artifact-handoffs) | A task with three dependents has three records | One manifest listing several targets |
| An AccountBinding per organization, in machine-local configuration | Re-binding on each machine | Account in the organization repository |
| The binding's live status includes `account_mismatch`, set when the host's token or an attached window belongs to another account; each refused admission is journaled as `DispatchRefused` | One more status to show and clear | Warn only, as a banner without a record |
| Active organization is per window, never a global default | One more selection per window | A global active organization |
| Executions pin the organization repository commit at plan approval; policy is read live | Mixed sources of truth during an execution | Pin everything; pin nothing |
| Authoritative content is the last acknowledged commit; external commits are allowed, surfaced, and take effect only after the developer acknowledges them; a changed mandatory standard also holds dispatch | Uncommitted edits have no effect; one extra click after every pull or external commit | Read the working tree; acknowledge only changes to mandatory standards |
| Approval is an object embedded in decision events, not a separate event | The Approval entity is a projection | An `ApprovalRecorded` event |
| Tool-call confirmations are `PermissionResolved` events, not Approvals | Two decision records | One Approval type for everything |
| Messages store everything we deliver into a session, never agent responses; body cap 16 KiB | A long brief is truncated in the record | Store nothing we sent |
| AHP reconnect cursors in a checkpoint file, rewritten at most once a second | A lost cursor costs a snapshot | Journal every sequence number |
| JSONL segments of 8 MiB; snapshots every 5,000 events and on drain, newest two kept | Replay of up to 5,000 events on start | Snapshot per event batch |
| Consequential events fsynced before acting; others within one second | Up to one second of non-consequential history lost in a crash | Fsync every event |
| Torn tail truncated; any other damage opens the organization read-only | A damaged journal blocks dispatch until reset | Skip bad lines |
| Snapshot rename retried with backoff from 50 ms, capped at 2 s, 10 times | A slow snapshot under heavy antivirus scanning | No retry |
| No transcripts, deltas, raw tool input, file contents or tokens stored; tool summaries truncated to 500 characters after redaction; validation logs to 1 MiB | Less detail for later debugging | Store transcripts |
| Retention: closed executions 90 days, rejected proposal content 30 days, logs 14 days; local configuration may only shorten | History disappears by default | Keep everything |
| Compaction copies retained events byte-for-byte, during idle or on demand | Compaction waits for quiet periods | Rewrite with upcasting |
| Journal upcast on read; snapshots discarded on schema change; local configuration migrated on load with a backup; organization repository migrated only by an explicit, previewed commit | Collaborators on old versions are read-only | Automatic repository migration |
| `OrgScope` is a branded handle only the org registry can mint | Every API carries an extra parameter | Filter by organization id |
| Project roots canonicalized with native realpath, case-folded, device paths, streams and UNC rejected, nesting across organizations rejected | Some legitimate UNC setups cannot be registered | Accept paths as given |
| Proposal and message ids derived from `(attemptId, toolCallId)` | Ids are not random | Random ids plus a dedupe table |

## Open until the proof of concept

| Question | Experiment | Default meanwhile |
|---|---|---|
| Which client-chosen address form does the host accept, and does it return that channel as the session URI or its own form? A 1.148.0 host rejected a `subscribe` to `ahp-session:/<uuid>` raced ahead of `createSession` (Verified by run, 2026-11-29, `20261129T171145Z-P0-6`); the accepted form is not yet known | P0 step 8, E1 | Store `channel`, `channelForm` and `resource` |
| Can the host replay from a stored `lastSeenServerSeq` after a coordinator restart, and how far back? | E6 | Replay when offered, snapshot otherwise; cursor in the checkpoint file |
| Which session `config` keys are mutable after creation? | E5 | Policy changes apply to new attempts only |
| Does `usage.model` reliably report the model that actually ran each turn? | E3 | Record what is reported, labelled as reported |
| Does the host accept the `Shell(...)`, `Read(...)`, `Edit(...)` rule syntax in session `permissions` config? | E5 | Keep the syntax; deny rules the host rejects are applied best-effort at confirmation ([10](10-security-and-enterprise.md#master-enforcement-table)) |

[vsc-agent-file]: https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference
