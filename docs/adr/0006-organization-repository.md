# ADR 0006: Organization repository

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

Does not depend on a proof-of-concept experiment.

## Context

PRD 24.1 asks to investigate keeping shared organizational configuration (identity, standards, project profiles, approved knowledge, agent profiles, team definitions, reusable workflows, approval and execution policies) in a dedicated Git repository, so organizations can share and version it without central infrastructure. PRD 24.2 wants machine-specific configuration kept separate. PRD 6.1 requires several organizations that never share context unintentionally. PRD 8.3 requires knowledge provenance and versioning, and knowledge provenance and versioning is an MVP capability. PRD 9.2 prefers native `.agent.md` agent definitions. PRD 5 and the owner exclude a remote backend; the owner's first use is personal and open source.

## Decision

- **One Git repository per organization, one entity per file:**

  | Entity | File |
  |---|---|
  | Organization identity and settings | `org.json` |
  | Standards | `standards/<id>.md` (Markdown with YAML frontmatter) |
  | Knowledge items | `knowledge/<scope>/<id>.md` |
  | Project profiles | `projects/<id>/profile.md` |
  | Agent profiles | `agents/<id>.agent.md`, the unmodified native file, plus `agents/<id>.coteam.json` for co-team-only fields |
  | Teams | `teams/<id>.json`, with three separate edge arrays |
  | Workflows and policies | `workflows/`, `policies/` |

- Every file has `kind` and `schema` fields. Readers preserve fields they do not know and switch to read-only when `schema` is newer than they support. Migrations are explicit commits the developer triggers.
- An imported `.agent.md` round-trips byte-identical, because co-team's own fields live in the sidecar.
- Changes such as an approved knowledge item are commits under the developer's Git identity. co-team never pushes; sharing is the developer's own push and pull.
- Machine-local data (the organization registry, account bindings, local project paths, preferences) lives in `%LOCALAPPDATA%\co-team\config.json`, never in the repository.
- Nothing organization-specific is written under `~/.copilot`.
- Field-level schemas are owned by [05](../05-domain-and-persistence.md).

## Trade-off accepted

- Git is required, and a shared repository can produce merge conflicts.
- Many small files.
- A repository meant to be shared raises the stakes of a secret slipping into knowledge; co-team scans proposals and recommends push protection ([10](../10-security-and-enterprise.md)).
- No real-time synchronization between people (deferred by PRD 27).

## Alternatives considered

- **One JSON file per organization.** Fewer files, but every change conflicts with every other, diffs are hard to review, and there is no per-entity history.
- **VS Code settings or extension storage.** Not portable or shareable, and isolation between organizations is weak.
- **A folder inside each project repository.** Mixes organization knowledge into projects, duplicates it across them, and leaks it to anyone with access to one project.
- **A hosted service.** Excluded by PRD 5 and the owner.

## What would change this decision

- Users who need to share configuration without Git.
- Organizations whose policy forbids a separate repository for this.
- If GitHub's organization-level custom agents, currently a public preview (Experimental, [AHP and landscape note, Part B](../research-notes/agent-host-protocol-and-landscape.md), checked 2026-11-28), become generally available and fit, agent profiles could be published there as well.

## Related documents

[05-domain-and-persistence.md](../05-domain-and-persistence.md), [07-organizational-knowledge.md](../07-organizational-knowledge.md), [10-security-and-enterprise.md](../10-security-and-enterprise.md), [ADR 0005](0005-runtime-persistence.md), [ADR 0009](0009-instruction-delivery.md), [ADR 0014](0014-account-binding.md).
