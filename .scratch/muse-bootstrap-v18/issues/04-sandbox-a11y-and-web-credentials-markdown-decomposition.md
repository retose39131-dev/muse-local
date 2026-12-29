# Ticket #04: Sandbox A11y Parser/Sensitive & Web Website Credentials/Markdown Parser Four-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

The remaining 4 onboarded v18 ratchet targets (`ownerTicket: "18"`, `375–398` lines) span Sandbox accessibility parsing/masking and Web credential/Markdown subsystems:
1. `packages/sandbox/src/a11y-parser.ts` (`380` lines): YAML aria-snapshot parsing, DOM fallback capture script, and accessibility tree rendering.
2. `packages/sandbox/src/a11y-sensitive.ts` (`377` lines): Sensitive string masking utilities vs. in-page DOM evaluation script for password/secret field collection.
3. `packages/web/src/hooks/use-website-credentials.ts` (`398` lines): Form draft validation/request building vs. React hook state, CRUD mutations, and 30s plaintext reveal timers.
4. `packages/web/src/lib/markdown/parse.ts` (`375` lines): Block dispatcher vs. Markdown table and nested list parsing helpers.

## Scope & Implementation Plan

Decompose all 4 targets into cohesive, acyclic deep leaf modules with zero breaking export removals and strict guardrail preservation:

1. **`packages/sandbox/src/a11y-parser.ts` (`<= 260` lines)**:
   - Extract DOM fallback capture and/or accessibility tree rendering into cohesive leaf modules (e.g. `packages/sandbox/src/a11y-dom-capture.ts` and/or `packages/sandbox/src/a11y-render.ts`). Re-export or preserve every existing export from `a11y-parser.ts` with identical parsing/rendering behavior.
2. **`packages/sandbox/src/a11y-sensitive.ts` (`<= 260` lines)**:
   - Extract the page-evaluation sensitive-field collector or masking helpers into a cohesive leaf module (e.g. `packages/sandbox/src/a11y-sensitive-mask.ts` or `packages/sandbox/src/a11y-sensitive-eval.ts`) while preserving `maskSensitiveValues`, `collectSensitivePageInfo`, `SensitivePageInfo`, and zero-plaintext-leak guarantees for password inputs and sensitive attributes.
3. **`packages/web/src/hooks/use-website-credentials.ts` (`<= 260` lines)**:
   - Extract pure form draft state, trimming/validation, and create/update payload builders into `packages/web/src/lib/website-credential-draft.ts` (and optionally reveal-timer/clipboard helpers if needed) while keeping `DEFAULT_CREDENTIAL_REVEAL_TIMEOUT_MS`, `mountedRef`, `busyRef`, `revealTimersRef`, `clearTimeout(`, `loadSeqRef`, and `revealEpochsRef` directly intact in `use-website-credentials.ts` so `[credentials-passthrough-hardening]` and all existing concurrency/reveal-epoch invariants pass without weakening.
4. **`packages/web/src/lib/markdown/parse.ts` (`<= 260` lines)**:
   - Extract list and table block parsers into cohesive leaf modules (e.g. `packages/web/src/lib/markdown/parse-list.ts` and `packages/web/src/lib/markdown/parse-table.ts`) while preserving `Align`, `ListItem`, `Block`, `parseMarkdownBlocks`, and identical CommonMark/GFM block parsing output.
5. **Ratchets & Behavior Tests**:
   - Tighten `maxLines` and `targetLines` for all 4 decomposed files in `scripts/loop/ratchet-limits.json` to their exact new `countLines()` values (`<= 260`).
   - Add public behavior tests (`packages/sandbox/test/ticket04-v18-a11y-modules.test.ts` and `packages/web/test/ticket04-v18-credentials-and-markdown-modules.test.ts`) verifying ARIA YAML parsing/DOM fallback/rendering, sensitive value masking, website credential draft validation/lifecycle, and GFM table/nested-list/blockquote Markdown block parsing. Do NOT add ad-hoc filesystem cycle checkers (`[esm-no-cycles]` enforces acyclic ESM repo-wide).

## Acceptance Criteria

- [x] All 4 Sandbox and Web targets (`a11y-parser.ts`, `a11y-sensitive.ts`, `use-website-credentials.ts`, `markdown/parse.ts`) are `<= 260` lines with zero breaking export removals and exact tightened ceilings in `scripts/loop/ratchet-limits.json`.
- [x] `[credentials-passthrough-hardening]`, `[isolation]`, `[i18n-keys]`, and `[esm-no-cycles]` all pass with zero circular ESM imports.
- [x] New behavior tests cover Sandbox a11y parsing/masking (`packages/sandbox/test/ticket04-v18-a11y-modules.test.ts`) and Web credentials draft + Markdown block parsing (`packages/web/test/ticket04-v18-credentials-and-markdown-modules.test.ts`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T06:15:37.109Z] Integrated at 47a792d via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
