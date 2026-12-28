# Ticket #02: Zero CJK Translation Keys Across Web UI & Strict `[i18n-keys]` Lock-In

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/check-guardrails.mjs` currently tracks 15 legacy Web source files in `legacyCjkTranslationKeyCaps` containing 65 Chinese literal `t()`/`tr()` keys. Because `translateText("en", key)` returns the key verbatim, switching Muse Local to English leaks Simplified Chinese strings across Approvals, Docked Discussion, System Files, Data Controls, Credentials, Task Detail, Feed, Goals, Ideas, and Live Browser.

Eliminating all 65 remaining Chinese keys and removing the legacy allowlist permanently closes English-locale leakage across the entire Web package.

## Implementation Scope

1. **Normalize All 15 Legacy Web Files (65 Chinese Literal Keys -> Canonical English Keys)**
   - Convert every Chinese literal (and any indirect Chinese constant) passed to `t()` / `tr()` in these 15 files to concise, natural canonical English keys:
     1. `packages/web/src/components/common/approval-history-item.tsx`
     2. `packages/web/src/components/common/docked-discussion-pane.tsx`
     3. `packages/web/src/components/common/system-file-row.tsx`
     4. `packages/web/src/components/common/system-file-table.tsx`
     5. `packages/web/src/components/settings/data-controls-panel.tsx`
     6. `packages/web/src/components/settings/secure-credential-storage.tsx`
     7. `packages/web/src/components/task-detail/task-detail-step-detail.tsx`
     8. `packages/web/src/components/task-detail/task-detail-timeline.tsx`
     9. `packages/web/src/components/views/feed-view.tsx`
     10. `packages/web/src/components/views/goals-view.tsx`
     11. `packages/web/src/components/views/ideas-view.tsx`
     12. `packages/web/src/components/views/live-browser-panel.tsx`
     13. `packages/web/src/components/views/main-chat/chat-browser-dock.tsx`
     14. `packages/web/src/components/views/system-files-workspace.tsx`
     15. `packages/web/src/hooks/use-data-controls.ts`
   - Register every new English key's exact Simplified Chinese translation in `packages/web/src/lib/i18n-zh-extra.ts`, keeping Simplified Chinese copy 100% faithful to `GLOSSARY.md` (preserving canonical terms like 主聊天 / 旁聊 / 资源库 / 动态 / 点子 / 追踪 / 系统文件 and avoiding forbidden terms enforced by `i18n-coverage.test.ts`).
   - Verify no Chinese-key UI regressions break existing tests or `scripts/verify-muse.mjs` selectors/copy (default locale `zh-CN` continues rendering identical Chinese labels).
2. **Lock `[i18n-keys]` to Zero Tolerance (`scripts/loop/check-guardrails.mjs`, `.agents/skills/muse-bootstrap-loop/SKILL.md`)**
   - Remove the 15-file `legacyCjkTranslationKeyCaps` allowlist in `scripts/loop/check-guardrails.mjs` so `[i18n-keys]` unconditionally fails if **any** file under `packages/web/src` calls `t()` or `tr()` with a Chinese literal key.
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` `## Hard Guards` (`[i18n-keys]`) in current-state language to state that all Web UI modules use canonical English `t()`/`tr()` keys with zero legacy Chinese-key allowlist.
3. **Upgrade Automated i18n Regression Coverage (`packages/web/test/i18n-coverage.test.ts`)**
   - Expand the existing DocumentEditor-only CJK key test into a repo-wide Web `src/` check asserting zero CJK literal `t()`/`tr()` keys across all `.ts`/`.tsx` files under `packages/web/src` (excluding dictionary files `i18n.tsx` / `i18n-zh-extra.ts`).
   - Add unit assertions verifying `translateText("en", key)` returns clean English with zero CJK characters and `translateText("zh-CN", key)` returns the expected Simplified Chinese copy across representative keys from all 15 normalized modules.

## Acceptance Criteria

- [x] Zero Chinese literal `t()`/`tr()` keys remain anywhere in `packages/web/src` (all 15 legacy files normalized and `legacyCjkTranslationKeyCaps` removed from `scripts/loop/check-guardrails.mjs`).
- [x] Every normalized English key has a complete, `GLOSSARY.md`-compliant Simplified Chinese entry in `packages/web/src/lib/i18n-zh-extra.ts` and `packages/web/test/i18n-coverage.test.ts` passes cleanly.
- [x] `.agents/skills/muse-bootstrap-loop/SKILL.md` reflects strict zero-tolerance `[i18n-keys]` and passes `[docs-current-state]` and `[guard-doc-sync]`.
- [x] No ratcheted file grows beyond its `scripts/loop/ratchet-limits.json` ceiling; all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T02:32:11.040Z] Integrated at b471e65 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
