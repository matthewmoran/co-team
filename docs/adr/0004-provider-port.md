# ADR 0004: Provider port

## Status

Accepted under owner delegation, 2026-11-28. Open to owner review.

The port's shape does not wait on the proof of concept; its capability levels and normalized payloads are confirmed or revised by E3 (payload corpus), E8 and E11.

## Context

PRD 22.3 asks for a provider abstraction that supports Copilot now and Claude Code, Codex and other harnesses later, without forcing every provider into an identical capability model, with capability discovery and graceful handling of what a provider cannot do. PRD 5 and 21.3 require the product to distinguish enforceable controls from advisory ones, so the UI must know how each control was actually applied.

The two Copilot routes already differ in ways a boolean "supports X" would hide (all checked 2026-11-28):

- **Model and role:** AHP chooses model and custom agent per message (Documented, [AHP specification](https://microsoft.github.io/agent-host-protocol/)); the SDK sets them per session (Documented, [Copilot SDK](https://github.com/microsoft/copilot-sdk)).
- **Instructions:** AHP has no system-prompt field; the SDK has a system message and organization text.
- **Permission requests:** AHP passes the tool's raw input with no dedicated command or path field (Documented, AHP chat channel); the SDK gives structured requests with command, paths and URLs (Documented, SDK).
- **Durability:** a dedicated host outlives the IDE; SDK sessions end with co-team's process and must be resumed.
- **Native interface:** sessions may be the same as native ones, attachable, or invisible.

## Decision

- A small port with four operations: `probe`, `createSession`, `attach`, `listSessions`. Turns are requests carrying a delivery kind (`immediate`, `queued`, `steering`) and a turn key co-team generates, so recovery can detect duplicates.
- A `SessionSpec` carries **intents** (instruction layers, tool grants, workspace roots, permission policy, posture), not provider settings. The adapter decides how to realize each one.
- **Capabilities are levels, not booleans.** Examples: instruction delivery `system-append | agent-per-message | first-message`; permission detail `structured | raw`; native interface `same-session | attachable | none`; durability `host-outlives-ide | ide-lifetime | resume-only`.
- **Every session gets a DeliveryReceipt** recording, for each intent, the mechanism used and its enforcement class, one of the four in [docs/README.md](../README.md#enforcement-classes) (enforced by our code, enforced by the harness, checked after the fact, advisory), or the delivery status "not delivered" when the intent could not be applied at all. It is persisted and drives the badges in the UI.
- Permission requests normalize to `{kind, paths?, command?, urls?, raw, confidence}`; the AHP adapter sets the confidence from per-tool parsers of the raw input.
- Events normalize to 14 kinds (listed in [04](../04-system-architecture.md)) plus a raw passthrough. Completion is never a provider event ([ADR 0007](0007-task-completion-and-state.md)).
- One contract suite that the fake provider, the AHP adapter and the SDK adapter all pass ([11](../11-testing-strategy.md)).
- The detailed types are owned by [04](../04-system-architecture.md).

```ts
// Illustrative
interface Provider {
  id: string;                                   // e.g. "ahp:copilot@dedicated/<binding>"
  probe(): Promise<CapabilityReport>;
  createSession(spec: SessionSpec): Promise<{ ref: SessionRef; receipt: DeliveryReceipt }>;
  attach(ref: SessionRef): Promise<SessionHandle>;
  listSessions(scope: ProviderScope): Promise<SessionSummary[]>;
}
interface TurnRequest {
  text: string; model?: string; agentRef?: string;
  delivery: 'immediate' | 'queued' | 'steering'; turnKey: string;
}
```

## Trade-off accepted

- Every consumer, including the UI, must handle each capability level, not just "on" and "off".
- Normalization involves heuristics: the confidence on parsed raw input can be wrong, and low confidence sends the decision to a human.
- Receipts add records to every session.
- The raw passthrough lets provider-specific detail reach logs.

## Alternatives considered

- **Boolean capability flags.** Simpler, but "supports permissions" hides the difference between raw and structured detail, and "supports model selection" hides per-message versus per-session.
- **AHP as the internal model.** Claude and Codex arrive through the same agent host, so this is tempting. But the SDK fallback and any harness without a host would have to emulate AHP. AHP's style is reused for the coordinator's own protocol instead ([ADR 0003](0003-coordinator-process.md)).
- **Provider-specific code paths in the coordinator.** No portability, and every new harness touches scheduling code.

## What would change this decision

- If every harness co-team supports reaches it through an agent host, the port can shrink to a thin AHP wrapper.
- If E11 shows the SDK adapter cannot meet the contract, the SDK-specific capability levels are dropped with the fallback.
- If E3 shows Copilot's permission payloads carry structured detail after all, the AHP adapter reports `structured` and the confidence heuristics go.

## Related documents

[04-system-architecture.md](../04-system-architecture.md), [11-testing-strategy.md](../11-testing-strategy.md), [08-user-experience.md](../08-user-experience.md), [ADR 0001](0001-integration-route.md), [ADR 0007](0007-task-completion-and-state.md), [ADR 0009](0009-instruction-delivery.md).
