# staged 1.148.0, not installed, help text only: differences from the recorded 1.142.0 help

Written 2026-11-28 by the operator. Compared: the 1.142.0 help recorded by preflight run `20261128T225705Z-P0-2` (`code-agent-help.txt`, `code-agent-host-help.txt`, from the installed `code`) and the files in this folder, printed by the staged `bin\new_code-tunnel.exe` (code 1.148.0, commit `661626d0e72f`), which the VS Code updater downloaded but has not applied. Only `--version` and `--help` were passed; no agent host was started, stopped or contacted, and `%USERPROFILE%\.vscode\cli` (presumably the CLI's default metadata folder) was still empty afterwards, last modified 2026-03-30. Everything below is help text, not observed behaviour.

Preflight recorded only `code agent --help` and `code agent host --help` on 1.142.0, so the subcommand help (`ps`, `stop`, `kill`, `logs`, `endpoints`, `sandbox`) exists for 1.148.0 only and cannot be compared.

## `agent host --help`

The two texts were compared option by option. They list the same 17 options and 3 global options in the same order, with identical text, except:

| Item | 1.142.0 | staged 1.148.0 | Effect on `poc/` |
|---|---|---|---|
| Usage line | `code-tunnel.exe agent host [OPTIONS]` | `new_code-tunnel.exe agent host [OPTIONS]` | None expected once installed: the name is the staged file's name (inferred from the 1.142.0 text, where the file is `code-tunnel.exe`). The live gate keeps requiring `code-tunnel.exe`, so it refuses a staged copy. |
| `--github-environment` | "Runs in the foreground" | "Runs in the background unless `--foreground` is passed" | None: never passed. |
| `--github-environment-root` | "Grant access to a project directory ... Defaults to the current directory" | "Restrict access to a project directory ... Defaults to all local filesystems" | None: never passed. The default widened from the current folder to all local file systems. |

Unchanged, and what the scripts rely on (same text on both versions):

- `--new-instance`: "Always start a brand new standalone supervisor ... this never kills or removes any existing registry entry (editor or standalone) — the new supervisor simply publishes its own additional entry".
- `--foreground`: "Run a newly started agent host supervisor in the foreground instead of detaching it ... stopping it on Ctrl-C ... combine this with `--replace` or `--new-instance` to guarantee a supervisor is actually started here". So a supervisor detaches by default on both versions.
- `--host` defaults to `localhost`; `--port` defaults to 0, "the OS picks a free ephemeral port; the chosen port is recorded in the shared agent-host endpoint registry". No option names a named pipe or socket for `agent host`.
- `--user-data-dir` "Overrides the resolved user data directory used to home the local agent-host endpoint registry (`<user-data-dir>/agent-host/local-endpoint/entries/` ...)".
- `--connection-token-file`, `--server-data-dir`, `--replace`, `--without-connection-token`, `--tunnel`, `--accept-server-license-terms`.
- `--idle-timeout <seconds>`: terminates the supervisor once no client has been connected for that long; the timer is paused while a client is connected or the agent host server is running; "The server only stops itself after it has had no running agent sessions and no clients for a while, so in-progress sessions are never cut short"; unset means a manually started host never self-terminates.
- Global `--cli-data-dir` ("Directory where CLI metadata should be stored", environment variable `VSCODE_CLI_DATA_DIR`), `--verbose`, `--log`.

## `agent --help`

| Item | 1.142.0 | staged 1.148.0 | Effect on `poc/` |
|---|---|---|---|
| Subcommand `sandbox` | absent | "Manage sandbox certificate trust on this computer as the current OS user" | Never run. Its child `ca` manages "the credential-proxy CA in this user's COPILOT_HOME" with `create`, `trust` ("OS authorization may still be required"), `remove` and `status`. Added to safety rule 2; E5's sandbox step stops if enabling the sandbox asks for certificate trust. |
| Usage line, `--github-environment`, `--github-environment-root` | as for `agent host` | as for `agent host` | As above. |
| `host`, `ps`, `stop`, `kill`, `logs`, `endpoints`, `help` | present | present, same one-line descriptions | None. |

## Subcommand help, 1.148.0 only

| Subcommand | Options | What it means for `poc/` |
|---|---|---|
| `kill` | `--user-data-dir` (registry used for discovery), `--instance-id` ("Instance ID of the standalone agent host to kill ... Required to select non-interactively when more than one live standalone agent host is registered") | Still never run. The help shows a way to select one standalone host, but not what happens when the id matches nothing, whether editor entries can be selected, or whether with one live entry it kills that one without asking. Our stop stays a process-tree kill of our recorded PID. |
| `ps`, `stop`, `logs` | `--user-data-dir`, `--address` (a WebSocket address carrying the connection token in its query), `--tunnel`; `ps` also `--json`, `-a/--all` | Not used by the scripts. `--address` would put the token on a command line (safety rule 3), so they are never run with it. The session example is `copilot:/<uuid>`, the `<provider>:/<id>` form ([02](../../../../docs/02-technical-research.md), "Session URI form" conflict). |
| `endpoints` | `--user-data-dir` | Never run: it prints connection tokens. |
| `sandbox ca` | `--accept-server-license-terms` ("Accept the VS Code Server license terms without prompting"); commands `create`, `trust`, `remove`, `status` | Never run. The terms wording suggests a host may ask for VS Code Server license terms; `TERMS_PATTERNS` already catch "license terms". |

## What changed in `poc/` after this reading

No flag the scripts pass changed between 1.142.0 and 1.148.0. The changes below come from reading both help texts closely, not from a difference:

- `--idle-timeout 1800` is now passed as a backstop (a host we lose track of ends itself); `--cli-data-dir <host folder>\cli-data` keeps the CLI's own metadata out of the owner's default folder.
- The live gate also checks that the help still describes `--new-instance`, `--foreground`, `--user-data-dir`, `--connection-token-file`, `--server-data-dir`, `--cli-data-dir` and `--idle-timeout` the way the scripts rely on, and refuses otherwise.
- C1 step 4 adds three checks: the entry is in the host's own registry (the help says `--user-data-dir` homes it), the endpoint is loopback TCP (no pipe option is offered), and the entry's PID is in our process tree (`--foreground` kept the supervisor attached).
- `p0.mjs` step 4 also records `code agent <subcommand> --help` after the update, so the installed text can be compared with this folder.

## Only a running host can confirm

That `bin\code-tunnel.exe` and its Usage line read `code-tunnel.exe` after the update; that `--foreground` keeps the supervisor (and the server it starts) in our process tree, so `taskkill /T` ends both; that the registry entry lands under our `--user-data-dir`, with a `tcp` endpoint on loopback; that `--cli-data-dir` and `COPILOT_HOME` are honoured; when, with `--idle-timeout`, the server and the supervisor actually stop; and whether a first start shows license terms.
