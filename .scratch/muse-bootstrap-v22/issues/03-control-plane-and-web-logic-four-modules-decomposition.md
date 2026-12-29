# Ticket #03: Control Plane & Web Logic Four-Module Deep Decomposition (v22 Targets)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v22/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Decompose the 4 logic/backend onboarded v22 ratchet targets into deep, cohesive, independently testable modules while reducing every target to `<= 260` lines (zero breaking export removals, zero circular ESM imports under `[esm-no-cycles]`, zero cross-package relative imports under `[workspace-package-boundary]`):

1. **`packages/control-plane/src/connectors/mcp/mcp-transport.ts` (`319 -> <= 260` lines)**:
   - Extract transport creation & server probing (`createMcpTransport`, `probeMcpServer`, `McpTransportOptions`, `McpProbeResult`) and/or restart backoff/lifecycle helpers into a focused sibling module (e.g. `packages/control-plane/src/connectors/mcp/mcp-transport-factory.ts`) and re-export all existing public symbols from `mcp-transport.ts` so callers see zero API breakage.
   - Preserve exact stdio/streamable-http transport option handling, timeout/error handling, and automatic restart scheduling behavior.
2. **`packages/control-plane/src/sentinel/security-overview-builder.ts` (`317 -> <= 260` lines)**:
   - Extract pure domain-specific overview section builders (e.g. website/network policy projection, connector & tool capability summary, or policy match detail formatting) into a focused sibling module (e.g. `packages/control-plane/src/sentinel/security-overview-helpers.ts`) while keeping `buildSecurityOverview` and all exported types intact in `security-overview-builder.ts`.
3. **`packages/web/src/hooks/use-command-palette.ts` (`322 -> <= 260` lines)**:
   - Extract pure result builders, search filtering/ranking, and section grouping into a focused pure helper module (e.g. `packages/web/src/lib/command-palette-results.ts`) while keeping `PaletteResult`, `CommandPaletteOptions`, and `useCommandPalette` exported from `use-command-palette.ts`.
   - Harden `useCommandPalette` data loading with StrictMode-safe `mountedRef` and `loadSeqRef` sequence protection so rapid open/close/query changes cannot commit stale asynchronous payloads, while preserving exact keyboard navigation and Escape handling (`[event-contract]`).
4. **`packages/web/src/lib/schedule.ts` (`319 -> <= 260` lines)**:
   - Split cleanly along natural domain boundaries (e.g. extract cron cadence description & timezone option helpers into `packages/web/src/lib/schedule-cron.ts` or zoned civil-date/activity formatting into `packages/web/src/lib/schedule-format.ts`) and re-export every public symbol from `packages/web/src/lib/schedule.ts` so all callers stay untouched.
5. **Tighten Ratchet Limits & TDD Public-Seam Tests**:
   - Update `scripts/loop/ratchet-limits.json` `maxLines` and `targetLines` for all 4 decomposed files to their exact new `countLines()` values (`<= 260`), keeping all other entries intact.
   - Add public-seam unit tests in `packages/control-plane/test/ticket03-v22-backend-modules.test.ts` and `packages/web/test/ticket03-v22-web-logic-modules.test.ts` (strictly type-clean under `[web-test-typecheck]`) covering MCP transport factory/reconnection, security overview builder projections, command palette result ranking + stale-response cancellation, and schedule cron/timezone formatting.

## Acceptance Criteria

- [x] All 4 target files (`mcp-transport.ts`, `security-overview-builder.ts`, `use-command-palette.ts`, `schedule.ts`) are `<= 260` lines with zero removed public exports and tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] `useCommandPalette` enforces `mountedRef` + `loadSeqRef` against out-of-order/unmounted loads.
- [x] Zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and zero Web test TS diagnostics (`[web-test-typecheck]`).
- [x] New unit tests in Control Plane and Web pass, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-29T20:13:20.703Z] Integrated at 20ce1c1 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
