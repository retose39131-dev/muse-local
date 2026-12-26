# 01: Sentinel 纵深防护全链路闭环与 Sandbox A11y 批量采集优化

**What to build:** 修复 v5 跨模型终审暴露的安全纵深缺口与浏览器快照瓶颈：将 Run 级污点追踪（Tainted Egress）持久化到 SQLite 并真实打通 `SentinelProxy`（HTTP/MITM HTTPS/CONNECT）与 `browser_navigate` 工具出站；统一 `tainted_egress_requires_approval` 为英文规范模板 + Web 简体中文翻译并在护栏中锁死；增强邮件 OTP 脱敏规则与多封汇总 notice；重构 `packages/sandbox/src/a11y.ts` 摆脱未公开 API 静默吞错与 O(N) IPC 逐节点 `evaluate`。

**Blocked by:** None (can start immediately)

**Status:** resolved

**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/domain-modeling/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-test-behavior-not-implementation/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [x] **Run 级污点 SQLite 持久化**：新增 Drizzle migration（`0028_run_taint.sql`）与 `run_taints` 表定义，`RunTaintService` 支持持久化写入/读取/清除（构造时可选注入 `db`，无 `db` 时保持内存兼容），Control Plane 重启后同一 `runId` 的污点状态与来源（`sources`）完整保留。
- [x] **SentinelProxy 真实透传 `runId` 与 `runTainted`**：为 `SentinelProxy` 增加活跃 `runId` 解析能力（支持受控请求头 `x-muse-run-id` 或 `resolveActiveRunId` 回调，在 `app.ts` 接入当前活跃 Run / `RunTaintService`），在 HTTP/MITM HTTPS（`handleHttpRequest`）与 CONNECT（`handleConnect`）裁决调用 `sentinel.evaluate()` 时传入真实 `runId` 与 `runTainted`，审计日志写入真实 `runId`（不再恒为 `null`），并使被污染 Run 经代理发出的非白名单出站降权为 `ask`。
- [x] **浏览器外网导航接入污点降权**：在 `sentinel/policy.ts` 中，当 `options.runTainted` 为真时，除 `kind === "http"` 外，对访问外网 URL 的 `browser_navigate` 工具动作（非受信任本地回环/已有明确 allow 规则域名）同样降权为 `ask`（reason code 为 `tainted_egress_requires_approval`），并在 `tool-execution.ts` / `browser-tools.ts` 中确保传入真实 `runId` 与 `runTainted`。
- [x] **Sentinel 模板协议统一与护栏编码**：将 `packages/shared/src/sentinel.ts` 中 `tainted_egress_requires_approval` 改为英文模板（如 `"Run accessed sensitive data; outbound access to {host} requires Owner approval"`），在 Web `i18n` 与 `sentinel-reason.ts` 中正确渲染简体中文并在英文 locale 渲染英文；在 `scripts/loop/check-guardrails.mjs` 中新增 `[i18n-sentinel]` 规则禁止 `SENTINEL_REASON_TEMPLATES` 出现硬编码中文。
- [x] **邮件敏感内容过滤增强与多封汇总修复**：增强 `packages/control-plane/src/sentinel/email-filter.ts` 识别带连字符/空格分隔符的 OTP（如 `123-456`、`123 456`、`G-829104`）并将上下文匹配窗口放宽至覆盖常见换行模板（如 `Your verification code is:\n\n482910`），同时避免误伤普通年份/金额；修复 `packages/control-plane/src/connectors/tools.ts` 中 `aggregateRedactions` 对多封含不同敏感类别邮件的 `notice` 汇总，使其反映合并后的全部类别而非仅取首封。
- [x] **Sandbox A11y 快照降级保底与 O(1) 批量敏感采集**：重构 `packages/sandbox/src/a11y.ts`：① 若 `page.ariaSnapshotJSON` 不可用或抛错，明确回退至 Playwright 公开 API（`page.locator(':root').ariaSnapshot()` 解析或单次 DOM A11y 采集）而非静默返回空树；② 将 `collectSensitiveRefs` 重构为单次 `page.evaluate()` 批量收集全部敏感输入字段（`input[type="password"]`、`autocomplete*="password"`、`autocomplete="one-time-code"`、`[data-muse-sensitive]`）及其标识与明文值，彻底消除逐 `ref` 调用 `locator.evaluate` 的 O(N) IPC 往返，保持所有密码/OTP 严格 `[redacted]`。
- [x] **TDD 行为测试与全量门禁全绿**：在 Control Plane 与 Sandbox 新增覆盖上述全部公开 Seam 的行为测试，`pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v6` 全部通过。

## Verification Seams

- Control Plane SQLite + `RunTaintService` + `SentinelProxy`（真实本地回环代理）+ `SentinelPolicyService` + `email-filter` / `connectors/tools` 行为测试。
- Sandbox `browser-a11y.test.ts`（真实 Playwright Chromium，含 60+ 交互节点页面与密码/OTP 遮蔽及 fallback 测试）。
- `pnpm run check:guardrails`（验证新增 `[i18n-sentinel]` 规则生效）。

## Resolution
- [2026-12-26T23:09:27.387Z] Integrated at f215596 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
