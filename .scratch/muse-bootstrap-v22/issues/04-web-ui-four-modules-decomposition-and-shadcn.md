# Ticket #04: Web UI Four-Module Deep Decomposition & `shadcn/ui` Alignment (v22 Targets)

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v22/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Decompose the 4 Web UI onboarded v22 ratchet targets into clean, pure, reusable presentational components and helpers while reducing every target to `<= 260` lines (strictly enforcing `[isolation]`, `[shadcn-button-icon]`, `[shadcn-spinner]`, `[shadcn-checkbox]`, `[no-double-translated-notice]`, `[credentials-passthrough-hardening]`, `[markdown-url-and-file-row-hygiene]`, `[esm-no-cycles]`, and preserving every existing `data-testid` and exported symbol):

1. **`packages/web/src/components/routines/routine-form-card.tsx` (`323 -> <= 260` lines)**:
   - Extract `RoutineDraftFields` (and its shared draft types/helpers) into a dedicated pure sibling component (e.g. `packages/web/src/components/routines/routine-draft-fields.tsx`), keeping `RoutineFormCard`, `RoutineEditForm`, and all exported prop interfaces in `routine-form-card.tsx`.
   - Ensure all buttons/icons follow `[shadcn-button-icon]`, busy states render `<Spinner data-icon="inline-start" />` with `aria-busy`, and all copy follows `GLOSSARY.md` (`Routine`/`常规任务`, never `Cron`).
2. **`packages/web/src/components/ui/markdown/inline.tsx` (`323 -> <= 260` lines)**:
   - Extract inline link/delimiter parsing (`LinkMatch`, `parseLinkAt`, emphasis/autolink/bare-URL scanner helpers) into a focused sibling module (e.g. `packages/web/src/components/ui/markdown/inline-parse.ts`) while keeping `renderInline` exported from `inline.tsx` and preserving strict `sanitizeMarkdownHref` / `sanitizeMarkdownImageSrc` enforcement (`[markdown-url-and-file-row-hygiene]`).
   - Update `[markdown-url-and-file-row-hygiene]` in `scripts/loop/check-guardrails.mjs` only if needed so it checks both `inline.tsx` and any extracted sibling cleanly without weakening any assertion.
3. **`packages/web/src/components/sentinel/sentinel-policies-panel.tsx` (`320 -> <= 260` lines)**:
   - Extract the policy creation/edit form or policy list row component into a pure sibling (e.g. `packages/web/src/components/sentinel/sentinel-policy-form.tsx` or `sentinel-policy-row.tsx`), keeping `SentinelPoliciesPanel` and all `data-testid`s (`policy-name-input`, etc.) intact.
   - Preserve `GLOSSARY.md` terminology (`Policy`/`策略`, never `Rule`/`规则`), `shadcn/ui` `<Button>`/`<Card>`/`<Spinner>`, and single-translated notices.
4. **`packages/web/src/components/settings/secure-credential-storage.tsx` (`320 -> <= 260` lines)**:
   - Extract the credential create/edit form or credential row card into a pure sibling (e.g. `packages/web/src/components/settings/website-credential-form.tsx` or `website-credential-row.tsx`), keeping `SecureCredentialStorage` and exported types intact in `secure-credential-storage.tsx`.
   - Keep `[credentials-passthrough-hardening]` 100% satisfied (if a guardrail token moves into an extracted sibling, update `scripts/loop/check-guardrails.mjs` to assert both `secure-credential-storage.tsx` composing the sibling AND the sibling carrying `data-editing`, `aria-busy`, `<Spinner data-icon="inline-start" />`, and update `.agents/skills/muse-bootstrap-loop/SKILL.md` accordingly without weakening coverage).
5. **Tighten Ratchet Limits & TDD Unit + Browser Tests**:
   - Update `scripts/loop/ratchet-limits.json` `maxLines` and `targetLines` for all 4 decomposed files to their exact new `countLines()` values (`<= 260`).
   - Add unit tests (`packages/web/test/ticket04-v22-web-ui-modules.test.tsx`) and `@vitest/browser-playwright` tests (`packages/web/test/ticket04-v22-web-ui-modules.browser.test.tsx`) — strictly type-clean under `[web-test-typecheck]` — verifying routine create/edit form flows, inline Markdown parsing + safe/unsafe URL/image rendering, Sentinel policy form + row rendering, and Website Credential create/edit/reveal/delete UI flows.

## Acceptance Criteria

- [x] All 4 target files (`routine-form-card.tsx`, `inline.tsx`, `sentinel-policies-panel.tsx`, `secure-credential-storage.tsx`) are `<= 260` lines with zero removed public exports and tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] All extracted components are pure presentational (`[isolation]`), `shadcn/ui` compliant (`[shadcn-button-icon]`, `[shadcn-spinner]`, `[no-double-translated-notice]`), and zero circular ESM imports (`[esm-no-cycles]`).
- [x] Unit + `@vitest/browser-playwright` tests pass cleanly under `[web-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-29T20:42:50.808Z] Integrated at def5824 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
