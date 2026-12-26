# Muse Local v5 自举对齐与架构深化规格（Bootstrap Loop Spec）

**Status:** ready-for-agent
**Skills:** .agents/skills/to-spec/SKILL.md, .agents/skills/figure-it-out/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/domain-modeling/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/create-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/poteto-mode/SKILL.md, .agents/skills/poteto-mode/playbooks/autonomous-run.md, .agents/skills/poteto-mode/playbooks/visual-parity.md, .agents/skills/principle-build-the-lever/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-redesign-from-first-principles/SKILL.md, .agents/skills/principle-model-the-domain/SKILL.md, .agents/skills/principle-foundational-thinking/SKILL.md, .agents/skills/principle-experience-first/SKILL.md, .agents/skills/principle-sequence-verifiable-units/SKILL.md, .agents/skills/principle-separate-before-serializing-shared-state/SKILL.md, .agents/skills/principle-make-operations-idempotent/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/principle-subtract-before-you-add/SKILL.md, .agents/skills/principle-test-behavior-not-implementation/SKILL.md

## Problem Statement

当前 **Muse Local** 在架构、功能实现与 UI 还原三个维度仍与真实 Meta Muse（`https://muse.ai`，实测基线见 `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` 与 `.scratch/muse-ai-research/REPORT.md`）存在显著差距：

1. **架构债与可演化性瓶颈**：**Control Plane** 核心逻辑高度集中于巨型文件（编排器 5,555 行、HTTP 入口 3,360 行），前端主视图与壳层也呈千行级耦合，缺乏清晰的深模块（Deep Module）与 Seam，导致迭代成本高且易引入回归；同时仓库缺少自动化架构/组件隔离/Skill 溯源护栏与项目级实机验证技能。
2. **核心安全与执行能力差距**：**Sandbox** 浏览器目前依赖脆弱的 `body.innerText` 与 CSS 选择器，尚未具备真实 Muse 风格的 Accessibility Tree 快照与稳定元素句柄交互；**Sentinel** 缺少邮件 OTP/密码重置链接确定性过滤与 **Run** 级污点出站（Tainted Egress）降权门控；历史与新 **Run** 的活动摘要、⌘K 默认对话标题与审计日志理由仍有未收口缺陷（见 `TODO.md` F1/F2/F3/F5）。
3. **UI 底座与 1:1 视觉交互差距**：Web 端尚未正式初始化 `shadcn/ui`（缺少 `components.json` 与标准可访问弹层/浮层原语），弹窗/菜单/浮层多为手写实现；Main Chat 分组气泡/Quick Options/玻璃态输入栏、Feed/Ideas/Goals 378px 左侧停靠讨论栏、Right Status Drawer 细节与实拍真机 Muse 仍有肉眼可见差距。
4. **缺少可持续自举的工程闭环**：过去按单次手写 prompt 推进，缺乏基于 Matt & Poteto 技能体系、可中断续跑、带三重刹车（确定性门禁 → 冷启动双轴 Code Review → 实机验证 + Retro 收紧）且每个实现均可精确回溯到具体 Skill 的自举 Loop。

## Solution

采用 **Foundational Thinking + Build the Lever + Software Factory（Three Brakes）+ Ratchet** 路径，先建立可自举、可回溯的工程与验证闭环，再按任务图前沿在远端 `root@192.168.101.225` 的独立 Rex 会话上调度 `pi`（`opencode-go/deepseek-v4.1-flash`，`--thinking max`）垂直切片推进：

1. **自举 Loop 与 Skill 溯源门禁**：建立 `scripts/loop/` 护栏脚本（文件行数 Ratchet、UI 组件业务隔离、`shadcn` 规则）、Skill 溯源校验（强制 Spec / Ticket / Decision Log / Commit Trailer 引用真实存在的 `.agents/skills/` 路径）、幂等可续跑自举调度器、以及 `.agents/skills/verify-muse/` 实机验证与视觉对比工具。
2. **体验缺陷快速清零**：一次性收口 `TODO.md` F1（AI 活动摘要回填与稳定落库）、F2（⌘K `主聊天` 统一）、F3（Sentinel 审计理由结构化中文化）、F5（浏览器子像素断言稳定性）。
3. **Control Plane 深模块重构**：按 `codebase-design` 将 HTTP 入口按领域拆分、从聊天编排器剥离独立深模块（斜杠命令、上下文压缩、活动摘要、子智能体执行），拉紧 Ratchet 上限防回涨。
4. **Sandbox A11y Tree 浏览器与 Sentinel 纵深防护**：升级 **Sandbox** 浏览器为 Accessibility Tree 快照 + `[ref=eN]` 语义交互（屏蔽密码输入明文）；在 **Sentinel** 落地邮箱 OTP/重置链接确定性过滤与 **Run** 级污点出站降权审批。
5. **正式 `shadcn/ui` 底座与 1:1 Muse 视觉交互对齐**：正式配置 `components.json` 与 Radix 可访问原语，拆解前端巨型视图，补齐 378px 停靠讨论栏与核心界面视觉对齐，并用 `verify-muse` 产出现场截图与 computed-style 证据。
6. **Retro 自举收紧**：每轮结束复盘沉淀教训，收紧 Ratchet 阈值与验证 Feature Map，形成下一轮更高起点的自举闭环。

