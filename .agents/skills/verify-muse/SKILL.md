---
name: verify-muse
description: Live verification skill for Muse Local (Control Plane + Web UI). Use whenever proving UI, visual parity, auth, chat, drawer, ⌘K, or Sentinel behavior against a real running Muse Local instance instead of mocks.
---

# Verify Muse Local

This skill drives a real, isolated **Control Plane** + **Sandbox** + built Web UI instance in Playwright Chromium and captures persistent proof artifacts (screenshots + computed-style telemetry + server logs).

Traceable to: `.agents/skills/create-verification-skill/SKILL.md`, `.agents/skills/maintain-verification-skill/SKILL.md`, `.agents/skills/principle-prove-it-works/SKILL.md`, `.agents/skills/poteto-mode/playbooks/visual-parity.md`.

## Launch

1. Ensure build artifacts are up to date:
   ```bash
   pnpm build
   ```
2. Run the isolated live harness (allocates ephemeral local ports and a disposable data directory under `.cache/verify-muse/<runId>/_disposable-data`):
   ```bash
   pnpm run verify:muse
   ```
3. Never drive the Owner's live instance on port `8787` or Chrome CDP `9333` during automated verification.
4. Control Plane starts its own `SentinelProxy` on an ephemeral `MUSE_SENTINEL_PROXY_HOST`/`MUSE_SENTINEL_PROXY_PORT`; the spawned Sandbox receives `HTTP_PROXY`/`HTTPS_PROXY` pointing at that live proxy (with an empty `NO_PROXY`) while the Control Plane process environment has proxy variables removed so Control Plane -> Sandbox RPC and model fixture traffic stay direct.

## Doctor

`scripts/verify-muse.mjs` automatically performs a read-only doctor check before driving any UI:
- Spawns an isolated **Sandbox** (`packages/sandbox/dist/index.js`) on an ephemeral port and requires `GET /health` → `{"status":"ok","service":"muse-sandbox"}`.
- Polls `GET http://127.0.0.1:<ephemeralPort>/api/health` and requires `{"status":"ok","service":"muse-control"}`.
- Queries `GET /api/auth/status` and requires `setupRequired === true && authenticated === false` on the disposable database (proves isolation from existing Owner state).
- Aborts immediately if either spawned service exits prematurely.

## Drive

Read the feature map under [`features/README.md`](./features/README.md) before driving specific journeys.
- Automated baseline harness: `pnpm run verify:muse`
- Component/integration browser suite: `pnpm test:browser` (`@vitest/browser-playwright`)
- Full stack E2E smoke (Control Plane + Sandbox + Chromium): `pnpm test:e2e`

Stable selectors preferred in this repo:
- `data-testid="chat-composer"`, `data-testid="floating-assistant-avatar"`, `data-testid="assistant-drawer"`, `data-testid="command-palette-input"`, `data-testid="command-palette-dialog"`, `data-testid="app-rail"`
- Right Status Drawer tabs: `data-testid="assistant-tab-0"` … `assistant-tab-3`, panels `assistant-activities-panel`, `assistant-sentinel-panel`, `assistant-identity-panel`, `assistant-email-panel`
- Settings journey: `data-testid="rail-menu"`, `data-testid="rail-menu-settings"`, `data-testid="settings-nav-permissions"`, `data-testid="permissions-group-connectors"`, `data-testid="permissions-new-tool-policy"`, `data-testid="audit-entry"`, `data-testid="sentinel-pending-approvals"`, `data-testid="approval-card"`, `data-testid="approval-deny-toggle"`, `data-testid="approval-deny-feedback"`, `data-testid="approval-deny-submit"`, `data-testid="sentinel-audit-summary"`, `data-testid="audit-summary-security"`, `data-testid="audit-filter-source"`, `data-testid="audit-filter-reason"`, `data-testid="audit-apply-filters"`, `data-testid="audit-reset-filters"`, `data-testid="audit-source-security-badge"`
- Docked discussion: `data-testid="dock-reply-context"`, `data-testid="dock-ignore-quote"`, `data-testid="dock-close"`, `data-testid="chat-dock-pane"`, composer `<textarea>`
- Fullscreen System File editor: `data-testid="document-editor"`, `document-editor-header`, `document-toggle-side-chat`, `document-toggle-outline`, `document-outline-popover`, `document-outline-item`, `document-outline-empty`, `document-more-menu`, `document-menu-source`, `document-save-status`, `document-word-stats`, `document-toolbar-quote`, `document-toolbar-code`, `document-toolbar-codeBlock`, `document-toolbar-hr`, `document-selection-discuss`, `chat-dock-pane`
- Right Drawer email reader: `data-testid="email-inbox-panel"`, `email-inbox-disconnected`, `email-inbox-item`, `email-inbox-detail`, `email-detail-body`, `email-detail-redacted-notice`, `email-detail-back`, `email-detail-discuss`, `email-detail-draft-reply`
- Right Drawer Calendar agenda: `data-testid="drawer-tools-switcher"`, `drawer-tools-tab-email`, `drawer-tools-tab-calendar`, `calendar-agenda-panel`, `calendar-agenda-disconnected`, `calendar-agenda-connect`, `calendar-agenda-refresh`, `calendar-agenda-item`, `calendar-agenda-detail`, `calendar-detail-summary`, `calendar-detail-time`, `calendar-detail-location`, `calendar-detail-description`, `calendar-detail-redacted-notice`, `calendar-detail-attendees`, `calendar-detail-back`, `calendar-detail-discuss`, `calendar-detail-prepare`
- ARIA roles (`role="dialog"`, `role="menu"`, `role="tab"`, `role="tabpanel"`, `aria-label`, `aria-controls`)

