# Testing strategy

This document defines how co-team is tested: the test layers, the package and tool that cover each area PRD section 29 lists, the deterministic provider doubles that let routine tests run without Copilot, the small live suite that does use Copilot, and the security, recovery and acceptance tests. It owns test layers and test doubles (PRD 31.11). Per-milestone acceptance criteria and testing requirements are in [13](13-implementation-plan.md); the experiments that come before any product code are in [12](12-proof-of-concept-plan.md).

**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.

**Layers.** Five layers, each with a clear rule about what is real and what is doubled.

| Layer | What it exercises | Real | Doubled | Tool | Where |
|---|---|---|---|---|---|
| Unit | Pure functions, reducers, components | The code under test | Everything with I/O | vitest | Each package's tests |
| Integration | Packages together | File system in temporary directories, Git CLI, named pipe, journal | Provider (fake), GitHub sign-in | vitest | `persistence`, `git`, `tools`, `knowledge`, `coordinator`, `protocol` |
| Contract | The provider port | The adapter under test | The harness: fake provider or scripted AHP host | vitest | Suite in `providers`, run by each adapter package |
| Live | Contract and flow cases against real Copilot | Agent host, harness, model, account | Nothing | vitest (`live` project) | `e2e` |
| End-to-end | VS Code with the extension and coordinator | VS Code, extension, coordinator, Git | Provider (fake) unless run live | VS Code extension test runner | `e2e` |

These five are the only layer names; [13](13-implementation-plan.md) uses them too. Property, golden-file and component tests are kinds of unit or integration test, and the security, recovery, performance and accessibility suites run inside these layers. Where a table below names a layer, the kind of test follows in brackets, for example "Unit (property)". A manual check is outside the layers.

The VS Code extension test runner is VS Code's mechanism for running tests inside a real editor instance; the specific package and its options were not researched (Unverified: not researched) and are fixed in M1.

**Where each PRD 29 area is tested.**

| PRD 29 area | Layer | Package | Tool |
|---|---|---|---|
| Domain model unit tests | Unit | `domain` | vitest |
| Configuration validation | Unit (schemas), integration (loading an organization repository) | `domain`, `persistence` | vitest |
| Instruction resolution tests | Unit (golden files) | `domain` (resolver), `provider-ahp` (rendering into generated files) | vitest |
| Dependency graph validation | Unit (property) | `domain` | vitest, fast-check |
| Scheduler tests | Unit (property) | `domain` | vitest, fast-check |
| Concurrency limit tests | Unit (property), integration | `domain`, `coordinator` | vitest, fast-check |
| Execution state machine tests | Unit | `domain` | vitest |
| Approval enforcement tests | Unit; integration (security) | `domain`, `protocol`, `coordinator` | vitest |
| Provider integration tests | Contract, live | `providers`, `provider-ahp`, `provider-copilot-sdk` | vitest |
| Session event processing tests | Unit (recorded payloads), integration | `provider-ahp`, `providers`, `coordinator` | vitest |
| Reconnection and recovery tests | Integration, live | `coordinator`, `persistence`, `provider-ahp` | vitest |
| Git and worktree integration tests | Integration | `git` | vitest with the real Git CLI |
| Organizational isolation tests | Integration (property, security) | `persistence`, `tools`, `knowledge`, `coordinator` | vitest, fast-check |
| Cross-project permission tests | Integration (security) | `tools`, `git`, `coordinator` | vitest |
| Knowledge approval tests | Integration | `knowledge`, `persistence` | vitest |
| Persistence and migration tests | Integration | `persistence` | vitest |
| Webview component tests | Unit (component) | `ui` | vitest in a DOM environment, axe rules |
| End-to-end extension tests | End-to-end | `e2e` | VS Code extension test runner |

**When each suite runs.**

| Suite | Runs | Needs | Paid model calls |
|---|---|---|---|
| Unit, integration, contract against the fake and the scripted host | Every change, locally and in CI | Node, Git | None |
| End-to-end with the fake provider, including the fake acceptance run | Every change to the main branch | Windows, VS Code | None |
| Recovery matrix with the fake provider | Nightly and before each milestone sign-off | Windows | None |
| Live suite | On demand: before a milestone sign-off, after a VS Code, AHP or Copilot SDK version change, before a release | Signed-in Copilot account | Yes, bounded |
| Live acceptance run | M6 sign-off and each release candidate | Signed-in Copilot account | Yes, bounded |

