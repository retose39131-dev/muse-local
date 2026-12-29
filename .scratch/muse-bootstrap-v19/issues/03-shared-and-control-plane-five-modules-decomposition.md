# Ticket #03: Shared & Control Plane Five-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v19/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Deeply decompose all 5 Shared + Control Plane v19 ratchet targets to `<= 260` lines each with zero breaking export removals, zero circular ESM imports (`[esm-no-cycles]`), and genuinely cohesive deep modules (avoiding 1-line shallow wrapper exports):

1. **`packages/control-plane/src/sandbox/browser-tool-schemas.ts` (371 -> `<= 260` lines)**:
   - Separate Zod argument validation schemas from `BROWSER_TOOL_DEFINITIONS` LLM tool descriptors (e.g., `browser-tool-definitions.ts`), preserving every exported symbol and re-export from `browser-tool-schemas.ts`.
2. **`packages/control-plane/src/connectors/mcp/protocol.ts` (367 -> `<= 260` lines)**:
   - Extract cohesive framing/line-buffer or transport-lifecycle utilities (e.g., `json-rpc-framing.ts` or `protocol-types.ts`) while preserving all exported constants, error classes, interfaces, and runtime functions from `protocol.ts`.
3. **`packages/control-plane/src/http/routes/sandbox-routes.ts` (361 -> `<= 260` lines)**:
   - Extract cohesive route sub-registration or file/takeover helpers (e.g., `sandbox-file-routes.ts` or `sandbox-browser-routes.ts`), keeping `registerSandboxRoutes()` and `SandboxRouteDeps` intact with identical HTTP paths, validation, status codes, and MIME handling.
4. **`packages/shared/src/sandbox-rpc-schemas.ts` (358 -> `<= 260` lines)**:
   - Split cleanly along domain boundaries (e.g., `sandbox-rpc-fs-schemas.ts` / `sandbox-rpc-browser-schemas.ts`), keeping `sandbox-rpc-schemas.ts` and `packages/shared/src/sandbox-rpc.ts` re-exporting every existing constant, schema, and type with zero breakage.
5. **`packages/control-plane/src/web/tools.ts` (353 -> `<= 260` lines)**:
   - Extract cohesive bounded HTTP fetch / content sanitization or search-tool formatting helpers (e.g., `web-fetch-client.ts`) while keeping `WEB_TOOL_NAMES`, `createWebAgentTools()`, Sentinel policy gating, and bounded response limits identical.
6. **Ratchet & Behavior Tests**:
   - Tighten all 5 entries in `scripts/loop/ratchet-limits.json` to their new exact `countLines()` values (`<= 260`).
   - Add public-seam behavior tests in `packages/control-plane/test/ticket03-v19-backend-modules.test.ts` (and `packages/shared/test/` if needed) testing through the public exported facades (`browser-tool-schemas`, `mcp/protocol`, `registerSandboxRoutes`, `@muse/shared` RPC schemas, `createWebAgentTools`) rather than coupling to private leaf helpers.

## Acceptance Criteria

- [x] All 5 target files are `<= 260` lines with zero removed exports and exact tightened `scripts/loop/ratchet-limits.json` entries.
- [x] Static runtime ESM import graph remains acyclic (`[esm-no-cycles]`), and all existing Sentinel, Sandbox, and MCP tests pass unchanged.
- [x] Public-seam behavior unit tests cover all 5 decomposed facades.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v19 --base main` all pass.

## Resolution
- [2026-12-29T09:11:14.134Z] Integrated at 7ba3bde via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