## Evidence

Every run writes durable proof artifacts under `.cache/verify-muse/<runId>/`:
- `report.json`: pass/fail predicates, measured geometry, live `evidence.sandboxA11y` / `evidence.sentinelZhAudit` / `evidence.controlPlaneA11y` / `evidence.taintedEgress` / `evidence.dockedIgnoreQuote` / `evidence.drawerTabs` / `evidence.documentEditor` / `evidence.perRunProxyIsolation` / `evidence.shadowDomA11y` / `evidence.documentSelectionDiscuss` / `evidence.drawerEmailDetail` / `evidence.promptInjectionGuard` / `evidence.drawerCalendarAgenda` / `evidence.promptInjectionProxyGuard` / `evidence.documentOutlineNavigation` / `evidence.sentinelSecurityFilter` / `evidence.englishLocaleParity`, page/console errors
- `runtime.no_page_errors` strictly asserts `pageErrors.length === 0 && consoleErrors.length === 0` (any browser console error fails the run; guarded by `[verify-console]` in `scripts/loop/check-guardrails.mjs`)
- Live checks (31 total in `report.json`):
  - **Doctor & baseline**: `doctor.health_and_fresh_auth`, `doctor.sandbox_running`, `feature.sandbox_health`, `seed.workspace_fixtures`
  - **Parity & geometry**: `parity.main_chat_desktop`, `parity.right_drawer_geometry`, `parity.identity_card_to_editor`, `parity.dock_feed`, `parity.dock_ideas`, `parity.dock_goals`, `parity.mobile_no_horizontal_overflow`, `parity.dark_mode_surface`
  - **Feature journeys**: `feature.cmdk_zh_main_chat`, `feature.sandbox_a11y_snapshot`, `feature.control_plane_sandbox_a11y`, `feature.shadow_dom_a11y_redaction`, `feature.tainted_egress_approval`, `feature.per_run_proxy_taint_isolation`, `feature.sentinel_zh_audit`, `feature.docked_discussion_ignore_quote`, `feature.drawer_tabs_a11y`, `feature.drawer_email_detail_view`, `feature.document_editor_fullscreen`, `feature.document_editor_selection_discuss`, `feature.prompt_injection_taint_guard`, `feature.prompt_injection_proxy_egress_guard`, `feature.drawer_calendar_agenda_view`, `feature.document_editor_outline_navigation`, `feature.sentinel_security_audit_filter`, `feature.english_locale_zero_cjk_leak`
  - **Runtime**: `runtime.no_page_errors`
