## Agent skills

### 必读技能与执行流程（强制）

所有参与本仓库开发的 Agent 在动手写代码前**必须**按以下顺序执行：

1. **先读 `shadcn` 技能**：凡涉及 Web UI / 组件开发，必须先阅读 `.agents/skills/shadcn/SKILL.md`，优先复用与组合项目内 `shadcn/ui` 规范组件。
2. **遵循 Matt 的 TDD 流程**：实现功能或修复缺陷必须先阅读并遵循 `.agents/skills/poteto-tdd/SKILL.md`（Red → Green → Refactor，以公开行为接口而非内部实现编写测试，逐项垂直切片推进）。
3. **浏览器测试采用 `@vitest/browser-playwright` 与本机实机验收**：Web 端浏览器组件/集成与 E2E 测试统一使用 **`@vitest/browser-playwright`**（Vitest Browser Mode）；凡涉及真实浏览器视觉、交互或全链路实测，必须转到本机由 `pi` Agent 在真实浏览器中逐项跑通验证，严禁只靠口头或假数据宣称功能已实现。
4. **提交前执行双轴 Code Review**：每个任务完成测试后、提交前，必须按 `.agents/skills/code-review/SKILL.md` 从 **Standards（编码规范、组件与业务逻辑隔离、`GLOSSARY.md` 术语、`shadcn` 约定）** 与 **Spec（需求/Ticket 验收项与参考图还原度）** 两条主轴完成审查并修复问题后再提交。

### 前端架构与组件规范（强制）

- **抽取公用组件**：重复出现或具备通用交互语义的界面元素（如按钮、弹窗、右键/浮层菜单、分段切换、表单卡片、空态、确认条、工具栏、徽章等）必须抽取为可复用的公用组件，沉淀到 `packages/web/src/components/ui/` 或通用组件目录中，禁止在业务视图里复制粘贴大段同类样式与结构。
- **组件与业务代码逻辑严格隔离**：
  - 展示型/公用 UI 组件只通过 `props` 接收数据与事件回调，保持纯粹、无副作用，**禁止**在公用 UI 组件内部直接调用业务 API（`api.*`）、直连 WebSocket 或硬编码业务编排状态；
  - 业务状态管理、接口请求、实时事件同步、权限/审批流程与键盘快捷键编排等逻辑，必须抽离至独立的自定义 Hooks（如 `packages/web/src/hooks/`、`packages/web/src/lib/`）或上层容器/视图层，通过清晰的 props 契约注入给展示组件。

### Issue tracker

议题与规格说明以本地 Markdown 文件形式存放在 `.scratch/` 目录下。详见 `docs/agents/issue-tracker.md`。

### Triage labels

使用默认的 5 个分诊标签（`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`）。详见 `docs/agents/triage-labels.md`。

### Domain docs

采用单上下文（single-context）布局（仓库根目录的 `GLOSSARY.md` 与 `docs/adr/`）。详见 `docs/agents/domain.md`。
