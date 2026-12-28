# Muse Local Verification Map

Maintained user-facing verification map for **Muse Local**. Read this index before driving the app, then follow the relevant feature recipe.

## Baseline preconditions

- Run `pnpm build` first so `packages/control-plane/dist/index.js`, `packages/sandbox/dist/index.js`, and `packages/web/dist` reflect HEAD.
- Never connect to Chrome CDP `9333` or mutate an already running `http://127.0.0.1:8787` Owner instance.
- All automated live runs use ephemeral ports + disposable data dirs under `.cache/verify-muse/<runId>/`.
- Keep proof artifacts (`report.json`, `screenshots/*.png`, `control-plane.log`, `sandbox.log`) after teardown.

## Proof conventions

- Desktop parity viewport: `1440 × 710` (matches `.scratch/muse-live-audit/screenshots/`).
- Mobile parity viewport: `390 × 844` (zero horizontal overflow).
- Check both Light (`rgb(252, 252, 252)`) and Dark (`rgb(17, 17, 18)`) surfaces.
- Every UI assertion checks real rendered DOM, ARIA roles, computed styles, and persistent side effects.

## Features

- [Main Chat & Right Status Drawer](./main-chat-and-drawer.md) covers Owner setup, Main Chat geometry, 360px Right Status Drawer flex reflow, identity cards, Radix drawer tab accessibility (`feature.drawer_tabs_a11y`), the Email tab disconnected state and inline detail reader (`feature.drawer_email_detail_view`), the Calendar agenda switcher/list/detail/Discuss/Prepare journey (`feature.drawer_calendar_agenda_view`), ⌘K Chinese localization, the fullscreen DocumentEditor live Markdown outline popover (`feature.document_editor_outline_navigation`), `document-word-stats`, and the real English locale parity journey across Main Chat, System Files Library, DocumentEditor and Sentinel (`feature.english_locale_zero_cjk_leak`).
- [Security & Sentinel](./security-and-sentinel.md) covers Sentinel Chinese audit reasons, OTP filtering, Control Plane tool-layer A11y snapshots (`feature.control_plane_sandbox_a11y`), Shadow DOM + `aria-labelledby` redaction (`feature.shadow_dom_a11y_redaction`), live Control Plane `SentinelProxy` per-Run `Proxy-Authorization` isolation through `sandbox_run_command` (`feature.per_run_proxy_taint_isolation`), Tainted Egress approvals (`feature.tainted_egress_approval`), indirect prompt-injection detection/fencing/taint escalation with real UI denial (`feature.prompt_injection_taint_guard`), prompt-injection-only live `SentinelProxy` egress escalation and real ApprovalCard denial (`feature.prompt_injection_proxy_egress_guard`), the zero-side-effect Sentinel Policy Dry-Run Simulator (`feature.sentinel_policy_simulator`) through `sentinel-simulator-panel`, `sentinel-simulate-kind`, `sentinel-simulate-target`, `sentinel-simulate-method`, `sentinel-simulate-path`, `sentinel-simulate-taint`, `sentinel-simulate-submit`, `sentinel-simulate-result`, `sentinel-simulate-effect`, `sentinel-simulate-source`, and `sentinel-simulate-reason`, the Sentinel audit posture summary and source/reason filter journey (`feature.sentinel_security_audit_filter`) through `sentinel-audit-summary`, `audit-summary-security`, `audit-filter-source`, `audit-filter-reason`, `audit-source-security-badge`, `audit-apply-filters`, and `audit-reset-filters`, the English-locale Sentinel reason labels, comma-joined category delimiters, and `approval-history-item` relative-time proof with `zh-CN` restore (`feature.bilingual_audit_and_relative_time`), and strict zero-console-error gating.
- [Visual Parity Audit](./visual-parity-audit.md) covers side-by-side verification against `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md`, including the 378px docked discussion pane across Feed / Ideas / Goals, `feature.docked_discussion_ignore_quote`, the fullscreen DocumentEditor side chat (`feature.document_editor_fullscreen`), live Markdown outline navigation (`feature.document_editor_outline_navigation`), `document-word-stats` and English locale parity (`feature.english_locale_zero_cjk_leak`), and text-selection quoting into the docked discussion (`feature.document_editor_selection_discuss`).

`scripts/verify-muse.mjs` records 33 live checks in total, with `runtime.no_page_errors` asserting zero browser page errors and zero console errors. Proof screenshots run from `screenshots/01-auth-setup.png` through `screenshots/30-bilingual-sentinel-english.png`, including `27-sentinel-security-filter.png`, `28-english-locale-parity.png`, `29-sentinel-policy-simulator.png`, and `30-bilingual-sentinel-english.png`.
