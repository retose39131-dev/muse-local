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

- [Main Chat & Right Status Drawer](./main-chat-and-drawer.md) covers Owner setup, Main Chat geometry, 360px Right Status Drawer flex reflow, identity cards, Radix drawer tab accessibility (`feature.drawer_tabs_a11y`), and ⌘K Chinese localization.
- [Security & Sentinel](./security-and-sentinel.md) covers Sentinel Chinese audit reasons, OTP filtering, Control Plane tool-layer A11y snapshots (`feature.control_plane_sandbox_a11y`), Tainted Egress approvals (`feature.tainted_egress_approval`), and strict zero-console-error gating.
- [Visual Parity Audit](./visual-parity-audit.md) covers side-by-side verification against `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md`, including the 378px docked discussion pane across Feed / Ideas / Goals, `feature.docked_discussion_ignore_quote`, and the fullscreen DocumentEditor side chat (`feature.document_editor_fullscreen`).
