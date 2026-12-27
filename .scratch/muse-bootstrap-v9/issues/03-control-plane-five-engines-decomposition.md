# Ticket #03: Control Plane 5-Engine Deep-Module Decomposition (v9 Ratchet Targets)

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` onboarded 5 remaining 620–800 line Control Plane monoliths as v9 targets:
- `packages/control-plane/src/connectors/service.ts` (798 lines)
- `packages/control-plane/src/llm/settings.ts` (730 lines)
- `packages/control-plane/src/sentinel/approval-service.ts` (639 lines)
- `packages/control-plane/src/chat/thread-store.ts` (623 lines)
- `packages/control-plane/src/connectors/google-api.ts` (621 lines)

Each mixes distinct domain responsibilities (transport/MIME parsing vs. API methods, human-readable presentation vs. persistence/waiter queues, OAuth token lifecycle vs. connector permissions, custom provider CRUD vs. route resolution). Decomposing them into deep, focused modules finishes the Control Plane backend modularization wave while keeping 100% public API compatibility.

## Implementation Scope

Decompose all 5 files into deep modules with clear single responsibilities and zero breaking export removals:

1. **`packages/control-plane/src/connectors/google-api.ts` (`621 -> <=360`)**
   - Extract `packages/control-plane/src/connectors/google-mime.ts` (Base64URL decoding, MIME multipart body extraction, raw RFC 2822 builder, header parsing, Gmail/Calendar response normalizers).
   - Extract `packages/control-plane/src/connectors/google-transport.ts` (or separate `google-gmail-api.ts` / `google-calendar-api.ts` helpers) so `GoogleApiClient` delegates cleanly while re-exporting all existing types, `GoogleApiError`, and `resolveGoogleWorkspaceEndpoints`.
2. **`packages/control-plane/src/connectors/service.ts` (`798 -> <=420`)**
   - Extract `packages/control-plane/src/connectors/google-oauth.ts` (OAuth state generation/verification, token exchange/refresh/revoke, credential encryption/masking helpers).
   - Extract `packages/control-plane/src/connectors/google-permissions.ts` (connector permission reads/updates, default effect resolution).
   - Keep `GoogleWorkspaceConnectorService` and `ConnectorError` public interfaces 100% compatible.
3. **`packages/control-plane/src/llm/settings.ts` (`730 -> <=380`)**
   - Extract `packages/control-plane/src/llm/custom-provider-store.ts` (custom provider CRUD, header normalization/secret parsing, model list persistence).
   - Extract `packages/control-plane/src/llm/model-route-store.ts` (role route persistence, runtime config/endpoint resolution, remote model fetch/test delegation).
   - Keep `ModelSettingsService` and all exported types 100% compatible.
4. **`packages/control-plane/src/sentinel/approval-service.ts` (`639 -> <=380`)**
   - Extract `packages/control-plane/src/sentinel/approval-presenter.ts` (pure functions for `parseApprovalParams`, `approvalIconKind`, `approvalHumanTitle`, `approvalHumanDescription`, `resolveDecisionScope`, `actionFromRow`, `approvalSite`, `approvalDecisionKind`, and DTO projection).
   - Keep `ApprovalService` focused on SQLite persistence, event listeners, `waitForDecision`, and expiry/cancellation orchestration; re-export `parseApprovalParams` and existing types.
5. **`packages/control-plane/src/chat/thread-store.ts` (`623 -> <=360`)**
   - Extract `packages/control-plane/src/chat/thread-message-store.ts` (message serialization, reactions, reply previews, option selection, search matching, provisional side title helpers).
   - Keep `ThreadStore` focused on thread lifecycle & delegation with 100% identical method signatures.
6. **Ratchet Tightening & Behavior Tests**
   - Update `maxLines` in `scripts/loop/ratchet-limits.json` for all 5 files to their new exact line counts (well below the targets above).
   - Add `packages/control-plane/test/ticket03-v9-control-plane-modules.test.ts` exercising extracted modules' public behavioral contracts (MIME decoding & normalizers, OAuth/permission helpers, approval presentation & decision scope projection, custom provider header normalization & route resolution, thread message serialization/option selection).

## Acceptance Criteria

- [x] `connectors/service.ts` <= 420 lines, `llm/settings.ts` <= 380 lines, `sentinel/approval-service.ts` <= 380 lines, `chat/thread-store.ts` <= 360 lines, `connectors/google-api.ts` <= 360 lines.
- [x] Zero breaking changes to any existing exported symbol, class method, or HTTP behavior across `@muse/control-plane`.
- [x] `scripts/loop/ratchet-limits.json` is tightened to exact post-split line counts for all 5 targets.
- [x] `packages/control-plane/test/ticket03-v9-control-plane-modules.test.ts` tests the extracted deep modules through their public interfaces.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-27T13:35:10.881Z] Integrated at 8ca5f47 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
