# Research notes and writing brief

This folder holds the raw material the planning documents were written from, and the rules their authors followed.

## What is here

| File | Content |
|---|---|
| [vscode-extension-apis.md](vscode-extension-apis.md) | What a third-party VS Code extension can and cannot do with Copilot sessions |
| [agent-host-protocol-and-landscape.md](agent-host-protocol-and-landscape.md) | What the Agent Host Protocol is, its maturity, competing tools, portability |
| [agent-host-protocol-client-capabilities.md](agent-host-protocol-client-capabilities.md) | Exactly what an AHP client can control (follow-up) |
| [copilot-sdk-and-cli.md](copilot-sdk-and-cli.md) | Microsoft Copilot SDK v2 and Copilot CLI: API surface, auth, billing, policy, terms |
| [design-report.md](design-report.md) | Independent design: integration route, processes, persistence, orchestration, Git, security, experiments, milestones |
| [approved-plan.md](approved-plan.md) | The plan the product owner approved on 2026-11-28 |

The four research notes were produced by research agents on 2026-11-27/28 from official documentation, the published AHP spec and open source. They are saved unedited.

**Precedence when sources differ:** `docs/README.md` (conventions and "Refinements since the approved plan") wins, then `design-report.md`, then `approved-plan.md`. The research notes are the source for facts about external technology.

**Known corrections:**

- The approved plan says the MVP has 36 capabilities. PRD section 26 lists 35. Use 35.
- The notes disagree on the VS Code version installed on the development machine (1.142.0 and 1.144.1). Write "behind 1.148; exact version confirmed in preflight".

## Rules for authors

1. **Scope.** Planning documents only. Do not write product code, run experiments, run Git commands, or install anything. Write only the files assigned to you.
2. **Structure.** Use the bullets of your document's PRD section 31 item as the top-level (`##`) headings, in the PRD's order and wording. Extra sections come after. Open each document with one paragraph on its purpose, then this line: `**Status:** Decided under owner delegation, 2026-11-28; open to owner review. Nothing in this document has been verified by running it.`
3. **Claims about VS Code, AHP, the Copilot SDK or GitHub.** Give each one a label from `docs/README.md` (Documented, Experimental, Unverified, Unsupported), the source link if the research note has one, and "checked 2026-11-28". Never upgrade a label. Never invent a URL, API name, setting key, flag or version: use only what the research notes contain. If you need a fact they do not have, write "Unverified: not researched" and list it in your final report.
4. **Controls.** Every restriction or control the product offers gets an enforcement class from `docs/README.md`.
5. **Names.** Use the canonical names in `docs/README.md`. If you need a name that is not there, check `design-report.md`; otherwise coin one sparingly and list it in your final report.
6. **Ownership.** Each topic has one owning document. Other documents link to it and do not restate it.

   | Topic | Owner |
   |---|---|
   | Requirement ids (`MVP-01` to `MVP-35` in PRD section 26 order; `M0-01` to `M0-24` in PRD Milestone 0 order) | 01 and 03 |
   | External facts, versions, sources | 02 |
   | Components, processes, provider port | 04 |
   | Entity fields, file schemas, journal event catalogue | 05 |
   | State transitions, scheduling rules, coordination tool payloads | 06 |
   | Instruction resolver, knowledge tool payloads, knowledge lifecycle | 07 |
   | Screens and wireframes | 08 |
   | Worktrees, branches, handoff mechanics | 09 |
   | Threat model, enforcement table | 10 |
   | Test layers and test doubles | 11 |
   | Experiments E1 to E12 | 12 |
   | Milestones, tasks, acceptance criteria, repository layout | 13 |
   | Decisions and their rationale | adr/ |

7. **Links.** Relative Markdown links between documents. Refer to decisions as, for example, `[ADR 0003](adr/0003-coordinator-process.md)` (shown here as code, not as a link: the path is relative to `docs/`, where the numbered documents live, and does not resolve from this folder), using the filenames in `docs/README.md`.
8. **Diagrams.** Mermaid (`flowchart`, `stateDiagram-v2`, `sequenceDiagram`, `erDiagram`). Quote node labels and avoid special characters that break Mermaid.
9. **Style.** Write for a senior developer who has not seen the research. Decision first, then the reason. Plain, direct sentences. Tables for facts that enumerate. Define a term on first use or link the glossary in `docs/README.md`. No filler and no marketing language. Do not pad: a section with little to say can be three lines. TypeScript or JSON sketches are welcome where they make a design concrete; mark them "illustrative".
10. **Honesty about requirements.** Where a PRD requirement cannot be met as written, say so in place, give the alternative, and reference the decision record. Do not silently drop PRD items: each PRD bullet relevant to your document must be addressed, deferred with a reason, or challenged.
11. **Decide; do not ask.** The product owner delegated the design decisions and does not want questions. Where the sources do not settle a choice, pick the option that best serves the PRD's intent and still lets the product work as the owner described. End every document with two sections:
    - `## Decisions made in this document`: a table with columns Decision, Trade-off accepted, Alternative. Include the small ones (defaults, formats, limits, names) as well as the large ones.
    - `## Open until the proof of concept`: only what cannot be decided without experiment evidence or an action only the owner can take (signing in, changing a policy, installing software). State the default we assume meanwhile.
12. **Platform.** Windows first, cross-platform by default. Where macOS or Linux would need its own design, flag it and recommend dropping them there.
13. **Final report (at most 200 words).** Files written with line counts; names you coined; facts missing from the research; conflicts you found between sources; anything another document must change to stay consistent with yours.
