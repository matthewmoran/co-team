# ADR 0013: Platform policy

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Does not depend on a proof-of-concept experiment. The proof of concept runs on Windows only.

## Context

The owner's constraint, recorded on 2026-11-28: Windows is the platform designed for and fully tested; build cross-platform by default; never add macOS- or Linux-specific design, and drop those platforms wherever they would need it. The owner is a solo developer.

Several parts of co-team touch the operating system:

- local IPC (the coordinator's named pipe; the editor's own agent host publishes its local endpoint on a named pipe on Windows and a Unix domain socket elsewhere, Documented in VS Code source, [LOCAL_ENDPOINT.md](https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md), checked 2026-11-28; a dedicated host started with `code agent host` binds a loopback TCP port instead, per its CLI help of 1.142.0 and of the staged 1.148.0 build, read 2026-11-28, not run as a host);
- per-user directories for configuration, state and worktrees;
- long paths, file locks, case-insensitive branch names, directory junctions;
- the harness sandbox, whose behaviour on Windows is unverified (E5);
- packaging a Node runtime, and not blocking VS Code's updater (E12).

## Decision

- **Windows 11 x64 is the platform designed for and fully tested:** CI, end-to-end tests, the acceptance runs and the release package.
- **Code is cross-platform by default:** Node path APIs, the Git CLI, per-user directories resolved through the operating system rather than hard-coded, and no Windows-only API where a neutral one exists.
- **No macOS- or Linux-specific design.** Where a feature would need it (for example pipe permission semantics, sandbox behaviour, process supervision, a bundled runtime), the feature is built for Windows and those platforms are dropped for it.
- **The MVP ships a win32-x64 package only.** Other platforms are neither packaged nor tested; they may work from source.
- **Windows hazards are designed for:** a short worktree root and repository-local `core.longpaths` set with the developer's consent; retries on locked files; case-insensitive branch naming; junction escapes; `EPERM` on rename ([09](../09-git-and-workspaces.md), [10](../10-security-and-enterprise.md)).

## Trade-off accepted

- Developers on macOS and Linux, a large share of the audience, are excluded from the supported product.
- Bugs on other platforms stay hidden.
- Contributors on other platforms cannot fully test their changes.

## Alternatives considered

- **Full cross-platform support.** A wider audience, but three test matrices and per-platform design for one developer.
- **Windows-only code throughout.** Slightly less effort now, but it would make a later expansion expensive, where neutral code keeps it cheap.

## What would change this decision

- The owner decides to support macOS or Linux after the MVP proves out, for example before a Marketplace release.

## Related documents

[09-git-and-workspaces.md](../09-git-and-workspaces.md), [10-security-and-enterprise.md](../10-security-and-enterprise.md), [11-testing-strategy.md](../11-testing-strategy.md), [13-implementation-plan.md](../13-implementation-plan.md), [ADR 0003](0003-coordinator-process.md).