- Complex journey coverage:
  - `feature.sentinel_security_audit_filter` navigates to the Sentinel view after the real prompt-injection checks have written `source: "security"` / `reasonCode: "prompt_injection_detected"` entries, asserts `sentinel-audit-summary` is visible with positive Security (`audit-summary-security`) and Prompt injection counts matching the live `GET /api/sentinel/audit` summary, clicks `audit-summary-security` to activate `source=security` filtering (`audit-filter-source` becomes `"security"` and every `audit-entry` has `data-source="security"` with a visible `audit-source-security-badge`), selects `prompt_injection_detected` in `audit-filter-reason` and submits `audit-apply-filters` so only `data-reason-code="prompt_injection_detected"` entries remain, resets via `audit-reset-filters` to the unfiltered stream, and captures `screenshots/27-sentinel-security-filter.png`.
  - `feature.english_locale_zero_cjk_leak` switches the real app to `muse.locale = "en"` and reloads (`document.documentElement.lang === "en"`), visits Main Chat (`view-title` `Main Chat`), System Files Library (`System files` heading plus command-palette `System Files` group), fullscreen `HEARTBEAT.md` DocumentEditor (`document-word-stats` visible in English and `Saved` status), and Sentinel (`Sentinel` / `Audit log` with English filter options), asserts visible chrome labels/buttons/headings contain zero CJK template leaks (excluding user/fixture document body and audit data), then restores `zh-CN` (`document.documentElement.lang === "zh-CN"`) and captures `screenshots/28-english-locale-parity.png`.
  - `feature.control_plane_sandbox_a11y` drives `browser_navigate` + `browser_snapshot` through the Control Plane Run tool layer against the isolated Sandbox (fixture model provider + local `/login` page), masking password/OTP values.
  - `feature.shadow_dom_a11y_redaction` drives the same Control Plane browser pipeline against `/shadow-login` (open Shadow DOM custom element with `aria-labelledby` Password / One-time code / API token fields), proving plaintext secrets stay absent while `[redacted]` is returned.
  - `feature.tainted_egress_approval` reads private Memory then attempts external `browser_navigate`, asserts `waiting_approval`, pending Approval card, `tainted_egress_requires_approval` audit entry and Chinese Sentinel audit UI, then denies and asserts completion.
  - `feature.per_run_proxy_taint_isolation` drives two real concurrent Runs through the running Control Plane's own `SentinelProxy` via real `sandbox_run_command` egress: Run A reads private Memory (becoming tainted) and runs a Node HTTP client that sends its per-Run `Proxy-Authorization` credential from `HTTP_PROXY` to `/verify-proxy-a`, producing a pending `sentinel_proxy` Approval attributed to `runId: A` with `tainted_egress_requires_approval`; while Run A stays active, clean Run B runs the same kind of command to `/verify-proxy-b` under an explicit allow policy and gets `200 OK` attributed to `runId: B` with `rule_allow_matched`; approving Run A through `/api/approvals/:id/decision` completes both Runs with `STATUS:200` shell output, strips `Proxy-Authorization` and `x-muse-run-id` before the upstream fixture server, and leaks no token material into steps, audit, or logs.
  - `feature.drawer_email_detail_view` opens the Right Drawer Email tab, proves the disconnected Gmail empty state with refresh/settings controls, serves a seeded inbox plus full sanitized message detail over route interception, verifies `email-detail-body` renders the full sanitized body with `email-detail-redacted-notice`, returns to the list on Back, and proves Discuss and Draft reply prompts carry the full sanitized body text with zero page/console errors.
  - `feature.prompt_injection_taint_guard` drives a fresh Run (never calling Memory or System File tools) through the running Control Plane + isolated Sandbox against the fixture `/injected-article` page: `browser_navigate` -> `browser_read` fences `<untrusted_tool_output tool="browser_read" ...>` output in both the Run step and model tool message, records a `source: "security"` `prompt_injection_detected` audit entry, taints the Run so the next external `browser_navigate` enters `waiting_approval` with `prompt_injection_egress_requires_approval`, verifies both Chinese audit reasons and the pending approval card in Sentinel UI, and denies through `approval-deny-toggle` / `approval-deny-submit` to complete the Run.
  - `feature.prompt_injection_proxy_egress_guard` drives a fresh injection-only Run (no Memory or System File tools) whose single `browser_navigate` to `/injected-article` immediately records a `source: "security"` `prompt_injection_detected` audit entry and fences the step/model output with `<untrusted_tool_output tool="browser_navigate" prompt_injection_detected="true" ...>`; the next `sandbox_run_command` sends a browser-like-header Node HTTP request through the live Control Plane `SentinelProxy` to `/verify-pi-proxy-egress` under the default public-GET rule, pauses with a pending `sentinel_proxy` Approval and `prompt_injection_egress_requires_approval` audit entry (host `127.0.0.1`, no `tainted_egress_requires_approval`), renders the Chinese Sentinel warning copy and Muse approval card with zero `Phoenix` branding, then denies through `approval-deny-toggle` -> `approval-deny-feedback` -> `approval-deny-submit`, asserts the sandbox command finishes with `STATUS:403` / `SENTINEL_DENIED`, the upstream fixture path receives zero hits, and the Run completes cleanly.
  - `feature.document_editor_outline_navigation` opens fullscreen `/?file=HEARTBEAT.md` after saving a Markdown document containing H1/H2/H3 headings plus a fenced code block with `# fake-code-comment` / `## fake nested comment`, clicks `document-toggle-outline`, verifies `document-outline-popover` renders only the four real headings as `document-outline-item` entries with levels `1,2,3,2` (excluding fenced code comments), jumps to `Verification`, verifies the popover closes cleanly, the matching `h2` is focused (`tabindex="-1"`) and scrolled into view inside `main-scroll`, restores `HEARTBEAT.md`, and keeps `pageErrors.length === 0 && consoleErrors.length === 0`.
  - `feature.drawer_calendar_agenda_view` opens Right Drawer Tab 3, switches the `SegmentedControl` to Calendar (`drawer-tools-tab-calendar`), proves the `calendar-agenda-disconnected` empty state, intercepts `**/api/connectors/calendar/events*` with sanitized events including `redacted: true` + `redactionNotice`, verifies agenda list, detail description/notice/attendees, Back navigation, and Discuss + Prepare agenda prompts posted to `/api/threads/main/messages` with zero page/console errors.
  - `feature.document_editor_fullscreen` opens `/?file=HEARTBEAT.md`, verifies the 60px header, `document-toggle-side-chat` opens a 378px static side chat quoting the file, closes without dismissing the editor, and opens the document menu.
  - `feature.document_editor_selection_discuss` selects real text inside `document-editor-content`, clicks `document-selection-discuss`, verifies the 378px docked discussion opens with the selected excerpt in the quote banner, and proves the first sent turn carries the quoted context.
