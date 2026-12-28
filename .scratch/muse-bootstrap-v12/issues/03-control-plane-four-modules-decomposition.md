# Ticket #03: Control Plane Four-Module Deep Decomposition (v12 Ratchet Targets)

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks 4 onboarded Control Plane v12 targets (`ownerTicket: "12"`, 464–496 lines each) that mix orchestration with low-level encoding, projection, or side-effect helpers:
1. `packages/control-plane/src/chat/approval-coordinator.ts` (496 -> target <= 360)
2. `packages/control-plane/src/chat/tool-call-coordinator.ts` (474 -> target <= 320)
3. `packages/control-plane/src/sentinel/security-settings-service.ts` (469 -> target <= 320)
4. `packages/control-plane/src/sentinel/certificate-authority.ts` (464 -> target <= 320)

Decomposing them along genuine deep-module seams cuts reader load while preserving 100% of existing exported classes, types, and runtime invariants.

## Implementation Scope

1. **Decompose `packages/control-plane/src/chat/approval-coordinator.ts` (target `<= 350` lines)**
   - Extract cohesive decision side-effect / policy-binding / budget-relaxation helpers into a sibling leaf module (e.g. `packages/control-plane/src/chat/approval-decision-effects.ts`), keeping `ApprovalCoordinator` focused on pending waiter coordination, phase waiting, decision dispatch, revocation, and expiry lifecycle.
   - Preserve all existing exports (`ApprovalCoordinator`, `ApprovalCoordinatorOptions`, etc.) and zero circular ESM imports.
2. **Decompose `packages/control-plane/src/chat/tool-call-coordinator.ts` (target `<= 315` lines)**
   - Break up the monolithic `handleToolCalls` flow by extracting focused internal helpers (e.g. `packages/control-plane/src/chat/tool-call-resolution.ts`) for argument parsing, approval-wait transitions, and tool-step outcome recording while keeping `ToolCallCoordinator` a clear sequential coordinator.
   - Preserve every prompt-injection, approval, taint, and SSE event invariant.
3. **Decompose `packages/control-plane/src/sentinel/security-settings-service.ts` (target `<= 315` lines)**
   - Extract the 220-line `getOverview()` aggregation and policy classification logic into a pure builder module (e.g. `packages/control-plane/src/sentinel/security-overview-builder.ts`), leaving `SecuritySettingsService` cleanly focused on persisted browser permission matrix, presets CRUD, and reset semantics.
4. **Decompose `packages/control-plane/src/sentinel/certificate-authority.ts` (target `<= 300` lines)**
   - Extract the self-contained ASN.1 DER / X.509 certificate encoding & signing primitives (`encodeLength`, `tlv`, `sequence`, `oid`, `parseIpv6Bytes`, `subjectAltName`, `signCertificate`, `toPemBlock`, etc.) into a pure leaf module (`packages/control-plane/src/sentinel/x509-asn1.ts`).
   - Keep `InternalCertificateAuthority` focused on CA keypair persistence (`loadOrCreate`, atomic file writes), ephemeral generation, per-host cert issuance, and TLS `SecureContext` caching.
5. **Tighten Ratchet Limits (`scripts/loop/ratchet-limits.json`)**
   - Update `maxLines` (exact current `countLines()` values) for all 4 decomposed files in `scripts/loop/ratchet-limits.json`, ensuring each sits at or below its `targetLines` ceiling (`360`, `320`, `320`, `320`) and no other controlled file grows past its limit.
6. **Behavior Tests (TDD Red -> Green)**
   - Add `packages/control-plane/test/ticket03-v12-backend-modules.test.ts` verifying observable behavior across all 4 seams:
     - `ApprovalCoordinator` wait/decide/remember/revoke/expire/budget-relax behavior;
     - `ToolCallCoordinator` multi-step execution, approval pause/resume, and error handling;
     - `SecuritySettingsService.getOverview()` grouping websites/connectors/tools/routines/network accurately after policy & preset updates;
     - `InternalCertificateAuthority` issuing valid PEM certificates for DNS names, IPv4, and compressed IPv6 (`::1`, `2001:db8::1`) SANs via extracted X.509 primitives;
     - Static import-graph check confirming zero circular ESM imports among the extracted modules.

## Acceptance Criteria

- [x] All 4 target files are decomposed with zero breaking export removals and zero circular ESM imports, meeting exact line targets: `approval-coordinator.ts <= 360`, `tool-call-coordinator.ts <= 320`, `security-settings-service.ts <= 320`, `certificate-authority.ts <= 320`.
- [x] `scripts/loop/ratchet-limits.json` `maxLines` entries for the 4 files are tightened to match their new sizes and `pnpm run check:guardrails` passes cleanly.
- [x] New behavior tests in `packages/control-plane/test/ticket03-v12-backend-modules.test.ts` and all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T08:18:18.283Z] Integrated at 840108e via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
