# Ticket #04: Control Plane Business Engines Deep-Module Decomposition

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md

## Context

This ticket decomposes the remaining 4 large Control Plane business engines onboarded in `scripts/loop/ratchet-limits.json`:
1. `packages/control-plane/src/connectors/mcp/service.ts` (`1,149` lines -> `<= 520` lines)
2. `packages/control-plane/src/memory/service.ts` (`1,001` lines -> `<= 480` lines)
3. `packages/control-plane/src/routines/service.ts` (`974` lines -> `<= 480` lines)
4. `packages/control-plane/src/usage/service.ts` (`814` lines -> `<= 420` lines)

After Tickets #03 and #04, every 800+ line v8 target in `ratchet-limits.json` will be cleanly modularized behind deep, testable boundaries.

## Deep-Module Decomposition Plan

1. **Decompose `packages/control-plane/src/connectors/mcp/service.ts` (`<= 520` lines)**
   - Extract cohesive modules under `packages/control-plane/src/connectors/mcp/`:
     - `mcp-store.ts`: DB row/DTO mapping (`parseStringArray`, `parseRecord`, `parseInputSchema`, `parseAnnotations`, `sanitizeSecretRecord`, `slugify`, `policyConnectorFor`, `buildToolDto`, `buildServerDto`, Vault header/env secret read/write helpers).
     - `mcp-transport.ts`: HTTP/SSE/stdio client connection creation, handshake, tool discovery, restart backoff, and graceful disconnect helpers.
     - `mcp-tool-bridge.ts`: tool registration into `AgentToolRegistry`, Sentinel policy evaluation wrapper, and execution error translation.
   - Keep `McpConnectorService` public API and exports 100% compatible.
2. **Decompose `packages/control-plane/src/memory/service.ts` (`<= 480` lines)**
   - Extract cohesive modules under `packages/control-plane/src/memory/`:
     - `memory-embedding.ts`: `parseEmbedding`, `cosineSimilarity`, embedding spec resolution, and hybrid FTS + vector scoring helpers.
     - `memory-distiller.ts`: `stripCodeFence`, `parseDistilledCandidates`, distillation prompt builder, and candidate deduplication/merge logic.
     - `memory-markdown.ts`: `exportMemoriesMarkdown` / `importMemoriesMarkdown` lossless Markdown serializer & parser.
   - Keep `MemoryService` public API and exports 100% compatible.
3. **Decompose `packages/control-plane/src/routines/service.ts` (`<= 480` lines)**
   - Extract cohesive modules under `packages/control-plane/src/routines/`:
     - `routine-schedule.ts`: `isPauseReason`, `normalizeScheduleType`, `parseRunAt`, `validateTimezone`, `computeNextRunAt`, `toRoutineDto`, `normalizePauseReason`.
     - `routine-runner.ts`: routine trigger execution, consecutive-failure auto-pause accounting, one-shot Reminder completion, and Owner notification dispatch.
   - Keep `RoutineService` public API and exports 100% compatible.
4. **Decompose `packages/control-plane/src/usage/service.ts` (`<= 420` lines)**
   - Extract cohesive modules under `packages/control-plane/src/usage/`:
     - `usage-window.ts`: `toMicros`, `toUsd`, `formatUsdMicros`, `utcDayStart`, `utcDayEnd`, `utcMonthStart`, `utcMonthEnd`, `utcDayKey`, `utcMonthKey`, `normalizeTotals`, `toTotalsDto`, `toRecordDto`.
     - `usage-budget.ts`: daily/monthly spend, per-Run step limit, and per-Run token limit evaluation + budget relaxation override handling.
   - Keep `UsageService` public API and exports 100% compatible.
5. **Tighten `scripts/loop/ratchet-limits.json`**
   - Tighten `maxLines` for `connectors/mcp/service.ts`, `memory/service.ts`, `routines/service.ts`, and `usage/service.ts` to match their new smaller sizes.

## Acceptance Criteria

- [x] `connectors/mcp/service.ts` <= 520 lines; `memory/service.ts` <= 480 lines; `routines/service.ts` <= 480 lines; `usage/service.ts` <= 420 lines.
- [x] All public service classes, method signatures, and type exports remain 100% backwards-compatible.
- [x] `scripts/loop/ratchet-limits.json` is tightened for all 4 decomposed files.
- [x] New focused behavior tests (`packages/control-plane/test/ticket04-v8-business-engines.test.ts`) directly verify: (a) `memory-embedding` cosine/hybrid scoring & `memory-distiller` candidate parsing & `memory-markdown` round-trip, (b) `routine-schedule` timezone/Cron/`runAt` computation & validation, (c) `usage-window` UTC boundaries/micros arithmetic & `usage-budget` limit/override evaluation, and (d) `mcp-store` secret sanitization & DTO mapping.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `pnpm run check:guardrails`, and `pnpm run check:traceability` pass cleanly.

## Resolution
- [2026-12-27T10:39:33.869Z] Integrated at 57518a0 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