- `screenshots/01-auth-setup.png` through `screenshots/28-english-locale-parity.png` (feed/ideas/goals dock proofs at `07`–`09`; live a11y/approval/tabs/dock/editor/shadow/selection/email proofs at `13`–`22`; prompt-injection audit, calendar agenda, prompt-injection proxy guard, document outline, Sentinel security filter and English locale parity proofs at `23`–`28`)
- `control-plane.log` and `sandbox.log`: stdout/stderr of the verified build

Proof standard:
- Exercise real UI controls (never call internal setters or bypass setup forms).
- Inspect screenshots and `report.json` directly before claiming parity.
- Reference the exact `.cache/verify-muse/<runId>/report.json` path in `.scratch/<feature>/decisions.tsv`.

## Guardrails

`pnpm run check:guardrails` enforces `[verify-console]` on the zero-error gate, `[verify-live-proxy]` on the running Control Plane `SentinelProxy` proof, `[verify-email-detail]` on the sanitized Gmail full-body journey, `[verify-prompt-injection]` on the `/injected-article` -> `prompt_injection_detected` -> `prompt_injection_egress_requires_approval` journey, `[verify-proxy-injection]` on the injection-only live `SentinelProxy` `/verify-pi-proxy-egress` denial proof, `[verify-document-outline]` on the DocumentEditor outline popover navigation proof, `[verify-calendar-agenda]` on the `**/api/connectors/calendar/events*` Calendar drawer journey, `[verify-sentinel-filter]` on the Sentinel posture summary/security/reason filter journey, `[verify-en-locale]` on the real English locale parity and `document-word-stats` proof, and `[docs-current-state]` on this skill's docs; Web journeys are covered by `[isolation]`, `[shadcn-spinner]`, `[shadcn-backdrop]`, `[shadcn-checkbox]`, `[shadcn-field-group]`, `[escape-html]`, `[shadcn-tabs]`, and `[shadcn-dialog]`; Sentinel journeys by `[sentinel-proxy]`, `[sentinel-per-run-proxy]`, `[sentinel-loopback]`, `[sentinel-prompt-injection]`, `[calendar-agenda]`, and `[gmail-sanitize]` in `scripts/loop/check-guardrails.mjs`.

## Cleanup

`scripts/verify-muse.mjs` kills only the exact `child.pid` it spawned for Control Plane and Sandbox (`SIGTERM`, fallback `SIGKILL`), closes its local fixture server, and removes `_disposable-data`. It NEVER kills by process name and NEVER deletes `report.json`, `screenshots/`, or logs.

## Helpers

- `scripts/verify-muse.mjs` (`pnpm run verify:muse`)
- `scripts/loop/check-guardrails.mjs` (`pnpm run check:guardrails`)
- `scripts/loop/verify-traceability.mjs` (`pnpm run check:traceability`)
