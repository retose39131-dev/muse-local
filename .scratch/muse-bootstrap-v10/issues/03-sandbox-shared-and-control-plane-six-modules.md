# Ticket #03: Sandbox, Shared & Control Plane 6-Module Deep Decomposition (v10 Ratchet Targets)

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` onboarded 6 backend/shared 540–860 line production modules as v10 targets:
- `packages/sandbox/src/a11y.ts` (860 lines)
- `packages/shared/src/sandbox.ts` (602 lines)
- `packages/control-plane/src/auth/service.ts` (581 lines)
- `packages/control-plane/src/connectors/mcp/http-transport.ts` (576 lines)
- `packages/control-plane/src/sandbox/tools.ts` (547 lines)
- `packages/control-plane/src/connectors/tools.ts` (541 lines)

Decomposing these 6 files into cohesive deep modules eliminates the next tier of multi-responsibility files across `@muse/sandbox`, `@muse/shared`, and `@muse/control-plane` while keeping 100% public API compatibility.

## Implementation Scope

Decompose all 6 targets with zero breaking export removals:

1. **`packages/sandbox/src/a11y.ts` (`860 -> <=380`)**
   - Extract `packages/sandbox/src/a11y-sensitive.ts` (in-page DOM/Shadow DOM sensitive-field collection, `aria-labelledby` resolution, and value masking helpers).
   - Extract `packages/sandbox/src/a11y-parser.ts` (ARIA YAML snapshot line/tree parser, DOM fallback collector, and accessibility text tree renderer).
   - Keep `a11y.ts` as the clean orchestrating entry exporting `captureAccessibilitySnapshot`, `renderAccessibilityTree`, `maskSensitiveValues`, etc.
2. **`packages/shared/src/sandbox.ts` (`602 -> <=260`)**
   - Extract `packages/shared/src/sandbox-rpc.ts` (RPC method list, Zod request parameter schemas, `SandboxRpcRequest` / `SandboxRpcResponse` envelopes) and `packages/shared/src/sandbox-browser-types.ts` (Browser & A11y DTOs and `normalizeBrowserRef`).
   - Re-export every existing type, schema, constant, and helper from `packages/shared/src/sandbox.ts` (and `packages/shared/src/index.ts` stays 100% intact).
3. **`packages/control-plane/src/auth/service.ts` (`581 -> <=320`)**
   - Extract `packages/control-plane/src/auth/passkey-service.ts` (passkey challenge store/pruning, WebAuthn registration & authentication verification, passkey list/rename/delete).
   - Keep `AuthService` delegating cleanly with 100% identical public methods and exports (`AlreadySetupError`, `SessionBundle`, `AuthServiceOptions`).
4. **`packages/control-plane/src/connectors/mcp/http-transport.ts` (`576 -> <=260`)**
   - Extract `packages/control-plane/src/connectors/mcp/streamable-http-transport.ts` (`StreamableHttpTransport`) and `packages/control-plane/src/connectors/mcp/legacy-sse-transport.ts` (`LegacySseTransport`, `parseSseMessages`).
   - Keep `http-transport.ts` holding shared HTTP helpers (`buildHeaders`, `parseJsonResponseText`, `matchResponse`, `HttpTransportOptions`) and re-exporting both transport classes.
5. **`packages/control-plane/src/connectors/tools.ts` (`541 -> <=240`)**
   - Extract `packages/control-plane/src/connectors/gmail-tools.ts` and `packages/control-plane/src/connectors/calendar-tools.ts` (preserving `auditEmailRedactions` on both Gmail and Calendar reads!).
   - Keep `tools.ts` exporting `GOOGLE_CONNECTOR_TOOL_NAMES`, `GoogleConnectorToolsOptions`, `aggregateRedactions`, and `createGoogleConnectorTools`.
6. **`packages/control-plane/src/sandbox/tools.ts` (`547 -> <=260`)**
   - Extract `packages/control-plane/src/sandbox/tool-schemas.ts` (Zod parameter schemas & `SandboxToolName`) and `packages/control-plane/src/sandbox/tool-runner.ts` (`SandboxToolRunner`, formatting/error helpers).
   - Keep `tools.ts` exporting `createSandboxAction`, `createSandboxAgentTools`, `SandboxToolRunner`, `SandboxToolName`, and `SandboxToolExecution`.
7. **Ratchet Tightening & Behavior Tests**
   - Tighten `maxLines` in `scripts/loop/ratchet-limits.json` for all 6 files to their exact post-split line counts.
   - Add `packages/sandbox/test/ticket03-v10-a11y-modules.test.ts` and `packages/control-plane/test/ticket03-v10-backend-modules.test.ts` verifying extracted modules through their public interfaces.

## Acceptance Criteria

- [x] `sandbox/src/a11y.ts` <= 380, `shared/src/sandbox.ts` <= 260, `auth/service.ts` <= 320, `mcp/http-transport.ts` <= 260, `connectors/tools.ts` <= 240, `sandbox/tools.ts` <= 260.
- [x] Zero breaking changes to any exported symbol across `@muse/shared`, `@muse/sandbox`, or `@muse/control-plane`.
- [x] `scripts/loop/ratchet-limits.json` is tightened to exact post-split line counts for all 6 files.
- [x] New behavior unit tests cover the extracted Sandbox and Control Plane deep modules.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-27T16:58:30.107Z] Integrated at 4e1cfe7 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
