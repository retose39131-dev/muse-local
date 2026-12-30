# Ticket #03: Control Plane Four-Module Deep Decomposition (v24 Targets)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v24/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Decompose the 4 Control Plane onboarded v24 ratchet targets into deep, cohesive, independently testable modules while reducing every target to `<= 260` lines (zero breaking export removals, zero circular ESM imports under `[esm-no-cycles]`, zero cross-package relative imports under `[workspace-package-boundary]`, and full preservation of `[data-controls-export-and-reset]` and all existing guardrails):

1. **`packages/control-plane/src/data-controls/service.ts` (`309 -> <= 260` lines)**:
   - Extract pure export row-projection helpers (`exportMessages`, `exportSystemFiles`, `exportIdeas`, `exportFeed` with `normalizeSafeFeedUrl`, `safeTags`) into a focused sibling module (e.g. `packages/control-plane/src/data-controls/export-builders.ts`) while keeping `DataControlsServiceOptions` and `DataControlsService` intact in `service.ts`.
   - If `exportFeed()` moves to `export-builders.ts`, update `[data-controls-export-and-reset]` in `scripts/loop/check-guardrails.mjs` and `.agents/skills/muse-bootstrap-loop/SKILL.md` so both `service.ts` composing the helper and `export-builders.ts` calling `normalizeSafeFeedUrl(` remain strictly enforced without weakening coverage.
2. **`packages/control-plane/src/routines/cron.ts` (`308 -> <= 260` lines)**:
   - Extract pure field-parsing & validation helpers (`CronExpressionError`, `FieldSpec`, `ParsedCron`, `parseValue`, `parseField`, `parseCron`, `validateCronExpression`) or occurrence calculation helpers (`nextCronOccurrenceFromParsed`, `nextCronOccurrence`, `describeCronExpression`) into a focused sibling module (e.g. `packages/control-plane/src/routines/cron-parser.ts`) and re-export all existing public symbols from `cron.ts`.
3. **`packages/control-plane/src/chat/context-compactor.ts` (`304 -> <= 260` lines)**:
   - Extract pure token/window budget calculations, conversation slice formatting, and summary prompt/transcript builders into a focused sibling module (e.g. `packages/control-plane/src/chat/context-compactor-helpers.ts`) while keeping `ContextCompactorOptions`, `ThreadContextSnapshot`, and `ContextCompactor` intact in `context-compactor.ts`.
4. **`packages/control-plane/src/connectors/mcp/mcp-tool-bridge.ts` (`304 -> <= 260` lines)**:
   - Extract pure tool-name normalization, schema/description shaping, and Sentinel policy-sync helpers (`describeMcpError`, `generateAgentToolName`, tool-definition adaptation) into a focused sibling module (e.g. `packages/control-plane/src/connectors/mcp/mcp-tool-bridge-helpers.ts`) while keeping `McpToolBridgeOptions` and `McpToolBridge` intact in `mcp-tool-bridge.ts`.
5. **Tighten Ratchet Limits & TDD Public-Seam Tests**:
   - Update `scripts/loop/ratchet-limits.json` `maxLines` and `targetLines` for all 4 decomposed files to their exact new `countLines()` values (`<= 260`).
   - Add public-seam unit tests in `packages/control-plane/test/ticket03-v24-backend-modules.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) covering DataControls export builders & reset flow, cron parser/next-occurrence/timezone edge cases, context compaction & summary conversation building, and MCP tool bridge naming/policy sync/error formatting.

## Acceptance Criteria

- [x] All 4 target files (`data-controls/service.ts`, `routines/cron.ts`, `chat/context-compactor.ts`, `connectors/mcp/mcp-tool-bridge.ts`) are `<= 260` lines with zero removed public exports and tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] Zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and zero Control Plane test TS diagnostics (`[control-plane-test-typecheck]`).
- [x] `packages/control-plane/test/ticket03-v24-backend-modules.test.ts` passes, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T03:12:40.299Z] Integrated at c5078eb via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
