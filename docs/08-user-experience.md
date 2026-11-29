# User experience design

This document defines what the developer sees and does in co-team: how the product's objects are grouped for the user, how they are reached from VS Code's activity bar, status bar, commands and menus, and the screens for agents, teams, assignments, plans, executions, sessions, projects and knowledge, each with a wireframe. It owns screens and wireframes (PRD 31.8). The behaviour behind the screens is owned elsewhere and linked rather than restated: state transitions and scheduling rules in [06](06-execution-and-orchestration.md), entity fields and file formats in [05](05-domain-and-persistence.md), the instruction resolver and knowledge lifecycle in [07](07-organizational-knowledge.md), worktree and handoff mechanics in [09](09-git-and-workspaces.md), and the authoritative enforcement table in [10](10-security-and-enterprise.md).

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

## Information architecture

### One organization at a time

Everything the developer works with belongs to exactly one Organization. No screen shows two organizations' content side by side. The one exception is the list of organizations registered on this machine, which shows names and repository paths only.

```mermaid
flowchart LR
  org["Organization"]
  org --> proj["Projects and profiles"]
  org --> std["Standards"]
  org --> know["Knowledge items and proposals"]
  org --> prof["Agent profiles"]
  org --> team["Teams"]
  team --> mem["Team members, lead, three edge layers"]
  org --> asg["Assignments"]
  asg --> exe["Executions"]
  exe --> plan["Plan versions"]
  exe --> task["Tasks and gates"]
  task --> att["Attempts"]
  att --> ses["Sessions, owned by the harness"]
```

The product is grouped around the three questions a developer asks:

| Question | Answered by | Contents |
|---|---|---|
| What is happening, and what needs me? | Work view, execution dashboard, session panel | Needs attention, running executions and their tasks, drafts, history |
| Who does the work? | Teams and Agents view, team designer, agent profile editor | Teams, members, agent profiles |
| What do they know and work on? | Organization view, organization and project screens, knowledge screen | Projects, standards, knowledge, organization settings |

### Main journey

```mermaid
flowchart LR
  a["Pick organization and project"] --> b["Pick agent or team"]
  b --> c["Describe objective, attach context"]
  c --> d{"Coordination"}
  d -- "individual or manual" --> f["Start"]
  d -- "assisted or delegated" --> e["Review and edit plan"]
  e --> g["Approve plan"]
  g --> f
  f --> h["Dashboard: answer, approve, steer"]
  h --> i["Review diff, accept or request changes"]
  i --> j["Integrate"]
  h --> k["Review knowledge proposals"]
```

### Where each surface lives

VS Code's guidance is to use tree views for lists and webviews only where needed, pairing a tree for the list with a webview for the detail (Documented, [webview UX guidelines](https://code.visualstudio.com/api/ux-guidelines/webviews), checked 2026-11-28). co-team follows it: every list is a native tree, every complex editor is a webview in an editor tab.

| Surface | Kind | PRD | Opened from |
|---|---|---|---|
| Work, Teams and Agents, Organization | Tree views in one activity-bar container | 20.1 | Activity bar |
| Active organization and target project | Status-bar item | 20.1 | Always visible |
| Organization management | Webview tab | 20.3 | Organization view, status bar, command |
| Project profile editor | Webview tab | 20.3, 7.5 | Projects node, command |
| Agent profile editor | Webview tab | 20.3, 9 | Agent profiles node |
| Team designer | Webview tab (canvas) | 20.3, 11 | Teams node |
| Assignment form | Webview tab | 20.4, 13 | `+` on Work, context menus, command |
| Plan review (plan editor) | Webview tab (same canvas as the designer) | 20.3, 13.3 | Needs attention, Work view |
| Execution dashboard and history | Webview tab | 20.3, 20.5, 17 | Work view, command |
| Session panel | Webview tab | 14.1 | Task nodes, dashboard |
| Knowledge screen (review, approved, outdated, standards) | Webview tab | 20.3, 8 | Knowledge and Standards nodes |
| Resolved instructions preview | Read-only editor tab | 7.2 | Command, team member menu |
| Change review | VS Code diff editor | 18.4, 20.2 | Task menu, dashboard, session panel |
| Agent worktree | VS Code window | 14.3, 18.3 | Task menu, session panel |
| Log | Output channel `co-team` | 20.2 | Status bar menu, command |

### Conventions used on every screen

