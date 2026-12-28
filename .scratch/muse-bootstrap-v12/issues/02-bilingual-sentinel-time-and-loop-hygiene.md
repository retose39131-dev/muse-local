# Ticket #02: Full Bilingual Sentinel Reasons, Relative Timestamps & Loop Runner Hygiene

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Even with zero Chinese translation keys across `packages/web/src`, three real bilingual leaks and two autonomous loop script defects remain:
1. `packages/web/src/lib/sentinel-reason.ts` joins multi-category `categories` parameters with hardcoded `"、"` regardless of locale, leaking Chinese punctuation into English Sentinel audit entries (e.g., `instruction override、data exfiltration`).
2. `SentinelAuditPanel` renders raw `snake_case` reason codes (`prompt_injection_detected`, `tainted_egress_requires_approval`, etc.) directly as `<option>` labels instead of localized human-readable descriptions, and calls `localeCode()` without passing reactive `locale`.
3. `packages/web/src/lib/time.ts` exports `formatRelativeZh()` which always outputs Chinese (`"刚刚"`, `"2小时前"`), leaking Chinese timestamps into `ApprovalHistoryItem` in English locale; `goals-view.tsx` `formatCheckIn()` also omits reactive `locale`.
4. `scripts/loop/bootstrap-loop.sh` omits `cd "$REPO_ROOT"` before committing a `ready-for-human` escalation, and unconditionally appends `implement-spec/SKILL.md, code-review/SKILL.md` to merge commit `Skills:` trailers even when `PICKED_SKILLS` already contains them.

## Implementation Scope

1. **Bilingual Sentinel Reason Delimiters & Readable Reason Labels (`packages/web/src/lib/sentinel-reason.ts`, `packages/web/src/components/sentinel/sentinel-audit-panel.tsx`, `packages/web/src/components/sentinel/sentinel-simulator-panel.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`)**
   - Extend `sentinelReasonText(entry, t, locale?: Locale)` so `categories` joins with `"、"` when Chinese and `", "` when English (when `locale` is omitted, infer cleanly from `t("Allow") === "Allow"` so callers never leak `"、"` in English). Pass reactive `locale` from `useI18n()` at both `SentinelAuditPanel` and `SentinelSimulatorPanel`.
   - Export `AUDIT_FILTER_REASON_CODES` (the 5 curated high-signal filter codes: `prompt_injection_detected`, `prompt_injection_egress_requires_approval`, `tainted_egress_requires_approval`, `sensitive_write_always_requires_approval`, `security_standin_token_cross_domain`) and `sentinelReasonLabel(code: SentinelReasonCode, t: TranslateReasonFn): string` returning concise canonical English labels translated into clear Simplified Chinese in `i18n-zh-extra.ts` (never raw `snake_case`).
   - Update `SentinelAuditPanel`'s `audit-filter-reason` `<Select>` to render `sentinelReasonLabel(code, t)` as option text while keeping exact `value={code}` unchanged, and pass `localeCode(locale)` into `new Date(entry.createdAt).toLocaleString(...)`.
2. **Bilingual Relative Time Formatting (`packages/web/src/lib/time.ts`, `packages/web/src/components/common/approval-history-item.tsx`, `packages/web/src/hooks/use-command-palette.ts`, `packages/web/src/components/views/goals-view.tsx`)**
   - Export `formatRelativeTime(iso: string | null | undefined, now: Date = new Date(), locale: Locale = "zh-CN"): string`:
     - `zh-CN`: preserves `"刚刚"`, `"{n}分钟前"`, `"{n}小时前"`, `"{n}天前"`, `"{n}个月前"`, `"{n}年前"`.
     - `en`: returns `"Just now"`, `"{n}m ago"`, `"{n}h ago"`, `"{n}d ago"`, `"{n}mo ago"`, `"{n}y ago"`.
   - Keep `formatRelativeZh(iso, now = new Date(), locale: Locale = "zh-CN")` as a backward-compatible wrapper delegating to `formatRelativeTime(iso, now, locale)`.
   - Update `ApprovalHistoryItem` to read `locale` from `useI18n()` and render `formatRelativeTime(timestamp, now, locale)`.
   - Update `use-command-palette.ts` to use `formatRelativeTime(iso, new Date(), locale)` consistently.
   - Update `goals-view.tsx` `formatCheckIn(iso, locale)` to pass `localeCode(locale)` using reactive `locale` from `useI18n()` (keep `goals-view.tsx <= 477` lines).
3. **Loop Runner Mechanical Hygiene (`scripts/loop/bootstrap-loop.sh`)**
   - In the `if [ "$SUCCESS" -ne 1 ]; then` escalation block, `cd "$REPO_ROOT"` before running `git add` / `git commit`.
   - Deduplicate comma-separated skill paths when formatting the merge commit's `Skills:` trailer so `.agents/skills/implement-spec/SKILL.md` and `.agents/skills/code-review/SKILL.md` are never listed twice.
   - Update the default `FEATURE` variable comment/fallback cleanly without changing any CLI flags.
4. **Tests (TDD Red -> Green)**
   - Add `packages/web/test/ticket02-v12-bilingual-sentinel-time.test.ts` testing:
     - `sentinelReasonText` joining multiple `categories` with `"、"` in `zh-CN` and `", "` in `en` (both with explicit `locale` and inferred without `locale`).
     - `sentinelReasonLabel` returning non-`snake_case` human labels in both `en` and `zh-CN` for every `AUDIT_FILTER_REASON_CODES` entry (and graceful fallback for any other `SentinelReasonCode`).
     - `formatRelativeTime` / `formatRelativeZh` across seconds, minutes, hours, days, months, and years in both `en` and `zh-CN`.
   - Add `packages/web/test/ticket02-v12-bilingual-sentinel-time.browser.test.tsx` (`@vitest/browser-playwright`) rendering `SentinelAuditPanel` and `ApprovalHistoryItem` in `en` and `zh-CN` locales, asserting readable reason dropdown labels, comma-separated English categories with zero `"、"` leak, and English relative approval timestamps (`ago` / `Just now`) with zero Chinese characters in `en` locale.

## Acceptance Criteria

- [x] `sentinelReasonText` formats multi-category parameters with `", "` in `en` and `"、"` in `zh-CN`; `SentinelAuditPanel` displays localized human-readable reason labels in `audit-filter-reason` while preserving exact reason code option values.
- [x] `formatRelativeTime` / `ApprovalHistoryItem` render natural English relative timestamps in `en` locale and preserve Chinese relative timestamps in `zh-CN` locale; `goals-view.tsx` stays `<= 477` lines.
- [x] `scripts/loop/bootstrap-loop.sh` explicitly runs `cd "$REPO_ROOT"` before escalation commits and deduplicates merge commit `Skills:` trailers; `bash -n scripts/loop/bootstrap-loop.sh` passes cleanly.
- [x] New unit and browser tests pass alongside all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`).

## Resolution
- [2026-12-28T07:43:05.497Z] Integrated at 7486401 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
