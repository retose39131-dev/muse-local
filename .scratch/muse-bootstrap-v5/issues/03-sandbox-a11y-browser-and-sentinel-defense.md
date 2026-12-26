# 03: Sandbox A11y Tree 浏览器代理与 Sentinel 纵深防护升级

**What to build:** 将 Muse Local 的核心安全与浏览器执行架构向真实 Meta Muse 看齐：在 Sandbox 实现基于 Accessibility Tree 的页面快照与稳定元素句柄（`ref`）交互并禁止密码字段明文暴露；在 Sentinel 增加邮箱 OTP / 密码重置链接确定性过滤以及 Run 级污点出站（Tainted Egress）降权审批，防止 Prompt Injection 劫持账号或外泄私密数据。

**Blocked by:** 01

**Status:** resolved

**Skills:** .agents/skills/principle-redesign-from-first-principles/SKILL.md, .agents/skills/principle-model-the-domain/SKILL.md, .agents/skills/domain-modeling/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## Acceptance Criteria

- [ ] **Sandbox A11y Tree 快照与 Ref 交互**：Sandbox 浏览器新增结构化可访问树快照（为可交互节点生成稳定 `[ref=eN]` 句柄、角色、名称与状态），支持按 `ref` 点击与填写（同时向后兼容 CSS `selector`）；任何 `input[type="password"]` 或敏感输入的值在快照与文本读取中均强制遮蔽（永不向模型返回真实输入值）。
- [ ] **Browser Built-in Tools 暴露与文档对齐**：Control Plane 浏览器工具链支持 `browser_snapshot` 及 `browser_click` / `browser_fill` 的 `ref` 参数，并保持 Takeover 硬锁语义与现有浏览器权限控制。
- [ ] **Sentinel 邮箱 OTP / 重置链接过滤**：为 Gmail / 邮箱读取路径落地确定性安全过滤器，识别并脱敏一次性验证码（OTP）、密码重置链接与 Magic Link，返回脱敏提示并记录 Sentinel 审计日志。
- [ ] **Run 级 Tainted Egress 污点降权**：当一个 Run 读取过受保护系统文件、私密 Memory 或邮箱内容后，标记该 Run 为 tainted；被标记后触发的未显式白名单出站 HTTP/脚本请求由默认 `allow` 自动降权为 `ask` 审批，并附带清晰简体中文审计理由。
- [ ] **真实行为测试全绿**：在 `@muse/sandbox`（真实本地 HTTP 页 + Playwright Chromium，如环境无浏览器则明确验证契约并保证本机实测通过）与 `@muse/control-plane` 编写完整红-绿行为测试；全仓 `typecheck / build / test / check:guardrails / check:traceability` 全通过。

## Verification Seams

- Sandbox Browser 公开方法（`snapshot` / `click` / `fill` / `lockTakeover`）驱动真实页面。
- Control Plane 浏览器工具 + Sentinel `evaluatePolicy` / 邮箱连接器读取接口 + 审计日志接口。

## Resolution
- [2026-12-26T18:52:21.483Z] Integrated at 5ca922a via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