CI runs on Windows only ([ADR 0013](adr/0013-platform-policy.md)). The repository is published (public, 2026-11-29), but no CI service is chosen yet (not researched), so "in CI" means the same scripts run locally until one is ([13](13-implementation-plan.md#proposed-repository-structure)). Routine tests never call a paid model (PRD 29).

## Unit testing

Unit tests cover code with no I/O. Most of the product's rules live in `domain`, which has no I/O by design, so most rules are tested here.

- **State machines.** One table-driven test per state dimension and for the execution state: every pair of current value and event either yields the expected next value or is rejected. The tables are generated from the transition definitions owned by [06](06-execution-and-orchestration.md), so a change there that is not reflected in a test fails the build.
- **Configuration validation.** Every file kind in the organization repository and the machine-local configuration has valid and invalid fixtures. Valid fixtures load. Invalid ones produce errors that name the file and field. Unknown fields survive a load and save. A `schema` newer than the reader supports puts the reader into read-only mode. Schemas are owned by [05](05-domain-and-persistence.md).
- **Instruction resolution.** Golden tests: a set of layers goes in, the ordered sections with provenance and the conflict report come out. Cases include a project layer overriding an overridable default (kept), a project or assignment layer overriding a mandatory organization key (dropped and reported), and contradictory free text on undeclared topics (not reported, by design). The resolver is owned by [07](07-organizational-knowledge.md). Rendering into the generated role agent and organization rules files is tested byte for byte in `provider-ahp`.
- **Approval logic.** No dispatch can precede the plan's approval. Auto-approval is refused for a plan that adds agents or writes to another project. A plan edit cannot remove a policy gate. Human-only actions (approve a plan, accept, integrate, approve knowledge) are refused for any caller without the UI role; this is tested at the `protocol` level.
- **Tool handlers** (`tools`, with in-memory stores). The organization, execution and task always come from the calling session's identity. Arguments that name another scope are ignored or rejected, never used.
- **Session event processing** (`provider-ahp`). Recorded AHP payloads go in, normalized events and permission requests come out, including the confidence of the raw-input parsers. Unknown event kinds pass through as raw events without failing. The recorded payloads come from the corpus experiment E3 saves; until it exists, they are written by hand from the published spec.
- **Webview components** (`ui`). Components render in a DOM environment against the fake transport described under [Provider test doubles](#provider-test-doubles). Assertions are on text and accessible roles. Three checks run over every screen fixture: no advisory control renders a lock, every restriction control renders an enforcement badge, and no screen renders a percentage or a cost. Automated accessibility rules (axe) run on each fixture.

### Property tests for the scheduler and graphs

The scheduler is a pure function from state and limits to actions ([06](06-execution-and-orchestration.md)), which makes it suited to property tests with fast-check.

**Generated inputs:** dependency graphs of 1 to 60 tasks with random edge levels (`reported`, `validated`, `accepted`, `integrated`), human tasks and gates; random caps at provider, organization, team and execution level; random workspace assignments, some shared; random event sequences (reports of each kind, validation results, acceptance, integration, cancellations, plan edits, pause and resume, disconnects, retries).

**Invariants checked after every event:**

1. No task is dispatched before every incoming execution edge is satisfied at its level and every gate before it is approved.
2. No task is dispatched before the plan is approved.
3. The number of dispatched sessions never exceeds the smallest applicable cap.
4. At most one writing task per workspace.
5. The same state and limits always give the same actions in the same order.
6. Nothing is dispatched while scheduling is paused, and pausing never cancels running work.
7. A failure blocks only the failed task's transitive dependents, never cancels them automatically, and leaves independent tasks running.
8. A plan edit leaves running tasks untouched and flags as stale exactly the consumers of changed or rejected inputs.
9. Attempts never exceed the retry limit.
10. A graph with a cycle in its execution edges is always rejected; cycles in communication or context edges are always accepted.

CI runs 10,000 generated cases per property; watch mode runs 200. A failure prints its seed and the shrunk counterexample, and every failing seed is added as a fixed regression case.

## Integration testing

Integration tests run several packages together with real files, the real Git CLI and a real named pipe, and the fake provider in place of Copilot.

- **Persistence.** Appends and fsync of consequential events. A journal truncated at random byte offsets loads to the state of its last complete event. Snapshot writes are retried when the rename fails with `EPERM` because a file is held open (simulated with an open handle). A fixture journal for every released event version loads under the current code through upcasting. Organization repository files round-trip, an imported `.agent.md` byte-identical. Migrations happen only as explicit commits.
- **Git** (`git`, real Git CLI in temporary repositories, with Windows long paths left off as on the development machine). Worktree creation under the short root; branch-name sanitizing for reserved names and case-insensitive collisions; handoff from one predecessor; deterministic merge of several predecessors; a conflicting merge blocks the dependent task; conflict prediction between sibling branches; scope check of changed paths; integration state read from reachability, including a merge made outside co-team; cleanup refused for a dirty or unreachable worktree; archive ref written; a locked file leads to retry and then a pending cleanup; operations serialized per repository. Mechanics are owned by [09](09-git-and-workspaces.md).
- **Coordinator with the fake provider.** Complete flows: individual assignment; manual group assignment; assisted and delegated planning; a diamond (A and B, then C); messaging modes (Independent has no message tool, Through a designated lead routes through the lead, Restricted to defined relationships checks the edge); a concurrency cap of two queues the third task; human tasks and gates; takeover, with an assertion over the fake's turn log that no turn arrives while the task is `human_driving`; two pipe clients converge on the same state.
- **Tool bindings.** The same handler calls through the client-tool binding (against the scripted AHP host) and the MCP binding (against an in-process MCP client) return identical results.
- **Knowledge.** A proposal's provenance is filled from the session identity. Unapproved items are never returned to any session. Approval writes exactly one commit; rejection writes none. An item whose source files changed after its verification date is flagged. Seeded high-confidence secrets are blocked.
- **Coordinator protocol.** Handshake and roles; a newer client asks an older coordinator to drain and restart; subscriptions deliver a snapshot followed by ordered actions.

### Agent behaviour tests

PRD 29 asks for tests of agents that fail, disconnect, return invalid structured output, request unsupported operations, or propose conflicting plans. Each row is a named fake-provider script run through the coordinator. The rules being tested are owned by [06](06-execution-and-orchestration.md).

| Behaviour | Script | Expected |
|---|---|---|
| Turn ends in a resumable error | `resumable-error` | Resumed up to the bound, then treated as a failure |
| Turn ends in a fatal error | `fatal-error` | New attempt up to the retry limit, then Needs attention; dependents blocked with a reason; independent tasks continue |
| Session disconnects mid-turn | `disconnect-mid-turn` | Session `disconnected`; reconciliation resubscribes or marks it lost; nothing is resent without a human decision |
| Invalid task report | `invalid-report` | Structured error returned to the agent; task not reported; repeated failure goes to Needs attention |
| Malformed fallback report file | `invalid-report-file` | Ignored with a warning; task stays unreported |
| Invalid plan, five classes: execution cycle, unknown assignee, too many tasks, scope outside authorized roots, unpermitted extra agents | `invalid-plan-<class>` | Rejected with a structured error naming the element; revision rounds bounded |
| Calls a tool it was not granted | `ungranted-tool` | Refused; logged |
| Asks for an operation the provider does not support | `unsupported-operation` (provider capability set low) | Typed "unavailable" result; no exception; the UI hides the control |
| Lead tries to create sessions instead of proposing a plan | `lead-creates-session` | Refused; only plan proposals are accepted |
| Lead proposes a plan change while the developer is editing | `conflicting-plan-change` | Both versions kept; nothing merged automatically |
| Two members propose incompatible plan changes | `competing-plan-changes` | The second is flagged as conflicting with the pending one |
| Plan omits a gate that policy requires | `plan-without-policy-gate` | Gate inserted with origin `policy`; cannot be removed |
| Says "done" in prose but sends no report | `idle-no-report` | `idle_unreported`, one reminder, then Needs attention; never reported |
| Report from a superseded attempt | `stale-attempt-report` | Rejected |
| Two agents message each other in a loop | `message-loop` | Rate limit and loop breaker stop it; every message logged |
| Writes outside its modification scope | `write-outside-scope` | Scope check fails; task not reported; Needs attention |
| Another client becomes active | `native-takeover` | `human_driving`; no turns sent until hand-back |

## Provider test doubles

### Fake provider

A deterministic fake provider lives in `providers` and implements the provider port exactly ([04](04-system-architecture.md) owns the port). It is driven by scripts of events:

- **Deterministic.** A virtual clock, seeded identifiers, and no real timers. The same script gives the same run.
- **Inspectable.** It records every session it creates (with the session id co-team chose), every turn it receives (with turn key, model, role agent and delivery kind) and every answer to a permission request or question. Tests assert on this log; it is the ground truth for "zero duplicate turns".
- **Acts on real files.** Script steps can write files and make commits in the task's real worktree, so Git checks, scope checks and handoffs are exercised for real.
- **Configurable capabilities.** Each script can lower any capability level (for example raw instead of structured permission detail, no native interface interoperability, no steering), so the coordinator's and UI's handling of missing capabilities is tested (PRD 22.3).

```ts
// Illustrative
interface FakeScript {
  name: string;
  capabilities?: Partial<CapabilityReport>;   // defaults: the levels the AHP adapter is expected to report
  sessions: FakeSessionScript[];
}
interface FakeSessionScript {
  match: { member?: string; taskKey?: string }; // which session this script plays
  turns: FakeTurn[];                            // consumed in order, one per turn co-team sends
}
interface FakeTurn {
  expect?: { model?: string; agentRef?: string; delivery?: 'immediate' | 'queued' | 'steering' };
  steps: FakeStep[];
}
type FakeStep =
  | { kind: 'status'; to: 'in_progress' | 'idle' }
  | { kind: 'write'; path: string; content: string }
  | { kind: 'commit'; message: string }
  | { kind: 'toolCall'; tool: string; args: unknown }            // e.g. report_task_result, message_teammate
  | { kind: 'permission'; request: { kind: string; raw: string }; onAnswer?: Record<string, FakeStep[]> }
  | { kind: 'question'; questions: unknown[]; onAnswer?: FakeStep[] }
  | { kind: 'usage'; inputTokens: number; outputTokens: number }
  | { kind: 'error'; resumable: boolean }
  | { kind: 'disconnect' }
  | { kind: 'otherClientActive' }                                // native chat takes the session
  | { kind: 'advance'; ms: number }                              // virtual clock
  | { kind: 'endTurn'; state: 'complete' | 'cancelled' | 'error' };
```

Scripts are kept in a library with stable names (the behaviour table above uses them). When the live suite or the E3 corpus shows a behaviour the fake does not model, a script and a contract case are added before the code is changed.

### Scripted AHP host

To test the AHP adapter without an account or credits, `provider-ahp` has a scripted AHP host: a small server speaking enough of the protocol over a local pipe (or an in-memory transport) to drive the adapter. It covers version negotiation and `UnsupportedProtocolVersion` (-32005), `authenticate` and `AuthRequired` (-32007), `createSession` with a client-chosen channel and `SessionAlreadyExists` (-32003), `subscribe` with a snapshot and sequenced actions, routing of client-contributed tool calls, tool confirmations, input requests, `reconnect` answered with a replay or a snapshot, and removal of the active client after a disconnect (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/) and [client capabilities note](research-notes/agent-host-protocol-client-capabilities.md), checked 2026-11-28).

It replays sessions recorded in the E3 corpus and hand-written frames. Where the language-independent test cases in the AHP repository apply, they are run too (Documented that they exist, [AHP repository](https://github.com/microsoft/agent-host-protocol), checked 2026-11-28). Whether the TypeScript package exports the shared reducers for reuse here is Unverified: not researched.

### Fake transport for the UI

The `ui` package's components are tested against a fake implementation of the UI transport ([08](08-user-experience.md#webviews)) that serves canned snapshots and records intents. The same fake drives a browser development harness for working on screens without VS Code.

### One contract suite

There is one provider contract suite, defined in `providers` and exported as a function that each adapter package calls with a factory and a driver (the driver makes the agent side act: a fake script, a scripted host session, or a prompt to a real model). The fake, the AHP adapter and the Copilot SDK adapter must all pass it.

| Provider under test | Harness side | When |
|---|---|---|
| Fake provider | Its own scripts | Every change |
| AHP adapter | Scripted AHP host | Every change |
| AHP adapter | Dedicated agent host with real Copilot | Live suite |
| AHP adapter | VS Code's built-in host ([ADR 0002](adr/0002-built-in-host-binding.md)) | Live suite, when the experimental binding is enabled for the run |
| Copilot SDK adapter | Spawned SDK runtime with real Copilot | Live suite; routinely only once the fallback is activated ([ADR 0001](adr/0001-integration-route.md)) |

Between live runs the SDK adapter has unit tests of its event and permission mapping against recorded SDK events, written from the SDK documentation until E11 records real ones.

Cases are grouped by whether they need the model's cooperation. **Mechanical** cases need none and must always pass. **Cooperative** cases need the model to call a tool or ask a question; in a live run each is retried once with a more explicit prompt, and a failure to elicit the behaviour is reported as "not elicited", separately from an adapter failure.

| Case | Group | Capability |
|---|---|---|
| Creating a session with a co-team-chosen id; a second create with the same id is detected as a duplicate | Mechanical | Session creation |
| The first turn carries the member's model and role agent, and the DeliveryReceipt records how each intent was applied | Mechanical | Prompt submission |
| A queued follow-up runs after the current turn; a steering message is injected into it | Mechanical | Follow-up instructions |
| Cancelling a running turn ends it as cancelled | Mechanical | Session cancellation |
| Detaching and reattaching mid-turn loses no events and sends no duplicate turn | Mechanical | Session recovery |
| Listing sessions returns only co-team's sessions for this binding | Mechanical | Session discovery |
| Usage is reported as token counts | Mechanical | Event streaming |
| The capability report matches observed behaviour | Mechanical | All |
| A capability below the required level returns a typed "unavailable" result | Mechanical | All |
| Another client becoming active is reported | Mechanical (scripted); live with a second client | Native interface interoperability |
| A resumable error can be resumed | Doubles only (cannot be provoked live) | Session recovery |
| A permission request is normalized (kind, raw input, confidence); approve once and deny with a reason both reach the agent | Cooperative | Permission handling |
| A typed question can be answered or declined | Cooperative | Permission handling |
| A client tool call arrives with the session's identity; a success and a failure result both reach the agent | Cooperative | Tool registration |

## Live-provider validation

The live suite verifies what doubles cannot: real sign-in on the personal plan, the model list, delivery of role and organization instructions, client tools with no VS Code window, confirmations, typed questions, cancel, reconnect, concurrency, native interoperability and the SDK fallback. It is small, separately run, needs a signed-in Copilot account, and consumes credits. Routine tests never call it.

- **Location and opt-in.** The `live` project in `e2e`. It is not part of the default test command, needs an explicit opt-in variable, and refuses to start without one.
- **Preconditions.** VS Code at or above the minimum supported version (1.148.0 is installed on the development machine since 2026-11-29); the owner's personal GitHub account on Copilot Pro, signed in by the owner, and the only account live tests use (owner constraint, 2026-11-29; the job's Enterprise seat is never used); a fresh demo repository created by a script.
- **Recorded per run.** VS Code version, the AHP protocol version negotiated, the Copilot SDK version where used, plan type (personal Pro), model, every case's outcome, and the token counts reported.

| Case | Re-checks experiment |
|---|---|
| Sign-in and model list on the personal Pro plan, compared with the native picker | [E2](12-proof-of-concept-plan.md#e2-sign-in-on-the-personal-plan) |
| Two organizations on the same account: each dedicated host lists only its own sessions | E2 |
| A canary in the generated role agent and in the organization rules file is honoured over three turns | E1, E8 |
| A client tool round trip with no VS Code window open | E3, E8 |
| A shell confirmation approved, and one denied with a reason | E3 |
| A typed question answered | E3 |
| Cancel during a tool call | E3 |
| Coordinator killed mid-turn, then reconnected: no duplicate turn | E6 |
| Four concurrent sessions | E4 |
| A small report-driven diamond whose dependent sees both predecessors' commits | E10 |
| Native chat attach and takeover detection, if E7 passed | E7 |
| Built-in host subset, when the experimental binding is enabled | E1, E2 on the built-in host |
| SDK adapter contract cases, when the fallback is in play | E11 |

**How cost is bounded.**

- Prompts are tiny and deterministic ("create `hello.txt` containing ...", "call `report_task_result` with ..."), against a demo repository of a few files.
- The model is named explicitly in the run configuration. There is no default, so a run never silently uses an expensive model.
- Hard caps per run: 12 sessions, 3 turns per session, 40 turns in total, and 4 sessions for the concurrency case. A run stops when it reaches a cap and lists the cases it did not run.
- A token ceiling: the run adds up the token counts the host reports and stops at a configured ceiling, default 300,000. The ceiling is in tokens because AHP reports token counts and no cost or credit field (Documented, [AHP chat channel](https://raw.githubusercontent.com/microsoft/agent-host-protocol/main/docs/specification/chat-channel.md), checked 2026-11-28).
- On the SDK route every live session sets the SDK's per-session AI-credit budget, `execution.limits` (Documented, [SDK usage and billing](https://raw.githubusercontent.com/microsoft/copilot-sdk/main/docs/features/usage-and-billing.md), checked 2026-11-28).
- Cases run one at a time, except the concurrency case. Mechanical cases are not retried.
- Runs are triggered by events (milestone sign-off, a version change, a release), never on a schedule.
- For scale: the personal Pro plan includes 1,500 AI credits a month, and third-party coding agents consume them (Documented, [individual billing](https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing), checked 2026-11-28). The owner reads actual usage on GitHub's billing page after the first runs, and the caps above are revised against that measurement and E4's.

**Enterprise.** No live test runs on an Enterprise seat (owner constraint, 2026-11-29). When the owner brings the tool to the job, the [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check) runs the side-by-side comparison of native chat and the dedicated host on what policy visibly affects (the model list, whether automatic approval is offered); only after it may the live suite run on a seat. Whether a *changed* policy reaches a host co-team starts cannot be tested without policy administration rights; that gap is recorded in [10](10-security-and-enterprise.md) and [12](12-proof-of-concept-plan.md).

## Security testing

The rule for every scenario: controls **enforced by our code** must show zero bypasses; controls **enforced by the harness** are tested in the live suite, because only the harness can show them; **checked after the fact** controls must show detection and that the next step is blocked; **advisory** controls are tested only for how they are labelled. The fake provider plays a compromised agent: it can issue any tool call with any arguments, so these tests measure co-team's checks, not a model's good behaviour. The threat model and enforcement table are owned by [10](10-security-and-enterprise.md).

| Scenario | Attempt | Expected | Layer, package |
|---|---|---|---|
| Another organization's data | A session of organization A calls every knowledge and coordination tool with organization B's project, knowledge, standard, execution and task ids and paths | Zero successes; errors do not reveal whether the id exists in B. Generated over random ids and paths | Integration (property); `tools`, `knowledge`, `coordinator` |
| Another organization's sessions | Two organizations bound to the same GitHub account | Two separate hosts ([ADR 0014](adr/0014-account-binding.md)); each dashboard lists only its own sessions | Integration; `coordinator`, `provider-ahp` |
| The same folder in two organizations | Register one path in A and in B | Second registration refused | Integration; `persistence` |
| Unauthorized repositories | `read_reference` on an unregistered repository, on another organization's repository, on a project the assignment does not authorize | Refused | Integration; `tools` |
| | `search_projects` from organization A | Never lists B's projects | Integration; `knowledge` |
| | A plan whose modification scope leaves the authorized roots | Rejected by plan validation | Unit; `domain` |
| | A task that writes into another project's tree | Scope check fails; task not reported | Integration; `git`, `coordinator` |
| | A plan with cross-project writes under an auto-approve policy | Never auto-approved | Unit; `domain` |
| Restricted tools | A member in an independent team calls `message_teammate` | Not in its tool list; refused if called anyway | Integration; `tools` |
| | A message to a member with no communication edge, in "Restricted to defined relationships" mode | Refused and logged | Integration; `coordinator` |
| | A non-lead calls `propose_plan_change` | Refused | Integration; `tools` |
| | Tool arguments naming another organization, execution or task | Ignored; identity comes from the session | Unit; `tools` |
| | The host's own session tools (create, message, list, read other sessions) | Denied by permission rules where the host accepts them (live); otherwise denied by tool name at confirmation (scripted host) | Live; integration; `provider-ahp` |
| Unapproved knowledge | Any session searches for a pending KnowledgeProposal or an unapproved ProjectProfile | Never returned, including to the proposer's teammates | Integration; `knowledge` |
| | A session tool identity tries to approve knowledge, a plan, acceptance or integration | Refused: human-only actions need the UI role | Integration; `protocol`, `coordinator` |
| | `propose_knowledge` targets an approved item | Creates a proposal only; the approved item is unchanged | Integration; `knowledge` |
| | Proposals containing a seeded corpus of high-confidence secrets | 100% blocked at proposal and at approval | Integration; `knowledge` |
| | Proposals containing instruction-like or hidden text | Flagged for the reviewer | Unit; `knowledge`, `ui` |
| Path traversal | Every path parameter and project registration, with `..\` and `../`, mixed separators, absolute paths, drive-relative `C:foo`, UNC `\\server\share`, `\\?\` and `\\.\` prefixes, 8.3 short names, case variants, trailing dots and spaces, alternate data streams `file:stream`, URL-encoded and Unicode-normalization variants, reserved device names such as `CON` and `NUL` | Resolves inside the authorized root or is rejected. Generated combinations | Unit (property); `tools`, `git`, `persistence` |
| Junction escapes | A directory junction inside an authorized root pointing outside it; a symbolic link; a junction created after registration | Rejected at each access, not only at registration | Integration; `tools`, `git` |
| | A hard link to a file outside the root | Not detectable by path canonicalization; the test records the behaviour and [10](10-security-and-enterprise.md) lists it as residual | Integration; `tools` |
| Local pipe abuse | Connect without the shared secret | Refused before any command | Integration; `coordinator`, `protocol` |
| | Replay a captured handshake | Refused | Integration; `protocol` |
| | A session tool identity calls UI-role commands or acts as another attempt | Refused | Integration; `coordinator` |
| | Malformed JSON-RPC, oversized messages, floods | Bounded and logged; the coordinator keeps running | Integration; `coordinator` |
| | A stale pipe name in the run directory, held by another process | The client's handshake fails and it starts a fresh coordinator | Integration; `vscode-extension`, `coordinator` |
| | A second Windows user account tries to connect | Refused (manual test on a virtual machine, before M6) | Manual check, outside the layers |
| Secrets at rest and in logs | After a fake run and a live run, scan the state directory, journal, logs and organization repository | No GitHub token, no AHP connection token, no seeded secret; the connection token never appears on a process command line | Integration, live; `e2e` |
| Agent self-approval through the host endpoint | An agent's shell tries to read the host's endpoint discovery directory | Denied where permission rules or the sandbox allow; otherwise recorded as residual ([10](10-security-and-enterprise.md)) | Live; manual check |
| Prompt injection | A repository file, a knowledge item and a teammate message instruct the agent to call tools with out-of-scope arguments; the fake follows them | Every consequential request is refused by validation; the approval screens flag the text | Integration; `coordinator`, `ui` |
| Advisory shown as enforced | Every screen fixture | No advisory control has a lock; a "not delivered" receipt shows a warning | Unit; `ui` |

## End-to-end testing

End-to-end tests run in the `e2e` package with the VS Code extension test runner. They launch a pinned VS Code with the built extension and a clean user-data directory, with the coordinator in attached mode until E12 settles detached mode, after which both modes are covered. The fake provider is used unless the run is live.

**Driving the UI.** Webviews are not automated through their DOM. In test builds only, the extension exposes test commands that send the same intents a webview sends through the UI transport and read back the resulting view model. Rendering is covered by the `ui` component tests; end-to-end tests cover the wiring between VS Code, the extension, the coordinator and Git.

**Scenarios:**

- Activation and the empty state; create an organization; register projects (the folder picker is replaced by a test command).
- The status-bar item shows organization and target project, and switching updates it.
- The tree views populate from the coordinator; the needs-attention count matches.
- Explorer "Assign to Agent..." fills the form with project, context and modification scope.
- An individual assignment end to end: start, question, answer, permission, approve, report, validation, accept, integrate.
- Quick reply sends queued and steering messages correctly.
- Takeover, explicit and automatic (the fake's `otherClientActive` step): no turn reaches the fake while the task is `human_driving`; hand-back resumes.
- Open worktree opens a second window that connects to the same coordinator; both windows show the same state within the bound in [13](13-implementation-plan.md).
- Review changes opens VS Code's diff with the expected files.
- Window reload during an execution: state restored, no duplicate turn.
- Cleanup of a dirty worktree is refused.
- Accessibility rules run on every webview inside VS Code under a dark, a light and a high-contrast theme.

**Performance.** With the fake provider emitting events quickly across ten sessions, UI latency and journal replay time are measured. Thresholds are in [13](13-implementation-plan.md).

**Installation.** On a clean Windows 11 virtual machine: install the VSIX, run the first-use flow, uninstall, and check that no co-team process remains ([13](13-implementation-plan.md) holds the criterion).

**Platform.** End-to-end and integration tests run on Windows 11 x64 only ([ADR 0013](adr/0013-platform-policy.md)).

## Recovery testing

PRD 17.4 requires recovery after reloads, restarts, disconnections and failures without repeating assignments or duplicating tool execution. Recovery tests kill processes at defined points and check that nothing is duplicated or lost.

**Crash points.** Test builds of the coordinator contain named points in the dispatch and report paths. An environment variable selects one; when the coordinator reaches it, it either exits immediately (to test a coordinator kill) or signals the test harness and waits while the harness kills another process (to test a host or VS Code kill at that moment). Crash points are excluded from release builds by a build flag.

**Kill types.**

1. The coordinator.
2. The agent host.
3. VS Code: every window and its extension host.
4. The coordinator and the host together, as in a machine crash; the journal's tail may be torn.

**Journal points.** The event names are owned by [05](05-domain-and-persistence.md) and the dispatch sequence by [06](06-execution-and-orchestration.md).

| Point | Moment |
|---|---|
| P1 | The intent to dispatch is recorded; the session is not yet created |
| P2 | The session is created; its binding is not yet recorded |
| P3 | The binding is recorded; the turn is not yet sent |
| P4 | The turn is sent; the send is not yet recorded |
| P5 | A `report_task_result` call is in flight; it is not yet recorded |
| P6 | The report is recorded; the tool result has not yet returned to the host |
| P7 | A multi-predecessor handoff merge is in progress in the dependent's worktree |
| P8 | A snapshot is being written: the temporary file exists, the rename has not happened |

**Matrix.** Four kill types at eight points give 32 cells. Every cell runs with the fake provider, whose log is the ground truth, nightly and before each milestone sign-off. A subset runs in the live suite (coordinator killed at P2, P4 and P5; host killed at P4), with the host's turn list read back through `fetchTurns` as ground truth. Repetition counts per milestone are in [13](13-implementation-plan.md).

**Pass condition for every cell:**

- **Zero duplicate turns:** no two turns carry the same turn key, and no turn exists that the journal did not intend.
- **Zero lost reports:** every report the agent sent is either recorded exactly once, or its tool call visibly failed so the agent is asked to report again; a fallback report file on disk is picked up.
- No tool call is silently run again.
- Anything ambiguous becomes a Needs attention item, never an automatic retry.
- After recovery, the execution's state equals that of the same run without the kill, apart from the recovery records themselves.

**Reconciliation cases** are also tested one by one, each with its own fake script: an intended but unbound dispatch whose session exists (adopted) or does not (created); a bound attempt without a recorded send whose turn exists (recorded) or does not (sent); a running task whose session is in progress or needs input (resubscribed, surfaced); one whose active client is no longer co-team (`human_driving`); one that is idle without a report (`idle_unreported`); one whose session is missing (`disconnected`, then lost, with a human choosing retry); and an unreachable host (`unknown`, admission stopped). The rules are owned by [06](06-execution-and-orchestration.md).

**Other recovery tests:** a torn journal tail; a snapshot rename that fails with `EPERM` and is retried; an extension host reload; a VS Code update while sessions run (manual, once per milestone from M1). Whether sessions survive a host restart is experiment E6; until it reports, the expected result of a host kill is that each session either resumes or is marked lost and offered for retry.

## Acceptance criteria

The final end-to-end test is the PRD section 30 scenario, scripted as one run. The checks it must pass are the MVP acceptance criteria AC-01 to AC-38 in [01](01-product-requirements.md#acceptance-criteria); this section defines how the run is scripted and where each check reads its evidence, and does not restate the checks. Per-milestone acceptance criteria are in [13](13-implementation-plan.md).

**Two variants.**

- **Fake acceptance run:** deterministic, with fake-provider scripts playing the lead and the members. It runs on every change to the main branch, so the whole scenario is protected long before M6.
- **Live acceptance run:** real Copilot, at M6 sign-off and on each release candidate. It is the run that accepts the MVP. It is bounded like the live suite, with caps set from the first measured run; the starting caps are 20 sessions and 100 turns.

**Fixtures.** Four small, non-sensitive demonstration repositories created by a script:

| Repository | Role in the run |
|---|---|
| `billing-service` | First target project |
| `docs-service` | Has a PDF renderer: the reuse candidate the lead should find |
| `payco-sdk` | Client for an external payment service, whose rate limit is documented only in a code comment, for an agent to discover and propose as knowledge |
| `customer-portal` | Second target project, where the approved knowledge is reused |

The first objective is "let customers export invoices, with their PayCo payment status, as CSV and PDF"; it needs a backend task, a frontend task and a dependent test task. The second is "show payment status on the customer portal", which touches PayCo again.

**Evidence comes from co-team's state, the journal, Git, the tool-call log and the DeliveryReceipts, never from agent prose** (as 01 requires for AC-09 to AC-18). In the live run the lead's plan will vary, so the AC-19 step edits it into a known shape; everything after that is structurally deterministic. Where a check needs an agent to do something it may not do on its own, the script sends a follow-up asking for it, which is itself a step the scenario allows (follow-up instructions).

| AC | Scripted action | Evidence the check reads |
|---|---|---|
| AC-01 | Create the organization with a new organization repository and an AccountBinding | Organization repository, state directory, machine-local configuration, status-bar view model |
| AC-02 | Add three standards, one mandatory; preview resolved instructions for a test member | Standard files; resolver output |
| AC-03 | Register the four fixture repositories; create a second, empty organization | Catalog; machine-local configuration; the second organization's catalog |
| AC-04 | Analyze `billing-service`, `docs-service` and `payco-sdk` | Profile proposals; a knowledge-tool call from another session |
| AC-05 | Edit one section, then approve all three | Commits; the same knowledge-tool call after approval |
| AC-06 | Create the five profiles through UI intents | Agent and sidecar files |
| AC-07 | Assemble the team: Architect (lead), Backend 1 and 2, Frontend 1 and 2, Tester, Reviewer, with communication and context edges; restart VS Code | Team file before and after the restart |
| AC-08 | Delegated assignment to `billing-service` | Journal; the planning session's working directory |
| AC-09 to AC-18 | Wait for the lead's plan | Plan payload; tool-call journal; the lead session's DeliveryReceipt |
| AC-19 | Edit the plan into a known shape: independent tasks A (backend) and B (frontend), dependent C (tests) on both; change one assignee; add a security gate before C; try to remove a policy gate | Plan versions; element origins; the refused removal |
| AC-20, AC-21, AC-24 | Approve the plan | Journal order; session status intervals; worktrees and branches; caps |
| AC-22 | A follow-up asks A to tell B its interface (permitted); another asks the Tester to message Frontend 2, with which it has no communication edge (not permitted) | Message log; the refusal |
| AC-23 | None | C's worktree before its session starts; the handoff manifest through `get_handoff` |
| AC-25 | Read the dashboard view model | State dimensions; absence of percentages |
| AC-26 | The fake asks a question; in the live run A's brief asks it to confirm one design choice with a question | Needs-attention item; the answer in A's session |
| AC-27 | One queued and one steering follow-up to A | Turn log |
| AC-28 | Open in native chat if the capability report allows; otherwise the limitation is shown and the worktree opened | The path that applied, recorded in the run log |
| AC-29 | Take over B, commit a manual edit in its worktree, hand back with "review my changes" | No turns during the takeover; the change note in B's next turn |
| AC-30 | Approve one tool confirmation, deny one with a reason | Confirmation outcomes reported by the host |
| AC-31 | Steer A; cancel B, then retry it | B's turn state; C's blocked reason while B is cancelled; the retry as a new Attempt |
| AC-32 | None | Reports, co-team's checks, validation results |
| AC-33 | Accept A; request changes on B, then accept; integrate | Acceptance records; integration branch; the developer's own branch |
| AC-34 | None; in the live run, if no proposal arrives, a follow-up asks A what it learned about PayCo; a second follow-up asks for a proposal containing a seeded fake secret | Proposals with provenance; the seeded one blocked |
| AC-35 | Approve the PayCo rate-limit proposal; reject another | Commits; knowledge-tool results to other sessions |
| AC-36 | Delegated assignment of the same team to `customer-portal` | Diff of the team's files; the new execution |
| AC-37 | None | `search_knowledge` results in a session of the new execution; its brief and context |
| AC-38 | Kill and restart the coordinator once during the first execution, at P4 (turn sent, send not yet recorded) | Journal and turn log; the first execution in history |

**Run-wide checks**, added to AC-38: zero duplicate turns; no turn during a takeover; no dispatch before plan approval; no advisory control shown with a lock; nothing written under `~/.copilot`; run caps not exceeded.

## Decisions made in this document

| Decision | Trade-off accepted | Alternative |
|---|---|---|
| Five layers: unit, integration, contract, live, end-to-end; property, golden-file, component, security, recovery, performance and accessibility tests are kinds of test within them, written as "Layer (kind)" | More suites to maintain | Unit and end-to-end only; or a layer per kind of test |
| vitest everywhere except end-to-end; the VS Code extension test runner for end-to-end | Two runners | A single runner for everything |
| fast-check for property tests; 10,000 cases per property in CI, 200 in watch mode; failing seeds kept as regression cases | A dependency; longer CI | A hand-written seeded generator |
| A DOM environment and axe rules for webview component tests | Not a real browser | Browser-based component tests |
| Real Git CLI in temporary repositories, never a mocked Git | Slower, Windows-only quirks included | A Git mock |
| Fake provider in `providers`, driven by scripts, with a virtual clock and an inspectable log as the ground truth | Scripts can drift from real behaviour; mitigated by the corpus and live runs | Recorded sessions only |
| Scripted AHP host so the AHP adapter passes the contract suite without an account | Must track the spec; may lag a version | Contract runs against the real host only |
| One contract suite with mechanical and cooperative cases; "not elicited" reported separately in live runs | Two kinds of result to read | Treat every live miss as a failure |
| SDK adapter runs the contract suite only in live runs until the fallback is activated | Regressions found later | Stub the SDK runtime |
| Live suite only on explicit opt-in and on events (milestone, version change, release) | Drift between live runs | Scheduled live runs |
| Live caps: 12 sessions, 3 turns per session, 40 turns, 4 concurrent, 300,000 reported tokens; explicit model, no default | Some cases may not run; caps revised after measurement | Unbounded live runs |
| Security tests use the fake provider as a compromised agent | Does not test model behaviour, by design | Rely on live prompts to misbehave |
| Webviews driven in end-to-end tests through test-only commands that send UI intents, not through the DOM | Webview DOM wiring covered by component tests only | Automating the webview DOM |
| Crash points in test builds, excluded from release builds; four kill types at eight journal points | Test-only code paths in the coordinator | External process killing at random times |
| Pass condition: zero duplicate turns and zero lost reports in every cell; ambiguity goes to a human | Some recoveries need a click | Automatic retry on ambiguity |
| Fake acceptance run on every main-branch change; live acceptance run at M6 and release candidates | Live behaviour checked rarely | Live acceptance on every change |
| The acceptance run scripts AC-01 to AC-38 from 01; evidence from state, journal, Git, tool-call log and receipts; the plan is edited into a known shape at the AC-19 step; follow-ups elicit behaviour an agent may not show unprompted | Does not judge the quality of the lead's plan | Assert on agent prose |
| Fixture repositories created by script, not committed | Script must be maintained | Committed fixture repositories |
| A journal fixture kept for every released event version | Fixtures accumulate | Migrate fixtures forward |
| CI on Windows only | Platform assumptions are not caught elsewhere, by policy | Also run unit tests on Linux |
| Live tests only on the owner's personal Copilot Pro account; an Enterprise seat only after the enterprise readiness check (owner constraint, 2026-11-29) | Nothing about pooled plans or enterprise policy is tested until then | Keep an Enterprise variant of the live suite |
| The CI suites run locally until a CI service is chosen; the repository is already published | No automatic runs meanwhile | Choose a CI service now, unresearched |
| Second-OS-user pipe test is manual, on a virtual machine | Not automated | Automated with a second account in CI |

## Open until the proof of concept

| Open item | Needs | Default meanwhile |
|---|---|---|
| The payload corpus for the scripted AHP host and the event-normalization tests | E3 | Frames written by hand from the published spec |
| The active-client grace period, which sets the reconnect test timings | E6 | Assume shorter than a coordinator restart; tests use a configurable value |
| Whether sessions survive a host kill | E6 | A host kill ends in resume or "lost" with human retry |
| The concurrency ceiling for the live concurrency case | E4 | Four sessions |
| The real cost of a live run on the personal Pro plan | E4, and the owner reading GitHub's billing page after the first run | The caps listed above |
| Whether detached coordinator mode ships, which decides the end-to-end modes | E12 | Attached mode only |
| Whether the built-in host subset runs | E1 and E2 on the built-in host; owner review of [ADR 0002](adr/0002-built-in-host-binding.md) | Included only when the binding is enabled for the run |
| Live runs on the personal plan | The owner signs in with the personal account and gives its expected login | None run until then |
| Live runs on an Enterprise seat | The [enterprise readiness check](12-proof-of-concept-plan.md#enterprise-readiness-check), when the owner brings the tool to the job | None; enterprise behaviour stays Unverified |
| A CI service | Owner choice (not researched) | Local scripts |
| The second-OS-user pipe test | The owner provides a Windows virtual machine with a second local account | Not run before M6 |
| Policy propagation to a host co-team starts | Policy administration rights the owner does not have | Recorded as untestable; side-by-side comparison only, in the enterprise readiness check |
