# 23: 基于真实登录态 `muse.ai` 实机审计的 1:1 像素级 Token、公用组件库与全页体验补齐

**What to build:** 严格依据本机通过 Chrome CDP 9333 实机审计真实登录态 `https://muse.ai/` 产出的 `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md`（1,475 个真实 CSS Token、64 张全页实拍截图、16 份 DOM/Computed Style 转储），在 Ticket-22 已完成的公用组件与 Hooks 解耦架构上，将 `muse-local` 的设计 Token、公用 UI 原语库（`components/ui/`）、Muse 业务组合组件（`components/common/`）与全部页面细节完善至与真实 `muse.ai` 高度一致，同时严格遵循 `AGENTS.md`、`shadcn/SKILL.md`、Matt 的 TDD 与双轴 Code Review 流程。

**Blocked by:** 22: 存量前端代码按新规范全量重构

**Status:** ready-for-agent

- [x] **全局 Muse 实测设计 Token 基础层（`packages/web/src/styles.css`）**：
  - 全面落地实测亮色 Token：`--bg-primary: #fcfcfc`、`--bg-secondary / --fill-secondary: #f3f4f5`、`--fill-secondary-elevated: rgba(0,0,0,0.05)`（hover `.075` / pressed `.10`）、`--fill-blur-thick: rgba(255,255,255,0.76)` + `36px` 模糊、`--fill-divider: rgba(0,0,0,0.10)`、`--fill-dialog-overlay: rgba(0,0,0,0.10)`、`--text-primary: #111112`、`--text-secondary: rgba(0,4,9,0.59)`、`--text-tertiary: rgba(0,7,17,0.37)`、`--accent: #0064d4`、`--accent-action: #005abf`、`--text-success: #008200`、`--text-destructive: #c01f37`、`--chat-agent-bubble: #e9eaeb`、`--chat-user-bubble: #B8DBFE`（深色主字 `#111112`）；
  - 补齐实测阴影（`elevation-1` / `elevation-3`）、大圆角（`rounded-[22px]` 气泡、`rounded-[32px]` 输入栏与弹窗 `squircle-32`）、字号阶梯（页面 H1 `34/40 600`、正文 `16/24`、prose `15/24`、表格 `13/18`）、4px 悬浮细滚动条与全站 `cursor: pointer` + `150ms cubic-bezier(.4,0,.2,1)` 过渡；保留可选深色模式与多主题色点（8 色点，选中带勾）
- [x] **补全公用 UI 原语（`packages/web/src/components/ui/`）与 Muse 业务组合组件（`packages/web/src/components/common/`）**：
  - 完善 `ui/` 纯展示原语：`IconButton`（24/28/32/36 圆钮）、`Tooltip`（28px 高磨砂白圆角 10）、`Checkbox`（20px 圆角方框）、`RadioCardGroup`（右侧 `✓`）、`ColorSwatchPicker`（8 色点）、`Progress`、`Kbd`、`CodeBlock`、`Avatar`（24/32/40/64/128 + 编辑铅笔 32）、升级 `Button`（主按钮 `#005abf` 胶囊、`secondary` `rgba(0,0,0,.05)`）、`SegmentedControl`（白底 `elevation-1` 滑块）、`ModalDialog`（420 / 448 / 512 / 800 / 960 尺寸 + `#fcfcfc` + `elevation-3` + `28/36px` 圆形关闭钮）、`FloatingMenu`（224px 磨砂白 `0.76` + `36px` 项高）；
  - 沉淀 `common/` 纯 props 组合件：`AppRail`（72px）、`ContextPanel`（聊天 240px / 资源库 280px）、`ChatListItem`、`ChatBubble` + `MessageActions`（hover 操作轨）、`QuickOptionList`（虚线未选 + `2px solid #111112` + 黑色圆勾已选态）、`ChatComposer`（768×58 磨砂圆 32）、`FloatingAssistantAvatar`（顶部居中 112×98）、`ChatDockPane`（378px 停靠讨论栏）、`StatusDrawer`（360px Flex 兄弟列）、`ActivityRow` / `ScheduledTaskRow` / `ScheduledTasksDialog`（512×233）、`ApprovalHistoryItem`（展开 `#f3f4f5` `CodeBlock` 参数明细）、`IdentityGradientCard`（红「人设」/ 蓝「记忆」24px 圆角双卡）、全屏 `DocumentEditor`（60px 顶栏 + 居中 36×36 工具栏 + `…` 菜单 + 720px 编辑区）、`SystemFileTable`（48px 行 + 淡蓝文件夹图标）、`WorkspaceHeader`、`FeedPost` / `FeedGuidanceDialog`（512×442）、`IdeaRow`、`GoalTrackingRow` / `GoalCreateDialog`（420×210）、`CommandPaletteDialog`（512px）、`ShortcutsDialog`（448×646 分 4 组）；
  - **严格架构红线**：`components/ui/`、`components/common/` 与 `components/` 全目录 **0 `lib/api` 导入、0 `WebSocket`、0 `space-y-*`/`space-x-*`**，全部数据与变更由 `packages/web/src/hooks/use-*.ts` 注入
