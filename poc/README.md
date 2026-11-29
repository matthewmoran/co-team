# poc: co-team proof of concept (Milestone 0)

This folder holds the proof of concept that [docs/12-proof-of-concept-plan.md](../docs/12-proof-of-concept-plan.md) defines: plain Node scripts (`.mjs`, Node 22.12 or later, Windows) that test whether co-team can create, drive and observe native Copilot sessions through the Agent Host Protocol before any product code exists. It is not product code and is frozen when Milestone 0 closes ([13-implementation-plan.md](../docs/13-implementation-plan.md)).

Preflight P0 steps 1 to 5 (the operator steps that need neither the owner nor a Copilot account) have run. VS Code is 1.148.0 since 2026-11-29 (the owner had the signed installer run; [below](#first-host-start-2026-11-29)). **P0 step 6 has run once against a real host** (run `20261129T145444Z-P0-4`, no authentication): C1 steps 1 to 6 worked, and the run stopped for two owner decisions, the VS Code Server license notice the host showed only in its own log file and a log file the host wrote outside our folders ([first host start](#first-host-start-2026-11-29), [remaining steps](#remaining-steps-in-order)). No experiment (E1 to E12) has run yet.

## Layout

```
poc/
  package.json, package-lock.json   the pinned PoC dependency: @microsoft/agent-host-protocol 1.1.0
  .gitignore                        node_modules/ and evidence/.raw/
  selftest.mjs                      self-test of the tooling; needs no VS Code, host or account
  preflight/p0.mjs                  preflight P0, operator steps 1 to 5 (entry point)
  preflight/p0-step6.mjs            P0 step 6: C1 steps 1 to 6 without authentication; first-run behaviour
  preflight/p0-step8.mjs            P0 step 8 (and its repeat in step 9): full C1, one session, one turn
  demo/generate.mjs                 demo repository generator (also importable: generateDemoRepo, verifyDemoRepo)
  token-bridge/                     throwaway VS Code extension (plain JavaScript): sends the GitHub token to the runner
    package.json, extension.js      manifest and the one command
    protocol.js                     pipe protocol, shared with the runner (CommonJS)
  lib/paths.mjs                     canonical PoC locations
  lib/exec.mjs                      running commands; PATH lookup
  lib/evidence.mjs                  evidence writer, redaction, token scan, run ids
  lib/registry.mjs                  read-only agent host registry listing (secret fields dropped on read)
  lib/snapshot.mjs                  read-only folder snapshot and comparison (for %USERPROFILE%\.copilot)
  lib/host.mjs                      C1 steps 1 to 4 and stopping a host; HOST_CLI, the flag table
  lib/client.mjs                    C1 steps 5 to 7: transports, initialize, root state, authenticate; traffic tap
  lib/c1.mjs                        C1 end to end with its checks and artefacts; live gates; dry-run text
  lib/session.mjs                   C2 (session), C3 (turn), C4 (confirmation policy)
  lib/ws-pipe.mjs                   WebSocket client over a named pipe (for a `socket` endpoint)
  lib/token-bridge-listener.mjs     runner side of the token bridge
  lib/runner.mjs                    run folders, checks, safety before and after, run.json, token scans
  evidence/preflight/<runId>/       P0 evidence
  evidence/preflight/staged-1.148.0-not-installed-help-only/
                                    help text of the staged, not installed 1.148.0 CLI and its difference note
  evidence/safety/<runId>/          token scans, host registry before and after, .copilot before and after
  evidence/usage.jsonl              one line per turn (created by the first turn)
```

Still to come, as the plan lays out: `e01-ahp-dedicated-host.mjs` to `e12-detached-coordinator.mjs`, `coord-ext/`, `coord-stub/`, `mcp-echo/`, `evidence/credits.md` and `results/go-no-go.md`.

## Running the preflight

Run from a terminal outside VS Code (the plan's runner rule), in the repository root. Windows PowerShell 5.1 is enough.

```powershell
node poc\preflight\p0.mjs --plan          # print the steps; runs nothing
node poc\preflight\p0.mjs                 # all operator steps, 1 to 5
node poc\preflight\p0.mjs --steps 1,4     # after a VS Code update: versions and agent CLI help again
node poc\demo\generate.mjs                # the demo repository alone (creates it, or verifies it)
node poc\demo\generate.mjs --force        # delete and regenerate it (refuses if PoC worktrees exist)
```

Each run writes a new run folder, named `<UTC timestamp>-P0-<n>` as the plan's `<runId>` rule says, and prints one line per check. The exit code is 0 when every step ran and the token scan found nothing; a failed environment check (for example VS Code below 1.148) is recorded in `checks.json` and does not change the exit code.

| Step | What it records | Files in `evidence/preflight/<runId>/` |
|---|---|---|
| 1 | `code --version`, `node --version`, `git --version`, the Windows build (`ver`), whether `pwsh` and `copilot` are on PATH, `LongPathsEnabled` (`reg query`), `core.longpaths` at global scope, whether `git merge-tree --write-tree` works (clean and conflicting merge in a throwaway repository in the temp folder, deleted afterwards), which VS Code version folder the launcher runs and whether an update is pending (file reads; staged copies identical to the installed files are recorded as leftovers, not as an update), and `bin\copilot-shim\` (listing, the version resource and signature of `copilot.exe`, whether the folder is on PATH; never run) | `versions.json` |
| 2 | Agent host registry entries under `%APPDATA%\Code\agent-host\local-endpoint\entries\`: schema version, type, PID, whether the PID is alive, protocol version and endpoint type only | `registry.json` |
| 3 | `%USERPROFILE%\.copilot`: relative path, size, modification time and SHA-256 of every file | `copilot-snapshot.json` |
| 4 | `code agent --help` and `code agent <subcommand> --help` for every subcommand it lists (host first), for the installed VS Code, plus the parsed subcommands and flags compared with the ones C1 needs. The example addresses in the help of `ps`, `stop` and `logs` carry a placeholder token in their query; its parameter name is written `<tkn>` so the token scan keeps its meaning | `code-agent-help.txt`, `code-agent-<subcommand>-help.txt`, `code-agent-cli.json` |
| 5 | The demo repository at `%USERPROFILE%\.ct\poc\demo` (created if missing, otherwise verified); `@microsoft/agent-host-protocol` 1.1.0 (installed with `npm install --ignore-scripts --no-audit --no-fund` only if it is missing; otherwise verified without any download); `%LOCALAPPDATA%\co-team\poc\` (created if missing, no explicit ACL) and its ACL read with `icacls` | `demo-repo.json`, `dependencies.json`, `acl.json` |
| every run | `run.json` and `checks.json` in the plan's record formats; in `evidence/safety/<runId>/`: `hosts-before.json`, `hosts-after.json`, `copilot-after.json` (when step 3 ran) and `token-scan.json` | |

**What the preflight never does.** It starts, stops and connects to no agent host. The only `code` commands it runs are `code --version`, `code agent --help` and `code agent <subcommand> --help` (`--help` always last, so `kill`, `stop`, `endpoints` and `sandbox` only print their help). It never runs a bare `code agent` (which accepts host options), `code agent endpoints` (which prints connection tokens), `kill`, `stop`, `sandbox` (which manages certificate trust for the current OS user, staged 1.148.0 help) or anything with `--replace`. It reads registry entries in memory and keeps only the six fields above; the connection token, endpoint path and instance id are held in memory only, for redaction and the token scan. Besides `code`, it starts `node --version`, `git`, `cmd /c ver`, `reg query`, `icacls`, `npm install` (only when the package is missing) and, in step 1, one `powershell.exe` that reads `copilot.exe`'s version resource and signature (`Get-Item`, `Get-AuthenticodeSignature`); it never runs `copilot`. It writes nothing under `%USERPROFILE%\.copilot` and changes no VS Code setting. The only registry value it reads is `LongPathsEnabled`. It never signs in or reads a GitHub token, and it calls no GitHub or Copilot service. Git runs only in the demo repository and the throwaway repository (plus `git --version` and `git config --global --get core.longpaths`).

**Restoring the dependency on another checkout:** `npm ci --ignore-scripts` in `poc\`. `@microsoft/copilot-sdk` 2.0.4 is installed only before E11, as the plan says.

## Evidence rules

- Everything is written through `lib/evidence.mjs`. It replaces with `[REDACTED]` any registry secret seen during the run and any string with the GitHub token prefixes (`gho_`, `ghu_`, `ghp_`, `ghs_`, `ghr_`, `github_pat_`). It also shows profile paths as `%LOCALAPPDATA%`, `%APPDATA%` and `%USERPROFILE%`. The current user's account name in ACLs is shown as `<current user>`.
- After every run, `token-scan.json` covers the whole `evidence/` tree except `.raw/`. It looks for the token field name, GitHub token prefixes, named-pipe paths and pipe names, `tkn=` parameters, the exact registry secrets held in memory, and long base64-like strings (32 or more characters with digits and both letter cases, after blanking our own run ids). It reports hits by file, line and length, never by value.
- Evidence holds metadata and hashes only: no user file contents, no tokens, no pipe or socket paths.
- `evidence/.raw/` is for the unredacted traffic and host logs of later experiments. It is git-ignored and deleted when the PoC ends.
- **Baseline for safety rule 5.** Later experiments compare `%USERPROFILE%\.copilot` against the newest `copilot-snapshot.json` taken before E1 starts. Re-run step 3 just before E1 if days have passed. Steps 6 and 8 also take their own snapshot at the start of the run (`safety/<runId>/copilot-before.json`) and compare against it. VS Code's own Copilot harness writes there too, so a change is a failure only when its path names our session id or one of our host's PIDs; any other change is recorded as "not attributable" (check result `inconclusive`) for the operator to review against the owner's activity. The owner keeps native Copilot chat idle while a run is in progress.
- **`.raw/` is redacted too.** Host output and AHP traffic go to `evidence/.raw/<runId>/` with every known secret and GitHub-token-shaped string replaced and every field named `token` blanked, so neither the connection token nor the GitHub token reaches disk even there (stricter than the plan). `safety/<runId>/raw-secret-scan.json` checks it.

## Tooling for steps 6 to 10 (written 2026-11-28; first run against a host 2026-11-29)

All of it is plain Node 22 with the standard library and the installed `@microsoft/agent-host-protocol` 1.1.0. Every script built on C1 supports `--dry-run` (prints exactly what it would run, token redacted, and spawns, connects and writes nothing) and `--plan` (steps and turn budget).

```powershell
node poc\selftest.mjs                              # 38 tests; no VS Code, no host, no account
node poc\preflight\p0-step6.mjs --dry-run
node poc\preflight\p0-step6.mjs --owner-present    # P0 step 6
node poc\preflight\p0-step6.mjs --owner-present --owner-accepted-terms <id>   # after the owner accepted that exact terms text
node poc\preflight\p0-step8.mjs --dry-run
node poc\preflight\p0-step8.mjs                    # P0 step 8, and again in step 9 (also takes --owner-accepted-terms)
```

Exit codes of the step scripts: 0 every check passed; 1 a check failed (see `checks.json`); 2 refused before anything started; 3 stopped for the owner (terms or a prompt, not answered).

**Changed after the first host start (2026-11-29), not yet run against a host:** the Copilot provider id `copilotcli` (`COPILOT_PROVIDER` in `lib/client.mjs`); terms detection also in the supervisor's log file, with `--owner-accepted-terms <id>`; `VSCODE_AGENT_FOLDER` in the host's environment and the `-c1-agent-folder-isolated` check; flag names of every process in our tree; the token-in-host-files scan; the evidence scanner and scrubber fixes. Each is described below and self-tested; the next host start is their first real test.

**How C1 is done** ([lib/host.mjs](lib/host.mjs), [lib/client.mjs](lib/client.mjs), [lib/c1.mjs](lib/c1.mjs)):

- **One flag table.** `HOST_CLI` at the top of `lib/host.mjs` holds the subcommand, every flag passed (`--new-instance`, `--foreground`, `--connection-token-file`, `--user-data-dir`, `--server-data-dir`, `--cli-data-dir`, `--idle-timeout`; `--port` only when given), for each the phrase its help description must still contain, the flags never passed (`--replace`, `--without-connection-token`, `--connection-token`, `--tunnel`, `--host`, `--github-environment`, `--github-environment-root`, `--accept-server-license-terms`) and the child environment (`COPILOT_HOME` and `VSCODE_AGENT_FOLDER` set; `ELECTRON_RUN_AS_NODE`, `VSCODE_DEV` and ambient GitHub token variables such as `GITHUB_TOKEN` and `GH_TOKEN` removed). Before spawning, the scripts run `code --version` (must be 1.148.0 or later) and `code agent host --help`, and refuse if a required flag is missing, a required flag's description no longer contains its phrase (for example `--foreground` no longer saying "in the foreground instead of detaching it", or `--new-instance` no longer saying it "never kills or removes any existing registry entry"), or the help's `Usage:` line does not name `code-tunnel.exe`. They also refuse the updater's staged copies (`new_code.cmd`, `new_code-tunnel.exe`): only the installed build is used. The installed 1.148.0 help, recorded on 2026-11-29, differs from the staged capture only in the Usage name, so `HOST_CLI` needed no change.
- **Pending update or leftovers.** An update counts as pending only when `updating_version` or `new_Code.exe` exists, or a staged copy belongs to another build (`new_code.cmd` running another version folder than `code.cmd`, or `new_code` or `new_code-tunnel.exe` not byte-identical to the installed file). After the 1.148.0 installer, `bin\new_code`, `bin\new_code.cmd` and `bin\new_code-tunnel.exe` stayed behind byte-identical to the installed files; they are recorded as leftovers (`stagedLeftovers`), never spawned, and left in place.
- **Why `--foreground` and `--idle-timeout`.** Per the help (1.142.0 and, with the same text, the staged 1.148.0), a supervisor detaches unless `--foreground` is passed. A detached supervisor would not be under our PID, so `taskkill /T` would miss it; in the foreground it stays our child. `--idle-timeout 1800` is a backstop: the help says the supervisor then ends once no client has been connected for 1,800 s, the timer pausing while a client is connected or the server runs, and that the server stops itself only with no running session and no client, so a running session is never cut short. A host we lose track of (for example a runner killed before it could stop its host) therefore ends itself. `runC1` takes `idleTimeoutS` (60 to 86,400) for experiments that need an idle host for longer, such as E12 step 8.
- **What is spawned.** `code.cmd` runs Code.exe on `cli.js`, which for `agent` spawns `<install>\bin\code-tunnel.exe agent ...` with the same arguments, `ELECTRON_RUN_AS_NODE` removed and stdin ignored (read in the staged 1.148 `cli.js` on 2026-11-28, and again, unchanged, in the installed 1.148.0 `cli.js` on 2026-11-29). Spawning `code.cmd` would make the recorded PID that of `cmd.exe`, two levels above the host, so the runner spawns that same `code-tunnel.exe agent host ...` directly. Its stdin is a pipe that is never written to, so a prompt waits instead of reading end-of-file.
- **Token.** 32 random bytes, base64url (so a leak is caught by the scanner's base64-like rule), written to `%LOCALAPPDATA%\co-team\poc\hosts\<account>\connection-token`, held in memory, deleted when the host stops. The file inherits the profile ACL (the app-container SID finding below); it lives only while the host runs. After the stop the runner scans the host's folders for the token (paths only, `-c1-token-in-host-files`): the registry entry holds it by design; any other file is recorded for review. The 1.148.0 supervisor prints its address with the token (`ws://localhost:<port>?tkn=...`) on stdout; the runner redacts it as it arrives.
- **Folders.** `user-data\`, `server-data\`, `copilot-home\`, `cli-data\` and `agent-folder\` under the host folder. `--cli-data-dir` (a global option, "Directory where CLI metadata should be stored") keeps the CLI's own metadata and the server it downloads out of `%USERPROFILE%\.vscode\cli`; the run lists that default folder before and after (`-c1-cli-data-isolated`). The 1.148.0 supervisor nevertheless wrote its log to `%USERPROFILE%\.vscode-server\cli\agent-host-stable.log`; the runner now sets `VSCODE_AGENT_FOLDER=<host folder>\agent-folder` (the CLI's override of `.vscode-server`, inferred from strings in `code-tunnel.exe`, not documented) and fails `-c1-agent-folder-isolated` if `%USERPROFILE%\.vscode-server` changes.
- **Registry entry.** Polled first under the host's own `user-data\agent-host\local-endpoint\entries\`, where the help says `--user-data-dir` puts it, then under `%APPDATA%\Code\...` with `type: 'standalone'` only to catch a host that ignores the flag. An entry is ours when its token equals ours (compared in memory). Three checks: the entry is in the host's own registry (`-c1-step4-registry-isolated`, fails otherwise), the endpoint is `tcp` on loopback (`-c1-step4-endpoint-loopback-tcp`; a `socket` entry is `inconclusive`), and the entry's PID is the spawned process or a descendant (`-c1-step4-foreground-in-tree`; `inconclusive` otherwise, and the stop then relies on the entry's PID). All three passed on 2026-11-29. When nothing matches, the key names (never values) of the entries in the host's own registry are recorded for diagnosis. The endpoint address of a named pipe is never written.
- **Terms and prompts.** Output matching `TERMS_PATTERNS` or `PROMPT_PATTERNS` (in `lib/host.mjs`), or a question-like last line followed by 20 s of silence before the host is ready, stops the run: nothing is answered, the text is relayed (scrubbed) in the terminal and in `first-run.json`, and the host is stopped. The supervisor's log file, which its first output line names, is read too (read only, this run's lines): on 1.148.0 the server's own stdout, with its license notice, goes only there. A terms block gets an id (SHA-256 of its exact text with log prefixes removed, first 12 hex digits). Once the owner has accepted that exact text, the operator passes `--owner-accepted-terms <id>`: that block is then recorded (`supervisorLog.termsAccepted`) instead of stopping the run, and any other terms text still stops it. The runner itself never accepts anything.
- **Connecting.** A `tcp` endpoint uses the package's `WebSocketTransport` on `ws://<loopback host>:<port>/?tkn=<token>`; a non-loopback host is refused. A `socket` (named pipe) endpoint uses `lib/ws-pipe.mjs`, because `WebSocketTransport` only dials TCP URLs. `initialize` offers `['1.1.0']` with clientId `coteam-poc-p0`; root state comes from a separate `subscribe` to `ahp-root://`. The step-6 check needs the provider `copilotcli` with its protected resources; without authentication the host lists no models.
- **Authentication** takes a token provider function, called once; the token goes only into the `authenticate` request.
- **Stopping.** First the flag names (values dropped) of every process in the tree are recorded (`stop.treeBefore[].flags`, `-c1-tree-flags`); then `taskkill /PID <recorded PID> /T /F` (our PID and its own descendants only), then any survivor of the tree recorded just before, and the PID of our registry entry with its descendants, by PID. Never `code agent kill` or `stop`: the 1.148.0 help shows `kill --user-data-dir <dir> --instance-id <id>` for choosing one standalone host, but not what happens when the id matches nothing or whether editor entries can be chosen, so it is not proven to touch only ours. Ctrl-C in the runner stops the host the same way. A forced kill leaves the entry file in the host's own registry; the next run's token does not match it.

**Step 6** ([preflight/p0-step6.mjs](preflight/p0-step6.mjs)) refuses without `--owner-present` and below VS Code 1.148, runs C1 steps 1 to 6 with no authentication, collects output for 15 s more, stops the host, and writes `first-run.json` (output line counts, download-like lines, prompts or terms with their id, terms the owner accepted, the supervisor log's location and the server download, the process tree with flag names, timings, files the host created in its own folders, progress notifications), `c1-host.json`, `endpoint.json`, `initialize.json`, `root-state.json`, `host-output.txt` and `supervisor-log.txt` (both scrubbed), `host-cli.json`, `code-agent-host-help.txt`, `run.json` and `checks.json`.

**Step 8** ([preflight/p0-step8.mjs](preflight/p0-step8.mjs)): C1 steps 1 to 6; the token bridge; C1 step 7; C2 (`resolveSessionConfig` with provider `copilotcli` once to learn the keys and again with `isolation: 'folder'`, or Copilot's `target: 'workspace'`; `createSession` on `%USERPROFILE%\.ct\poc\demo` with read-only and approval keys left out, a `progressToken`, and `activeClient {clientId, displayName: 'co-team PoC', tools: []}`; `session/ready`; `effectiveApprovalMode` must be `manual`, otherwise the session is disposed and the run stops before any turn); C3, one turn with no `Message.model`, so the host default becomes the run's model; C4 approves exactly one call, once, only when the shell command is exactly `$PSVersionTable.PSVersion`, with a once-only option (never `allow-session-rules:` or `allow-always-rules:`), and denies everything else; questions are declined. It records the shell (Windows PowerShell 5.1 shows columns `Major Minor Build Revision`, PowerShell 7 shows `Major Minor Patch ...`) and `usage.model`, appends `evidence/usage.jsonl`, disposes the session, stops the host and checks that `git status` of the demo repository is still empty. Artefacts: the C1 ones plus `session.json` and `turn.json`.

**Token bridge** ([token-bridge/](token-bridge/)). The runner serves a named pipe with a random name and prints a one-time pairing code `ctpoc1.<pipe id>.<nonce>`. The owner runs **co-team PoC: Send GitHub token to runner** in VS Code and pastes it. Both sides prove knowledge of the nonce by HMAC without sending it, so a process squatting on the pipe name gets nothing, and a wrong code is rejected (three wrong proofs close the listener). The runner then names the scopes it wants; the bridge shows them in a modal dialog, calls `vscode.authentication.getSession('github', scopes, { createIfNone: true })` (VS Code shows its own consent dialog the first time) and sends the access token. One token per code. The token is never written, logged, shown, or put in a setting, an environment variable or a command line, on either side; the runner registers it with the redactor so even an accidental write would be blanked. Node creates the pipe with Windows' default security descriptor, which (per Microsoft's named-pipe security documentation, not checked here) also gives Everyone read access; the mutual proof, not the pipe's ACL, is what protects the exchange.

**Constants that encode something Unverified** (change them where they are, and say so in the run's notes):

| Constant | Where | Value | Why it is a guess |
|---|---|---|---|
| `DEFAULT_GITHUB_SCOPES` | `lib/token-bridge-listener.mjs` | `['user:email']` | Used only if `AgentInfo.protectedResources` lists no scopes. On 1.148.0 `copilotcli` lists scopes (`read:user`, `user:email` for `https://api.github.com`), so it is not used; the scopes VS Code's own Copilot sign-in uses are still "Unverified: not researched" (plan, E2 step 2) |
| `VSCODE_AGENT_FOLDER` (in `HOST_CLI.env.set`) | `lib/host.mjs` | `<host folder>\agent-folder` | Inferred from strings in `code-tunnel.exe` 1.148.0 (`.vscode-server`, `VSCODE_AGENT_FOLDER`); not in the help; not yet run. `-c1-agent-folder-isolated` decides |
| `ALLOWED_SCOPES` | `token-bridge/extension.js` | `read:user`, `user:email`, `repo`, `workflow`, `read:org` | The bridge refuses any other scope the runner asks for; widen it deliberately if the host lists more |
| `MANUAL_APPROVAL_VALUES` | `lib/session.mjs` | `['manual']` | `effectiveApprovalMode` values are from VS Code source via the research note |
| `SHELL_INPUT_KEYS` | `lib/session.mjs` | `command`, `cmd`, `commandLine`, `script`, `input` | The shape of the Copilot shell tool's `toolInput` is not documented |
| `STANDING_GRANT_PREFIXES` | `lib/session.mjs` | `allow-session-rules:`, `allow-always-rules:` | From VS Code source; the harness's other option ids are unknown, so C4 picks an approve option only when exactly one is not a standing grant (or exactly one says "once") and denies otherwise |
| `OFFERED_PROTOCOL_VERSIONS` | `lib/client.mjs` | `['1.1.0']` | The plan's offer; the package's own `SUPPORTED_PROTOCOL_VERSIONS` is `['1.0.0', '0.9.0']`. The 1.148.0 host accepted it and selected 1.1.0 (2026-11-29); which other versions it accepts was not tried |
| `TERMS_PATTERNS`, `PROMPT_PATTERNS` | `lib/host.mjs` | regular expressions | The 1.148.0 first start printed no prompt; its server's license notice ("License Terms", "Privacy Statement") matches `TERMS_PATTERNS`. Other wording is unknown |

`COPILOT_PROVIDER` (`lib/client.mjs`, `copilotcli`) is no longer a guess: it is the id the 1.148.0 host listed (run `20261129T145444Z-P0-4`); the plan and the research notes wrote `copilot`.

**Loading the bridge for one session without installing it.** VS Code's `--extensionDevelopmentPath` option opens an Extension Development Host window with the extension loaded from the folder; nothing is installed, and closing the window unloads it. The window shares the owner's user data, so the GitHub sign-in is the same. (Not from the plan, which leaves this "Unverified: not researched"; this is VS Code's documented option for extension development.)

```powershell
code --extensionDevelopmentPath="C:\Repos\co-team\poc\token-bridge"
```

When the PoC no longer needs the token, revoke the bridge's access: **Accounts** menu, the GitHub account, **Manage Trusted Extensions**, untick *co-team PoC token bridge*.

**Self-test** ([selftest.mjs](selftest.mjs)), 38 tests, all passing on 2026-11-29 (exit 0): `node --check` on every script; the flag check against the recorded 1.142 help (and refusal with `--new-instance` removed, with the `--foreground` or `--new-instance` description changed, or with a different Usage binary); the same check against the staged 1.148.0 help (every flag present and described as expected; refused only for its staged Usage name) and against the installed 1.148.0 help (passes; same text as the staged capture apart from the Usage name); pending-update detection versus leftovers; the supervisor log (path from the first output line, this run's lines only, the license notice found as terms with a stable id, an accepted id passing and other terms still stopping); flag names with values dropped; the evidence scanner (check ids, server folder names and `<tkn>=[REDACTED]` not counted, real token-like strings and bare `tkn=` counted); the token-in-host-files scan; the staged evidence files' names and first lines; command building (idle timeout bounds, CLI data folder, staged copies refused); the C1 step-4 assessment (own registry, loopback `tcp`, PID in our tree); help text made safe for evidence; terms and prompt detection; the C4 policy; PowerShell detection; the token bridge over a real named pipe with a fake token (wrong code, bad proofs, a pipe squatter, a scope outside `ALLOWED_SCOPES`, the good path, reuse of a used code); C1 steps 5 to 7, C2, C3 and C4 against a fake AHP host over TCP with the package's `WebSocketTransport` and over a named pipe with `lib/ws-pipe.mjs` (the fake host lists providers as 1.148.0 does and refuses any provider but `copilotcli`; wrong connection token refused, invalid GitHub token reported, a non-manual approval mode detected, traffic written redacted); the dry runs, `--plan` and the step-6 refusal with `child_process`, `net` and `WebSocket` blocked in the child (plus a positive control that the block works); a stand-in host process (plain Node reading the same flags, not an agent host) for spawn, readiness, terms detection without answering and stop by PID; and a byte scan showing the fake tokens are in no file under `poc/`. It writes only `evidence/.raw/selftest-<stamp>/` and removes it.

**What the first real run settled** (run `20261129T145444Z-P0-4`, 2026-11-29, no authentication; details in [First host start](#first-host-start-2026-11-29)). "Verified by run" means observed in that run's evidence and the operator's own checks; everything else is still assumed.

- **Verified by run:** the installed 1.148.0 `code agent host --help` reads like the staged one except the Usage line, which names `code-tunnel.exe`; the installed `cli.js` still delegates to `bin\code-tunnel.exe`.
- **Verified by run:** with `--foreground` the supervisor stayed our child (the spawned PID is the registry entry's PID); the server it started (`cmd.exe`, then `node.exe` from the downloaded server, then a second `node.exe` and `copilot-runtime.exe`) ran as its descendants; `taskkill /T /F` on the supervisor ended all eight processes, none survived.
- **Verified by run:** the registry entry was written in the host's own `--user-data-dir` (`user-data\agent-host\local-endpoint\entries\`), with `schemaVersion` 2, `type: 'standalone'`, the token from our file, the spawned PID, `protocolVersion` `0.1.0` and `quality`; nothing changed in `%APPDATA%\Code\agent-host\local-endpoint\entries\`.
- **Verified by run:** the endpoint is `tcp` on `127.0.0.1` (OS-chosen port; the supervisor listened on that loopback port only), the token travels as `?tkn=` on path `/`, and the host accepted `initialize` with only `1.1.0` offered, selecting `1.1.0` (`serverInfo` `vscode-agent-host` 1.148.0).
- **Verified by run, partly:** `--cli-data-dir` is honoured for the CLI's metadata and the downloaded server (the default `%USERPROFILE%\.vscode\cli` stayed empty) but **not for the supervisor's log**, which went to `%USERPROFILE%\.vscode-server\cli\agent-host-stable.log`, a folder the run created. `--server-data-dir` is honoured (server data, extensions folder, `agent-host.db`). Still assumed: what `--idle-timeout 1800` does (not exercised); whether `VSCODE_AGENT_FOLDER` moves the log (added after this run).
- **Verified by run, partly:** `COPILOT_HOME` is honoured as far as this run exercised it (`copilot-runtime.exe` wrote its process log under `copilot-home\logs\`; `%USERPROFILE%\.copilot` unchanged, hash for hash). Session state there is still assumed.
- **Verified by run:** `RootState.agents[]` lists `copilotcli` (displayName "Copilot"), `claude` and `codex`, with no models before authentication; `copilotcli` requires `https://api.github.com` ("GitHub Copilot", scopes `read:user`, `user:email`) and optionally `https://api.github.com/repos` (`repo`). Still assumed: that VS Code's GitHub token is accepted (E2's question).
- **Verified by run:** the first start printed no prompt or terms on stdout. The supervisor started its server with `--accept-server-license-terms` and `--without-connection-token` (on a local socket, `--socket-path`), and the server's license notice went to the supervisor's log file only (quoted under [First host start](#first-host-start-2026-11-29)). The owner decides on it.
- **Verified by run:** the first start downloaded the VS Code Server build for commit `661626d0e7` (218,700,426 bytes, about 5 s) into `cli-data\servers\Stable-<commit>\`, extracted to 3,878 files (656 MB); the host was ready (registry entry) 11.0 s after the spawn. From where: not named in the output or the log; the supervisor's only outbound connections during the download went to two addresses on port 443 whose host names were not determined.
- Still assumed (not exercised: no authentication, no session): `resolveSessionConfig` has `isolation` or `target`; `effectiveApprovalMode` appears in the session's config values or the resolved values; the session has a default chat; the shell tool's `toolInput` shape; a once-only approve option; `chat/usage` carries `model`; the first `createSession` may download the provider runtime (a `copilot-runtime.exe` already ships inside the downloaded server, under `node_modules\@microsoft\copilot-sdk-win32-x64\`).

**Where the plan's C1 to C4 differ from the library's API as installed:**

- `WebSocketTransport` dials only TCP URLs through the global `WebSocket`, so a named-pipe endpoint needs `lib/ws-pipe.mjs`.
- `AhpClient` has typed helpers for `initialize`, `reconnect`, `subscribe`, `dispatch`, `ping`, the `resource*` family and completions only; `authenticate`, `resolveSessionConfig`, `createSession`, `disposeSession`, `listSessions` and `fetchTurns` go through its generic `request(method, params)`. It has no batching: `createSession` and `subscribe` are sent back to back without waiting.
- The package's `SUPPORTED_PROTOCOL_VERSIONS` does not include 1.1.0 although `PROTOCOL_VERSION` is 1.1.0.
- `AhpClient` drops `root/progress` notifications (the first-use download progress); the transport tap records them.
- `AhpStateMirror` keeps no chat state; the scripts apply `chatReducer` and `sessionReducer` themselves.
- C4's approval `{approved: true, selectedOptionId}` also needs `confirmed` (a `ToolCallConfirmationReason`); the scripts send `confirmed: 'user-action'`. C3's `Message` also needs `origin: {kind: 'user'}`.
- Not the library but the host: the plan's C2 sends `provider: 'copilot'`, while the 1.148.0 host lists the Copilot harness as `copilotcli` (run `20261129T145444Z-P0-4`); the scripts use `copilotcli`.

## Status

### First host start (2026-11-29)

**VS Code update (owner step 4), done.** With the owner's approval the orchestrating agent ran the Microsoft-signed 1.148.0 installer that VS Code's updater had downloaded, silently and without launching VS Code (exit 0, 06:43 local time). Afterwards `code --version` prints 1.148.0, commit `661626d0e72f97806550790a98fb87116c9db825`; `bin\code.cmd` runs version folder `661626d0e7`, the only one left; `new_Code.exe` and `updating_version` are gone. Three byte-identical leftovers stayed in `bin\` (`new_code`, `new_code.cmd`, `new_code-tunnel.exe`); they are left in place, recorded and never run. This manual install is **not** the updater baseline E12 needs (an update applied by the updater with no co-team process running); that stays open.

**New with the installer: `bin\copilot-shim\`** ("published shim version 0.1.2.0", installer log). Read only: `copilot.exe` (744,248 bytes, version 0.1.2, "GitHub Copilot CLI launcher", product "Visual Studio Code", Authenticode-signed by Microsoft) and `copilot` (3,904 bytes, a shell script). The folder is not on PATH and `copilot` does not resolve (`Get-Command`, and `P0-01-copilot-cli`). It was never run. The downloaded server carries the same `copilot.exe` under `server\bin\copilot-shim\`.

**Help on the installed build (run `20261129T144855Z-P0-3`).** Every `code agent ... --help` text is identical to the staged capture except the Usage line (`code-tunnel.exe` instead of `new_code-tunnel.exe`). `HOST_CLI` and `EXPECTED_HOST_FLAGS` needed no change.

**P0 step 6 (run `20261129T145444Z-P0-4`): one real host start, exit 1.** C1 steps 1 to 6 worked: registry entry after 11.0 s in our own registry, loopback TCP, PID the spawned process, `initialize` 1.1.0 in 1.6 s, root state in 7 ms. Two checks failed, neither a safety failure: `P0-06-c1-step6-root-state` expected a provider named `copilot` and the host lists `copilotcli`; and the evidence token scan reported 6 hits, all false positives of the tooling (three long check ids, the token field's name in a key list, and the already redacted `?tkn=[REDACTED]`). Fixes: `COPILOT_PROVIDER`; the scanner blanks check ids and `Stable-<commit>` folder names; the scrubber writes `?<tkn>=[REDACTED]` and the key list `connection-token`; the three flagged strings in that run's files were rewritten in the same format afterwards (a re-scan finds 0), while its `token-scan.json` keeps the original 6.

The run then stopped, by the operator's rules, for two findings the runner did not catch:

1. **License notice, shown only in the supervisor's log.** The supervisor started its server with `--accept-server-license-terms` (flag seen on the server's command line), so nothing was asked on stdout, and the server printed this notice to the supervisor's log file (exact text, log prefixes removed; terms text id `2db6be3a4be5`):
   ```
   *
   * Visual Studio Code Server
   *
   * By using the software, you agree to
   * the Visual Studio Code Server License Terms (https://aka.ms/vscode-server-license) and
   * the Microsoft Privacy Statement (https://privacy.microsoft.com/en-US/privacystatement).
   *
   ```
   Recorded in `evidence/preflight/20261129T145444Z-P0-4/operator-supervisor-log.txt`. Nothing was answered or accepted by the runner or the operator. Whether these terms are acceptable is the owner's decision (plan, preflight step 6).
2. **A write outside our folders.** The supervisor logged to `%USERPROFILE%\.vscode-server\cli\agent-host-stable.log` (10,988 bytes), creating `%USERPROFILE%\.vscode-server\`, although `--cli-data-dir` and `--server-data-dir` were given. The log holds no `tkn=` value and no token field; it holds the notice, the download progress and the names of pipes that no longer exist. It was left in place for the owner.

**Operator's own checks after the stop** (`operator-checks.json` in the run folder): no `code-tunnel.exe`, `Code.exe`, `copilot.exe` or process from the install or the host folder left; token file deleted; our registry entry left in our own folder (it holds this run's dead token); the default registry identical (4 entries); `%USERPROFILE%\.copilot` identical hash for hash (11 files); `%USERPROFILE%\.vscode\cli` empty; the VS Code install unchanged (3,306 files, same size and newest time, `bin\` hashes identical); nothing written under `%APPDATA%\Code`, `%USERPROFILE%\.vscode`, `%USERPROFILE%\.ct` or the top of `%TEMP%`; the only listening socket was the supervisor's on `127.0.0.1`; outbound connections on port 443 from the supervisor (two addresses, during the download) and from the server's two `node.exe` processes (one address, purpose not determined; no sign-in happened). The evidence token scan finds 0 hits after the fixes.

**Also observed:** the supervisor prints `ws://localhost:<port>?tkn=<token>` on its stdout (redacted by the runner); the server listens on local named pipes started with `--without-connection-token`, so the token protects the supervisor's TCP port, not the server's pipes; the server data folder gets `agent-host.db` and the extensions folder; the host sent us one `ping`.

### Operator steps 1 to 5 (2026-11-28)

**2026-11-28: operator steps 1 to 5 done.** No owner step has been done. Later the same day the tooling for steps 6 to 10 was written and `node poc\selftest.mjs` passed 28 of 28; only dry runs of steps 6 and 8 have run, and no host has been started, stopped or connected to. In the evening the staged 1.148.0 CLI's help was read and the tooling reconciled with it; the self-test then had 32 tests and passed 32 of 32 (exit 0).

### Staged 1.148 help (2026-11-28)

Because VS Code was still 1.142.0 on 2026-11-28, the operator ran the **staged** `bin\new_code-tunnel.exe` (code 1.148.0, commit `661626d0e72f`) with `--version` and `--help` only: `agent --help`, `agent host --help`, and `--help` of `sandbox`, `sandbox ca`, `ps`, `stop`, `kill`, `logs` and `endpoints`. Nothing else was run, no host was started, and `%USERPROFILE%\.vscode\cli` was still empty afterwards. Files and the difference note: [evidence/preflight/staged-1.148.0-not-installed-help-only/](evidence/preflight/staged-1.148.0-not-installed-help-only/). This is help text of a build that is not installed, not behaviour.

- **`agent host --help` is unchanged for every flag C1 passes or forbids.** The only differences from 1.142.0 are the Usage line (the staged file name), and `--github-environment` and `--github-environment-root` (never passed). In both versions a supervisor detaches unless `--foreground` is passed, `--host` defaults to `localhost`, `--port` to an OS-chosen port recorded in the registry, there is no named-pipe option, `--user-data-dir` homes the registry, and `--idle-timeout` unset means never.
- **`agent --help` adds `sandbox`** ("Manage sandbox certificate trust on this computer as the current OS user"; `sandbox ca` creates, trusts, removes or checks a credential-proxy CA in `COPILOT_HOME`). Never run.
- **Subcommand help (recorded for 1.148.0 only):** `kill` takes `--user-data-dir` and `--instance-id`; `ps`, `stop` and `logs` take `--address` with the token in its query (never used: safety rule 3); `stop` and `logs` give the session example `copilot:/<uuid>`.
- **What changed in `poc/`:** `--idle-timeout 1800` and `--cli-data-dir` added to `HOST_CLI`; the description check; refusal of staged copies; the three C1 step-4 checks; the default CLI folder check; `p0.mjs` step 4 records every subcommand's help. None of these answers a difference between the versions: no flag C1 uses changed.

### Updater finding (2026-11-28)

Before any co-team process had run on this machine, VS Code's own updater was not completing updates (local read-only check by the operator: file versions, `bin\code.cmd`, `updating_version`, and VS Code's `main.log`):

- `Code.exe` is 1.142.0 (file dated 2026-10-15) and `bin\code.cmd` runs version folder `6d62b1d5da` (1.142.0). Twelve version folders, 1.142.0 to 1.148.0, sit in the install folder.
- 1.148.0 is staged and not applied: `new_Code.exe` (1.148.0), `bin\new_code.cmd`, `bin\new_code-tunnel.exe`, folder `661626d0e7`, and `updating_version` holding `661626d0e72f97806550790a98fb87116c9db825`.
- `%APPDATA%\Code\logs\20261121T100715\main.log` logs on 2026-11-21 "application was updating to version 8a14f0cc…" and "successfully applied update to version 8a14f0cc…" (1.147.0), while `Code.exe` stayed at 1.142.0. The same log shows 1.148.0 reaching state `ready` on 2026-11-25 at 08:26.
- The installer VS Code downloaded for 1.148.0 is in `%LOCALAPPDATA%\Temp\vscode-stable-user-x64\`, Authenticode-signed by Microsoft (checked by the orchestrating agent, not run).

Consequences: the owner's update in P0 step 4 may not apply by restarting alone (the owner decides about the installer); and E12's updater check needs a baseline first, an update that demonstrably applies with no co-team process running, or a failed update could not be attributed to us ([12](../docs/12-proof-of-concept-plan.md#e12-detached-coordinator-on-windows)).

| Run | Steps | Notes |
|---|---|---|
| `20261128T225320Z-P0-1` | 1 to 5 | First run. Created the demo repository (`created`), ran the one `npm install` (1 package, exit 0) and created `%LOCALAPPDATA%\co-team\poc\`. Its token scan reported 3 hits. All three were false positives: our own run-id artefact paths matched the base64 rule. The scanner now blanks run ids, and later scans of the whole tree, this folder included, find 0. |
| `20261128T225705Z-P0-2` | 1 to 5 | Verification re-run, end to end, exit 0. It verified the existing demo repository (`verified-existing`, same HEAD `b0f5ddedd8fd`) and the installed package without running npm or downloading anything. The token scan found 0 hits in 29 files. A separate search of `evidence/` for the token field name, `tkn=`, pipe paths, GitHub prefixes and raw profile paths found nothing. Every string of 32 or more characters was a lowercase hash or id, a lowercase path, a run id or a Windows SID. Two checks fail by design: `P0-01-vscode-version` (owner step 4) and `P0-05-local-poc-acl` (finding below). |
| `20261129T144855Z-P0-3` | 1, 3, 4 | After the VS Code update; exit 0, every check passes, token scan 0 hits in 57 files. VS Code 1.148.0; leftover staged copies recorded as leftovers, not as an update; `bin\copilot-shim\` recorded (read only); a fresh `.copilot` snapshot (11 files, 4,365 bytes, unchanged during the run); `code agent` help of the installed build, identical to the staged capture apart from the Usage name. |
| `20261129T145444Z-P0-4` | 6 | First real host start, no authentication; exit 1. C1 steps 1 to 6 worked; `P0-06-c1-step6-root-state` failed on the provider name (`copilotcli`, not `copilot`) and the token scan on 6 false positives (both fixed since); the run stopped for the owner over the license notice in the supervisor's log and the log's location ([first host start](#first-host-start-2026-11-29)). Operator files added afterwards: `operator-checks.json`, `operator-supervisor-log.txt`; three already-redacted strings in `c1-host.json`, `endpoint.json` and `host-output.txt` rewritten in the scrubber's new format. Host starts in this task: 1. |

Recorded values of runs P0-1 and P0-2 (2026-11-28; on 2026-11-29 VS Code is 1.148.0 and `code agent` adds `sandbox`, the rest is unchanged):

| Item | Value |
|---|---|
| VS Code | 1.142.0 (x64). **1.148.0 is already downloaded and staged but not applied** (`new_Code.exe`, `updating_version`). Twelve version folders, 1.142.0 to 1.148.0, sit in the install folder ([updater finding](#updater-finding-2026-11-28)). VS Code was not running during the runs. |
| Node | v22.23.4 |
| Git | 2.52.0.windows.1; `git merge-tree --write-tree` works (clean merge: exit 0 with a tree id; conflict: exit 1 naming the file) |
| Windows build | 10.0.26300.9974 |
| `pwsh` / `copilot` on PATH | no / no |
| `LongPathsEnabled` / `core.longpaths` (global) | 0 / unset |
| Agent host registry | 4 entries, all `editor`, all PIDs dead; 3 at protocol 0.8.0 and 1 at 1.1.0; all `socket` endpoints |
| `%USERPROFILE%\.copilot` | exists; 11 files, 4,365 bytes, all hashed; unchanged during each run |
| `code agent` on 1.142.0 | subcommands `host`, `ps`, `stop`, `kill`, `logs`, `endpoints`; every C1 flag present (`--new-instance`, `--connection-token-file`, `--user-data-dir`, `--server-data-dir`, `--foreground`, `--port`) |
| Demo repository | `%USERPROFILE%\.ct\poc\demo`, branch `main`, one commit, no remote, repo-local identity `co-team PoC <poc@co-team.invalid>`, `core.longpaths=true`, `core.autocrlf=false`, canary `PROJ-<nonce>` in `AGENTS.md`, `node --test`: 4 pass |
| `@microsoft/agent-host-protocol` | 1.1.0 in `poc\node_modules`, lockfile v3 with that single package, about 1.96 MB; `AhpClient` (`./client`), `WebSocketTransport` (`./ws`) and `MultiHostClient` (`./hosts`) present |
| `%LOCALAPPDATA%\co-team\poc\` ACL | current user, SYSTEM, Administrators, **plus an app container capability SID (`S-1-15-3-…`) with full control**, inherited from `%USERPROFILE%\AppData`, where it is granted explicitly (check `P0-05-local-poc-acl` fails; finding for [10](../docs/10-security-and-enterprise.md#local-persistence)) |

Other observations for later steps (from the 1.142.0 help, the same in the staged and, on 2026-11-29, the installed 1.148.0 help):

- `code agent` without a subcommand takes the host options, so it probably starts a host. Never run it without a subcommand.
- `--port` defaults to 0: "the OS picks a free ephemeral port", recorded in the registry, and `--host` defaults to `localhost`; no option names a pipe. A dedicated host was therefore expected on localhost TCP, while the editor entries here are `socket` (named pipe). Verified by run on 2026-11-29 (`tcp` on `127.0.0.1`); E1 step 1 still records the effect of `--port`.
- `--user-data-dir` is described only as the home of the endpoint registry (`<user-data-dir>/agent-host/local-endpoint/entries/`). That supports C1 step 4's first lookup. Whether the host also reads `<user-data>\User\settings.json` (E8 step 3) is not said.
- `%USERPROFILE%\.copilot` already holds `logs\process-*.log` and an `ide\*.lock` although no Copilot CLI is installed, so VS Code's own Copilot harness writes there. This is why `COPILOT_HOME` matters (safety rule 5).

## Remaining steps, in order

Steps from "Before the first run (preflight P0)" in the plan. Each owner step ends with the operator step that follows it. The operator works in a Windows PowerShell 5.1 terminal **outside VS Code** (the scripts refuse to start a host from a VS Code terminal), in the repository root `C:\Repos\co-team`. While a run is in progress the owner leaves native Copilot chat idle (safety rule 5).

0. **Operator, done 2026-11-28, updated 2026-11-29:** the C1 helper, the scripts for P0 steps 6 and 8 and the token bridge, described [above](#tooling-for-steps-6-to-10-written-2026-11-28-first-run-against-a-host-2026-11-29). Before any host start, confirm nothing regressed: `node poc\selftest.mjs` must end with `38 of 38 tests passed`.

1. **Owner, P0 step 4: update VS Code to 1.148 or later. Done 2026-11-29** (the signed installer, with the owner's approval; [first host start](#first-host-start-2026-11-29)). The operator's follow-up ran the same day: `p0.mjs --steps 1,3,4` (run `20261129T144855Z-P0-3`, exit 0; help identical to the staged capture apart from the Usage name, no `HOST_CLI` change), the self-test and the step-6 dry run.

2. **P0 step 6, with the owner at the machine: first run of C1 steps 1 to 6, no authentication. First start done 2026-11-29** (run `20261129T145444Z-P0-4`, exit 1; [first host start](#first-host-start-2026-11-29)). It is repeated once the owner has decided the two points below.
   1. **Owner decides on the license notice** the host's server printed into the supervisor's log (quoted [above](#first-host-start-2026-11-29); terms text id `2db6be3a4be5`): the VS Code Server License Terms (https://aka.ms/vscode-server-license) and the Microsoft Privacy Statement. The supervisor already passes `--accept-server-license-terms` to its own server; the runner and the operator accepted nothing. If they are not acceptable, the PoC stops (plan, preflight step 6).
   2. **Owner decides about `%USERPROFILE%\.vscode-server\`**, which the first start created for its log (`cli\agent-host-stable.log`, 10,988 bytes, no token): keep it or delete it. The operator left it in place. The next start sets `VSCODE_AGENT_FOLDER` to move that log into the host folder; whether that works is unverified, and `-c1-agent-folder-isolated` fails the run if `%USERPROFILE%\.vscode-server` changes again.
   3. **Operator, after the owner's yes to point 1,** with the owner at the machine:
      ```powershell
      node poc\selftest.mjs                                                       # 38 of 38
      node poc\preflight\p0-step6.mjs --dry-run
      node poc\preflight\p0-step6.mjs --owner-present --owner-accepted-terms 2db6be3a4be5
      ```
      The id names that exact text; any other terms text still stops the run (exit 3). The run refuses (exit 2) without `--owner-present`, below VS Code 1.148, or when the live help lacks a `HOST_CLI` flag. It takes up to about six minutes (readiness timeout 300 s, `--ready-timeout` to change).
   - **Exit 0:** first-run behaviour is in `poc\evidence\preflight\<runId>\first-run.json`; the host was stopped by its PID and the token file deleted. Go to step 3.
   - **Exit 3 (terms or a prompt):** the runner answered nothing and stopped the host. **Owner:** read the relayed text and its id (terminal and `first-run.json`). If it is acceptable, accept it yourself by the means it names; the runner never accepts terms. Then the operator repeats this step with that id. If it is not acceptable, the PoC stops.
   - **Exit 1:** read `checks.json`, `host-output.txt` and `supervisor-log.txt`; correct and repeat. A failing `P0-06-c1-host-stopped` means a process of ours may still run: check `c1-host.json#stop.stillAlive` and end those PIDs only. A failing `P0-06-c1-agent-folder-isolated` means the log still lands in `%USERPROFILE%\.vscode-server`: stop and report to the owner.

3. **Owner, P0 step 7: sign in on the individual plan and load the token bridge.**
   1. Start VS Code. In the **Accounts** menu (bottom of the activity bar) sign in with GitHub using the individual-plan account, if not already signed in with it.
   2. Load the bridge for this session only, from any terminal: `code --extensionDevelopmentPath="C:\Repos\co-team\poc\token-bridge"`. An *Extension Development Host* window opens; nothing is installed. Leave it open.
   3. Tell the operator it is ready. The consent itself happens during step 8, when the runner prints its pairing code.

4. **Operator, P0 step 8, with the owner at the bridge window:**
   ```powershell
   node poc\preflight\p0-step8.mjs --dry-run
   node poc\preflight\p0-step8.mjs --owner-accepted-terms 2db6be3a4be5     # only if the owner accepted that text in step 2
   ```
   The token bridge asks for the scopes `copilotcli` lists for `https://api.github.com` (`read:user`, `user:email` on 1.148.0). After C1 steps 1 to 6 the runner prints a one-time pairing code (`ctpoc1.…`) and waits up to 600 s. Pass it to the owner and nowhere else. **Owner,** in the Extension Development Host window: Ctrl+Shift+P, **co-team PoC: Send GitHub token to runner**, paste the code, check the scopes in the dialog and choose **Send token**; the first time, VS Code asks whether the extension may use the GitHub account: **Allow**. The runner then authenticates, creates one session, sends one turn (budget 1) and answers only the `$PSVersionTable.PSVersion` confirmation. Results: `session.json#shell` (expected now: Windows PowerShell 5.1) and `session.json#model` (the run's model for every later turn on this account), plus one line in `poc\evidence\usage.jsonl`. Exit codes as in step 2. If the agent wraps the command differently, C4 denies it and the shell check is `inconclusive`: repeat up to twice (the plan's inconclusive rule). **Owner,** afterwards: close the Extension Development Host window.

5. **Owner, P0 step 9: install PowerShell 7.** The plan gives no command. *(Not from the plan: Microsoft documents `winget install --id Microsoft.PowerShell --source winget` and an MSI installer.)* Confirm with `pwsh --version` in a new terminal.
   **Operator next,** in a terminal opened after the installation (so the host inherits a PATH with `pwsh`):
   ```powershell
   node poc\preflight\p0.mjs --steps 1           # records pwsh on PATH
   node poc\preflight\p0-step8.mjs --owner-accepted-terms 2db6be3a4be5   # step 8 again; the owner loads the bridge (step 3.2) and sends a new code
   ```
   Record which shell ran now (`session.json#shell`) next to the 5.1 result.

6. **P0 step 10: starting credit balance of both accounts.** The SDK's `account.getQuota` cannot be called: it needs `@microsoft/copilot-sdk` 2.0.4, which the plan installs only before E11. **Owner:** read both balances (individual plan and Enterprise seat) from the GitHub billing page and pass them to the operator.
   **Operator next:** record them in `poc\evidence\credits.md` with the date. P0 is then complete. Record the run's model id in this README, re-run step 3 if days have passed, then start E1. When the token is no longer needed, the owner revokes the bridge's access (Accounts, the GitHub account, **Manage Trusted Extensions**).
