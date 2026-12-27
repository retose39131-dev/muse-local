# Security and Sentinel

Verifies Sentinel Chinese audit reasons, sensitive write protections, email OTP filtering, Run-level Tainted Egress downgrade, and Sandbox A11y Tree snapshot / ref interaction with password redaction.

## Sub-features

- `sentinel.zh_audit`: A live denied proxy request appears in the Sentinel audit stream rendered in Simplified Chinese (`拒绝规则“…”已命中`) with no `Default:` or `Deny rule` English leakage.
- `sentinel.otp_filter`: Email connector read paths redact OTP codes and password-reset / magic links (covered by `packages/control-plane/test/ticket03-sentinel-defense.test.ts`).
- `sentinel.tainted_egress`: After a Run reads private Memory, protected System Files, or email, non-whitelisted outbound requests downgrade to `Ask` (covered by Control Plane tests).
- `sandbox.a11y_ref`: A real Sandbox returns Accessibility Tree snapshots with stable `[ref=eN]` handles, accepts ref-based `browser.fill`, keeps password / one-time-code values as `[redacted]`, and never leaks the secret in snapshot JSON or text.
- `control_plane.sandbox_a11y` (`feature.control_plane_sandbox_a11y`): Control Plane `/api/sandbox/health` is online and a real Run (via deterministic OpenAI-compatible fixture provider) executes `browser_navigate` + `browser_snapshot` through the Control Plane tool layer; step output has `[ref=eN]` handles and `[redacted]` password/OTP values without leaking fixtures.
- `sandbox.shadow_dom_a11y` (`feature.shadow_dom_a11y_redaction`): the live Control Plane browser pipeline opens `/shadow-login` (open Shadow DOM custom element whose inputs are named via `aria-labelledby` Password / One-time code / API token) and proves the snapshot returns `[redacted]` with all plaintext secrets absent.
- `sentinel.per_run_proxy_isolation` (`feature.per_run_proxy_taint_isolation`): two real concurrent Runs exercise `sandbox_run_command` egress through the running Control Plane's own `SentinelProxy` using the per-Run `Proxy-Authorization` credentials embedded in the Sandbox `HTTP_PROXY`; tainted Run A (which read private Memory) gets a pending `sentinel_proxy` approval with `tainted_egress_requires_approval` attributed to Run A, clean Run B succeeds under an allow policy attributed to Run B with `rule_allow_matched`, approving Run A via `/api/approvals/:id/decision` completes both Runs, and the upstream fixture server receives neither `Proxy-Authorization` nor `x-muse-run-id`.
- `sentinel.tainted_egress_approval` (`feature.tainted_egress_approval`): a Run reads private Memory then requests external `browser_navigate`, enters `waiting_approval`, surfaces a pending `approval-card` and `tainted_egress_requires_approval` audit entry, renders the Chinese reasoning (`任务已读取私密数据…需要主人审批`) through the Sentinel UI, denies via `/api/approvals/:id/decision`, and completes after the denial.
- `runtime.no_page_errors`: strictly asserts both `pageErrors.length === 0` and `consoleErrors.length === 0`; any console error fails the live probe.

## How to get to it (user POV)

- Open Settings from the viewport menu (`rail-menu` → `rail-menu-settings`) → `权限` → `连接器` → `新建策略`; the policy editor renders the Sentinel audit stream and approval history. (There is no direct `权限 → 审计日志` tab; the audit stream lives in `SentinelView` opened from policy management.)
- Trigger browser and connector tools via Control Plane Runs and inspect Approval cards + audit log rows.
- For the A11y snapshot live path, `verify-muse` drives the Sandbox RPC `browser.navigate` → `browser.snapshot` → `browser.fill` against a local `/login` fixture page.

## Driving it with verify-muse and tests

Preconditions: workspace built via `pnpm build`.

- Run live probe: `pnpm run verify:muse` -> inspect `feature.sandbox_health`, `doctor.sandbox_running`, `feature.sandbox_a11y_snapshot`, `feature.control_plane_sandbox_a11y`, `feature.shadow_dom_a11y_redaction`, `feature.per_run_proxy_taint_isolation`, `feature.tainted_egress_approval`, `feature.sentinel_zh_audit`, and `runtime.no_page_errors` in `report.json`; inspect `evidence.sandboxA11y`, `evidence.controlPlaneA11y`, `evidence.shadowDomA11y`, `evidence.perRunProxyIsolation`, `evidence.taintedEgress`, `evidence.sentinelZhAudit`, and `screenshots/12-sentinel-audit-zh.png`, `13-control-plane-a11y.png`, `14-tainted-egress-approval.png`, `20-shadow-dom-a11y.png`.
- Run Control Plane security suite: `pnpm --filter @muse/control-plane test` -> Sentinel policy, approval, OTP filter, Tainted Egress, and browser tool tests pass.
- Run Sandbox browser suite: `pnpm --filter @muse/sandbox test` -> A11y Tree snapshot, ref click/fill, password masking, and Takeover hard-lock tests pass.
- Run Web browser tests: `pnpm test:browser` -> Settings permissions and audit log localization pass in real Chromium.

## Gotchas

- Never test credential or OTP behavior against a real Owner Gmail account; always use deterministic local HTTP fixtures in tests.
- Never allow `Always allow` on `Sensitive Write` actions (`credential_fill`, `protected_system_file`, `email_send`, `payment_submit`, `destructive_delete`).
- The `verify-muse` Sentinel check creates a disposable `deny` policy for `audit-verify.example`, sends one request through the isolated Sentinel proxy (expects HTTP `403`), and inspects the live audit entry; it never performs real network egress.
- The `verify-muse` Sandbox check passes the discovered Chromium executable via `MUSE_CHROMIUM_BIN`; its fixture page contains fake secrets (`hunter2-secret`, `777111`) that must stay redacted.
- `feature.control_plane_sandbox_a11y` and `feature.tainted_egress_approval` configure a disposable custom OpenAI-compatible fixture provider on the harness fixture server; the fixture returns scripted tool calls/turns over SSE and never sends real external traffic or credentials.
- The live fixture provider is configured with `autoExtract: false`; keep Memory auto-extraction disabled during the run so background model calls cannot pollute deterministic turns.
- `feature.per_run_proxy_taint_isolation` runs entirely against the live Control Plane process: the Sandbox is started with `HTTP_PROXY`/`HTTPS_PROXY` pointing to the Control Plane's `MUSE_SENTINEL_PROXY_PORT` while the Control Plane itself has proxy variables stripped so model-fixture and Sandbox RPC calls stay direct. Run A reads private Memory, then its `sandbox_run_command` Node HTTP client sends browser-like headers and its per-Run proxy credential to `/verify-proxy-a`; Run B does the same for `/verify-proxy-b` under the seeded allow policy while Run A is still active; the pending proxy approval is approved through `/api/approvals/:id/decision`. Browser staging probes also route through the live proxy, so fixture pages rely on the default browser `GET` allow decision. Never reintroduce a standalone in-harness `SentinelProxy` or open a second SQLite handle for proxy proof; the `/shadow-login` fixture secrets must stay absent from live step output and `report.json` evidence.
