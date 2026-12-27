# Ticket #05: Fail-Closed Proxy Default & Real Control-Plane SentinelProxy + Gmail Full-Body Live Verification

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/writing-for-agents/SKILL.md

## Context

The v7 independent Spec audit highlighted two high-value fidelity & hardening upgrades needed to make our security invariants and live proof airtight:
1. `packages/control-plane/src/sentinel/proxy-run-auth.ts`: when `resolveActiveRunId` is omitted by a `SentinelProxy` caller, `resolveProxyRunId()` still falls back to trusting `LEGACY_RUN_ID_HEADER` (`x-muse-run-id`). Security boundaries should fail closed by default—never trusting `x-muse-run-id` unless explicitly opted in for legacy compatibility tests.
2. `scripts/verify-muse.mjs`:
   - `feature.per_run_proxy_taint_isolation` currently instantiates a *second* in-process `SentinelProxy` over the SQLite database instead of hitting the **running Control Plane process's own `SentinelProxy`** via real **`sandbox_run_command`** egress!
   - `feature.drawer_email_detail_view` should also verify the new Ticket #02 full sanitized email detail flow (`GET /api/connectors/gmail/messages/:messageId`, `email-detail-body`, `email-detail-redacted-notice`, and sanitized prompt handoff to Discuss & Draft Reply).

## Implementation Scope

1. **Make `SentinelProxy` Fail-Closed by Default (`packages/control-plane/src/sentinel/proxy-run-auth.ts`, `proxy.ts`, `scripts/loop/check-guardrails.mjs`)**
   - Update `resolveProxyRunId()` so that when neither a valid per-Run `Proxy-Authorization` token nor `resolveActiveRunId` resolves a Run, it returns `null` (fail closed) by default instead of trusting `x-muse-run-id`!
   - If any existing legacy unit test explicitly exercises `x-muse-run-id` without `resolveActiveRunId`, either migrate it to wire `resolveActiveRunId` / per-Run token OR require an explicit opt-in flag (e.g. `allowLegacyHeaderFallback?: boolean` defaulting to `false`, never set in production `app.ts`).
   - Update `[sentinel-proxy]` / `[sentinel-per-run-proxy]` in `scripts/loop/check-guardrails.mjs` so that production never enables legacy header fallback and `x-muse-run-id` stripping + `isRunActive()` validation remain enforced.
   - Add unit tests in `packages/control-plane/test/ticket01-v7-per-run-proxy.test.ts` proving that a `SentinelProxy` constructed without `resolveActiveRunId` ignores a spoofed `x-muse-run-id` header by default.
