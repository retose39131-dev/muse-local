# Ticket #05: Real-Muse Collaborative Workflows (Editor Selection Discuss, Inline Email Reader) & 25-Check Live Verification

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/writing-for-agents/SKILL.md

## Context

To close two high-value product experience gaps against real Meta Muse and elevate live end-to-end proof:
1. In `DocumentEditor`, users can open the 378px side chat for the whole System File, but cannot highlight a passage and click "Discuss selection with Muse" to quote that exact excerpt into the docked discussion pane, nor insert blockquotes / inline code / code blocks / horizontal rules from the toolbar or press `⌘S`/`Ctrl+S` directly inside the editor.
2. In the Right Drawer Email tab (`EmailInboxPanel` + `DrawerEmailTab`), clicking an email immediately injects a raw prompt string into chat instead of opening a clean inline detail reader (sender, subject, timestamp, sanitized preview/body, Back button, "Discuss with Muse", and "Draft reply").
3. `scripts/verify-muse.mjs` currently verifies 21 live checks, but does not yet exercise: (a) a real running `SentinelProxy` enforcing concurrent Per-Run taint isolation via `Proxy-Authorization`, (b) Shadow DOM + `aria-labelledby` A11y redaction through Control Plane tools, (c) `DocumentEditor` selection-to-docked-discussion quoting, or (d) Right Drawer email inline detail reading.

## Implementation Scope

1. **DocumentEditor Block Formatting, `⌘S` Save & Selection-to-Discuss (`packages/web/src/components/common/document-editor.tsx`, `editor-toolbar.tsx`, `views/system-files-workspace.tsx`, `hooks/use-system-files.ts`)**
   - Extend `EditorToolbar` (pure presentation, reusing `IconButton` / semantic styling) with: Blockquote (`quote`), Inline code (`code`), Code block (`codeBlock`), and Horizontal rule (`hr`) buttons, preserving lossless Markdown round-trip in `packages/web/src/lib/markdown-editor.ts` (verify with unit tests).
   - Add `⌘S` / `Ctrl+S` keyboard save handler inside `DocumentEditor` (when `!readOnly`, preventing browser save dialog).
   - Add text-selection quote collaboration:
     - When the Owner selects non-empty text inside `document-editor-content` (visual surface) or `document-source`, surface a lightweight contextual action bar (`data-testid="document-selection-discuss"`) with button "与 Muse 讨论选中内容" (`Discuss selection`).
     - Clicking `document-selection-discuss` calls an injected callback `onDiscussSelection?.(selectedText)` (keeping `DocumentEditor` 100% pure / isolated from APIs).
     - `SystemFilesWorkspace` wires `onDiscussSelection` into `useDockedDiscussion` so the 378px docked discussion pane opens (or stays open) with the quote card updated to `{ title: file.name, preview: selectedText }` and injects that excerpt into the first turn context (reusing Ticket #02 v6's docked discussion quote injection).
2. **Right Drawer Inline Email Reader (`packages/web/src/components/common/email-inbox-panel.tsx`, `packages/web/src/components/assistant/drawer-email-tab.tsx`, `packages/web/src/lib/email-inbox.ts`)**
   - Keep `EmailInboxPanel` strictly presentational (props + callbacks only, zero `api.*` / `fetch`).
   - Support selecting an `EmailInboxItem` to view an inline detail pane (`data-testid="email-inbox-detail"`) inside the drawer showing: Back to list (`data-testid="email-detail-back"`), sender, time, subject, full preview/body text, plus two primary collaboration buttons:
     - `data-testid="email-detail-discuss"` ("与 Muse 讨论") -> calls `onDiscuss?.(item)`
     - `data-testid="email-detail-draft-reply"` ("起草回复") -> calls `onDraftReply?.(item)`
   - Wire `DrawerEmailTab` to open detail view on item click, pass structured Chinese/localized prompts on `onDiscuss` and `onDraftReply`, and preserve the disconnected Gmail empty state (`email-inbox-disconnected`) and refresh/settings controls.
   - Ensure all new Chinese strings exist in `packages/web/src/lib/i18n.tsx` / `i18n-zh-extra.ts` so zero English leaks in zh-CN locale.
3. **Expand `scripts/verify-muse.mjs` to 25 Live Checks (Zero Console/Page Errors)**
   - Keep the existing 21 checks green and `runtime.no_page_errors` strict (`pageErrors.length === 0 && consoleErrors.length === 0`).
   - Add 4 new high-fidelity live checks against the real dual-process Control Plane + Sandbox + Playwright Chromium + running `SentinelProxy`:
     1. `feature.per_run_proxy_taint_isolation`: start/use a real `SentinelProxy` bound to the live Control Plane's `sentinel` and `proxyRunAuth`, mint tokens for two active Runs (Run A tainted, Run B untainted), issue real HTTP requests through the proxy concurrently/back-to-back, verify Run A triggers `tainted_egress_requires_approval` attributed to `runId: A`, Run B succeeds under an allow policy attributed to `runId: B`, and neither `Proxy-Authorization` nor `x-muse-run-id` reaches the upstream test server.
     2. `feature.shadow_dom_a11y_redaction`: via the live Control Plane browser tool pipeline, navigate to a local fixture page containing an open Shadow DOM login form with `aria-labelledby` password & OTP fields, run `browser_snapshot`, and prove plaintext secrets are absent and `[redacted]` is returned.
     3. `feature.document_editor_selection_discuss`: open full-screen `HEARTBEAT.md` in `DocumentEditor`, select a real text range inside `[data-testid="document-editor-content"]`, click `[data-testid="document-selection-discuss"]`, verify the 378px docked discussion pane opens with the selected excerpt shown in the quote banner, and capture screenshot evidence.
     4. `feature.drawer_email_detail_view`: verify the Right Drawer Email tab renders cleanly (exercising disconnected state AND/OR real inbox item -> inline detail view -> Back -> Discuss/Draft action via live UI route interception or seeded connector mock endpoint in the isolated harness) with zero page/console errors.
4. **Update Verification Skill Docs (Current-State Only)**
   - Update `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/verify-muse/features/README.md` (and relevant feature files) describing the 25 current live checks without any ticket-changelog phrasing (`[docs-current-state]`).

## Acceptance Criteria

- [x] `EditorToolbar` provides blockquote, inline code, code block, and horizontal rule formatting actions, `DocumentEditor` supports `⌘S`/`Ctrl+S` save and text-selection `document-selection-discuss`, and `markdown-editor.ts` round-trips all formats losslessly.
- [x] Selecting text in `DocumentEditor` and clicking `document-selection-discuss` opens the 378px docked discussion pane with the selected quote and passes it as context when sending a message.
- [x] `EmailInboxPanel` renders an inline email detail view (`email-inbox-detail`) with Back, Discuss (`email-detail-discuss`), and Draft Reply (`email-detail-draft-reply`) while remaining 100% pure presentational (`check:guardrails` UI isolation green).
- [x] New unit & browser tests cover lossless editor block formatting (`packages/web/test/markdown-lossless.test.ts`), selection-to-discuss + email detail reader (`packages/web/test/ticket05-v7-collaboration.browser.test.tsx`).
- [x] `pnpm build && pnpm run verify:muse` passes all **25/25** live checks with `pageErrors = 0` and `consoleErrors = 0`.
- [x] `.agents/skills/verify-muse/` docs stay accurate and pass `[docs-current-state]`.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `pnpm run check:guardrails`, and `pnpm run check:traceability` pass cleanly.

## Resolution
- [2026-12-27T07:39:09.838Z] Integrated at d46c92b via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