- [x] **关键页面与交互 1:1 对齐实机审计**：
  - **左 Rail `72px`**：44×44 圆形热区 + 32px 图标 + 磨砂悬停 Tooltip + 左下 `≡` 224px 磨砂菜单 + 448×646 四分组快捷键弹窗；
  - **左二级栏**：聊天态 `240px`（`主聊天 / 旁聊` + `旁聊选项` 菜单含「保持显示聊天面板」「显示已归档的聊天」+ 行 hover 时间与 `…` + 右键菜单 4 项）；资源库态 `280px`（`文件：空间 / 文档`、`影音内容：图片 / 视频 / 播客`、底部固定 `系统文件`）；
  - **主聊天**：`#e9eaeb` 助手气泡与 `#B8DBFE` 深字用户气泡（22px 圆角 + 连续消息分组收窄圆角）、消息 hover 操作轨（复制/回复/更多）、虚线快捷选项与已选实线黑框态、768×58 磨砂输入胶囊、顶部居中悬浮头像与活动态浏览器胶囊；
  - **右侧 360px Flex 兄弟抽屉**：128px 大头像 + 22px 名称 + 多态状态（`已连接` `#008200` / `空闲中` / `正在预热` / `执行中`）、327×36 4 等分分段条（`动态 / 批准 / 身份 / 邮箱与工具` — 保留 Live Browser 快捷入口与连接器状态不丢失自部署能力）、40×40 图标与 74px 活动/预定任务行 + 512×233「查看所有预定任务」弹窗、批准记录展开代码块与一键撤销、红蓝渐变 `人设` / `记忆` 双卡直通全屏 `DocumentEditor`；
  - **Feed / Ideas / Goals / Library / Settings / ⌘K**：Feed 无卡片文章流 + 512×442 版块说明弹窗 + 点击「讨论」滑出 378px 停靠聊天栏（带引用回复条）；Ideas 34px 标题 + 18px 副标题 + 40px 灰圆 + `…` 菜单（立即开始/更多类似/不感兴趣）；Goals 绿 `#008200` 追踪分组 + 784×68 行 + 420×210 创建弹窗；Library 280px 侧栏 + 右上「选择 / 排序 / `+ 创建...` 蓝钮」+ 全宽系统文件表格点击打开全屏 `DocumentEditor`；Settings 800×600 `rounded-[32px]` 双栏弹窗（左 217px 导航 + 底部退出，右 527px `rgba(0,0,0,.05)` 分组卡，保留「模型与服务商」自部署核心配置入口）；⌘K 512px 极简快搜（最近访问 + 实时检索）
- [x] **Matt TDD + 双轴 Code Review + 全量视觉与回归验收**：
  - 按 `poteto-tdd` 为新增/重构的 `ui/` 原语、`common/` 组合件与 Hooks 补充行为导向 Vitest 单测；
  - 执行 `code-review` 双轴审查（Standards + Spec），静态验证 0 `space-y/x`、0 `lib/api` 落入 `components/`、保留全部 `data-testid`；
  - 运行 `pnpm build && pnpm typecheck && pnpm test && pnpm test:e2e` 全部通过，Playwright 在 `1440×710` 截取各核心界面对比 `.scratch/muse-live-audit/screenshots/` 核验并修正瑕疵后提交 `master`