## User Stories

1. As an Owner, I want every architectural, functional, and UI change in Muse Local to trace back to documented Matt/Poteto/project skills, so that the codebase stays disciplined and auditable over long autonomous runs.
2. As an Owner, I want the remote bootstrap loop on `192.168.101.225` (via Rex + `pi` `deepseek-v4.1-flash` `max`) to run idempotently in isolated worktrees with automated gates and two-axis code review, so that broken work never lands on the integration branch.
3. As an Owner, I want every Activity entry in the Right Status Drawer to show a concise Chinese task title and single-line outcome summary instead of truncated raw prompts, so that I can scan what Muse accomplished at a glance.
4. As an Owner, I want ⌘K recent chats to display `主聊天` and Sentinel audit logs to display clear Simplified Chinese reasons, so that no English leakage remains in daily workflows.
5. As an Owner, I want Control Plane routing and Chat Orchestration organized as deep domain modules with clean seams, so that new Muse capabilities can be built and tested quickly without editing 5,000-line god files.
6. As an Owner, I want the Sandbox browser agent to inspect pages via Accessibility Tree snapshots and stable element refs while hiding password field values, so that web tasks succeed reliably without leaking credentials.
7. As an Owner, I want Sentinel to filter one-time passcodes and password-reset links from email reads and require explicit approval for outbound writes once a Run has read sensitive personal data, so that prompt injections cannot hijack my accounts or exfiltrate private context.
8. As an Owner, I want the Web UI built on genuine `shadcn/ui` Radix primitives with strict presentation/business separation, so that dialogs, menus, popovers, and keyboard focus match production accessibility standards.
9. As an Owner, I want clicking "讨论" in Feed, Ideas, or Goals to open a 378px docked chat pane with a quote bar that reflows the main stage just like real Muse, so that I can discuss items without losing context.
10. As an Owner, I want Main Chat bubbles, Quick Options, floating composer, Right Status Drawer, and Task Detail to match real Muse's measured geometry and typography, verified by automated browser checks and screenshots.
11. As an Owner, I want each completed bootstrap wave to run a retrospective that tightens automated Ratchet limits and updates the `verify-muse` skill, so that future iterations get stronger automatically.

## Implementation Decisions

- **遵循全部既有 ADR 与术语表**：严格遵守 `GLOSSARY.md`（Owner、Control Plane、Sandbox、Sentinel、Thread、Run、Routine、Reminder、Heartbeat、Anti-noise、Browser Session、Takeover、Memory、Artifact、System File、Goal、Feed、Idea、Built-in Tool、Connector、Vault、Stand-in Token、Policy、Approval）与 `docs/adr/0001..0003`（双容器边界、Control Plane 编排 / Sandbox 执行、Sentinel 内部 CA 解密与凭证零入沙箱）。
- **Three-Brake 自举工厂模型**：
  - Brake 1（Deterministic Gates）：`pnpm typecheck`、`pnpm build`、`pnpm test`、`pnpm test:browser`、`pnpm run check:guardrails`、`pnpm run check:traceability`。
  - Brake 2（Cold Automated Two-Axis Review）：每个 Ticket 完成后启动独立冷上下文 `pi` 严格按 `.agents/skills/code-review/SKILL.md` 输出 `## Standards` 与 `## Spec` 双轴审查，不通过则触发单次 Rework 并重跑 Brake 1（每 Ticket 最多 3 轮，超限停在人工检查点）。
  - Brake 3（Real Verification & Audit Trail）：集成后运行 `verify-muse` 实机浏览器巡检并更新 `.scratch/muse-bootstrap-v5/decisions.tsv`（append-only，遵循 `show-me-your-work`）。
- **单写者串行集成 + Worktree 隔离**：所有 Ticket 在独立 git worktree 与独立分支开发，严禁多 Worker 共享同一工作目录；验证通过后由单写者合并进 `feat/bootstrap-v5`。
- **Control Plane 深模块拆解契约**：HTTP 入口拆分保持外部 REST/WebSocket 契约 100% 兼容；编排器拆分为单一职责的领域模块（斜杠命令引擎、上下文压缩器、活动摘要生成器、子智能体执行器），外部接口保持稳定，测试从既有 HTTP/编排 Seam 验证行为。
- **Sandbox A11y Tree 浏览器协议**：保留既有 CSS selector 兼容参数以防破坏旧测试，同时新增一等 `snapshot`（返回结构化可访问树与 `[ref=eN]` 句柄、强制遮蔽 `password` 输入值）及按 `ref` 点击/填写原语；浏览器工具默认引导模型优先使用 `snapshot` + `ref`。
- **Sentinel 纵深防线**：
  - 审计理由引入结构化 reason code 并在展示层统一简体中文翻译，同时兼容历史纯文本日志读取。
  - 邮件读取结果通过确定性规则脱敏 OTP 验证码（4–8 位一次性码语境）、密码重置链接与 Magic Link，并记录审计事件。
  - Run 运行期维护污点集合（读取受保护系统文件、敏感 Memory 或邮箱内容即标记 tainted）；被标记后的未白名单 HTTP 出站/脚本出站自动由 `allow` 降权为 `ask`。
