# Ticket #03: Control Plane Five-Module Deep Decomposition (v14 Ratchet Targets)

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Five Control Plane modules onboarded as v14 ratchet targets (`chat/presentation.ts` 449, `artifacts/service.ts` 440, `artifacts/builtin-tools.ts` 433, `chat/takeover-controller.ts` 433, `memory/memory-distiller.ts` 432) each mix pure parsing/classification/formatting logic with stateful orchestration or tool registration. Splitting them along clean deep-module seams reduces reader load and improves testability without breaking any public exports or introducing circular imports.

## Implementation Scope

1. **`packages/control-plane/src/chat/presentation.ts` (`449 -> <= 300` lines)**
   - Extract `packages/control-plane/src/chat/presentation-parsing.ts` (or `presentation-structured.ts`) owning pure parsing & normalization helpers: `cleanGeneratedActivityTitle`, `cleanGeneratedActivitySummary`, `parseGeneratedActivitySummary`, `resolveStepIconKind`, `parsePresentedOptions`, `serializePresentedOptions`, `parseBrowserSnapshot`, and `extractPublishedArtifactId`.
   - Re-export all moved functions/types from `presentation.ts` so zero existing imports break; ensure zero circular imports.
2. **`packages/control-plane/src/artifacts/service.ts` (`440 -> <= 300` lines)**
   - Extract `packages/control-plane/src/artifacts/artifact-paths.ts` owning pure path/MIME/screenshot helpers: `isEditableArtifactMime`, `BrowserScreenshotPaths`, `normalizeBrowserPath`, `screenshotPathFromStepOutput`, `pathBaseNameLower`, `isBrowserScreenshotArtifact`, `normalizeSourcePath`, `normalizeFileName`, and `normalizeTitle`.
   - Re-export any public symbols (`isEditableArtifactMime`, etc.) from `artifacts/service.ts` so zero callers break.
3. **`packages/control-plane/src/artifacts/builtin-tools.ts` (`433 -> <= 290` lines)**
   - Extract `packages/control-plane/src/artifacts/artifact-tool-helpers.ts` (or split read/list/publish vs. create/update/delete handlers cleanly into a sibling module) owning `artifactAction`, `normalizeWorkspaceFileName`, `publishWorkspaceArtifact`, and cohesive tool-builder helpers, keeping `createArtifactLibraryTools` as a clean facade with identical tool names, schemas, and Sentinel approval/audit semantics.
4. **`packages/control-plane/src/chat/takeover-controller.ts` (`433 -> <= 300` lines)**
   - Extract `packages/control-plane/src/chat/takeover-browser-ops.ts` owning browser takeover RPC error mapping (`mapBrowserRpcError`), takeover resume/sync message formatting (including prompt-injection fencing on synced page snapshots!), and screenshot/snapshot capture helpers. Keep all public `TakeoverController` methods and signatures unchanged and ensure zero circular imports.
5. **`packages/control-plane/src/memory/memory-distiller.ts` (`432 -> <= 290` lines)**
   - Extract `packages/control-plane/src/memory/memory-distill-parser.ts` owning pure candidate parsing, deduplication & prompt construction: `isCategory`, `ParsedCandidate`, `ExistingMemorySummary`, `MemoryCandidateDecision`, `normalizeMemoryContent`, `tokenSet`, `memoryTextSimilarity`, `classifyMemoryCandidate`, `findMergeTarget`, `stripCodeFence`, `parseDistilledCandidates`, and `buildDistillationMessages`.
   - Re-export all currently exported symbols from `memory-distiller.ts` so zero callers or tests break.
6. **Ratchet & Guardrail Alignment (`scripts/loop/ratchet-limits.json`, `scripts/loop/check-guardrails.mjs`)**
   - Tighten `maxLines` in `scripts/loop/ratchet-limits.json` for all 5 decomposed files to their exact post-decomposition `countLines()` values (`<= 300 / <= 300 / <= 290 / <= 300 / <= 290`).
   - Verify any guardrail inspecting these files (e.g., `[sentinel-prompt-injection]` or `takeover-controller.ts`) still enforces its full invariant cleanly across the split.
7. **Behavior Tests (TDD)**
   - Add `packages/control-plane/test/ticket03-v14-backend-modules.test.ts` testing each newly extracted deep module's public behavior directly (presentation parsing & step icon resolution, artifact path/MIME/screenshot classification, artifact tool helper normalization, takeover browser error mapping & prompt-injection-fenced sync summary, memory candidate similarity/classification/dedup parsing).

## Acceptance Criteria

- [x] All 5 Control Plane v14 targets drop below their target line ceilings (`presentation.ts <= 300`, `artifacts/service.ts <= 300`, `artifacts/builtin-tools.ts <= 290`, `takeover-controller.ts <= 300`, `memory-distiller.ts <= 290`) with zero breaking export removals and zero circular ESM imports.
- [x] `scripts/loop/ratchet-limits.json` `maxLines` are tightened to exact post-split counts for all 5 files.
- [x] `packages/control-plane/test/ticket03-v14-backend-modules.test.ts` and all Brake 1 gates pass.

## Resolution
- [2026-12-28T16:18:36.854Z] Integrated at dc1a665 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