**Enforcement badges.** Every setting or action that restricts or directs what an agent may do carries the enforcement class defined in [docs/README.md](README.md#enforcement-classes). Navigation and display actions (open, show, review) carry none.

| Class | Badge text | Icon | Tag in the wireframes |
|---|---|---|---|
| Enforced by our code | Enforced: co-team | Lock | `[ours]` |
| Enforced by the harness | Enforced: Copilot (the harness's name) | Lock | `[harness]` |
| Checked after the fact | Checked after | Magnifier | `[after]` |
| Advisory | Advisory | None, text only | `[advisory]` |
| Recorded as not delivered in the DeliveryReceipt | Not delivered | Warning | `[not delivered]` |

- The first four rows are the four enforcement classes, one badge each. `Not delivered` is not a fifth class: it is a delivery status that replaces a control's class badge when its DeliveryReceipt records that the control was not applied.
- Only the two enforced classes show a lock. An advisory control never shows a lock or a shield, and its label never says "prevent", "block" or "restrict".
- Configuration screens (agent profile, team, organization policy, assignment form) show the class a control will have, given the provider's capability report. Session screens show the class actually recorded in that session's DeliveryReceipt. Where the two differ, the session screen shows the receipt and a warning.
- Hovering or focusing a badge gives the full class name, the mechanism (for example "permission rule sent in session configuration"), and a link to the enforcement table in [10](10-security-and-enterprise.md).

**State.** Tasks are shown with the six state dimensions from [docs/README.md](README.md#canonical-names), using their canonical values. Tree rows have room for one fact, so they show a headline chosen by a fixed priority: input needed (question or permission), then other needs-attention reasons, then awaiting acceptance, then blocked with its reason, then running or human driving, then queued, then the closed outcome. The dashboard and session panel always show all six. Nothing shows a progress percentage, an estimated time, a progress bar, or a cost figure. The only spinner is on a session whose turn is in progress.

**Needs attention.** One list, used by the Work view, the dashboard and the status-bar count. An item enters it when a human action is the next step:

| Reason | Comes from | Primary action |
|---|---|---|
| Permission request | session `input_needed` (confirmation) | Approve once / Deny |
| Question from an agent | session `input_needed` (question) | Answer |
| Plan or plan change awaiting approval | execution `awaiting_plan_approval`, plan change pending | Review plan |
| Gate awaiting approval | Gate on the critical path | Approve / Reject |
| Human task ready | Task assigned to the developer, schedule `ready` | Open / Mark done |
| Awaiting acceptance | acceptance `awaiting` | Review diff, Accept / Request changes |
| Idle without a report after one reminder | work `idle_unreported` | Open session / Mark reported |
| Disconnected or unknown session | session `disconnected`, `unknown` | Open session / Retry |
| Failed attempt with retries exhausted | work `reported_failed` or `abandoned` | Retry / Reassign / Cancel |
| Handoff conflict | schedule `blocked`, reason `handoff_conflict` | Open merge in worktree |
| Stale task after a plan change | schedule flag `stale` | Keep / Re-run / Cancel |
| Account binding mismatch or host unreachable | coordinator | Sign in / Show log |

Items are ordered by reason in the order above (the first two block a running session), then oldest first. Knowledge proposals are counted on the Knowledge node, not here, because they never block work.

**Organization in every tab.** Each webview tab is bound to one organization when it opens, and its title starts with the organization name in brackets, for example `[Acme] Team: Core team`. Switching the window's active organization does not rebind open tabs; they keep their prefix and show a one-line banner naming their organization.

**Wireframe notation.** `[Button]`, `[text field    ]`, `[choice v]` for a dropdown, `(*)` and `( )` for radio buttons, `[x]` and `[ ]` for checkboxes, `v` and `>` for expanded and collapsed tree nodes. Values shown in wireframes are illustrative; defaults belong to the owning documents.

## Navigation

### Activity-bar container and three tree views

One activity-bar entry, `co-team`, opens a container with three tree views: **Work**, **Teams and Agents** and **Organization**.

```text
+--+---------------------------------------------------------------------+
|  | CO-TEAM                                                             |
|##| v WORK                                            [+] [filter] [...]|
|  |   v Needs attention (4)                                             |
|  |       ! T4 Frontend: permission to run "pnpm add csv-stringify"     |
|  |       ? T2 Backend API: question "Cursor or offset pagination?"     |
|  |       # Plan change v3 "Invoice export": awaiting approval          |
|  |       * T1 Data model: awaiting acceptance                          |
|  |   v Invoice export          billing-service - Core team - running   |
|  |       T1 Data model         awaiting acceptance                     |
|  |       T2 Backend API        input needed: question                  |
|  |       T3 PDF renderer       running                                 |
|  |       T4 Frontend           input needed: permission                |
|  |       G1 Security review    blocked: waiting on T2, T3, T4          |
|  |       T5 Tests              blocked: waiting on G1                  |
|  |   > Drafts (2)                                                      |
|  |   > History                                                         |
|  | v TEAMS AND AGENTS                                       [+] [...]  |
|  |   v Core team                               lead: Architect         |
|  |       * Architect               Software architect                  |
|  |         Backend 1               Backend engineer                    |
|  |         Backend 2               Backend engineer                    |
|  |         Frontend                Frontend engineer                   |
|  |         Tester                  Test engineer                       |
|  |         Reviewer                Code reviewer                       |
|  |   > Agent profiles (8)                                              |
|  | v ORGANIZATION: ACME                                         [...]  |
|  |   v Projects (4)                                                    |
|  |       billing-service           target                              |
|  |       docs-service                                                  |
|  |       customer-portal                                               |
|  |       payco-sdk                 not on this machine                 |
|  |   > Standards (12)                                                  |
|  |   > Knowledge (38 approved, 3 to review)                            |
|  |     Organization settings                                           |
+--+---------------------------------------------------------------------+
| status bar:  ...      co-team: Acme / billing-service (4)      ...     |
+------------------------------------------------------------------------+
  ## = co-team activity-bar icon
```

- **Work.** Needs attention comes first and is hidden when empty. Then one node per execution that is not terminal (`planning`, `awaiting_plan_approval`, `running`, `paused_scheduling`), with project, team and execution state in the description and its tasks and gates as children in plan order. Drafts holds draft assignments and draft plans. History holds the ten most recent terminal executions and a "Show all" entry that opens the history screen.
- **Teams and Agents.** Teams, with their members as children and the lead marked `*`. Agent profiles, grouped by role tag.
- **Organization.** Its title names the active organization. Projects (the target project marked; projects without a local path marked "not on this machine"), Standards (mandatory and default), Knowledge (approved count and proposals awaiting review), and Organization settings.
- Work is expanded by default; the other two views start collapsed after first use and remember their state.
- With no organization registered, the container shows an empty-state message with two actions: "Create organization" and "Open organization repository".

### Status-bar item

One item shows the window's active organization and target project, and the needs-attention count when it is not zero: `co-team: Acme / billing-service (4)`.

- Click opens a quick pick: Switch organization, Set target project, Show needs attention, Show log.
- The tooltip shows the AccountBinding (GitHub account and host), the host binding (dedicated or built-in), and the coordinator connection.
- Warning texts replace the normal text when something blocks work: `co-team: no organization`, `co-team: Acme (sign in as octo-acme)`, `co-team: coordinator not running`, `co-team: host unreachable`.
- The active organization is per window ([05](05-domain-and-persistence.md) owns where it is stored). The target project defaults to the registered project that contains the window's workspace folder, otherwise the last one used. Both are always shown, and editable, in the assignment form; launching never relies on an invisible default (PRD 21.2).

### How this avoids overcrowding

PRD 20.1 lists ten navigation areas. Giving each a view would fill the sidebar with mostly collapsed headers. Three views, split by the question the developer is asking, hold all ten:

| PRD 20.1 area | Where it lives | Why there |
|---|---|---|
| Organizations | Status bar (switch), Organization settings screen (manage) | Switching is frequent and must be visible; managing is rare |
| Engineering standards | Organization view > Standards | Part of what the organization knows |
| Project catalog | Organization view > Projects | Same |
| Organizational knowledge | Organization view > Knowledge | Same |
| Agent profiles | Teams and Agents view | Who does the work |
| Engineering teams | Teams and Agents view | Same |
| Assignments | Work view > Drafts, and each execution node | An assignment is either a draft or has an execution |
| Active executions | Work view | What is happening now |
| Execution history | Work view > History (ten recent), history screen (all) | Rarely needed; a collapsed node, not a view |
| Settings | Organization settings screen; machine-level preferences in VS Code settings | Not a list, so not a tree |

The rules behind this: lists in trees and details in editor tabs; group nodes show counts so they can stay collapsed; only the active organization is ever listed; no webview views in the sidebar, because native trees are lighter, keyboard-accessible and themed for free.

### Commands

All commands are in the command palette under the `co-team:` category. Command ids use the prefix `coteam.`.

| Command | Id | Also in |
|---|---|---|
| New Assignment | `coteam.newAssignment` | `+` on Work |
| Assign to Agent... / Assign to Team... | `coteam.assignToAgent` / `coteam.assignToTeam` | Explorer and editor menus, team and project nodes |
| Add to Assignment Context | `coteam.addToAssignmentContext` | Explorer and editor menus |
| Show Needs Attention | `coteam.showNeedsAttention` | Status-bar quick pick |
| Open Execution Dashboard | `coteam.openDashboard` | Execution nodes |
| Show Execution History | `coteam.showHistory` | History node |
| Switch Organization / Set Target Project | `coteam.switchOrganization` / `coteam.setTargetProject` | Status bar |
| New Organization / Open Organization Repository | `coteam.newOrganization` / `coteam.openOrganizationRepository` | Empty state, organization screen |
| Register Project... | `coteam.registerProject` | Projects node |
| Analyze Project (propose profile) | `coteam.analyzeProject` | Project node |
| New Agent Profile / Import Native Agent... | `coteam.newAgentProfile` / `coteam.importNativeAgent` | Agent profiles node |
| New Team / Open Team Designer | `coteam.newTeam` / `coteam.openTeamDesigner` | Teams node |
| Review Knowledge | `coteam.reviewKnowledge` | Knowledge node |
| Preview Resolved Instructions | `coteam.previewInstructions` | Team member node, standard node |
| Pause Scheduling / Resume Scheduling | `coteam.pauseScheduling` / `coteam.resumeScheduling` | Execution nodes, dashboard |
| Open Session / Open Worktree / Open in Native Chat | `coteam.openSession` / `coteam.openWorktree` / `coteam.openInNativeChat` | Task nodes, dashboard, session panel |
| Review Changes | `coteam.reviewChanges` | Task nodes, dashboard, session panel |
| Take Over / Hand Back | `coteam.takeOver` / `coteam.handBack` | Task nodes, session panel |
| Clean Up Worktrees... | `coteam.cleanUpWorktrees` | Execution nodes |
| Show Log | `coteam.showLog` | Status-bar quick pick |

No default keybindings are contributed, to avoid conflicts; users can bind any command.

### Context menus

| Where | Entries |
|---|---|
| Explorer, one or more files or folders | Assign to Agent..., Assign to Team..., Add to Assignment Context |
| Editor tab and editor body | Assign File to Agent..., Assign File to Team..., Add to Assignment Context |
| Task node | Open Session, Open Worktree, Review Changes, Open in Native Chat (when supported), Take Over / Hand Back, Cancel, Retry, Reassign..., Accept, Request Changes..., Mark Reported... (only when `idle_unreported`), Start Dependent Assignment... |
| Gate node | Approve Gate..., Reject Gate... |
| Human task node | Open, Mark Done... |
| Execution node | Open Dashboard, Open Plan, Pause Scheduling / Resume Scheduling, Cancel Execution..., Clean Up Worktrees... |
| Needs-attention item | Its primary action (table above), Open Session |
| Team node | Assign Work..., Open Designer, Duplicate, Delete... |
| Team member node | Edit Overrides, Open Profile, Preview Resolved Instructions |
| Agent profile node | Edit, Duplicate, Export as .agent.md, Show Teams Using, Delete... |
| Project node | Open Profile, Analyze Project, Open Folder, Set as Target Project, Assign Work..., Unregister... |
| Knowledge item, proposal or standard | Review / Open, Mark Verified, Deprecate..., Preview Resolved Instructions (standards) |

Entries ending in `...` ask for confirmation or input before acting.

### Assigning a selected file or folder

1. The selected paths are canonicalized the same way project roots are ([10](10-security-and-enterprise.md) owns the rules).
2. The project of the first selected path, among the active organization's registered projects, becomes the target project. If no registered project contains it, co-team shows "This folder is not part of a registered project in Acme" with a Register Project action. If the path belongs to a project of another organization on this machine, the command refuses and names that organization; it never switches organization silently.
3. Selections inside other projects of the same organization are added as read-only references and labelled so.
4. The assignment form opens with organization, project and context filled in. The selected folders also become the default modification scope, shown as `[after]` and editable, because writes are checked against it after each turn rather than prevented.

## Agent management

### Agent profile list

Agent profiles are listed under Teams and Agents, grouped by role tag. From the list a developer can create, edit, duplicate, import, export and delete profiles (PRD 9). Organizing is by role tag plus free tags; there are no folders. Deleting a profile that a team uses is refused with a list of the teams and members that reference it. Deletion removes the profile's files from the organization repository, so it can be recovered from Git history.

### Agent profile editor

```text
+- [Acme] Agent profile: Backend engineer ------------------------------------------+
| Name        [Backend engineer           ]   Role tag [backend v]  Tags [api, db]  |
| Description [Implements services and APIs in the target project             ]    |
| Source      co-team profile: agents/backend-engineer.agent.md + sidecar           |
|             [Open as file] [Preview generated agent] [Export .agent.md]           |
|-----------------------------------------------------------------------------------|
| ROLE AND PERSISTENT INSTRUCTIONS                                       [advisory] |
| +-------------------------------------------------------------------------------+ |
| | You implement backend changes in the assigned worktree. Before writing new    | |
| | code, search the organization catalog for existing implementations ...        | |
| +-------------------------------------------------------------------------------+ |
| Context references  + docs/architecture.md (target project)            [advisory] |
| Knowledge sources   org: integrations, patterns;  project: all         [advisory] |
|-----------------------------------------------------------------------------------|
| RUNTIME                                                                           |
| Harness      [Copilot v]   Claude, Codex: not available in the MVP         [ours] |
| Model        [<from your plan's model list> v]                             [ours] |
|              applies to every turn co-team sends; native turns use your picker   |
|              models your policy disables are not listed                 [harness] |
| Tools        [x] read [x] search [x] edit [x] execute [ ] web [x] todo  [harness] |
|              co-team tools: knowledge (6), report_task_result              [ours] |
| Deny rules   + Shell(git push *)                                        [harness] |
| Approval     (*) manual  ( ) assisted  ( ) auto     policy may remove   [harness] |
| Sandbox      not available on this host                                 [harness] |
|-----------------------------------------------------------------------------------|
| WORK DEFAULTS                                                                     |
| Working environment   [Worktree per task v]                                [ours] |
| Writes stay in modification scope   diff checked after each turn          [after] |
| Validation commands   [pnpm test] [pnpm lint]  pass on exit code 0         [ours] |
| Validation criteria   [New endpoints have tests              ]         [advisory] |
| Acceptance by me required by default  [x]                                  [ours] |
| May propose plans (lead)              [ ]                                  [ours] |
| May request additional agents         [ ]  only if the team allows it      [ours] |
|-----------------------------------------------------------------------------------|
| Used by: Core team (Backend 1, Backend 2)        [Save] [Duplicate] [Delete...]   |
+-----------------------------------------------------------------------------------+
```

Every PRD 9.1 field, the control that edits it, and its class:

| PRD 9.1 field | Control | Class | Note |
|---|---|---|---|
| Name, description | Text | Not a restriction | Written to the agent file's `name` and `description` |
| Role and responsibilities | Text, in the instructions | Advisory | |
| Harness selection | Dropdown | Enforced by our code | Copilot only in the MVP; others shown disabled |
| Model selection | Dropdown from the provider's model list for this organization's AccountBinding | Enforced by our code on turns co-team sends; availability enforced by the harness | Model and agent are chosen per message in AHP (Documented, [AHP session commands](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/types/channels-session/commands.ts), checked 2026-11-28), so a turn typed in native chat may use another model. The model actually used is shown per turn from reported usage |
| Persistent instructions | Markdown body | Advisory | Becomes the role agent's body |
| Context references | Path list | Advisory | Delivered as references in the brief; read through tools |
| Relevant knowledge sources | Scope and category picker | Advisory | A search hint. What an agent can retrieve at all is fixed by its organization and project scope, enforced by our code |
| Available tools | Checklist of native tool aliases | Enforced by the harness on turns that carry the role agent | Aliases `read`, `search`, `edit`, `execute`, `web`, `todo`, `agent`, `*` (Documented, [custom agent file reference](https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference), checked 2026-11-28) |
| Available tools (co-team) | Fixed list, read-only | Enforced by our code | Granted per session by role; see [07](07-organizational-knowledge.md) and [06](06-execution-and-orchestration.md) |
| Tool restrictions where supported | Deny-rule list | Enforced by the harness when the host accepts permission rules | Shown as best-effort when the capability report says rules are not applied; value shape is tested by E5 |
| Permission preferences | Approval mode | Enforced by the harness, for the calls the host asks about | Default manual; enterprise policy can remove automatic approval (Documented in VS Code source, `copilotApprovalPolicy.ts`, per the [AHP client capabilities note, section 3](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28). Manual does not mean every call asks: a 1.148.0 host ran a read-only shell command without asking in manual mode (Verified by run `20261129T202203Z-P0-9`); the UI shows such calls as "ran without asking", and the setting's label says that the host decides which calls ask ([10](10-security-and-enterprise.md#native-tools)) |
| Approval requirements | Acceptance required by default | Enforced by our code | Gates are added per team or plan |
| Default working environment | Workspace strategy | Enforced by our code | Where the session runs. Isolation from other paths is not a sandbox ([09](09-git-and-workspaces.md)) |
| Ability to delegate work | "May propose plans" | Enforced by our code | Grants `propose_plan` and `propose_plan_change` only when the member is also a lead |
| Ability to create additional agents | "May request additional agents" | Enforced by our code | Effective only if the team enables dynamic agent creation, within its limit |
| Default validation expectations | Commands, criteria text | Commands enforced by our code; criteria advisory | The coordinator runs the commands; the criteria guide the agent |

"Preview generated agent" opens a read-only tab with the role agent co-team writes into a worktree (`.github/agents/coteam-<member>.agent.md`), so the developer sees exactly what the harness receives. Delivery is described in [ADR 0009](adr/0009-instruction-delivery.md).

Custom agents in Copilot-harness sessions may depend on a VS Code setting, `github.copilot.chat.cli.customAgents.enabled`, which is off by default (Documented setting, [custom agent file reference](https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference); its effect on a host we start is Unverified, checked 2026-11-28). If the capability probe reports that role agents are not delivered, the editor shows a banner and the role badge turns to `[not delivered]`.

### Native agent definitions

PRD 9.2 asks for discovering, importing, editing and referencing existing `.agent.md` files.

- **Import** lists agent files from registered projects' `.github/agents` folders and the personal `~/.copilot/agents` folder. Import copies the file byte-identical into the organization repository and adds a sidecar for co-team-only fields ([05](05-domain-and-persistence.md) owns both formats). co-team never writes under `~/.copilot`.
- **Reference** lets a team member use a repository's own agent file in place, for that project only. The editor shows it read-only with "Edit it in the repository"; co-team adds nothing to its role, and the organization rules still load from the generated instructions file.
- **Edit** uses the same editor. Frontmatter fields that the Copilot harness ignores (`handoffs`, `agents`, `argument-hint`, `advancedOptions` are Local-harness only) are kept and shown greyed with "ignored by the Copilot harness" (Documented, [custom agent file reference](https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference), checked 2026-11-28).
- **Open as file** opens the agent file in a normal text editor for raw edits; the form reloads on save.

### Overrides

Team-level overrides are edited in the team designer's member panel, assignment-level overrides in the assignment form and the plan editor's task form. An overridden field shows both values, for example `Model  <model B> (team override; profile: <model A>) [Reset]`. Fields a profile does not permit to be overridden are shown disabled with "not overridable". Overrides never modify the profile file (PRD 6.4).

## Team designer

The designer follows the designer-scope ruling in [docs/README.md](README.md#refinements-since-the-approved-plan) and [ADR 0011](adr/0011-designer-scope.md): a node-based canvas, in the MVP in full. It is built with `@xyflow/react` (React Flow), as PRD 22.1 suggests.

```text
+- [Acme] Team designer: Core team --------------------------------------------------------+
| Add [Member v] [Human] [Gate]                                  [Auto-layout] [List view] |
| Show [x] Execution ==>  [x] Communication - -  [x] Context ..>                           |
| Draw (*) Execution  ( ) Communication  ( ) Context                                       |
+-------------------------------------------------------------+----------------------------+
|                        +----------------+                   | MEMBER: Backend 1          |
|                   +===>| Backend 1      |==========+        | Profile  Backend engineer  |
|  +--------------+ |    | worktree/task  |          |        |          [Open profile]    |
|  | * Architect  |=+    +----------------+          |        | Name  [Backend 1        ]  |
|  |   lead       |            -    -                v        | Workspace                  |
|  | shared, r/o  |=+          -    -          +-----------+  |  [Worktree per task v]     |
|  +--------------+ |    +----------------+    | <G>       |  |                     [ours] |
|        :          +===>| Frontend       |===>| Security  |  | Overrides                  |
|        :               | worktree/task  |    | review    |  |  Model [inherit v]  [ours] |
|        :..............>+----------------+    +-----------+  |  Extra instructions        |
|                                                    |        |  [                  ]      |
|                                                    v        |                 [advisory] |
|  +--------------+                      +--------------+     | May message                |
|  | (H) You      |<=====================| Tester       |     |  Frontend            [ours]|
|  | manual test  |                      | worktree/grp |     |----------------------------|
|  +--------------+                      +--------------+     | TEAM                       |
|                                                             | Coordination [Lead v]      |
|  ==>  execution dependency     - -  communication           | Messaging [Defined v]      |
|  ..>  context sharing          *    lead                    | Max sessions [3]    [ours] |
|  (H)  human participant        <G>  approval gate           | Dynamic agents off  [ours] |
+-------------------------------------------------------------+----------------------------+
| Problems: none.   Can run in parallel: Backend 1, Frontend.           [Save] [Duplicate] |
+------------------------------------------------------------------------------------------+
```

### What the canvas covers

| PRD 11 item | How |
|---|---|
| Add existing agent profiles | "Add Member" picks a profile; each placement is a new TeamMember, so one profile can appear several times (Backend 1, Backend 2) |
| Create new agents | "Add Member > New profile..." opens the agent profile editor and places the result |
| Configure individual members | Member panel on the right |
| Move and arrange nodes | Drag; positions are saved with the team. "Auto-layout" arranges by dependency rank |
| Designate a team lead | "Lead" toggle in the member panel; at most one lead; shown as `*` |
| Communication relationships | Communication edges |
| Execution dependencies | Execution edges |
| Context-sharing relationships | Context edges |
| Identify parallel opportunities | Members with no execution path between them at the same rank are listed in the footer and highlighted on request |
| Human approval gates | Gate nodes |
| Human-performed tasks | Human participant nodes on the execution path |
| Workspace strategies | Team default plus a per-member override in the member panel |
| Save and reuse | Save writes the team to the organization repository; Duplicate copies it; any assignment can use it |

### Nodes

| Node | Represents | Shape in the canvas | Panel fields |
|---|---|---|---|
| Agent member | A TeamMember bound to an AgentProfile | Box with name, profile, workspace strategy; `*` if lead | Profile, instance name, workspace, overrides, who it may message |
| Human participant | The developer performing a step (manual implementation, manual testing, architectural decision) | Box marked `(H)` | Step name, instructions, completion evidence expected |
| Approval gate | A human approval between steps (security approval, code review, integration approval, architecture decision) | Box marked `<G>` | Gate kind, what the approver should check, whether policy requires it |

In the MVP the only human is the developer using co-team; a human node means "you". Approvals record the developer's Git identity ([05](05-domain-and-persistence.md)).

### Three edge kinds

Execution dependencies, communication and context sharing are separate arrays in the team file ([05](05-domain-and-persistence.md)) and look different on the canvas. Colour is never the only difference: each kind has its own line pattern and end marker, and every edge has a text label for assistive technology.

| Kind | Meaning | Line | Direction | Cycles | What enforces it |
|---|---|---|---|---|---|
| Execution dependency | The target cannot start until the source reaches a level: `reported`, `validated`, `accepted` or `integrated` | Solid, filled arrowhead, level as label | Directed | Refused | The scheduler, enforced by our code ([06](06-execution-and-orchestration.md)) |
| Communication | The two members may message each other through `message_teammate` | Dashed, no arrowhead when two-way | Either or both ways | Allowed | Our messaging tool, enforced by our code; shared files remain an advisory side channel ([ADR 0010](adr/0010-mediated-communication.md)) |
| Context sharing | The target may read the source's handoff artifacts (reports, commits, summaries) without depending on it | Dotted, document marker at the target | Directed | Allowed | `get_handoff` scope, enforced by our code |

The layer checkboxes show or hide each kind; the "Draw" choice decides which kind a new connection creates. Communication edges matter only when the team's messaging mode is "Restricted to defined relationships" (shown as "Defined" in the dropdown). With "Through a designated lead" the designer draws member-to-lead edges greyed and read-only; with "Direct between members" every pair may talk and no edges are needed; with "Independent" the layer is disabled and the message tool is not granted. The modes are defined in [06](06-execution-and-orchestration.md).

### Cycle prevention

Only execution edges are checked. When a developer drops an execution edge that would close a cycle, the drop is refused and an inline message names the cycle, for example "Tester > Backend 1 > Frontend > Tester would be circular". A team file edited by hand that contains an execution cycle opens with the cycle highlighted and cannot be saved until it is removed. Communication and context edges may form cycles freely (PRD 11).

### Workspace strategy per member

The team has a default and each member may override it. The dropdown offers the six strategies [09](09-git-and-workspaces.md) defines from PRD 18.1 (current shared workspace, worktree per task, worktree per agent, worktree per group, existing working directory, custom authorized workspace), plus "Default for the kind of work", which is preselected and applies 09's defaults: a read posture in the shared workspace for planning, a detached worktree for review, a worktree per task for implementation. The choice of where a session runs is `[ours]`; staying inside it is `[after]` at best, because Git worktrees are not security sandboxes.

### Team settings

The panel's Team section holds the PRD 10 fields: name and description; team instructions `[advisory]`; coordination strategy (manual, workflow, lead agent) `[ours]`; messaging mode (Independent, Through a designated lead, Direct between members, Restricted to defined relationships) `[ours]`; maximum concurrent sessions `[ours]`; human approval requirements (plan approval, acceptance, gates) `[ours]`; dynamic agent creation, off by default, with a limit `[ours]`; default validation `[ours]` for commands and `[advisory]` for criteria; and per-member overrides. Execution dependencies, context-sharing rules and workspace strategy are edited on the canvas.

### Simple teams

A team needs no workflow graph (PRD 11, 4.3). A team with members and a lead and no execution edges is valid and is the expected shape for lead-agent and assisted coordination; the canvas lays its members out in a row and shows "Simple team: the order is decided per assignment". Only the "workflow" coordination strategy needs execution edges or a saved plan, and the designer warns when that strategy is chosen without them.

### Saving and reuse

Save writes the team definition to the organization repository ([05](05-domain-and-persistence.md) owns the file format and commit rules). A team's execution layer is its reusable workflow; a saved plan is the other kind ("Save plan as workflow" in the plan editor). There is no third, general-purpose workflow editor in the MVP.

### Problems panel

The footer lists what would stop the team being used: a lead missing for lead-agent coordination, a gate with nothing downstream, a member whose profile was deleted, workflow strategy without execution edges, a communication edge drawn while the messaging mode is not "Restricted to defined relationships". Problems link to the node or edge.

### List view

"List view" shows the same team as two tables, members and edges, and is fully keyboard operable: each row can be edited, and "Connect to..." creates an edge through a picker instead of a drag. It is the accessible twin of the canvas and edits the same model.

### Plan editor reuse

The plan editor is the same canvas component in plan mode. Nodes are Tasks (each bound to a member slot or to the developer) and Gates. Only execution dependencies are editable there, with their level; the team's communication and context layers are shown read-only and can be toggled. Task details are edited in the side form. See [Planning and approval](#planning-and-approval).

## Assignment creation

The assignment form is optimized for the PRD 20.4 sequence: organization and project, agent or team, objective, context, coordination, then plan review or start.

```text
+- [Acme] New assignment -------------------------------------------------------------+
| Organization  [Acme v]     account octo-acme, signed in        required every launch |
| Project       [billing-service v]   C:\src\billing                                   |
| Assign to     ( ) Agent profile  (*) Team  ( ) Team lead only  ( ) Me (human task)   |
|               [Core team v]                                                          |
| Coordination  ( ) Manual: I write each member's task                                 |
|               ( ) Assisted: an agent proposes a plan, I edit and approve it          |
|               (*) Delegated: the lead plans and coordinates; I approve the plan      |
|--------------------------------------------------------------------------------------|
| OBJECTIVE                                                                [advisory]  |
| [ Let customers export invoices as CSV and PDF from the billing portal. Reuse      ] |
| [ existing PDF rendering if the organization already has one.                      ] |
| CONTEXT                                                                              |
|  Files and folders     src/invoices/  (from Explorer)  [+ Add]           [advisory]  |
|  Modification scope    src/**, test/**                                       [after] |
|  Read-only references  docs-service  [+ Add]                                  [ours] |
|  Knowledge             "PDF generation pattern" (approved)  [+ Add]       [advisory]  |
| ACCEPTANCE AND VALIDATION                                                            |
|  Acceptance criteria   [Export handles 10,000 invoices       ] [+]        [advisory]  |
|  Validation commands   [pnpm test] [pnpm lint]                                [ours] |
|  Acceptance by me      [x] required          Integration approval: always     [ours] |
| EXECUTION                                                                            |
|  Working environment   [Team defaults v]                                      [ours] |
|  Model override        [none v]   individual assignments; teams: per task     [ours] |
|  Concurrent sessions for this execution  [3]                                  [ours] |
|--------------------------------------------------------------------------------------|
| Runs up to 3 Copilot sessions at once on octo-acme. Usage counts against that        |
| account's Copilot plan. co-team shows the token counts the host reports, not cost.   |
|                                                  [Save draft]  [Request plan]        |
+--------------------------------------------------------------------------------------+
```

- **Organization** is always shown and required (PRD 21.2). Changing it clears project, context and assignee, because none of them can cross organizations. If the AccountBinding for the organization is not signed in, the primary button is replaced by "Sign in as octo-acme" and nothing can start ([ADR 0014](adr/0014-account-binding.md)).
- **Assign to** covers the four PRD 6.5 targets. "Me" creates a human task.
- **Individual assignments** (PRD 13.1) show model override and working environment directly. The primary button is **Start**.
- **Manual group assignments** show a row per member: instructions and "depends on". "Open in plan editor" draws the dependencies on the canvas. **Start** records the developer's plan as approved; the developer wrote it, so starting is the approval.
- **Assisted** uses the team's lead as planner if one is designated, otherwise the profile chosen in a Planner field that appears for this strategy. The planner proposes once; it does not coordinate during execution.
- **Delegated** requires a lead. The lead proposes the plan and stays the coordinator during execution, within the limits in [06](06-execution-and-orchestration.md).
- For assisted and delegated, the primary button is **Request plan**; the plan appears in Needs attention when ready. Plan approval is required unless the organization allows auto-approval, and auto-approval is never offered for a plan that adds agents or writes to another project ([06](06-execution-and-orchestration.md)).
- **Save draft** keeps the assignment under Work > Drafts.
- The usage notice states facts only: AHP reports token counts and has no cost or credit field (Documented, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28).

Entry points: the `+` on Work, "Assign Work..." on a team or project node, "Assign to Agent/Team..." on files and folders, and the command palette. Each opens the same form with what it knows already filled in.

## Planning and approval

```text
+- [Acme] Plan: Invoice export   v2, proposed by lead (Architect)   draft ------------------+
| billing-service - Core team - Delegated        Valid: yes          [Compare with v1 v]    |
| [Approve plan]  [Request revision...]  [Reject...]                 Saved automatically    |
+------------------------------------------------------------+------------------------------+
|                                                            | TASK T2  Backend API         |
|  [T1 Data model]==>[T2 Backend API]==>[T4 Frontend]==+     | Origin      lead             |
|         ||                                           |     | Assignee    [Backend 1 v]    |
|         ++=====>[T3 PDF renderer]==================+ |     | Instructions                 |
|                                                    v v     | [Add GET /invoices/export   ]|
|                                  [<G1> Security review]    | [returning CSV and PDF links]|
|                                             ||             | Depends on  T1  [reported v] |
|                                             vv             |                       [ours] |
|                                       [T5 Tests]           | Acceptance criteria          |
|                                                            |  - CSV and PDF links returned|
|  plan mode: nodes are tasks; team layers read-only         |                   [advisory] |
|  Show [x] Execution  [ ] Communication  [ ] Context        | Validation [pnpm test] [ours]|
|                                                            | Workspace [Worktree/task v]  |
|                                                            |                       [ours] |
|                                                            | Modification scope           |
|                                                            |  src/api/**, test/api/**     |
|                                                            |                      [after] |
|                                                            | Acceptance required [x][ours]|
|                                                            | [+ Gate after] [Remove task] |
+------------------------------------------------------------+------------------------------+
| PROBLEMS (co-team validation)  none                                                       |
| QUESTIONS FROM THE LEAD (1)  "Should T3 reuse the renderer in docs-service?"   [Answer]   |
| REQUIRED BY POLICY  G1 Security review, organization policy           [ours] locked       |
| LIMITS THAT APPLY  tasks 6 of 20 (organization) - sessions 3 (execution) - new agents 0   |
| CHANGES FROM v1  + T3 PDF renderer   ~ T2 assignee Backend 2 > Backend 1   ~ T4 depends   |
+-------------------------------------------------------------------------------------------+
```

PRD 13.3 asks for these actions; each maps to the screen:

| PRD 13.3 action | How |
|---|---|
| Review the proposed implementation plan | Canvas plus the side form; the lead's summary and questions below |
| Modify requirements | "Edit assignment" in the header reopens the objective, criteria and context; saving creates a new plan version and asks whether to re-plan |
| Edit individual assignments | Task form: instructions, criteria, validation, scope |
| Change assigned agents | Assignee dropdown: a member slot or "Me" |
| Add or remove tasks | "+ Task" on the canvas, "Remove task" in the form |
| Modify dependencies | Draw or delete execution edges; set the level in the form; cycles refused as in the designer |
| Add approval requirements | "+ Gate after", "Acceptance required" |
| Change execution environments | Workspace dropdown per task |
| Approve the plan | Approve, enabled only when validation reports no problems |
| Reject and request revisions | Request revision (sends the developer's note to the planner), Reject (ends planning) |
| Save and resume draft plans | Every edit is saved as a draft version; the plan stays under Work > Drafts |

- **Origin.** Every task, edge and gate shows who created it: `lead`, `human` or `policy`. Editing a lead-created element turns it to `human`.
- **Policy elements are locked.** Gates that organization policy requires are shown with a lock and `[ours]` and cannot be edited or removed. Limits are not plan fields; they appear read-only under "Limits that apply" with the level that sets each one.
- **Validation is live.** The coordinator validates each version and returns structured problems (for example "T6 depends on unknown task T9", "scope outside authorized roots: ..\payco-sdk"); each links to the element. The rules are owned by [06](06-execution-and-orchestration.md).
- **Versions.** Each edit creates a new version. "Compare with" shows added, removed and changed elements against any earlier version.
- **Questions from the planner** are answered inline; the answer is sent to the planning session as a follow-up.
- **Conflicting proposals.** If the lead sends a new version while the developer has edits in progress, both are kept. The comparison view shows the lead's version beside the developer's draft, and the developer takes changes element by element. Nothing is merged automatically.

### Plan changes during execution

Follow-up requirements, a lead's `propose_plan_change`, or a developer's edit to a running plan all open the same screen in change mode (PRD 13.4). An **Impact** list replaces the Problems list and classifies every existing task:

| Impact | Shown as | Developer's choice |
|---|---|---|
| Unaffected | Plain | None |
| Running, inputs unchanged | "keeps running" | None; running work is never interrupted by a plan change |
| Running or finished, an input changed | `stale` flag | Keep result, Re-run as a new attempt, or Cancel |
| Removed by the change | Struck through | Cancel now, or let it finish and discard |

The new version takes effect only when approved. Completed and active work is never invalidated silently ([06](06-execution-and-orchestration.md) owns the rules).

### Gates and human tasks

A gate in Needs attention opens a small approval form in the dashboard: what the gate asks the approver to check, the upstream tasks' reports, validation results and links to their diffs, and a note field. **Approve** or **Reject** records the decision with its context, time and identifiers (PRD 19; [05](05-domain-and-persistence.md) owns the record). A rejected gate leaves downstream tasks blocked with the reason "gate rejected"; the developer can then request changes on an upstream task. A human task opens the same form with **Mark done** and an optional evidence note.

## Active execution management

### Execution dashboard

```text
+- [Acme] Dashboard ----------------------------------------------------------------------------+
| Scope [Invoice export v]   billing-service - Core team - running - plan v2 approved 10:40     |
| Active now: 2 executions, 2 teams, 5 agents   Sessions 3 of 3 (execution cap)                 |
| [Pause scheduling] [Cancel execution...] [Open plan]                                          |
+-----------------------------------------------------------------------------------------------+
| NEEDS ATTENTION (4)    approving here is a convenience; any connected client may answer first |
|  ! T4 Frontend   permission  Shell: pnpm add csv-stringify    [Approve once] [Deny...]        |
|  ? T2 Backend    question    "Cursor or offset pagination?"   [Answer...]                     |
|  # Plan change v3 from lead  adds T6 Retry policy             [Review plan]                   |
|  * T1 Data model acceptance  done, validation passed          [Review changes] [Accept] [...] |
+-----------------------------------------------------------------------------------------------+
| TASK            ASSIGNEE   SCHEDULE    WORK            SESSION       VALID.   ACCEPT.  INTEGR.|
|  T1 Data model  Backend 2  closed      reported_done   idle          passed   awaiting ready  |
|  T2 Backend API Backend 1  dispatched  running         input_needed  pending  -        none   |
|  T3 PDF render. Backend 2  dispatched  running         in_progress   pending  -        none   |
|  T4 Frontend    Frontend   dispatched  running         input_needed  pending  -        none   |
|  G1 Security    you        blocked: waiting on T2, T3, T4 (validated)                         |
|  T5 Tests       Tester     blocked: waiting on G1                                             |
|  tokens reported by the host: T1 41k  T2 88k  T3 35k  T4 12k   (token counts, not cost)       |
+------------------------------------------+----------------------------------------------------+
| DEPENDENCIES (read-only)                 | WORKSPACES                                         |
|  T1 ==> T2 ==> T4 ==+                    |  T1 ...\.ct\w\a1b2c3\9f8e7d\t1  clean              |
|  T1 ==> T3 =========+==> G1 ==> T5       |     coteam/9f8e7d/t1-data-model                    |
|                                          |  T2 ...\t2  3 files changed                        |
|                                          |     coteam/9f8e7d/t2-backend-api                   |
+------------------------------------------+----------------------------------------------------+
| ACTIVITY                                                                     [filter v]       |
|  10:58  Backend 1 > Frontend  message "Endpoint returns {items, next}"   delivered            |
|  10:57  T1 report checked: 2 commits, within scope; validation passed                         |
|  10:55  T4 permission requested: Shell "pnpm add csv-stringify"                               |
|  10:52  Lead proposed plan change v3                                                          |
+-----------------------------------------------------------------------------------------------+
```

The scope dropdown switches between "All active executions" (the default when opened from the status bar or the command) and one execution. In the all-executions scope the task table is grouped by execution, the dependency and workspace panes collapse, and a "Recently completed" list appears.

### What the dashboard shows (PRD 20.5)

| PRD 20.5 item | Where |
|---|---|
| Active teams, active agents | Header line "Active now"; agents are TeamMembers with a session in progress |
| Queued tasks | Schedule column `queued` |
| Blocked tasks | Schedule column `blocked` with the reason in words |
| Dependency relationships | Read-only dependency pane, the plan editor's canvas |
| Pending approvals | Needs attention (permissions, plans, gates, acceptance) |
| Unanswered questions | Needs attention |
| Completed assignments | "Recently completed" in the all-executions scope; History |
| Workspace and branch information | Workspaces pane |
| Relevant activity | Activity feed: dispatches, reports, checks, messages between agents, approvals, plan versions |

The activity feed is the visible history of inter-agent communication PRD 15.2 asks for: sender, receiver, task, the message or its summary, time and delivery status. Filters narrow it to messages, approvals or one task.

### How PRD 17.1 states appear

| PRD 17.1 state | Shown as | Source |
|---|---|---|
| Draft, Planning, Awaiting plan approval | Execution state `draft`, `planning`, `awaiting_plan_approval` | Coordinator |
| Queued | schedule `queued` | Coordinator |
| Waiting on dependencies | schedule `blocked`, with the dependency and its level | Coordinator |
| Running | work `running`, session `in_progress` | Coordinator and provider |
| Waiting for user input | session `input_needed`, question | Provider |
| Waiting for permission approval | session `input_needed`, confirmation | Provider |
| Waiting for validation | validation `pending` or `running` | Coordinator |
| Awaiting developer acceptance | acceptance `awaiting` | Human |
| Completed | Execution `completed`; task schedule `closed` with its outcome | Coordinator |
| Failed | work `reported_failed` or `abandoned`; execution `failed` | Coordinator |
| Cancelled | schedule flag `cancelled`; execution `cancelled` | Coordinator |
| Disconnected | session `disconnected` | Provider |
| Unknown | session `unknown` | Provider |

Session values come from the host's status bits (`Idle`, `InProgress`, `InputNeeded`, `Error`) and the last turn's end state (Documented, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28). An idle session is never shown as done: completion requires a report and co-team's checks ([ADR 0007](adr/0007-task-completion-and-state.md)).

### Controls (PRD 17.2)

| Control | Where | Class | Note |
|---|---|---|---|
| Inspect active sessions | Session panel | Not a restriction | |
| Send additional instructions | Session panel quick reply | Advisory (content) | Delivery itself is reliable; what the agent does with it is not |
| Respond to questions | Needs attention, session panel | Not a restriction | |
| Approve or deny actions where supported | Needs attention, session panel | Enforced by the harness (the confirmation requirement) | A convenience, not exclusive: see [Agent interaction](#limitations-stated-plainly) |
| Cancel a turn | Session panel | Enforced by the harness | Cancels the running turn (Documented, `chat/turnCancelled`, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28) |
| Cancel a task or execution | Task and execution menus | Enforced by our code | Cancels running turns and stops scheduling of that work |
| Retry failed assignments | Task menu | Enforced by our code | A new Attempt; limits apply |
| Pause scheduling of new tasks | Dashboard header, execution menu | Enforced by our code | See below |
| Intervene in team execution | Take over, message a member, plan change, reassign | Mixed | Each action has its own badge |
| Inspect associated workspaces | Open worktree | Not a restriction | |
| Review implementation changes | Review changes (native diff) | Not a restriction | |
| Open native Copilot conversations | Open in native chat, where supported | Not a restriction | Experiment E7 |
| Approve or reject completed work | Accept, Request changes | Enforced by our code | |
| Integrate | Integrate (execution and task menus) | Enforced by our code | Never automatic; mechanics in [09](09-git-and-workspaces.md) |

Manual coordination (PRD 12.1) uses the same screens: in a manual execution each task has **Start now**, tasks can be **Reassigned** to another member (a new Attempt that receives the current commits as its handoff), and **Start dependent assignment** opens the assignment form with the task's result attached as context.

### Pause scheduling is not pause

The button says **Pause scheduling**, and the execution shows `paused_scheduling`. Its tooltip reads "No new tasks start. Running sessions continue; cancel them to stop them." The product never offers "pause execution", because the harness cannot suspend an active turn (PRD 17.2). Stopping running work is Cancel.

### Concurrency and usage

The header names the cap that is currently binding, for example "Sessions 3 of 3 (execution cap)", chosen from the provider, organization, team and execution caps ([06](06-execution-and-orchestration.md)). Token counts are shown per task and execution as the host reports them, with the words "token counts, not cost". No spend, credit or premium-request figure is shown on the AHP route, because none is reported (PRD 17.3).

### Execution history

The history screen lists terminal executions for the active organization, filterable by project, team, state and date. Opening one shows the dashboard read-only, rebuilt from the journal. Sessions that the host has disposed show co-team's summary only, without "Open session" or "Open in native chat". Each execution has **Delete history...**, which removes its runtime records after confirmation; retention rules are owned by [10](10-security-and-enterprise.md).

### Notifications

A VS Code notification appears when an item enters Needs attention, batched so that several items arriving together produce one notification ("3 items need attention in Acme") with a "Show" action. Errors that stop the coordinator or a host also notify. Routine progress never does.

### Acceptance and integration

**Accept** and **Request changes...** sit on each task that is awaiting acceptance, next to **Review changes**. Request changes takes a note and starts a new Attempt with it. **Integrate** shows what will be merged into the execution's integration branch (`coteam/<exec6>/integration`) and asks for approval; the developer's own branches are never touched. Integration state is read from Git, because VS Code's own "Merge Changes" can merge a worktree too (Documented, [worktrees](https://code.visualstudio.com/docs/agents/run/worktrees), checked 2026-11-28); a merge done outside co-team shows as integrated with a note.

## Agent interaction

### Session panel

The session panel is deliberately thin (PRD 14.1, and challenge 9 of the approved plan): enough to read what the agent is doing, answer it, steer it, and leave for native chat or the worktree when more is needed.

```text
+- [Acme] Session: T2 Backend API (Backend 1) ---------------------------------------------+
| Invoice export - billing-service - attempt 1 - Copilot - model as reported: <model>      |
| schedule dispatched | work running | session input_needed | validation pending           |
| acceptance not_requested | integration none            tokens 88k reported, not cost     |
| Worktree ...\.ct\w\a1b2c3\9f8e7d\t2     branch coteam/9f8e7d/t2-backend-api              |
| [Open worktree] [Review changes] [Open in native chat] [Take over] [Cancel turn]          |
| Delivered: role agent [advisory]  org rules [advisory]  co-team tools [ours]             |
|            permission rules [harness]  writes in scope [after]               [Details]   |
+------------------------------------------------------------------------------------------+
| > ORIGINAL ASSIGNMENT  Add GET /invoices/export returning CSV and PDF links...  [Show]    |
+------------------------------------------------------------------------------------------+
| ACTIVITY                                                                                 |
|  10:44  co-team    First brief sent (assignment, criteria, scope)                        |
|  10:46  agent      Read src/api/routes.ts; called search_knowledge "csv export" (2 hits) |
|  10:51  agent      Edited src/api/invoices.ts (+42 -3)                                   |
|  10:58  message    to Frontend: "Endpoint returns {items, next}"           delivered     |
|  11:02  error      Turn error, resumable: rate limited                    [Resume turn]  |
+------------------------------------------------------------------------------------------+
| QUESTION FROM THE AGENT                                                                  |
|  Which pagination style should the endpoint use?                                         |
|  ( ) Cursor (recommended)  ( ) Offset  ( ) Other [                 ]  [Submit] [Decline] |
+------------------------------------------------------------------------------------------+
| PERMISSION REQUEST                                          approval mode manual [harness]|
|  Shell in worktree: pnpm add csv-stringify          [Show raw input]   Edits: none       |
|  [Approve once]  [Deny with reason...]  [More options v]                                 |
|  Convenience only: any connected client can answer first. Hard limits come from          |
|  permission rules, not from this button.                                                 |
+------------------------------------------------------------------------------------------+
| [ Message Backend 1...                                                                 ] |
| [Send]  queued: runs after the current turn            [Steer now]                       |
+------------------------------------------------------------------------------------------+
```

| PRD 14.1 element | In the panel |
|---|---|
| Original assignment | Collapsible section with the brief co-team sent |
| Chronological message history | Activity, read live from the host while the session exists |
| Relevant execution activity | Activity entries from co-team: dispatch, checks, messages relayed, approvals |
| Agent responses | Activity entries, streamed while a turn runs |
| Clarification requests | Question section |
| Permission requests | Permission section |
| Errors | Activity entries; resumable errors offer Resume turn (Documented, `chat/turnResume`, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28) |
| Current status | The six-dimension line in the header |
| Text input for follow-ups | Quick reply, unlimited (PRD 14.1) |

The conversation itself belongs to the harness (PRD 6.8); co-team does not store transcripts. While the session exists the panel reads its turns from the host. After the host disposes of it, only co-team's own records remain: the brief, reports, tool-call summaries, relayed messages and approvals.

### Sending follow-ups

- **Send** starts a new turn when the session is idle and queues the message when a turn is running. **Steer now** injects it into the running turn. Both are AHP message kinds (Documented, `chat/pendingMessageSet` with `queued` or `steering`, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28).
- Every turn co-team sends carries the member's model and role agent, because both are per message in AHP.
- Queued messages are listed above the input with Remove; there is no limit on how many follow-ups a developer sends.

### Questions and permission requests

- Questions render as a form using the kinds the protocol defines: text, number, integer, boolean, single-select and multi-select, with recommended options marked (Documented, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28). Decline is always available.
- A permission request shows the tool, the host's description of the call, the raw input on request, and any file edits as a diff link. For an edit, the 1.148.0 host's confirmation carries its own unified diff of the change (`_meta.permissionRequest.diff`), the `edits` with before and after file URIs and a `pending-edit-content:` URI for the new content, and a title ("Write file?") (Verified by run `20261129T213337Z-P0-10`); the card shows that diff directly, labelled as the host's. Which calls ask at all is the host's decision: in manual mode it asked for an edit inside the working directory (P0-10) and did not ask for a read-only shell command (run `20261129T202203Z-P0-9`); calls it runs without asking are listed in the activity as "ran without asking". AHP gives no dedicated command or path field, so co-team's own parsing of the raw input is shown as "co-team reads this as: ..." with its confidence (Documented that no such field exists, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28).
- **Approve once** and **Deny with reason** are the visible choices. Standing grants that the host offers, such as allowing a rule for the session or always (encoded as option ids in VS Code's host, Documented in [permissionRules.ts](https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/common/permissionRules.ts); checked 2026-11-28; for an edit the 1.148.0 host offered `allow-once`, two `allow-session-rules:` and two `allow-always-rules:` options carrying the permission rules `Edit(//<file>)` and `Edit(//<folder>/**)`, and `skip` to deny, Verified by run `20261129T213337Z-P0-10`), sit under **More options** with the warning "This grants the rule for the rest of the session" or "...for every future session". co-team's automation never selects them; only a human click can.

### Open in native chat

PRD 14.2 prefers continuing the same session in native Copilot Chat. Whether that works is experiment E7, so the button is shown only when the provider's capability report says native interface interoperability is `same-session` or `attachable`.

- On the built-in host binding (opt-in, experimental, [ADR 0002](adr/0002-built-in-host-binding.md)) the session is already a native one.
- On the dedicated host, VS Code must first attach to it through its remote agent host settings (`chat.remoteAgentHosts`, `chat.workspaceRemoteAgentHosts`; Experimental, [AI settings reference](https://code.visualstudio.com/docs/agents/reference/ai-settings), checked 2026-11-28). The first time, co-team asks before writing that setting and repeats VS Code's own warning that connected hosts receive the user's GitHub credentials (Documented, same source). It writes the setting only from a window signed in with the organization's bound GitHub account; otherwise the button says which account to sign in with. A window found attached under another account shows the binding as "account mismatch" and blocks dispatch ([10](10-security-and-enterprise.md#copilot-sign-in), C-66).
- Opening a specific session would use VS Code's session link format, which exists in source but is not confirmed as a registered link handler (Unverified, [openSessionLink.ts](https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/common/openSessionLink.ts), checked 2026-11-28).
- When the button is not offered, the panel says "Native chat is not available for this host binding" and offers Open worktree. co-team never presents a new native conversation as a continuation of the session, because that would not carry the history (PRD 14.2).

### Open worktree

**Open worktree** opens the task's Workspace in a new VS Code window (a setting switches to the current window). That window runs the same extension, connects to the same coordinator, and shows `co-team: T2 worktree - agent running` in the status bar so the developer knows an agent may be editing. The generated role agent and rules files are visible there; they are excluded from Git ([09](09-git-and-workspaces.md)).

### Takeover

A takeover is a human driving the session; co-team sends no turns of its own until hand-back (glossary in [docs/README.md](README.md#glossary)). Messages from teammates are held, reminders paused, and nothing is dispatched to that session.

- **Explicit.** **Take over** asks "Take over and cancel the current turn" (the default when a turn is running, to avoid conflicting edits) or "Take over and let the turn finish". The task's work state becomes `human_driving` and the panel shows "You are driving. co-team sends nothing until you hand back." The developer can still use quick reply (those are the developer's own turns), edit in the worktree, or both.
- **Automatic.** When VS Code's own chat becomes the session's active client, co-team detects it and enters `human_driving` itself (refinement 3 in [docs/README.md](README.md#refinements-since-the-approved-plan)). The panel shows "Driven from native chat since 11:05" and disables quick reply, because a turn sent from here would run without co-team's tools. Native turns still appear in Activity, so co-team's view stays in step with what happened in native chat (PRD 14.2).
- **Hand back** shows what changed in the worktree since the takeover and asks what the agent should do next: Continue the task, Review my changes, or Validate only, with an optional note. co-team then re-registers its tools, informs the agent of the manual changes, and resumes. Mechanics: [09](09-git-and-workspaces.md) and [06](06-execution-and-orchestration.md).
- **Edits without takeover** are detected at turn boundaries. The panel shows "Files changed outside the agent during its last turn: src/x.ts" with Take over and Tell the agent. The editing lock is `[advisory]` and labelled as such: nothing stops the developer and the agent editing the same file at once.

PRD 14.3's follow-up ("ask an agent to review, continue, or validate the manually modified implementation") is the hand-back choice, or a new verification task via Start dependent assignment.

### Limitations, stated plainly

- **VS Code's Agents window cannot host co-team's views.** It has no activity bar or status bar, and its sidebar and panel host only the sessions window's own views (Documented, [Agents window configuration](https://code.visualstudio.com/docs/agents/run/agents-window-configuration), checked 2026-11-28). co-team works in ordinary editor windows only. The Agents window may still list co-team's sessions if it is attached to the host (E7).
- **Approving from co-team's screens is a convenience, not a control boundary.** Any client attached to the session can answer a confirmation, and the first accepted answer appears to win: the protocol does not say who wins, and its reducer rejects an answer once the call has left `pending-confirmation` (Unverified, inferred from [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28; E3 tests the race). Hard limits are therefore put into the harness configuration (permission rules, sandbox, approval mode), and the screens say so.
- **Model and role apply to turns co-team sends.** A follow-up typed in native Copilot chat may run with a different model or a different custom agent from the ones the member's AgentProfile specifies, because both are chosen per message there (Documented, [AHP client capabilities](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28): native chat uses its own model picker and agent picker, and may send no role agent at all. The organization rules still load on those turns, because they live in a separate instructions file, not in the role agent ([ADR 0009](adr/0009-instruction-delivery.md), README refinement 2). The panel marks native turns with the model and agent they actually used.
- **History is the host's.** co-team does not copy transcripts. When a session is gone, so is its full conversation.
- **Native chat interoperability may be unavailable** on a given host binding until E7 shows otherwise. Open worktree is always available.

## Project management

### Organization management

```text
+- [Acme] Organization settings -------------------------------------------------------+
| ORGANIZATIONS ON THIS MACHINE      | ACME                                            |
|  (*) Acme      C:\orgs\acme        | Repository  C:\orgs\acme                        |
|  ( ) Personal  C:\orgs\personal    |             2 local commits not pushed          |
|                                    |             [Open folder] [Show in Source Control]|
|  [New organization...]             | Account     octo-acme on github.com  [Change...] |
|  [Open organization repository...] |             dispatch refused if not signed in   |
|  [Remove from this machine...]     |             as this account               [ours] |
|                                    | Host        (*) Dedicated agent host (default)  |
|                                    |             ( ) VS Code built-in host           |
|                                    |                 EXPERIMENTAL: relies on         |
|                                    |                 undocumented connection details |
|                                    |-------------------------------------------------|
|                                    | [Overview] [Projects] [Policies] [Limits] [Data]|
|                                    | POLICIES                                        |
|                                    |  Plan approval  (*) always                      |
|                                    |    ( ) auto-approve plans that add no agents    |
|                                    |        and write to no other project     [ours] |
|                                    |  Integration approval  always required   [ours] |
|                                    |  Security review gate on every plan [x]  [ours] |
|                                    |  Highest approval mode [manual v]     [harness] |
|                                    | LIMITS                                          |
|                                    |  Concurrent sessions, organization [ 4]  [ours] |
|                                    |  Attempts per task                 [ 3]  [ours] |
|                                    |  Tasks per plan                    [20]  [ours] |
|                                    |  Messages per member pair per hour [10]  [ours] |
+------------------------------------+-------------------------------------------------+
```

- **New organization** chooses or creates a folder for the organization repository, a name, and an AccountBinding (sign-in through VS Code). **Open organization repository** registers an existing one, for example a clone shared by a team.
- **Remove from this machine** deletes co-team's local state for that organization after confirmation; it never deletes the organization repository.
- **Account** shows the binding and lets the developer change it; changing it stops new dispatches until the new account is signed in ([ADR 0014](adr/0014-account-binding.md)).
- **Host** selects the binding. The built-in host is off by default and labelled experimental everywhere it appears ([ADR 0002](adr/0002-built-in-host-binding.md)).
- **Repository status** shows uncommitted changes and unpushed commits. Pushing is the developer's action; co-team never pushes.
- **Data** holds retention and deletion controls for runtime records ([10](10-security-and-enterprise.md)).

### Project catalog and registration

Projects are listed under Organization > Projects. **Register Project...** opens VS Code's folder picker, canonicalizes the path, and refuses a folder that already belongs to another organization on this machine, naming it. Before registering, a confirmation explains that registration is a trust decision: repository hooks and customizations the harness discovers in that repository will run in agent sessions (from the threat model in [10](10-security-and-enterprise.md)).

A project can be known to the organization without being on this machine (PRD 7.4). Such projects show "not on this machine" with **Set local path...**; tools serve their approved profile, but nothing that needs the files.

### Project profile editor

```text
+- [Acme] Project: billing-service --------------------------------------------------+
| id billing-service    Local path C:\src\billing [Change...]   [Open folder]        |
| Analysed at revision 4f2a91c     Profile: approved, verified 2026-12-03            |
| [Analyze with agent]  [Propose update]  [Unregister...]                            |
+------------------------+-----------------------------------------------------------+
| SECTIONS               | EXTERNAL INTEGRATIONS                          approved   |
|  Business purpose   A  |  - PayCo REST v2 for card capture                         |
|  Capabilities       A  |    evidence: src/payments/payco_client.ts @ 4f2a91c       |
|  Technology stack   A  |  - Tax service, SOAP (legacy)                 UNVERIFIED  |
|  Architecture       A  |    evidence: none found                                   |
|  Boundaries         A  |                                                           |
|  Inputs, outputs    P  |  [Edit] [Mark verified] [Remove item]                     |
|  API contracts      A  |                                                           |
|  Events             -  |  Last verified 2026-12-03 by you                          |
|  Integrations       A  |                                                           |
|  Dependencies       A  |                                                           |
|  ...                   |                                                           |
+------------------------+-----------------------------------------------------------+
| PROJECT INSTRUCTIONS (native files in the repository; edited there, not here)      |
|  .github/copilot-instructions.md   AGENTS.md   .github/instructions/ (3)  [Open]   |
| ACCESS                                                                             |
|  Authorized directory  C:\src\billing  read-write for its own assignments   [ours]|
|  Read by other projects' agents as a reference, through co-team tools only  [ours]|
|  A shell can still read files outside its workspace (see 10)            [advisory]|
+------------------------------------------------------------------------------------+
  A approved   P proposed, awaiting review   - empty   UNVERIFIED no evidence reference
```

- Sections follow PRD 7.5; the field list is owned by [07](07-organizational-knowledge.md). Every item shows its evidence reference (file and revision). An item without one is marked UNVERIFIED, as the approved plan's challenge 7 requires.
- **Analyze with agent** (PRD 7.6) starts a read-only analysis session on the project. Its result arrives as a profile proposal in the knowledge screen, shown section by section beside the approved profile. Nothing it produces is visible to other agents until approved, and an update never overwrites approved text silently.
- **Propose update** does the same for an approved profile after the project changes.
- **Project instructions** lists the repository's native instruction files read-only with Open; co-team does not create a competing mechanism (PRD 7.3). Copilot reads `.github/copilot-instructions.md`, `AGENTS.md` and `.github/instructions/**/*.instructions.md` (Documented, [custom agent file reference](https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference), checked 2026-11-28).

## Knowledge management

### Knowledge review

```text
+- [Acme] Knowledge ----------------------------------------------------------------------+
| [To review (3)] [Approved (38)] [Outdated (2)] [Standards (12)]        Filter [       ] |
+---------------------------+-------------------------------------------------------------+
| TO REVIEW                 | PayCo API allows 20 requests per second per key             |
|  > PayCo rate limit  new  | Kind  new item        Category [External API behaviour v]   |
|    Tax SOAP timeout  new  | Scope (*) Organization  ( ) Project: billing-service        |
|    billing profile   upd. | Level (*) Observation  ( ) Suggestion  ( ) Verified         |
|                           |-------------------------------------------------------------|
|                           | [ Requests above 20 per second get HTTP 429 with no       ] |
|                           | [ Retry-After header. Back off at least one second.       ] |
|                           |-------------------------------------------------------------|
|                           | PROVENANCE                                                  |
|                           |  Proposed by  Backend 1 (Backend engineer), an agent        |
|                           |  Assignment   Invoice export   execution 9f8e7d   task T2   |
|                           |  Project      billing-service at 4f2a91c                    |
|                           |  Sources      src/payments/payco_client.ts lines 88-120     |
|                           | CHECKS                                                      |
|                           |  Secret scan            no findings                  [ours] |
|                           |  Instruction-like text  none flagged           warning only |
|                           |  Related item           "PayCo retries" (approved) [Compare]|
|                           |-------------------------------------------------------------|
|                           | Approval writes one commit to the organization repository.  |
|                           | Agents see this item only after approval.            [ours] |
|                           | [Approve] [Reject with reason...] [Later]                   |
+---------------------------+-------------------------------------------------------------+
```

PRD 8.2 asks for review, edit, approve, reject, scope, and source; all are on this screen.

- The text is editable before approval. A correction to an existing item opens as a diff against it.
- **Scope** is organization or one project of this organization. **Level** is `verified`, `observation` or `suggestion`, as defined in [07](07-organizational-knowledge.md); PRD 8.3 requires verified knowledge to be distinguishable from observations and suggestions.
- **Provenance** is filled in by co-team from the proposing session's identity, not from the agent's arguments ([07](07-organizational-knowledge.md)).
- **Checks.** A high-confidence secret finding disables Approve until the text is edited (enforced by our code; detection itself is pattern-based and can miss things); other findings are warnings. Text that reads like instructions to an agent, or hidden text, is flagged so the reviewer sees it before it reaches other sessions. Both checks are best-effort, and approval is not a substitute for them (PRD 8.4).
- Approval and rejection record the reviewer's Git identity and time. The lifecycle (statuses, superseding, versioning) is owned by [07](07-organizational-knowledge.md).

### Approved knowledge and outdated items

**Approved** lists items by scope and category with their level and last verification date, with Open, Mark verified, Deprecate and Supersede. **Outdated** lists items whose source files changed since they were last verified (PRD 8.3), with Re-verify, Propose update (starts an agent task to check the item) and Deprecate.

### Standards

**Standards** lists the organization's standards with their level (mandatory or overridable default) and topic keys. Selecting one shows a form for level, topic keys and applicability; the body is edited in VS Code's Markdown editor ("Edit body"). Two badges sit side by side, because they mean different things: precedence among instruction layers is decided by co-team's resolver `[ours]`; whether the model follows the result is `[advisory]`.

### Resolved instructions preview

**Preview Resolved Instructions** (on a team member, a standard, or from the palette with a member and project chosen) opens a read-only tab with the ordered sections the resolver produces for that member on that project, each with its source layer, and a conflict report. The report heading says "Conflicts detected on declared topic keys only; contradictions in free text are not detected" (the approved plan's challenge 6; resolver in [07](07-organizational-knowledge.md)).

## Native VS Code integration

### VS Code components used (PRD 20.2)

| Component | Use in co-team |
|---|---|
| Tree views | Work, Teams and Agents, Organization |
| Commands and command palette | Every action, under the `co-team:` category |
| Context menus | Explorer, editor, and every tree node (tables in [Navigation](#context-menus)) |
| Notifications | Needs-attention arrivals, batched; coordinator and host failures |
| Editor tabs | All webviews; resolved instructions preview; diffs |
| File navigation | File references in activity, profiles, knowledge provenance and plan scopes open the file at the line |
| Git integration | Worktree windows use VS Code's Source Control view; the organization repository opens in Source Control |
| Native diff viewers | Review changes: base commit against the task branch tip, file by file |
| Workspace selection | Open worktree in a new or the current window; folder picker for project and organization registration |
| Output channels | `co-team`: extension and coordinator log, without tokens or secrets |

The extension also uses VS Code's GitHub sign-in to obtain the token for each AccountBinding; whether the host accepts that token is experiment E2 (Unverified, [AHP and landscape note, A.4](research-notes/agent-host-protocol-and-landscape.md), checked 2026-11-28).

The research did not cover the specific extension APIs behind status-bar items, view and editor menus, notifications, output channels, webview tab restoration and theme colour variables in webviews. They are long-standing parts of the stable API, but in these documents they carry "Unverified: not researched" until M1 confirms them against the minimum supported VS Code version.

### Webviews

- **React in editor tabs.** All complex screens are React components in the `ui` package, hosted in webview editor tabs. One tab per object: opening a team that is already open focuses its tab.
- **Built against a transport, not the VS Code API.** The `ui` package never imports `vscode` (a lint rule enforces it, as in [13](13-implementation-plan.md)). Components talk to an interface; the VS Code extension supplies one implementation that relays over `postMessage` to the extension host, which forwards to the coordinator's pipe. A fake implementation drives component tests and a browser development harness. A WebView2 bridge in Visual Studio or a standalone app would be a third implementation ([04](04-system-architecture.md) owns the process boundaries).

```ts
// Illustrative
export interface UiTransport {
  /** Coordinator commands and queries, scoped to the tab's organization. */
  send<C extends CoreCommand>(command: C): Promise<CoreResult<C>>;
  /** Snapshot first, then ordered actions, as in the coordinator protocol. */
  subscribe(topic: Topic, onSnapshot: (s: Snapshot) => void,
            onAction: (a: SequencedAction) => void): () => void;
  /** What the IDE around the webview can do; buttons for missing abilities are hidden. */
  host: {
    capabilities: { openDiff: boolean; openFolderWindow: boolean; openNativeChat: boolean };
    act(action: HostAction): Promise<void>; // open diff, open file at line, open worktree
  };
}
```

- **State lives in the coordinator.** A tab holds no state of its own beyond unsaved form input. After a window reload, tabs are restored where VS Code restores webview tabs (Unverified: not researched); otherwise they reopen from the tree with the same content.

### Theme and accessibility

- Webviews use the theme colours VS Code provides to webviews (Unverified: not researched) through a token layer in the `ui` package, so the same components can take another host's theme later. No fixed palette; light, dark and high-contrast themes all work.
- Every action is reachable by keyboard, with visible focus. The canvas has the List view twin. Edge kinds, states and badges are distinguished by text and pattern, never by colour alone. The needs-attention count is announced through a live region. Motion is limited to the turn-in-progress spinner.
- Automated accessibility checks run on every webview screen ([11](11-testing-strategy.md)); the M6 criterion is in [13](13-implementation-plan.md).

### Reviewing changes with native tools

Review uses VS Code's own diff editor and Source Control view, not a custom diff (PRD 18.4). **Review changes** opens a diff of the task branch tip against its base commit, one entry per changed file. Opening the worktree gives the full Source Control view for that branch. co-team never merges without the developer's approval and never touches the developer's own branches ([09](09-git-and-workspaces.md)).

### What co-team deliberately does not use

| Not used | Why |
|---|---|
| Chat participants | Deprecated and not supported in the Copilot harness (Documented, [chat extension guide](https://code.visualstudio.com/api/extension-guides/ai/chat), checked 2026-11-28) |
| Proposed APIs (chat sessions, remote agent host registration) | Cannot be used by a Marketplace-published extension (Documented, [using proposed API](https://code.visualstudio.com/api/advanced-topics/using-proposed-api), checked 2026-11-28) |
| Language model tools registered by the extension | They work only while the contributing window stays connected (Documented, [VS Code extension APIs note, section 6](research-notes/vscode-extension-apis.md), checked 2026-11-28); co-team's tools are client tools held by the coordinator |
| Internal chat commands to open or drive chat | Not a contract, and they drive one focused chat widget without a working directory (Documented, [VS Code extension APIs note, section 1](research-notes/vscode-extension-apis.md), checked 2026-11-28) |
| The Agents window | Cannot host extension views (see [Limitations](#limitations-stated-plainly)) |

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| Three tree views by the question asked: Work; Teams and Agents; Organization | History and settings have no view of their own and take one more click | One view per PRD 20.1 area; a single tree |
| Needs attention is one list, first in Work, in the dashboard, and counted in the status bar | The same items appear in three places | A separate view for it |
| Status-bar item shows organization, target project and attention count; click opens a switcher | Takes status-bar space | Show the organization only in the view title |
| Active organization per window; every webview tab is bound to one organization and prefixed with its name | Two windows can show different organizations | One global active organization |
| Badge texts "Enforced: co-team", "Enforced: Copilot", "Checked after", "Advisory"; lock icon only on the two enforced classes | Four badges to learn | Icons only; no badges |
| Configuration screens show the expected class; session screens show the DeliveryReceipt's recorded class | Two sources, which can differ and then need a warning | Show configuration only |
| Tree rows show one headline state by fixed priority; dashboard and session panel show all six dimensions | The tree hides five dimensions | A composite status word |
| No percentages, ETAs, progress bars or cost; tokens labelled "token counts, not cost" | Less at-a-glance reassurance | Estimated progress |
| Every list in a tree and every complex screen in a webview editor tab; one tab per object | More tabs open | Webview views in the sidebar |
| `ui` package built against `UiTransport`; the extension bridges to the coordinator | An extra relay hop | Calling the VS Code API from components |
| Team canvas with `@xyflow/react`; plan editor reuses it in plan mode | Canvas accessibility needs a list twin | Separate editors |
| Three edge kinds distinguished by line pattern, end marker and label, not colour alone | Busier canvas | Colour-coded edges |
| Execution cycles refused at drop time with the cycle named; hand-edited cycles block saving | None material | Validate only on save |
| Workspace dropdown preselects "Default for the kind of work" (09's defaults) and offers the six strategies as overrides | The effective strategy is not visible until a task's kind is known; the task form shows it | Force a choice per member |
| Assigning a folder makes it the default modification scope, shown as Checked after | A narrow scope may surprise; it is editable | No default scope |
| Selections in another project of the same organization become read-only references | Cannot target two projects in one assignment | Refuse mixed selections |
| Assignment form is one page, not a wizard | Long form | Step-by-step wizard |
| Assisted planning uses the lead if designated, otherwise a chosen planner profile; delegated requires a lead | One more field for teams without a lead | Always require a lead |
| Starting a manual group assignment records the developer's plan as approved | No separate approval click | Separate approval step |
| Policy gates and limits are locked and read-only in the plan editor | Cannot be relaxed per plan | Editable with a warning |
| Conflicting plan versions are compared and taken element by element; never merged automatically | More developer effort | Automatic merge |
| Running work is never interrupted by a plan change; stale work needs an explicit per-task choice | Stale work can keep running | Auto-cancel stale work |
| "Pause scheduling" wording; no "pause execution" | None | A pause that cannot pause |
| Default Send queues during a running turn; Steer now is explicit | One more button | Steer by default |
| Standing grants only under More options, with a warning, and never chosen by automation | Slower for repeated approvals | Offer them as primary buttons |
| Explicit takeover defaults to cancelling the running turn | The agent's partial turn is lost | Let the turn finish by default |
| Quick reply disabled while native chat is the active client | Developer must use native chat or hand back | Allow both drivers at once |
| "Open in native chat" shown only when the capability report allows it | Hidden on some bindings | A button that may fail |
| "Open in native chat" writes the attach setting only from a window signed in with the bound account; a mismatched attached window shows "account mismatch" | The developer may have to switch accounts first | Attach from any window and accept the account it pushes |
| Native turns are marked with the model and custom agent they actually used | One more label in Activity | Assume the profile's model and agent applied |
| `Not delivered` is a delivery status replacing the class badge, not a fifth class | One more state to read | A fifth enforcement class |
| No transcripts stored; history read live from the host | History disappears with the session | Copy transcripts |
| Notifications only for needs-attention items and failures, batched | Routine completion is silent | Notify on every state change |
| No default keybindings; command ids `coteam.*` | Users bind their own | Ship default keybindings |
| Standards bodies edited in VS Code's Markdown editor; metadata in a form | Two places to edit | A webview Markdown editor |
| Knowledge proposals counted on the Knowledge node, not in Needs attention | Proposals can wait unnoticed | Treat proposals as attention items |
| The reviewer sets the knowledge level (verified, observation, suggestion) at approval | One more choice per approval | Infer the level from the proposal |
| Registering a project shows a trust disclosure | One more confirmation | Silent registration |
| History screen is the dashboard read-only, rebuilt from the journal | Disposed sessions show summaries only | A separate history design |

## Open until the proof of concept

| Open item | Needs | Default meanwhile |
|---|---|---|
| Whether "Open in native chat" works, on which binding, and by which mechanism | E7 | Button hidden; Open worktree offered |
| Whether a window opening a session takes the active client, and how takeover is detected | E7, E8 | Treat any other active client as an automatic takeover |
| The confirmation options and labels Copilot offers | Edits: seen in run `20261129T213337Z-P0-10` (Allow Once; Allow Edits to <file> in this Session; Allow Edits in <folder> in this Session; Always Allow Edits to <file>; Always Allow Edits in <folder>; Skip). Other tools: E3 (payload corpus) | Show Approve once and Deny; list any other options received under More options, verbatim, with the rule each one grants |
| Who wins when two clients answer one confirmation | E3 | Show the "convenience only" note on every approval |
| Whether generated role agents load on a host we start | E8, E1 canary | Probe at session start; show `[not delivered]` and a banner if not |
| Whether permission rules can deny tools and host session tools, and their value shape | E5, E9 | Deny rules shown with `[harness]` only when the probe confirms; otherwise best-effort wording |
| Whether the harness sandbox works on Windows | E5 | Sandbox row shown as "not available on this host" |
| Default concurrent-session cap shown in forms | E4 | 4 on the personal Pro plan |
| Whether the built-in host binding works for a second client | E1 and E2 on the built-in host; owner review of [ADR 0002](adr/0002-built-in-host-binding.md) | Off by default, labelled experimental |
| Whether VS Code's GitHub sign-in token is accepted by the host | [E2](12-proof-of-concept-plan.md#e2-sign-in-on-the-personal-plan), with the owner's personal account; a pooled Enterprise plan only in the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) | Assume it is; dispatch refused with a sign-in prompt if the host rejects it |
