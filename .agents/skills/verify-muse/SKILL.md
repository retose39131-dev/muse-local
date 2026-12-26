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
- Settings journey: `data-testid="rail-menu"`, `data-testid="rail-menu-settings"`, `data-testid="settings-nav-permissions"`, `data-testid="permissions-group-connectors"`, `data-testid="permissions-new-tool-policy"`, `data-testid="audit-entry"`
- ARIA roles (`role="dialog"`, `role="menu"`, `role="tab"`, `aria-label`)

## Evidence

Every run writes durable proof artifacts under `.cache/verify-muse/<runId>/`:
- `report.json`: pass/fail predicates, measured geometry, live `evidence.sandboxA11y` / `evidence.sentinelZhAudit`, page/console errors
- `screenshots/01-auth-setup.png` … `12-sentinel-audit-zh.png`
- `control-plane.log` and `sandbox.log`: stdout/stderr of the verified build

Proof standard:
- Exercise real UI controls (never call internal setters or bypass setup forms).
- Inspect screenshots and `report.json` directly before claiming parity.
- Reference the exact `.cache/verify-muse/<runId>/report.json` path in `.scratch/muse-bootstrap-v5/decisions.tsv`.

## Cleanup

`scripts/verify-muse.mjs` kills only the exact `child.pid` it spawned for Control Plane and Sandbox (`SIGTERM`, fallback `SIGKILL`), closes its local fixture server, and removes `_disposable-data`. It NEVER kills by process name and NEVER deletes `report.json`, `screenshots/`, or logs.

## Helpers

- `scripts/verify-muse.mjs` (`pnpm run verify:muse`)
- `scripts/loop/check-guardrails.mjs` (`pnpm run check:guardrails`)
- `scripts/loop/verify-traceability.mjs` (`pnpm run check:traceability`)
