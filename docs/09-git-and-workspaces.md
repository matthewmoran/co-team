# 09 Git and workspaces

This document defines where agents and humans do their work and how code moves between tasks: the workspace strategies and their defaults, the life of a worktree from creation to cleanup, branch naming, environment setup, manual intervention while an agent works, handoffs as commits, integration after developer approval, conflict handling, cleanup safety, and what worktrees cannot protect against. It owns worktrees, branches and handoff mechanics. When a task becomes eligible, what it is told and how its states move are in [06](06-execution-and-orchestration.md); the instruction files written into a workspace are in [07](07-organizational-knowledge.md#instruction-precedence); Workspace and Handoff fields are in [05](05-domain-and-persistence.md), which carries the strategy and state values decided here; the threat model is in [10](10-security-and-enterprise.md). The journal events this document relies on, named as in the [05 catalogue](05-domain-and-persistence.md#journal-event-catalogue), are `WorkspacePrepared`, `WorkspaceStateChanged`, `WorkspaceRemoved`, `ArchiveRefsPurged`, `HandoffPrepared`, `HandoffApplied`, `HandoffConflicted`, `HandoffConflictResolved`, `CompletionChecked`, `TakeoverStarted`, `TakeoverEnded`, `ExternalEditDetected`, `GitTamperDetected`, `IntegrationApproved` and `IntegrationObserved`.

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

The decisions behind this document are recorded in [ADR 0008](adr/0008-worktrees-and-handoffs.md):

- **We own worktrees.** The coordinator creates them with the Git CLI and starts each session in one with `config.isolation: 'folder'`.
- **Handoffs are commits.** A dependent task starts from its predecessors' commits, merged before its session starts. A merge conflict blocks the task.
- **Nothing reaches the developer's branches.** Approved work is merged into an execution-level integration branch; merging that anywhere else is the developer's own Git action.
- **Nothing unrecoverable is deleted without an itemized confirmation.**

All paths below are the Windows defaults from [README](README.md#canonical-names); other platforms use the equivalent per-user directory and need no separate design ([ADR 0013](adr/0013-platform-policy.md)).

## Workspace strategies

PRD 18.1 lists five workspace types. The isolated worktree "per agent or task" has two variants, so there are six strategy values.

| PRD 18.1 type | Strategy | What it is | Writers |
|---|---|---|---|
| Current shared workspace | `shared_current` | The project's registered working directory: the developer's own checkout | Read by default. At most one writer, only when the assignment allows it, with a warning that the agent edits the developer's files |
| Isolated Git worktree per task | `task_worktree` | A worktree we create for one task, on its task branch (or detached for read work) | One: the task's attempt, or the developer during a takeover |
| Isolated Git worktree per agent | `agent_worktree` | One worktree per team member per execution, reused for that member's tasks in sequence; each task still gets its own branch | One |
| Isolated Git worktree per group | `group_worktree` | One worktree per execution on the branch `coteam/<exec6>/group`; tasks take turns on the same branch | One at a time, serialized by the scheduler; read tasks may run alongside |
| Existing working directory | `existing_directory` | A directory the developer already has (another clone or worktree) inside the project's authorized roots | One |
| Custom authorized workspace | `custom_authorized` | Another directory the developer authorizes for one assignment, for example a scratch or documentation folder | One. Without Git there are no handoff commits; the task can only hand off artifacts |

The scheduler admits at most one writer per workspace ([06](06-execution-and-orchestration.md#dependency-scheduling)). **Enforced by our code** for our own dispatches; it cannot stop a human or another program from editing the same folder.

### Defaults by kind of work

| Kind of work | Default | Why |
|---|---|---|
| Lead or planner planning session | `shared_current`, read posture | PRD 18.1 allows a shared workspace for read-only investigation; the lead sees the project as the developer has it, including its native instruction files (AC-08, AC-10 in [01](01-product-requirements.md#acceptance-criteria)) |
| Other read-only investigation of the current state | `shared_current`, read posture | Same |
| Project analysis for a profile | `task_worktree` detached at the head of the default branch, read posture | Every evidence reference must cite one revision ([07](07-organizational-knowledge.md#ai-assisted-analysis-prd-76)) |
| Review of finished work (review task, security review) | `task_worktree` detached at the reviewed handoff commit, read posture | The code under review is not in the developer's checkout, and independent reviewers should not share a folder |
| Implementation, sequential or concurrent | `task_worktree` on the task branch, write posture | Isolation reduces conflicting edits (PRD 18.1) |
| A member running several sequential tasks with expensive setup | `agent_worktree`, write posture (opt-in per member) | Installed dependencies are reused |
| A pipeline on a single branch | `group_worktree`, write posture (opt-in per team) | Every step commits on one branch; handoffs are implicit |
| Human implementation task | `task_worktree` on the task branch, opened in a new VS Code window | Same handoff mechanics as an agent task |
| An agent editing the developer's checkout | `shared_current`, write posture: opt-in per assignment | The developer explicitly wants it; it can never run alongside another writer |

The read posture is requested from the harness (plan mode and deny rules, **Enforced by the harness** where they work, Unverified on a dedicated host, checked 2026-11-28) and verified afterwards by comparing the workspace's status before and after the attempt (**Checked after the fact**). A write posture on `shared_current`, `existing_directory` or `custom_authorized` is refused by plan validation unless the assignment authorizes that directory ([06](06-execution-and-orchestration.md#propose_plan-payload)).

**Shared and developer-owned workspaces** receive our generated instruction files too ([07](07-organizational-knowledge.md#delivery-to-a-session)). They are git-excluded, written when an attempt starts and removed when it ends. While they exist, the developer's own Copilot chat in that folder may also see them, because native discovery reads the folder.

**Agent worktrees** switch branches between tasks: the next task's branch is created at its start commit and checked out only when the tree is clean (the completion rule guarantees that after a successful task). If an abandoned attempt left changes, the next task is `blocked: workspace_dirty` until the developer archives or discards them ([Cleanup](#cleanup)).

**Group worktrees** keep one branch. Each task records the commit it started from and the commit it ended at; that end commit is its handoff. Dependents in the same group simply continue on the branch.

## Worktree lifecycle

```mermaid
stateDiagram-v2
  [*] --> planned : task becomes eligible
  planned --> creating : prepareWorkspace
  creating --> setting_up : worktree added, handoffs merged
  creating --> failed : git error or path conflict
  creating --> blocked_conflict : handoff merge conflict
  blocked_conflict --> setting_up : conflict resolved and verified
  setting_up --> ready : setup succeeded
  setting_up --> failed : setup failed
  ready --> in_use : attempt dispatched
  in_use --> ready : attempt ended, task open
  in_use --> retained : task closed
  ready --> retained : task closed or cancelled
  retained --> in_use : task reopened
  retained --> cleanup_pending : cleanup approved, folder locked
  retained --> removed : cleanup rules met or confirmed
  cleanup_pending --> removed : retry succeeded
  failed --> removed : developer discards
  removed --> [*]
```

Workspace states are ours (**Enforced by our code**); the Git facts behind them are re-read from Git whenever they matter.

### Steps

1. **Create.** When a task becomes eligible ([06](06-execution-and-orchestration.md#the-scheduling-function)), the `git` package creates the worktree outside the repository at `%USERPROFILE%\.ct\w\<repo6>\<exec6>\<task>` (root configurable). `<repo6>` is the first six hex digits of the SHA-256 of the canonical common Git directory path, `<exec6>` the first six of the execution id, `<task>` the task key (at most 24 lowercase characters). A collision on six digits extends both to eight. The command is `git worktree add -b <task branch> <path> <start commit>`, or `git worktree add --detach <path> <commit>` for read work.
2. **Merge handoffs.** For a task with several predecessors, the predecessors' commits are merged into the new worktree before anything else happens ([Context and artifact handoffs](#context-and-artifact-handoffs)).
3. **Exclude and generate.** The repository's `info/exclude` (in the common Git directory, so it applies to every worktree and to the developer's checkout) carries three patterns: `/.github/agents/coteam-*.agent.md`, `/.github/instructions/coteam-org.instructions.md` and `/.coteam/`. They are added once, at project registration, with a disclosure, and removed when the project is unregistered. If the repository tracks a file at one of those paths, registration stops with an explanation. The `.coteam/artifacts/` folder is created in the worktree. The generated agent and rules files ([07](07-organizational-knowledge.md#delivery-to-a-session)) are written later, at dispatch for each attempt, after `DispatchIntended` and before the session is created ([06](06-execution-and-orchestration.md#two-phase-dispatch)).
4. **Set up the environment** ([Environment setup](#environment-setup)).
5. **Associate and start.** The Workspace record is journaled (`WorkspacePrepared`) and associated with the task, attempt and execution at dispatch (`DispatchIntended`, [06](06-execution-and-orchestration.md#two-phase-dispatch)), and the session is created with the worktree as its only working directory and `config.isolation: 'folder'`.
6. **Use.** The attempt holds the writer lock; a takeover moves it to the developer ([Manual intervention](#manual-intervention)).
7. **Inspect.** Status (`git status --porcelain=v2`), the diff against the start commit, the native diff viewer and "open in a new window" are available at any time. Status polling sets `GIT_OPTIONAL_LOCKS=0` so it never takes the index lock while an agent works.
8. **Retain.** When the task closes, its worktree is kept for review (PRD 18.3) until [Cleanup](#cleanup) allows removal.

**Serialization and idempotency.** Git operations that change a repository (adding worktrees, merges, ref updates, branch deletion) run one at a time per common Git directory, through a queue in the `git` package. Creation is idempotent: if the path is already a registered worktree on the expected branch, at the expected start commit or a descendant of it, it is reused; anything else at that path makes the workspace `failed` with an intervention request, and nothing is deleted. A crash during handoff merges leaves a worktree with a merge in progress and no session; recovery aborts the merge and prepares it again ([06](06-execution-and-orchestration.md#reconciliation-table)).

**Hooks.** Every Git command the coordinator runs itself (worktree creation, status, handoff and integration merges, checkpoint and snapshot commits, ref updates, cleanup, organization-repository commits) runs with repository hooks disabled, by pointing `core.hooksPath` at an empty directory for that one invocation (C-53 in [10](10-security-and-enterprise.md), **Enforced by our code**). `git worktree add` would otherwise run a repository's `post-checkout` hook. Commands an agent runs in its own shell run the repository's hooks as usual.

### Workspace metadata (PRD 18.2)

| PRD 18.2 field | What we record | Source |
|---|---|---|
| Project | Project id | Plan |
| Repository | Canonical common Git directory path; remote URL if any | Git |
| Working directory | Canonical worktree path | Coordinator |
| Branch | Task, group or integration branch, or detached | Coordinator, re-read from Git |
| Base commit | The execution's base commit, and the task's own start commit | Journal |
| Associated execution | Execution id, task key | Journal |
| Associated agent session | Every attempt id with its session URI, current one marked | Journal |
| Worktree ownership | `coteam` (we created it) or `developer` (`shared_current`, `existing_directory`, `custom_authorized`) | Coordinator |
| Current modification status | Clean or dirty; counts of modified, untracked and conflicted files; commits ahead of the start commit; time last checked | Git, polled |

We also record the strategy, posture, writer-lock holder, setup status and log, archive and snapshot refs, and the created, retained and removed times. The schema is in [05](05-domain-and-persistence.md).

### Why we do not use the host's worktree isolation

The agent host can create worktrees itself (`isolation: 'worktree'`, host-owned, default `folder`), but "worktrees are created on first send" (Documented, [VS Code sessionConfigKeys.ts][vsc-config-keys], checked 2026-11-28). We do not use it:

- We must merge several predecessors and write the generated instruction files before the session's first turn; a worktree that appears on the first send is too late.
- Archiving a host worktree session commits the worktree and removes it (Documented, [AHP client research note](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28), outside our cleanup rules.
- The host's worktree path and branch naming are not documented (Documented as undocumented, [VS Code worktrees][vsc-worktrees], checked 2026-11-28); we need short paths on Windows and stable branch names.
- No Copilot SDK API for worktrees was found (Unverified: none found, [SDK and CLI research note](research-notes/copilot-sdk-and-cli.md), checked 2026-11-28), so owning worktrees keeps the fallback provider identical.

**What would change it:** experiment E5 showing that host worktrees accept a base commit, a branch name and a path before the first send and that native review and merge work markedly better with them ([12](12-proof-of-concept-plan.md)), or a future host that confines a session's file access only inside its own worktrees. Either reopens [ADR 0008](adr/0008-worktrees-and-handoffs.md).

### Windows hazards

| Hazard | Effect | Handling |
|---|---|---|
| Path length with long paths off | `LongPathsEnabled` is 0 and `core.longpaths` is unset on the development machine (read-only check recorded in the design report, 2026-11-28). Paths over the classic 260-character limit fail in Git and in many tools | Short root and short ids (above). At registration a preflight adds the root length to the longest tracked path and warns above 240 characters. With the developer's consent co-team sets the repository-local `core.longpaths`, which helps Git only; turning on long paths system-wide needs administrator rights and is the owner's action |
| File locks | Dev servers, language servers, test runners, antivirus and an open VS Code window hold files, so `worktree remove`, branch switches and merges fail | Three retries with backoff over about 10 seconds, then `cleanup_pending` and another try at the next coordinator start. co-team never kills processes; it names the folder and asks the developer to close what holds it |
| Case-insensitive refs | Loose refs are files, so on NTFS `coteam/x/API` and `coteam/x/api` collide | Every ref name we create is lowercase; task keys are lowercase by schema |
| Reserved names | `CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9`, `LPT1` to `LPT9`, and names ending in a dot or space cannot be files | The sanitizer for task keys and slugs prefixes such names with `t-` |
| No symlinks | Creating symbolic links needs Developer Mode or elevation | co-team never creates links. The host's `worktreeSymlinkFolders` key (Documented, [AHP client research note](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28) is not used; setup copies files instead. Registration warns when a repository contains symlinks |
| Line endings | `core.autocrlf` rewrites files on checkout | Handoffs are commits, never patches; scope checks compare commits, not working-tree bytes |
| Disk use | Every worktree duplicates the working files and, after setup, installed dependencies | Disk use is shown per execution; `agent_worktree` reuses setups; cleanup reclaims space |
| Shell | Only Windows PowerShell 5.1 is installed on the development machine | Setup scripts ending in `.ps1` run with Windows PowerShell 5.1 unless the project names another interpreter |

Worktrees are not sandboxes. See [Security limitations](#security-limitations).

## Branch management

| Ref | Name | Created | Removed |
|---|---|---|---|
| Task branch | `coteam/<exec6>/<taskKey>-<slug>` | When the task's worktree is created | At cleanup, after its tip is integrated or archived |
| Group branch | `coteam/<exec6>/group` | With the group worktree | Same rule |
| Integration branch | `coteam/<exec6>/integration` | At plan approval, at the base commit | Only by the developer |
| Archive ref | `refs/coteam/archive/<exec6>/<taskKey>/<attempt>` | Before a task branch or worktree holding unintegrated commits is removed | Only by an explicit developer purge |
| Snapshot ref | `refs/coteam/snap/<exec6>/<taskKey>/<n>` | At takeover, hand-back and "archive and remove" | With the task's other refs at cleanup |

**Sanitizing.** The slug comes from the task title: lowercase ASCII letters, digits and hyphens, at most 24 characters, no leading or trailing hyphen, no `..`, no `.lock` suffix, reserved names avoided. Task keys follow the plan schema `^[a-z][a-z0-9-]{1,23}$` ([06](06-execution-and-orchestration.md#propose_plan-payload)).

**Base and start commits.** At plan approval the execution's base commit is fixed: by default the tip of the project's default branch in the local repository; the developer can pick another branch or any commit, including another task's handoff commit, which is how a dependent assignment starts (PRD 12.1). The base never moves during an execution. A task's start commit is the base if it has no predecessors, its predecessor's handoff commit if it has one, and the first predecessor's handoff commit plus merges if it has several. Bringing in newer work from the developer's branch means a new execution, or the developer merging it into the integration branch with their own tools; reachability-based integration state copes with either.

**The developer's branches are never touched.** co-team never checks out, commits to, resets, rebases, deletes or pushes a branch it did not create (**Enforced by our code** for our own Git commands). An agent's shell could do any of these; that is **Advisory**, with tamper checks in [Security limitations](#security-limitations).

**Pushing.** co-team never pushes. A deny rule for `git push` is recommended in the member's permission rules; VS Code's rule syntax includes forms such as `Shell(git *)` (Documented, [VS Code permissionRules.ts][vsc-permission-rules], checked 2026-11-28), but whether `config.permissions` accepts deny rules on a dedicated host, and its value shape, are Unverified (checked 2026-11-28; E5). Until then "agents do not push" is **Advisory**.

**Agent commits and checkpoints.** Agents are told to commit on their task branch (**Advisory**). The completion checks verify that the task branch is checked out and that HEAD descends from the start commit ([06](06-execution-and-orchestration.md#completion-rule)). If the tree is still dirty, the coordinator computes the changed paths including uncommitted and untracked ones, runs the scope check on them, and only if it passes stages all non-ignored changes and makes a checkpoint commit with the repository's configured identity and the trailers `Coteam-Checkpoint: true` and `Coteam-Attempt: <id>`. A scope failure leaves the tree as it is.

**Visibility.** All worktrees of a repository share its refs and objects, so any session can list every `coteam/*` branch. This matters for independent communication mode ([06](06-execution-and-orchestration.md#communication)) and is not preventable without a sandbox.

## Environment setup

A project can define setup in two parts: the portable part in its entry in the organization repository (`setup` in `project.json`: a setup script path relative to the repository, a copy allowlist, a timeout) and the machine-local part in local configuration (environment variable values, an alternative interpreter) ([05](05-domain-and-persistence.md#project)).

**The setup script comes from the default branch, never from an agent's branch.** The coordinator reads the script from the project's default branch at the execution's base commit with `git show <commit>:<script>` (when the developer chose a base that is not on the default branch, from the default branch's tip recorded at plan approval), writes it to the organization's state directory and runs it from there with the worktree as its working directory. It never runs the copy in a task branch or in the worktree, so an agent cannot change what the coordinator runs for the next task; a setup change made in a task takes effect only after it reaches the default branch (**Enforced by our code**, [10](10-security-and-enterprise.md#commands-the-coordinator-runs)). The commit the script was read from is recorded with the workspace (`setup.scriptCommit`).

After the worktree is created and handoffs are merged, and before the session starts:

1. **Copy ignored files on the allowlist** (for example `.env.local`, `appsettings.Development.json`) from the project's registered checkout. Only files that match the allowlist globs and are ignored by Git are copied, and tracked files are never overwritten. Worktrees start from committed files only, as VS Code's own worktrees do (Documented, [VS Code worktrees][vsc-worktrees], checked 2026-11-28).
2. **Run the setup script** taken from the default branch (above) with the worktree as its working directory and a 10-minute timeout (`setup.timeoutSeconds`, default 600), adding `COTEAM_WORKTREE`, `COTEAM_TASK` and `COTEAM_PORT_OFFSET` to its environment; these names are fixed. Output goes to a log in the organization's state directory.
3. **Result.** Exit code 0 makes the workspace `ready`; anything else makes it `failed` and the task `blocked: setup_failed` with the log attached (`WorkspaceStateChanged` with the setup result).

| PRD 18.3 concern | Handling |
|---|---|
| Dependencies | Installed per worktree by the setup command; `agent_worktree` reuses an installation; package managers with a shared store reduce the cost |
| Ignored configuration files | The copy allowlist. The UI warns that copied files are readable by agents |
| Uncommitted changes in the developer's checkout | Not copied. To include them, the developer commits them first or uses `shared_current` |
| Private package feeds | Credentials stay in the user's own configuration, which the agent's shell can already use as the same user. co-team never copies or stores feed credentials |
| Local ports | Each live worktree gets the lowest free slot number; `COTEAM_PORT_OFFSET` is the slot times 10. The setup script can use it, and the brief tells the agent ([06](06-execution-and-orchestration.md#context-handoffs)). The agent's own shell does not inherit it automatically, because session configuration has no per-session environment; a `shellInitScripts` key exists (Documented, [AHP client research note](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28) but its behaviour is Unverified: not researched. **Advisory** |
| Databases and other shared resources | Not isolated by co-team. The setup script can create per-worktree databases from the task id or port offset. A task that needs a shared resource alone declares it in `exclusiveResources`, and the scheduler admits one holder at a time (**Enforced by our code** for our dispatches only) |
| Containers | Not managed by co-team; a setup script may start them. VS Code's Dev Container sessions do not offer worktrees (Documented, [VS Code worktrees][vsc-worktrees], checked 2026-11-28) and are out of MVP scope |

Setup commands are repository code running as the user. Registering a project is the trust decision that covers them ([10](10-security-and-enterprise.md)).

## Manual intervention

Manual development is a normal workflow (PRD 14.3). The developer can open any workspace in a new VS Code window from the dashboard; the extension does this (the exact VS Code command is Unverified: not researched).

**Writer lock.** Each workspace has at most one writer, recorded in the journal and shown in the UI. When the developer opens a workspace whose writer is an agent with a turn in progress, the extension shows a banner: "Agent backend-1 is writing here. Take over, or watch." This is an **advisory lock**: neither Git nor the operating system stops two parties editing the same files, and co-team only stops its own turns.

**Take over.** The task enters `human_driving` ([06](06-execution-and-orchestration.md#takeover-human_driving)) and the developer chooses whether the agent's current turn is cancelled first. The coordinator records HEAD and a snapshot commit of the working tree, built with a temporary index file so the real index, the branch and the files are untouched and untracked non-ignored files are included. The snapshot is kept under `refs/coteam/snap/<exec6>/<taskKey>/<n>` and journaled with HEAD in `TakeoverStarted`.

**Hand back.** The coordinator computes everything that changed since the snapshot: new commits, uncommitted edits and untracked files. It journals the summary (paths, diffstat, commit ids) in `TakeoverEnded` and passes it to the agent with the developer's chosen follow-up: review the changes, continue the task, or validate ([06](06-execution-and-orchestration.md#takeover-human_driving), AC-29). Uncommitted manual changes stay where they are; if the agent does not commit them, the completion checks will.

**Edits without a takeover** are detected at turn boundaries, best effort (**Checked after the fact**), and journaled as `ExternalEditDetected`:

- The coordinator takes a snapshot at the end of every turn and again before it sends the next one. A difference between the two means the workspace changed while no turn was running; the next turn's message tells the agent which paths changed.
- Within a turn, files that changed but were not among the edits the host reported for that turn's tool calls (`edits` on `chat/toolCallReady`, Documented, [AHP chat channel][ahp-chat-doc], checked 2026-11-28) are listed as "changed outside the agent's edit tools". Shell commands also produce such changes, so this is a hint, not an attribution.

**Human tasks** use the same workspaces and handoffs; the developer holds the writer lock from Start to the report ([06](06-execution-and-orchestration.md#human-participation)).

## Context and artifact handoffs

A Handoff is a commit plus a manifest. The handoff commit is the task branch's tip after the completion checks, including any checkpoint commit. The manifest is journaled as `HandoffPrepared`, one per dependency edge, with these contents (schema in [05](05-domain-and-persistence.md#handoff)): handoff id, execution, plan version, source task and attempt, target task, handoff commit, start commit, base commit, diffstat, changed paths (at most 500), report id, validation result ids, artifacts (name, size, SHA-256), creation time and whether a checkpoint commit was made. It is the provenance record for the handoff (PRD 16), and `get_handoff` serves it to agents ([06](06-execution-and-orchestration.md#get_handoff-payload)).

**One predecessor.** The dependent's branch starts at the predecessor's handoff commit: `git worktree add -b <branch> <path> <handoff commit>`.

**Several predecessors.** With several predecessors, the dependent's worktree starts at the first predecessor's handoff commit, in deterministic order (topological rank, then task key), and the other predecessors' handoff commits are merged into it before its session starts; the dependent therefore receives only its predecessors' work on top of the base, never unrelated integrated work, and its preparation does not depend on when integrations are approved. Each further handoff commit is merged with a non-fast-forward merge commit (`coteam: handoff <from> into <to>`, with trailers), journaled as `HandoffApplied`; a handoff commit that is already an ancestor of HEAD is skipped. Every merge completes before the session is created, so the dependent's first turn already sees all predecessor code (AC-23). The integration tip is never the starting point for a dependent; merging approved work into the integration branch is the separate step in [Integration approval](#integration-approval).

**Conflict.** If a merge stops on a conflict, the coordinator aborts it, leaving the worktree at the last clean state, and the task becomes `blocked: handoff_conflict` with the conflicting paths and the two commits involved (`HandoffConflicted`; the workspace is `blocked_conflict`). No session exists yet, so nothing is lost ([Conflict handling](#conflict-handling)).

```mermaid
flowchart LR
  base["Execution base commit"] --> a["Task A branch: handoff commit a1"]
  base --> b["Task B branch: handoff commit b1"]
  a --> cw["Task C worktree created at a1"]
  cw --> m{"Merge b1 into C before its session starts"}
  b --> m
  m -- "clean" --> cs["C session starts with a1 and b1 present"]
  m -- "conflict" --> cb["C blocked: handoff_conflict, merge aborted"]
  cb --> r["Developer resolves, or a conflict-resolution task, or re-sequencing"]
  r --> v{"Both a1 and b1 ancestors of HEAD, tree clean?"}
  v -- "yes" --> cs
  v -- "no" --> cb
```

**Upstream changes before dispatch.** If a predecessor reopens and produces a new handoff commit after the dependent's worktree was prepared but before its session started, the worktree is discarded and prepared again. That is safe because no session and no human has touched it, which the coordinator checks (HEAD equals its own last merge and the tree is clean). After dispatch, the dependent is flagged `stale` instead ([06](06-execution-and-orchestration.md#downstream-effects-prd-122)).

**Conflict prediction.** `git merge-tree --write-tree` computes a merge result without touching any worktree or index. The coordinator runs it between the branch tips of tasks that will meet in a common dependent or in the integration branch, at every turn end of a running sibling and at completion; between a handoff commit and the integration tip before integration; and, for information, between the integration branch and the developer's chosen target branch. Predicted conflicts appear as warnings with the paths involved and never block anything by themselves. The minimum Git version that supports this mode is Unverified: not researched; preflight checks for it, and without it prediction is turned off.

**Commits, never patches.** Patches drift with line endings, lose binary files and mode bits, and cannot be verified by reachability.

**Non-code artifacts.** Documentation and contracts that belong in the repository are committed on the task branch like code. Anything else the agent puts in `.coteam/artifacts/` and lists in its report; at completion the coordinator copies it into the execution's artifact store under the organization's state directory and records its hash (at most 10 artifacts of 1 MB each). Build outputs are not handed off unless committed; dependents rebuild.

**Other projects** are never added as working directories. Agents read them through `read_reference` ([07](07-organizational-knowledge.md#read_reference)); modifying one needs its own task and worktree in that project, authorized by the developer.

## Integration approval

Integration merges a task's handoff commit into the execution's integration branch `coteam/<exec6>/integration`, and happens only after the developer approves it through the integration gate ([06](06-execution-and-orchestration.md#approval-gates)). Nothing merges automatically (PRD 18.4).

**Review with existing tools.** On a 1.148.0 dedicated host the session's changesets (this turn's, uncommitted) list the changed files as git does (Verified by run `20261129T213337Z-P0-10`, one file); co-team still reads the diff from git, and may show the host's per-turn changeset beside it. Before approving, the developer sees the diff from the start commit to the handoff commit in VS Code's native diff viewer, the worktree in the Source Control view of its own window, the report and its criteria checklist, validation results, the scope check result, stale flags and predicted conflicts ([08](08-user-experience.md)). The exact VS Code commands used to open diffs are Unverified: not researched. The AHP changeset channel can show the same changes but is a release candidate (stability 1.2, Documented, [AHP versioning][ahp-versioning], checked 2026-11-28); we use it only for display and treat Git as the truth.

**Preconditions** (**Enforced by our code**): acceptance `accepted` or `not_requested`; validation `passed` or `waived`; not `stale`, or kept by a developer decision; scope check passed.

**Mechanism.** The coordinator merges without a worktree: `git merge-tree --write-tree <integration tip> <handoff commit>` produces the merged tree; if it is clean, `git commit-tree` creates a merge commit with both parents, the message `coteam: integrate <taskKey>` and trailers `Coteam-Task`, `Coteam-Execution` and `Coteam-Approval`; then `git update-ref` moves the integration branch from the old tip to the new commit only if it still points at the old tip, so a concurrent change fails instead of being overwritten. No hooks run and no files are touched. Without `merge-tree --write-tree`, the coordinator uses an integration worktree at `...\<exec6>\integration` and a normal non-fast-forward merge.

**Batches.** Several tasks approved together are merged one at a time in topological order, then by task key; a conflict stops the batch at that task, and the integration dimension of that task becomes `conflicted`.

**State from reachability.** A task's integration value is derived from Git: `integrated` when its handoff commit is an ancestor of the integration tip, otherwise `ready` or `conflicted` from the latest prediction ([06](06-execution-and-orchestration.md#integration)). The developer may merge with any Git tool, and VS Code offers a "Merge Changes" operation for host worktree sessions (Documented, [VS Code worktrees][vsc-worktrees], checked 2026-11-28); reachability covers all of them. We never call `invokeChangesetOperation` to merge (the operation is Documented, [AHP client research note](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28).

**After integration.** Merging the integration branch into the developer's own branch, or opening a pull request from it, is the developer's action with their own tools. co-team shows the predicted conflicts against the target branch and the Git command, and does nothing else.

## Conflict handling

Conflicts surface at three points:

| Point | Effect |
|---|---|
| Prediction between sibling branches or against the integration tip | A warning; nothing is blocked |
| Handoff merge while preparing a dependent | The dependent is `blocked: handoff_conflict` before any session exists |
| Integration merge | The task's integration is `conflicted`; a batch stops |

Resolution paths, chosen by the developer:

1. **Resolve by hand.** For a handoff conflict, the coordinator repeats the failing merge in the dependent's worktree, leaving the conflict markers, and opens the worktree in a new window so the developer can use VS Code's merge editor. When the developer has committed the merge, the coordinator verifies that no merge is in progress, the tree is clean, and every predecessor's handoff commit is an ancestor of HEAD; the task then becomes eligible, and the resolution commit is recorded as human-authored (`HandoffConflictResolved`, `by: developer`). A resolution by a conflict-resolution task (below) is recorded the same way with `by: task`.
2. **Conflict-resolution task.** A plan change adds a visible agent task with a write posture in the dependent's worktree, instructions that list the conflicting paths and both sides, and the dependent depending on it. Its result is verified the same way. In delegated mode the lead may propose such a task; it is never created silently.
3. **Re-sequence.** A plan change makes one predecessor depend on the other, so the later one is rebuilt on top of the earlier one. This costs a re-run of the later task, which becomes `stale`.

For an integration conflict the resolution happens on the task's side, never on the integration branch directly: the developer or a conflict-resolution task merges the integration tip into the task branch, which produces a new handoff commit; the developer then approves its integration again.

co-team never resolves conflicts automatically: no `-X ours` or `-X theirs` strategy options, no automatic reuse of recorded resolutions, and no agent resolution without a visible task. Advanced automated merging and conflict resolution stay deferred (PRD 18.4, 27). Plan validation already warns when parallel tasks have overlapping write scopes ([06](06-execution-and-orchestration.md#propose_plan-payload)).

## Cleanup

**Safety rules** (**Enforced by our code**). A worktree co-team created may be removed without asking only when all of these hold:

1. No open task uses it, and every session bound to it is already disposed.
2. No takeover is active and no writer lock is held.
3. Git status shows no changes, including untracked files. Ignored files, such as installed dependencies and copied allowlist files, do not count.
4. Its branch tip is reachable from the integration branch or preserved under `refs/coteam/archive/...`.
5. No merge, rebase or cherry-pick is in progress.

In every other case co-team asks for an **itemized confirmation** that lists exactly what would be lost: uncommitted files (count and the first 50 paths), untracked files, commits not reachable from the integration branch or an archive ref, sessions that would be disposed (disposal removes their history from the agent host), and whether a VS Code window appears to have the folder open. The choices are:

| Choice | Effect |
|---|---|
| Archive and remove (default) | Commits the uncommitted state as a snapshot commit, archives it and the branch tip under `refs/coteam/archive/...`, disposes the listed sessions, then removes the worktree. Nothing becomes unrecoverable |
| Remove anyway | Removes with `git worktree remove --force` and deletes the branch. `--force` is used only after this explicit, itemized confirmation, never implicitly |
| Keep | Nothing changes |

**When.** A worktree is retained while its task is open and after it closes. Once the execution is terminal, worktrees that meet all five rules are removed automatically after 7 days (configurable), with a notification; everything else appears in a cleanup list for the developer.

**How.** `git worktree remove <path>`, retried on file locks and then marked `cleanup_pending` ([Windows hazards](#windows-hazards)); `git worktree prune` for administrative entries whose folders have already disappeared; a task branch is deleted only after its tip is integrated or archived. Archive refs stay until the developer purges them explicitly; the purge is itemized too, recorded with its Approval (`ArchiveRefsPurged`), and by default never happens.

**Developer-owned workspaces** (`shared_current`, `existing_directory`, `custom_authorized`) are never removed. co-team only deletes the files it generated there and `.coteam/`, whose artifacts were already copied at completion.

VS Code's own "Open Worktree Cleanup" commits non-ignored changes and removes the folders of the Agents window's worktrees (Documented, [VS Code worktrees][vsc-worktrees], checked 2026-11-28). co-team does not rely on it and its sessions do not use host worktrees.

## Security limitations

**Worktrees are not sandboxes** (PRD 18.3). An agent's shell runs as the developer's user and can read and write anything that user can: other worktrees, the developer's checkout, other organizations' repositories, the organization repository, co-team's state directory, and the agent host's endpoint registry, whose entries hold a connection token readable by the same user (Documented, [VS Code LOCAL_ENDPOINT.md][vsc-local-endpoint], checked 2026-11-28; the resulting self-approval threat is in [10](10-security-and-enterprise.md)). Confinement needs the harness sandbox: `sandboxEnabled` is a session configuration key (Documented, [AHP client research note](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28), but its behaviour on Windows is Unverified (checked 2026-11-28) and is tested in E5.

**The shared Git directory is a shared attack surface.** All worktrees of a repository share its objects, refs, configuration and hooks directory. An agent can read other tasks' branches, move or delete refs, edit `info/exclude` or configuration, or install a hook in the common hooks directory that would then run for the developer's own Git commands. Mitigations:

- Handoffs, integration and cleanup refer to journaled commit ids, never to branch names alone, and archive refs keep commits alive.
- At every turn end and before every Git operation of its own, the coordinator compares the `coteam/*` refs with the journal and fingerprints the hooks directory and the hook-related configuration (`core.hooksPath`, `include`); a difference is reported to the developer (`GitTamperDetected`, **Checked after the fact**).
- Our own Git commands run with hooks disabled.

| Control | Enforcement class |
|---|---|
| One writer per workspace, among our dispatches | Enforced by our code |
| Handoff merges completed before a dependent's session starts; conflicts block | Enforced by our code |
| No merge into the integration branch without the developer's approval; no change to the developer's branches by co-team; no push by co-team | Enforced by our code |
| Cleanup safety rules and itemized confirmation | Enforced by our code |
| Read posture for planning, analysis and review sessions | Enforced by the harness where plan mode or deny rules apply (Unverified on a dedicated host); otherwise Checked after the fact |
| Writes stay inside the task's modification scope | Checked after the fact (completion scope check); prevented only by a harness sandbox |
| Reads stay inside the workspace | Not enforceable without the sandbox; Advisory |
| Agents do not push, do not touch other branches, do not edit the developer's checkout | Enforced by the harness if deny rules work on a dedicated host (Unverified); otherwise Advisory, with tamper checks Checked after the fact |
| Edits during an agent's turn coordinated with the developer | Advisory lock; detection at turn boundaries Checked after the fact |
| Exclusive shared resources | Enforced by our code among our dispatches only |
| Setup scripts taken from the default branch, never from a task branch | Enforced by our code |
| Coordinator Git commands run without repository hooks (C-53) | Enforced by our code |

Other limits to keep in view:

- Generated instruction files hold organization rules, not secrets, but anything that reads the folder can read them.
- Files on the copy allowlist may contain secrets; the developer chooses them, with a warning that agents can read them.
- Setup scripts and repository hooks are repository code running as the user; registration is the trust decision ([10](10-security-and-enterprise.md)). Taking the script from the default branch keeps an agent from changing it for the next task, but not a human commit on that branch.
- An agent writing in `shared_current` can change anything in the developer's checkout, including the developer's uncommitted work, which is why that option is opt-in and warned.

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| We create and own worktrees with the Git CLI; sessions use `isolation: 'folder'` | We maintain worktree code, cleanup and Windows handling | The host's worktree isolation (created on first send, archive removes it, naming undocumented) |
| Six strategy values for the five PRD types (`task_worktree` and `agent_worktree` split "per agent or task") | One more value to explain | Treat per-agent as a task-worktree option |
| Planning and read-only investigation default to `shared_current` with a read posture | Generated files appear briefly in the developer's checkout; posture partly advisory | A detached worktree for every read session |
| Analysis and review default to detached worktrees at a pinned commit | Worktree cost for read work | Read the developer's checkout (unpinned revision) |
| Write posture on developer-owned workspaces only when the assignment allows it | One more authorization step | Allow freely, or never |
| Worktree root `%USERPROFILE%\.ct\w\<repo6>\<exec6>\<task>` with six-digit hashes, extended to eight on collision | Paths are not human-readable | Readable long names (break with long paths off) |
| Workspaces are prepared when a task becomes eligible, before capacity is free | Worktrees exist for queued tasks | Prepare on admission |
| Git mutations serialized per common Git directory; status polling with `GIT_OPTIONAL_LOCKS=0` | Throughput limited per repository | Parallel Git operations with lock contention |
| Coordinator Git commands run with hooks disabled (C-53 in [10](10-security-and-enterprise.md)); agents' commands run hooks | Repository hooks do not check our merges and checkpoints | Run hooks on our operations too |
| `info/exclude` patterns added at registration and shared by all worktrees of the repository | A small change to the developer's repository configuration | Per-worktree configuration (`extensions.worktreeConfig`) |
| Several predecessors: start at the first predecessor's handoff commit, in deterministic order (topological rank, then task key), and merge the other predecessors' handoff commits before the session starts; no unrelated integrated work. [06](06-execution-and-orchestration.md#context-handoffs) states the same rule | The dependent does not see unrelated integrated changes | Start from the integration tip, as the design report proposed, which depends on approval timing |
| Setup scripts are read from the project's default branch at the execution's base commit (or the default branch's tip recorded at plan approval when the base is elsewhere) and run from a copy outside the worktree, never from a task branch | Setup changes made in a task apply only after they reach the default branch | Run the script in the worktree as checked out |
| One handoff manifest per dependency edge | Several records for a task with several dependents | One manifest with several targets |
| Generated instruction files are written at dispatch, not during preparation; preparation only git-excludes their paths and creates `.coteam/artifacts/` | A prepared worktree does not yet show the files | Write them during preparation, before the attempt's configuration is resolved |
| A conflict aborts the merge and blocks the task; resolution by hand, by a visible task, or by re-sequencing | Some manual work | Automatic resolution strategies (deferred by PRD 27) |
| Conflict prediction with `merge-tree --write-tree`, warnings only; off if Git lacks it | Depends on the installed Git version | No prediction |
| Integration without a worktree (`merge-tree`, `commit-tree`, compare-and-swap `update-ref`) | Plumbing commands to maintain | Merge in an integration worktree (kept as the fallback) |
| Batch integration in topological order, stopping at the first conflict | Partial batches | All or nothing |
| Integration conflicts are resolved on the task branch, never on the integration branch | One more approval round | Resolve directly on the integration branch |
| Integration state derived from reachability | Must poll Git | Trust our own record of merges |
| Base commit fixed at plan approval | Long executions drift from the developer's branch | Rebase tasks on a moving base |
| Checkpoint commit of leftovers at completion, only after the scope check passes, with trailers | Commits the agent did not make itself | Refuse completion until the agent commits |
| Snapshot commits built with a temporary index for takeover and between-turn detection | Extra objects in the repository | `git stash` (touches the stash ref, misses untracked files) |
| Port offset `COTEAM_PORT_OFFSET` = slot times 10, told to the agent in the brief | Agents may ignore it | Per-session environment (not available) |
| Setup: copy allowlist, then a setup command with a 10-minute timeout; `.ps1` runs on Windows PowerShell 5.1 by default | Projects must write a setup script for complex environments | Symlinked folders or host `worktreeIncludeFiles` |
| Retention: worktrees kept after tasks close; automatic removal 7 days after the execution ends only if all five safety rules hold | Disk use for a week | Remove on close, or never automatically |
| "Archive and remove" as the default cleanup choice; `--force` only after itemized confirmation | Archive refs accumulate until purged | Delete without archiving |
| Lowercase refs, sanitized slugs, reserved names prefixed with `t-` | Less expressive names | Preserve case |
| Group branch `coteam/<exec6>/group`, archive refs `refs/coteam/archive/<exec6>/<taskKey>/<attempt>`, snapshot refs `refs/coteam/snap/<exec6>/<taskKey>/<n>` | New names to keep consistent | Notes in the journal only |
| Tamper checks on `coteam/*` refs and hook configuration at turn ends | Detection, not prevention | No checks |
| Workspace states `planned`, `creating`, `setting_up`, `blocked_conflict`, `ready`, `in_use`, `retained`, `cleanup_pending`, `removed`, `failed` | One more state machine to keep in step with the task's schedule | Derive workspace state from Git alone |
| Generated files in developer-owned workspaces exist only while an attempt runs there | They are visible to the developer's own chat meanwhile, and rewritten for every attempt | Leave them in place until cleanup |

## Open until the proof of concept

| Open question | Evidence needed | Default assumed meanwhile |
|---|---|---|
| Is folder isolation on our worktrees sufficient, and how do host worktrees behave (location, path length, meaning of `branch`, archive effect)? | E5 | Folder isolation on our worktrees |
| Does `sandboxEnabled` confine reads and writes on Windows, and can `config.permissions` deny `git push` and edits on a dedicated host? | E5 | No: those restrictions are advisory, with after-the-fact checks |
| Does the report-driven diamond hand both predecessors' commits to the dependent, and does a forced conflict block it? | E10, five runs | Yes, as designed |
| Does native chat expose a merge for folder-isolated sessions? | E7 | Irrelevant to correctness, because integration state comes from reachability |
| Does the installed Git support `merge-tree --write-tree`? | Preflight | Yes; if not, prediction is off and integration uses a worktree |
| Will long paths be enabled system-wide on the development machine? | Owner action (administrator rights) | No: short root plus repository-local `core.longpaths` with consent |

[vsc-config-keys]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/common/sessionConfigKeys.ts
[vsc-permission-rules]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/common/permissionRules.ts
[vsc-local-endpoint]: https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md
[vsc-worktrees]: https://code.visualstudio.com/docs/agents/run/worktrees
[ahp-chat-doc]: https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md
[ahp-versioning]: https://raw.githubusercontent.com/microsoft/agent-host-protocol/HEAD/docs/specification/versioning.md