- **正式 `shadcn/ui` 底座**：在 Web 包初始化 `components.json`（Radix base、Tailwind v4 CSS 变量、现有语义 token），逐步以 Radix Dialog/Popover/DropdownMenu/Tooltip/Switch/Tabs 替换手写浮层原语，对外维持清晰 props 与既有 `data-testid`。
- **Skill 溯源结构化编码**：所有 Spec、Ticket、Decision Log 行、非 Merge Git Commit 均需携带真实存在的 `.agents/skills/...` 路径，由 `check:traceability` 确定性校验。

## Testing Decisions

- **核心测试哲学**：遵循 `poteto-tdd` 与 `principle-test-behavior-not-implementation`——只在公开 Seam 上测试可观察行为（HTTP API + 真实 SQLite、Orchestrator 公开接口、Sandbox Browser 真实 Playwright 页面、Sentinel `evaluatePolicy`/Connector 输出、Web `@vitest/browser-playwright` 真实渲染与交互、`verify-muse` 全链路实机驱动），严禁测试私有函数或内部实现细节。
- **预约定 Seams**：
  1. Control Plane HTTP & Service Seam（真实 SQLite + Fake LlmGateway）：捕获路由回归、活动摘要生成、审计理由、OTP 脱敏与污点出站拦截。
  2. Sandbox Browser Seam（真实本地 HTTP 测试页 + Playwright Chromium）：捕获 A11y Tree 生成、`ref` 点击/填表、密码字段遮蔽与 Takeover 锁。
  3. Web Browser Mode Seam（`@vitest/browser-playwright`）：捕获 `shadcn` 弹层焦点/键盘无障碍、⌘K 中文标题、停靠讨论栏弹性重排与视觉几何尺寸（±1px 容差防子像素抖动）。
  4. Guardrail & Traceability Seam（`check:guardrails` & `check:traceability`）：捕获上帝文件反弹、组件隔离违规、`shadcn` 禁忌类与无效 Skill 溯源引用。
  5. Live App Verification Seam（`.agents/skills/verify-muse/SKILL.md` + `scripts/verify-muse.mjs`）：启动隔离 Control Plane 实例并以 Playwright 驱动真实界面，留存截图与 DOM/computedStyle 报告。

## Out of Scope

- 语音输入 / 录音 / 转写 / TTS / 播客生成（已确认本期不做）。
- 顶栏「免费的 / 邀请」商业裂变按钮、云端钱包账单支付。
- 美国电话代打、macOS 原生桌面 Computer Use、Meta Poppy 协议商业接入、手机 GPS 围栏、Meta 闭源生图/生视频大模型。
- 未经用户明确指令的 `git push` 或破坏性重置已有生产数据。

## Skill Traceability Matrix

| 架构/实现域 | 溯源 Skill |
| --- | --- |
| 规格与垂直切片任务图 | `.agents/skills/to-spec/SKILL.md`, `.agents/skills/to-tickets/SKILL.md`, `.agents/skills/domain-modeling/SKILL.md` |
| 自举 Loop 与三重刹车 | `.agents/skills/figure-it-out/SKILL.md`, `.agents/skills/software-factory/SKILL.md`, `.agents/skills/implement-spec/SKILL.md`, `.agents/skills/poteto-mode/playbooks/autonomous-run.md`, `.agents/skills/principle-make-operations-idempotent/SKILL.md`, `.agents/skills/principle-separate-before-serializing-shared-state/SKILL.md` |
| 门禁杠杆与 Skill 溯源检查 | `.agents/skills/principle-build-the-lever/SKILL.md`, `.agents/skills/principle-encode-lessons-in-structure/SKILL.md`, `.agents/skills/retro/SKILL.md` |
| 深模块与架构重塑 | `.agents/skills/improve-codebase-architecture/SKILL.md`, `.agents/skills/codebase-design/SKILL.md`, `.agents/skills/principle-redesign-from-first-principles/SKILL.md`, `.agents/skills/principle-model-the-domain/SKILL.md`, `.agents/skills/principle-minimize-reader-load/SKILL.md`, `.agents/skills/principle-subtract-before-you-add/SKILL.md` |
| TDD 与行为验证 | `.agents/skills/poteto-tdd/SKILL.md`, `.agents/skills/principle-test-behavior-not-implementation/SKILL.md`, `.agents/skills/principle-sequence-verifiable-units/SKILL.md`, `.agents/skills/principle-prove-it-works/SKILL.md`, `.agents/skills/create-verification-skill/SKILL.md` |
| 双轴 Code Review | `.agents/skills/code-review/SKILL.md` |
| UI 底座与 1:1 视觉对齐 | `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-mode/playbooks/visual-parity.md`, `.agents/skills/principle-experience-first/SKILL.md` |
| 决策审计轨迹 | `.agents/skills/show-me-your-work/SKILL.md` |
