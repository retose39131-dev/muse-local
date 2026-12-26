# Security and Sentinel

Verifies Sentinel Chinese audit reasons, sensitive write protections, email OTP filtering, Run-level Tainted Egress downgrade, and Sandbox A11y Tree password redaction.

## Sub-features

- `sentinel.zh_audit`: Settings -> 权限 -> 审计日志 renders Simplified Chinese reasons instead of `Default: ...` English strings.
- `sentinel.otp_filter`: Email connector read paths redact OTP codes and password-reset / magic links.
- `sentinel.tainted_egress`: After a Run reads private Memory, protected System Files, or email, non-whitelisted outbound requests downgrade to `Ask`.
- `sandbox.a11y_ref`: Sandbox browser returns Accessibility Tree refs (`[ref=eN]`) and masks `input[type="password"]` values.

## How to get to it (user POV)

- Open Settings (`⌘,`) -> `权限` -> `审计日志` to inspect Sentinel decisions.
- Trigger browser and connector tools via Control Plane Runs and inspect Approval cards + audit log rows.

## Driving it with vitest and verify-muse

Preconditions: workspace built via `pnpm build`.

- Run Control Plane security suite: `pnpm --filter @muse/control-plane test` -> Sentinel policy, approval, OTP filter, and tainted egress tests pass.
- Run Sandbox browser suite: `pnpm --filter @muse/sandbox test` -> A11y Tree snapshot, ref click/fill, password masking, and Takeover hard-lock tests pass.
- Run Web browser tests: `pnpm test:browser` -> Settings permissions and audit log localization pass in real Chromium.

## Gotchas

- Never test credential or OTP behavior against a real Owner Gmail account; always use deterministic local HTTP fixtures in tests.
- Never allow `Always allow` on `Sensitive Write` actions (`credential_fill`, `protected_system_file`, `email_send`, `payment_submit`, `destructive_delete`).