2. **Upgrade `scripts/verify-muse.mjs` to True End-to-End Live Control-Plane Proxy & Gmail Full-Body Proof**
   - In `scripts/verify-muse.mjs`:
     - Allocate an ephemeral port for the running Control Plane's own `SentinelProxy` (`MUSE_SENTINEL_PROXY_HOST=127.0.0.1`, `MUSE_SENTINEL_PROXY_PORT=<port>`), and pass `HTTP_PROXY=http://127.0.0.1:<port>` (and `HTTPS_PROXY=http://127.0.0.1:<port>`) + `NO_PROXY=127.0.0.1,localhost`? WAIT—careful! If `NO_PROXY` contains `127.0.0.1`, `curl`/Node won't proxy local test target URLs! Instead, start the Sandbox with `HTTP_PROXY=http://127.0.0.1:<sentinelProxyPort>` and `NO_PROXY=` (empty), OR proxy requests to a local upstream test host (e.g. `http://verify-proxy.test:<port>` resolved or via `http://127.0.0.1:<upstreamPort>` with empty `NO_PROXY`, while ensuring Control Plane -> Sandbox RPC runs in Control Plane which does NOT have `HTTP_PROXY` set!).
     - Ensure Sandbox startup and browser navigation (`feature.sandbox_a11y_snapshot` / `feature.control_plane_sandbox_a11y` / `feature.shadow_dom_a11y_redaction`) continue working smoothly (note: `browser.ts` uses `proxyFromEnvironment()`, so either allow loopback fixture host in Sentinel policy or pass `MUSE_SANDBOX_PROXY_BYPASS` / add a narrow allow policy for the local fixture port when needed—keep all 25 checks green!).
     - Upgrade `feature.per_run_proxy_taint_isolation` to remove the standalone second `SentinelProxy` instance completely! Drive **two real concurrent Runs** on the live Control Plane via the deterministic fixture model provider:
       - **Run A** reads a sensitive Memory entry (becoming genuinely tainted in Control Plane) and invokes real **`sandbox_run_command`** (running a small `node` HTTP client using `process.env.HTTP_PROXY`, which Sandbox received with Run A's cryptographic per-Run `proxyAuth` token!) to fetch `/verify-proxy-a` on the upstream test server -> intercepted by the **live Control Plane's own `SentinelProxy`**, producing a pending `http` approval with `runId === runAId` and `reasonCode === "tainted_egress_requires_approval"`.
       - While Run A is paused waiting for Owner approval, **Run B** (clean, untainted) invokes real **`sandbox_run_command`** to fetch `/verify-proxy-b` (covered by an explicit allow policy) -> forwarded immediately by the **live Control Plane's own `SentinelProxy`** with `200 OK`, audit `runId === runBId`, and **zero** `Proxy-Authorization` or `x-muse-run-id` reaching the upstream server, and **zero** token leakage in shell output or audit logs!
       - Approve Run A's pending proxy approval via `/api/approvals/:id/decision` -> Run A's `sandbox_run_command` completes with `200 OK` and Run A finishes `completed`!
     - Upgrade `feature.drawer_email_detail_view` to also route `/api/connectors/gmail/messages/*` returning a full sanitized body with `redacted: true` and `redactionNotice`, asserting `email-detail-body`, `email-detail-redacted-notice`, `email-detail-back`, `email-detail-discuss` (including the full body text in the prompt), and `email-detail-draft-reply` (including the full body text in the prompt).
   - Keep `runtime.no_page_errors` strict (`pageErrors.length === 0 && consoleErrors.length === 0`) and all 25/25 live checks green!
3. **Update `.agents/skills/verify-muse/` Current-State Docs**
   - Update `.agents/skills/verify-muse/SKILL.md` and relevant feature guides under `.agents/skills/verify-muse/features/` describing the live Control-Plane `SentinelProxy` + `sandbox_run_command` proof and sanitized full-body email reader without ticket-changelog wording (`[docs-current-state]`).

## Acceptance Criteria

- [x] `resolveProxyRunId()` fails closed (`null`) by default when no valid per-Run proxy token and no `resolveActiveRunId` are supplied; `x-muse-run-id` is never trusted by default, verified by unit tests and guardrails.
- [x] `scripts/verify-muse.mjs` no longer creates a standalone second `SentinelProxy`; `feature.per_run_proxy_taint_isolation` executes real concurrent `sandbox_run_command` egress for tainted Run A and clean Run B through the **running Control Plane's own `SentinelProxy`**, verifying per-Run audit attribution, approval blocking/resumption, header stripping, and zero token leaks.
- [x] `feature.drawer_email_detail_view` verifies full sanitized body rendering (`email-detail-body`), redaction notice (`email-detail-redacted-notice`), Back, Discuss, and Draft Reply end-to-end with `pageErrors = 0` and `consoleErrors = 0`.
- [x] `pnpm build && pnpm run verify:muse` passes all **25/25** live checks with `pageErrors = 0` and `consoleErrors = 0`.
- [x] `.agents/skills/verify-muse/` docs stay accurate and pass `[docs-current-state]`.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `pnpm run check:guardrails`, and `pnpm run check:traceability` pass cleanly.

## Resolution
- [2026-12-27T11:09:58.515Z] Integrated at 5cffe3c via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
