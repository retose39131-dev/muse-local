# Ticket #04: Web Sentinel Audit Panel, Feed View & Custom Model Providers Three-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v19/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Deeply decompose all 3 Web v19 ratchet targets to `<= 260` lines each with zero breaking export removals, strict UI/business isolation (`[isolation]`), `shadcn/ui` & `[shadcn-button-icon]` compliance, and zero circular ESM imports (`[esm-no-cycles]`):

1. **`packages/web/src/components/sentinel/sentinel-audit-panel.tsx` (367 -> `<= 260` lines)**:
   - Extract cohesive pure presentational sub-components (e.g., `sentinel-audit-filters.tsx` for posture summary + filter controls + export bar, or `sentinel-audit-entry-card.tsx` for each audit entry with replay/policy actions), keeping all `data-testid`s (`sentinel-audit-summary`, `audit-summary-security`, `audit-filter-*`, `audit-export-json`, `audit-export-csv`, `audit-entry`, `audit-entry-simulate`, `audit-entry-create-policy`, `audit-source-security-badge`), `aria-busy` + `<Spinner data-icon="inline-start" />`, and `<Card variant="glass" asChild>` intact.
2. **`packages/web/src/components/views/feed-view.tsx` (351 -> `<= 260` lines)**:
   - Extract the pure presentational provenance dialog (`FeedWhyDialog` under `packages/web/src/components/common/` or `packages/web/src/components/feed/`) and/or post-metadata helper (`FeedPostMeta`), preserving all `data-testid`s (`feed-view`, `feed-content`, `feed-guidance-open`, `feed-empty-post`, `feed-card`, `feed-post-content`, `feed-post-link`, `feed-why-dialog`, `feed-why-close`, `feed-why-explanation`, `feed-post-menu-why`, `feed-post-menu-delete`), `shadcn/ui` usage, and strict pure-props isolation.
3. **`packages/web/src/hooks/use-custom-model-providers.ts` (348 -> `<= 260` lines)**:
   - Extract cohesive pure request/draft state or test-result formatting logic into `packages/web/src/lib/model-providers-draft.ts` (or a dedicated sibling helper) without introducing shallow 1-line wrappers; strictly preserve all `[provider-header-preservation]` invariants, `mountedRef`, `busyRef`, `testingRef`, and existing public hook return shape.
4. **Ratchet & Behavior Tests**:
   - Tighten all 3 entries in `scripts/loop/ratchet-limits.json` to their new exact `countLines()` values (`<= 260`).
   - Add public-seam unit tests (`packages/web/test/ticket04-v19-web-modules.test.ts`) and real Chromium browser tests (`packages/web/test/ticket04-v19-web-modules.browser.test.tsx`) covering `SentinelAuditPanel`, `FeedView` (including `FeedWhyDialog` open/close and metadata), and `useCustomModelProviders` create/edit/preserve-headers/clear-headers/test/delete flows.

## Acceptance Criteria

- [x] All 3 Web target files are `<= 260` lines with zero removed exports and exact tightened `scripts/loop/ratchet-limits.json` entries.
- [x] All `[isolation]`, `[shadcn-button-icon]`, `[provider-header-preservation]`, and `[esm-no-cycles]` guards pass with zero violations.
- [x] Public-seam unit and `@vitest/browser-playwright` tests cover all 3 decomposed surfaces.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v19 --base main` all pass.

## Resolution
- [2026-12-29T09:36:16.666Z] Integrated at 9a035d5 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
