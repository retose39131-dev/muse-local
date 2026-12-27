# Ticket #01: Per-Run Proxy Auth Attribution & Shadow DOM / aria-labelledby A11y Redaction

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

In v6, `SentinelProxy` closed client-header spoofing by ignoring untrusted `x-muse-run-id` and falling back to `resolveProxyActiveRunId()`, which selects any tainted active Run when multiple Runs execute concurrently. While fail-closed, concurrent Runs sharing the proxy port cannot be attributed precisely: a clean Run B issuing `sandbox_run_command` egress while Run A is tainted gets attributed to Run A and wrongly downgraded. Meanwhile, Sandbox `packages/sandbox/src/a11y.ts` only scans top-level `document.querySelectorAll(selector)` and ignores open Shadow DOM roots and `aria-labelledby` label text, risking plaintext leakage on Web Component login/OTP pages.

## Architecture & Module Boundaries

1. **Per-Run Proxy Auth Registry (`packages/control-plane/src/sentinel/proxy-run-auth.ts`, new module)**
   - Implement a focused deep module (e.g. `SentinelRunProxyAuth` / `ProxyRunAuthRegistry`) that mints cryptographically random per-Run proxy tokens (`randomBytes(24).toString("base64url")`), maps `token -> runId` (and `runId -> token`), revokes tokens when a Run finishes or aborts, and parses HTTP `Proxy-Authorization: Basic ...` headers (username `muse`, password `<token>`).
   - Provide a helper `resolveRunIdFromProxyAuth(headers, isRunActive)` using constant-time lookup/validation and returning `null` if missing, malformed, revoked, or `!isRunActive(runId)`.
   - Never log, persist in audit params, or echo per-Run proxy tokens in errors/stdout.
2. **Wire Per-Run Proxy Auth across `SentinelProxy` & `Sandbox` shell execution**
   - Keep `packages/control-plane/src/sentinel/proxy.ts` within its current ratchet limit (`<= 1581` lines) by putting token registry & Basic-auth parsing in `proxy-run-auth.ts` and keeping `proxy.ts` changes minimal (full `proxy.ts` decomposition happens in Ticket #03).
   - In `SentinelProxy.resolveRunId()`:
     1. First attempt `resolveRunIdFromProxyAuth(input.headers, (id) => this.sentinel.isRunActive(id))`. If valid and active, return that exact `runId`.
     2. Otherwise, retain the existing fail-closed `resolveActiveRunId` fallback (and preserve `x-muse-run-id` stripping and `Proxy-Authorization` hop-by-hop stripping so neither header ever reaches upstream servers).
   - Also validate `Proxy-Authorization` on HTTPS `CONNECT` requests (`handleConnect`) so both HTTP proxy requests and HTTPS MITM/tunnel requests carry accurate per-Run attribution into `evaluateForRun()` and audit records.
   - Extend `SandboxShellOptions` (`@muse/shared`, `packages/control-plane/src/sandbox/client.ts`, `packages/sandbox/src/workspace.ts`, `packages/sandbox/src/app.ts`) with an optional `proxyAuth?: { username: string; password: string }`.
   - In `SandboxWorkspace.runShell()`, if `options.proxyAuth` is provided, rewrite ONLY already-configured `HTTP_PROXY` / `http_proxy` / `HTTPS_PROXY` / `https_proxy` environment URLs for that spawned child process to embed `username:password@` (preserving host/port/protocol). Never create a proxy URL if none is configured, never allow overriding proxy host/port, and scrub the token from any error messages.
   - In `ControlPlane` (`app.ts`, `ChatOrchestrator`, `ToolExecutionService`, `createSandboxAgentTools`), mint a per-Run proxy token when a Run starts (or lazily via `sentinel.issueRunProxyToken(runId)`), pass it into `sandbox_run_command` execution for that Run, and revoke it cleanly in `finally`/terminal cleanup.
3. **Shadow DOM & `aria-labelledby` Sensitive Field Redaction (`packages/sandbox/src/a11y.ts`)**
   - Upgrade `collectSensitivePageInfo(page)` so the single `page.evaluate(...)` round trip:
     1. Recursively traverses `document` AND every open `element.shadowRoot` (depth-bounded to prevent cycles) to collect all sensitive elements matching `SENSITIVE_FIELD_SELECTOR`.
     2. Resolves `aria-labelledby` space-separated IDs within the element's `getRootNode()` (ShadowRoot or Document) AND inspects associated `<label>` elements, `aria-label`, `placeholder`, `name`, `id`, and parent/sibling label text when matching password/passcode/otp/secret/token semantics.
     3. Collects plaintext values from sensitive inputs inside Shadow DOM roots (including custom inputs with `type="password"`, `autocomplete="one-time-code"`, `autocomplete="current-password"`, `data-sensitive`, or `aria-labelledby` pointing to password/OTP/token/secret labels) so both the A11y tree YAML and DOM fallback redact them to `[redacted]`.
   - Also ensure `captureDomA11yNodes()` traverses open `shadowRoot` trees so Shadow DOM controls remain visible in the fallback A11y snapshot while still redacting sensitive values.
4. **Encode Structural Guardrail (`scripts/loop/check-guardrails.mjs`)**
   - Add a `[sentinel-per-run-proxy]` check verifying that `packages/control-plane/src/sentinel` strips `proxy-authorization` (hop-by-hop) and validates per-Run proxy tokens through `isRunActive()`.

## Acceptance Criteria

- [x] New `packages/control-plane/src/sentinel/proxy-run-auth.ts` mints, resolves, and revokes cryptographic per-Run proxy tokens without leaking tokens into audit logs or errors.
- [x] `SentinelProxy` prioritizes verified active per-Run `Proxy-Authorization` tokens on both HTTP requests and HTTPS `CONNECT` requests, strips `Proxy-Authorization` and `x-muse-run-id` before forwarding upstream, and falls back fail-closed to `resolveActiveRunId` when no valid token is supplied.
- [x] Concurrent Runs isolation works end-to-end: when Run A is tainted and Run B is untainted, HTTP/HTTPS proxy requests carrying Run A's token trigger `tainted_egress_requires_approval` attributed to `runId: A`, while concurrent requests carrying Run B's token follow normal policy attributed to `runId: B`; forged/revoked tokens cannot impersonate Run B and fall back fail-closed.
- [x] `sandbox_run_command` passes the active Run's `proxyAuth` token through `SandboxClient` to `SandboxWorkspace.runShell()`, which injects credentials only into existing `HTTP_PROXY`/`HTTPS_PROXY` env vars for that child process and revokes the token when the Run completes/stops.
- [x] `packages/sandbox/src/a11y.ts` traverses open Shadow DOM roots and resolves `aria-labelledby` references in a single `page.evaluate()` round trip, redacting sensitive values to `[redacted]` in both public ariaSnapshot and DOM fallback modes.
- [x] `scripts/loop/check-guardrails.mjs` encodes `[sentinel-per-run-proxy]` and passes alongside `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, and `pnpm run check:traceability`.
- [x] Behavior-first TDD tests cover: (a) concurrent tainted vs clean Run proxy isolation + revoked/forged token fail-closed fallback + header stripping (`packages/control-plane/test/ticket01-v7-per-run-proxy.test.ts`), (b) `SandboxWorkspace.runShell` proxy env credential injection without overriding proxy host (`packages/sandbox/test/workspace-proxy-auth.test.ts`), and (c) Shadow DOM + `aria-labelledby` password/OTP redaction (`packages/sandbox/test/browser-a11y.test.ts`).

## Resolution
- [2026-12-27T05:04:48.520Z] Integrated at 50449c6 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
