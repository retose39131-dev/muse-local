# 22: 存量前端代码按新规范全量重构（shadcn/ui 规范对齐、公用 UI 组件抽取、组件与业务逻辑严格解耦、TDD 与双轴 Code Review）

**What to build:** 对 `packages/web/src/` 中此前（Ticket 01–19）编写的全部存量前端视图与组件进行系统性重构，使其 100% 满足新版 `AGENTS.md`、`.agents/skills/shadcn/SKILL.md`、`GLOSSARY.md` 与 Matt 的 TDD / Code Review 工程标准：
1. **沉淀统一公用 UI 组件库（`packages/web/src/components/ui/` 与 `packages/web/src/components/common/`）**：把全站反复出现的模态弹窗外壳（`ModalDialog`）、圆角分组卡片（`SectionCard` / `Card`）、徽章（`Badge`）、分段切换条（`SegmentedControl`）、空状态（`EmptyState`）、警告/提示条（`AlertBanner`）、确认操作条（`ConfirmBar`）、表单字段容器（`FormField` / `FieldGroup`）、开关/文本域/下拉框（`Switch` / `Textarea` / `Select`）、分割线（`Separator`）与骨架屏（`Skeleton`）统一抽取为纯粹、可复用的公用组件，替换业务视图里大段重复的手写结构；
2. **展示组件与业务代码逻辑严格隔离**：
   - 清查全部存量业务视图（`settings-view.tsx`、`settings-modal.tsx`、`settings-panels.tsx`、`general-settings-panel.tsx`、`sentinel-view.tsx`、`connectors-view.tsx`、`mcp-connector-panel.tsx`、`memory-view.tsx`、`memory-settings-panel.tsx`、`routines-view.tsx`、`usage-view.tsx`、`goals-view.tsx`、`ideas-view.tsx`、`feed-view.tsx`、`notification-settings-panel.tsx`、`passkey-settings-panel.tsx`、`sandbox-reset-panel.tsx`、`live-browser-panel.tsx`、`auth-screen.tsx`、`command-palette.tsx`、`artifact-preview.tsx`、`approval-card.tsx`、`rich-cards.tsx`、`soul-editor-modal.tsx`、`shortcuts-modal.tsx`）；
   - 将接口调用（`api.*`）、WebSocket 订阅、轮询、乐观更新、表单提交流程与错误翻译全部抽离至独立的领域自定义 Hooks（`packages/web/src/hooks/use-*.ts`，如 `useModelProviders`、`useSentinel`、`useConnectors`、`useMemory`、`useRoutines`、`useGoals`、`useUsage`、`useNotifications`、`usePasskeys`、`useAuth`、`useLiveBrowser` 等）；
   - 展示组件与公用组件保持纯粹 `props` 驱动、零副作用、零 `api.*` 直接耦合；
3. **全站对齐 `.agents/skills/shadcn/SKILL.md` 关键规则**：
   - 消除 `packages/web/src/components/` 中全部遗留 `space-y-*` / `space-x-*`（统一改用 `flex flex-col gap-*` / `flex gap-*`）；
   - 等宽高元素统一使用 `size-*` 替代 `w-X h-X`；
   - 条件样式统一使用 `cn()`；弹窗/抽屉具备可访问性标题；按钮/可交互控件统一保持手型光标与丝滑悬停微交互；
4. **严格执行 Matt 的 TDD 与双轴 Code Review**：
   - 为新抽取的公用 UI 组件与核心业务 Hooks 编写行为导向的 Vitest 单测（Red → Green → Refactor，不测内部实现细节）；
   - 保持现有全部 `data-testid` 兼容，全量 `pnpm build && pnpm typecheck && pnpm test && pnpm test:e2e` 绿灯；
   - 提交前按 `.agents/skills/code-review/SKILL.md` 完成 **Standards**（静态检查：`components/ui/` 与 `components/common/` 零 `api.*` 导入、全站组件零 `space-y-*`/`space-x-*`、`GLOSSARY.md` 术语一致）与 **Spec**（全功能无回归、视觉一致）双轴审查。

**Blocked by:** 21: Meta Muse 级前端精修

**Status:** ready-for-agent

- [x] 阅读并严格遵循 `AGENTS.md`、`.agents/skills/shadcn/SKILL.md`、`.agents/skills/poteto-tdd/SKILL.md`、`.agents/skills/code-review/SKILL.md` 与 `GLOSSARY.md`
- [x] 在 `packages/web/src/components/ui/` 与 `packages/web/src/components/common/` 沉淀完整公用基础组件（`ModalDialog`、`Card`/`SectionCard`、`Badge`、`SegmentedControl`、`EmptyState`、`AlertBanner`、`ConfirmBar`、`FormField`、`Textarea`、`Select`、`Separator`、`Skeleton` 等），所有公用组件纯 `props` 驱动、禁止直接导入 `api` 或 WebSocket
- [x] 将全部存量业务视图（Settings/Models、Sentinel、Connectors/MCP、Memory、Routines、Usage、Goals、Feed、Notifications、Passkeys、SandboxReset、LiveBrowser、Auth、ArtifactPreview、SoulEditor）的数据拉取、状态管理与提交编排逻辑抽离至 `packages/web/src/hooks/use-*.ts` 自定义 Hooks，展示组件只消费 Hook 注入的状态与回调
- [x] 全量清零 `packages/web/src/components/` 中的 `space-y-*` / `space-x-*`，统一 `gap-*`、`size-*`、`cn()` 与语义化 Token，确保全站交互控件延续手型光标与悬停微动效且零视觉退化
- [x] 按 Matt 的 TDD 流程为抽取的公用 UI 组件与核心业务 Hooks 补充行为导向 Vitest 测试并全部通过
- [x] 提交前完成双轴 Code Review（Standards + Spec），并验证 `pnpm build && pnpm typecheck && pnpm test && pnpm test:e2e` 全量通过后提交到 `master`
