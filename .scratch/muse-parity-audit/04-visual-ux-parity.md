# Muse Local × Meta Muse：视觉 / 交互 / 中文 / 架构 1:1 审计（Area 4/4）

- **审计日期**：2026-12-18
- **对象**：本机 `http://127.0.0.1:8787`（`zh-CN`，1440×710 与 390×844），对照真实 `muse.ai` 实拍（`.scratch/muse-live-audit/screenshots/`，1440×710）与 QA v15 截图（`.scratch/local-qa-v15/`）
- **方式**：源码**只读**静态审计 + 只读 Playwright 截屏/量测（临时会话已删除，未改任何业务数据、未触碰 CDP 9333 的 muse.ai 标签页、未修改源码）
- **新增证据**：`.scratch/muse-parity-audit/evidence/`（43 个文件，含 `01`–`42` 号对照截图与 `metrics-desktop.json`）；脚本留在 `.scratch/muse-parity-audit/*.mjs`

---

## 0. 结论摘要

| 维度 | 结论 |
| --- | --- |
| 1:1 视觉 | 语义 token 层、气泡、抽屉尺寸、设置弹窗外框、系统文件表格已基本对齐；**但全局 `font: inherit` 覆盖让所有按钮/输入控件字体失真**，且主聊天、抽屉头部、文档编辑器、设置子面板、Task Detail 弹窗、移动端资源库仍有明显偏差 |
| 交互控件 | 仍有 10+ 处**死按钮 / 假控件 / 仅本地状态占位**：消息「留下心情」、输入框麦克风、侧栏「保持显示聊天面板」、资源库「选择」、Feed 提示词/点赞/删除、抽屉邮箱永驻骨架、设置帮助/法律/钱包静态行、连接器「查看全部」、下载应用 Toast 等 |
| 中文覆盖 | 仍有**真实页面可见英文**：Passkey 告警、Feed 默认 Prompt、Goal 创建按钮 `Create goal`、`Needs reauthorization`、`Master switch`、Usage 中 `Main Chat`；另有 15+ 条 hooks/lib 兜底英文未入词典；核心术语（主聊天/旁聊/动态/点子/资源库等）与 live/GLOSSARY 不一致 |
| 架构卫生 | ✅ `components/ui`、`components/common` 零 `api`/WebSocket/fetch 依赖；空间 `space-y/x=0`、`w-N h-N=0`。❌ 仍有约 **1,729 处** Tailwind 色阶类分布在 **27 个文件**、280 处 `var(--…)` 任意值、34 处散落 hex、310 处旧圆角类；14 个 >400 行大文件；暗色模式在旧视图/Task Detail 有白底回归；Accent 主题色选择器实际失效 |

---

## 1. 逐屏视觉 1:1 对比

### 1.1 P0：全局字体继承 bug（影响**所有**按钮/输入框）

**证据**
- 源码：`packages/web/src/styles.css:226-231` 的 `button, input, textarea, select { font: inherit; }` 是**未分层（unlayered）CSS**，优先级高于 Tailwind v4 `@layer utilities` 中的所有 `font-size / font-weight / line-height` 工具类。
- 实测（`font-check.mjs`，1440×710）：`send-message`、`attach-files`、`chat-composer`、`settings-nav-general`、`settings-sign-out`、`settings-close`、`rail-chat` 全部计算为 **`16px/24px 400`**；本应为 14/20 500（按钮/导航）、17/22（⌘K 输入）、12/16 600（编辑器 H1/H2/H3）。
- 截图对照：本地 `evidence/20-editor-heartbeat.png` 工具栏 **H1 H2 H3 是 16px 非粗体**，live `41-heartbeat-file-view.png` 为 12px/600；本地 `evidence/17-library-default.png` 按钮字号/字重全面偏大偏细，live `35-library-documents.png` 为 14/20 500。

**修复**：将 `font: inherit` 移入 `@layer base`（或只保留 `font-family: inherit`/`font-size: inherit` 并确保 utilities 可覆盖），补一条计算样式回归测试（按钮=14/20 500、输入=17/22、工具栏=12/16 600）。

### 1.2 P0：Task Detail 弹窗被 `ModalDialog` 默认尺寸截断为 512 宽 + 暗色白底

- 实测（`evidence/22-task-detail-modal.png`，`metrics-desktop`）：弹窗 `512×653.2`，圆角 **24px**；live 规格/参考为 `960×646`、squircle-32。
- 根因：`packages/web/src/components/task-detail-modal.tsx:161-167` 调用 `ModalDialog` 未传 `size`，父级 `sizeClasses.md = max-w-[512px]`（`ui/modal-dialog.tsx:13`）覆盖了 `w-[min(1240px,96vw)]`；同时 `rounded-[24px]`、`shadow-[0_32px...]`、`bg-zinc-950/25 backdrop-blur` 自造表面。
- 内容：本地是紧凑双栏（左步骤列表/右摘要原文，Markdown `**` 未渲染），无 live 的浏览器缩略图/子智能体分区；标题被截断成「主聊天只做分诊 新话…」。
- **暗色回归**：`evidence/42-task-detail-dark.png` 显示暗色模式下弹窗主体/左栏仍是白底（`bg-[#fafafa]`、`bg-white`、`text-zinc-700` 等 23 处无暗色变体）。

### 1.3 P0：核心术语与 live / `GLOSSARY.md` 不一致（全局可见）

| 概念 | live / GLOSSARY | 本地当前 | 源码 |
| --- | --- | --- | --- |
| Feed | **动态** | **简报** | `i18n-zh-extra.ts:625`（连带 `讨论这条简报`、`简报 Prompt`） |
| Ideas | **点子** | **构想** | `i18n-zh-extra.ts:565`、`ideas-view.tsx:106` |
| Library | **资源库** | **产物库** | `i18n.tsx:72`（rail tooltip/aria/文档标题） |
| Main Chat | **主聊天** | **主对话** | `i18n.tsx:34`、`i18n-zh-extra.ts:666` |
| Side Chat(s) | **旁聊** | **侧边对话** | `i18n.tsx`、`i18n-zh-extra.ts:799` |
| 资源库分组 | **影音内容 / 播客** | **媒体 / 音频与播客** | `i18n-zh-extra.ts:759,762`；`sidebar.tsx:259-261` |
| Goals 分类 | **人际关系 / 金融 / 职业 / 效率提升 / 追踪** | **关系 / 财务 / 事业 / 生产力 / 追踪中** | `i18n-zh-extra.ts:568,587,619-621`；`goals-view.tsx:25-32` |
| Permissions 选项 | 执行某些操作前询问 / 始终询问 | 要求采取部分动作 / 一律询问 | `i18n-zh-extra.ts`（"Ask before some actions" 等） |

证据：本地 `evidence/12-feed.png`、`14-ideas.png`、`15-goals.png`、`20-editor-heartbeat.png`、`17-library-default.png` 对照 live `25-feed-view.png`、`30-ideas-view.png`、`32-goals-view.png`、`41-heartbeat-file-view.png`、`35-library-documents.png`。

### 1.4 主聊天（Main Chat）

| 项 | live | 本地（实测/代码） | 证据 |
| --- | --- | --- | --- |
| 顶部左侧 | `聊天` 86×36 白色 pill | 无 pill；collapse 按钮被移到 rail 顶端（`shell.tsx:466-486`） | `02-main-sidebar-collapsed.png` vs `60-final-clean-main-chat.png` |
| 顶部右侧 | `免费的` 胶囊 + `邀请` 按钮 | 缺失（`shell.tsx` 无渲染） | 同上 |
| 浮动头像 | `Muse / 空闲中`（闪电圆图标） | 默认 **`Phoenix / 已连接`**；Zap 无圆底 | `02-main-sidebar-collapsed.png` |
| 输入栏 | 768×**58**，y=636（距底 16），无 footer | 768×**77**，y=605（距底 28）；多一行 `沙箱隔离执行 · 哨兵治理`（`main-chat-view.tsx:1300-1330`） | `metrics-desktop.mainCollapsed.composer` |
| 消息流 | 居中日期分隔 `12月17日 10:59` | **无日期分隔组件**（全局无 `DateSeparator`） | `02-main-sidebar-collapsed.png` |
| Token 统计 | 无 | 每条助手消息下 `38.4k in / 376 out`（`main-chat-view.tsx:745-752`） | 同上 |
| Run 状态卡 | 无 | 顶部大块 `RunStatusCard`（目标/动作/浏览器 + 进度 + 操作日志，`main-chat-view.tsx:401-650`）占用大量空间、大量 zinc/amber/sky/emerald 色阶 | `01-chat-gfm-markdown.png` / QA `01-chat-gfm-markdown.png` |
| 气泡 | 助手 `#e9eaeb` 22px/6px、用户 `#B8DBFE` 22px、16/24 | ✅ 颜色/圆角/分组一致（实测 `rgb(233,234,235)`、`22px 22px 22px 6px`、`rgb(184,219,254)`） | `metrics-desktop.mainCollapsed.bubble*` |

### 1.5 右抽屉（Status Drawer，360px flex 兄弟列 ✅）

| 项 | live | 本地（实测） | 证据 |
| --- | --- | --- | --- |
| 宽度/flex 重排 | 360 | ✅ 360，`fixed`→`md:static` flex 列 | `metrics-desktop.drawer.drawer` = `[1080,0,360,710]` |
| 头部 | 头像 128 圆位于 **y=70**，名称 y=206，头部总高 **302**；tab 栏 y=302 | 头像 y=**28**（`assistant-drawer.tsx:248` `pt-7 pb-7`），名称 y=172，tab 栏 y=**254**（短 48px） | `08-drawer-activity.png` vs `01-main-chat-drawer-open-activity.png` |
| Tab 栏 | 327×36，4 等分 79×28 白滑块 elev-1 | ✅ 328×36 / 80×28（2px 舍入） | `metrics-desktop.drawer.tab*` |
| 活动 | 40×40 PNG clock 图标；`查看所有预定任务` 紧跟预定任务分组 | 空态灰块 `暂无预定任务`；`查看所有预定任务` 被放到整个活动列表**末尾**（`assistant-drawer.tsx:564`，长列表时在折叠线下）；行 344×74 半径 10 ✅ | `08-drawer-activity.png`、`01` 截图 |
| 批准 | 行 343×116 + 展开代码块；图标 32×32 圆角方 | ✅ 行 344×120，图标/状态行/展开代码块接近；数据真实 | `09-drawer-approvals.png` vs `02/05` |
| 身份 | 名称 + 编辑；双卡约 **160×160**；无说明段 | 多出 `Phoenix + 编辑` 独立卡；`IdentityGradientCard` 用 **`aspect-[3/4]`** → 实测 **158×210.7**（竖长 33%）；多出 `SOUL 塑造人格与边界…` 段落（`assistant-drawer.tsx:845-864`、`identity-gradient-card.tsx:29`） | `10-drawer-identity.png` vs `03-right-drawer-identity.png` |
| 邮箱 | `收件箱` 16/22 500 + 齿轮 + 骨架行 | 标题 18/26 500（`text-title-3-medium`），**骨架恒久加载**（`loading` 硬编码，`assistant-drawer.tsx:714` 无数据 hook），下方多出 `云电脑`、`连接器` 两张 live 没有的卡 | `11-drawer-email.png` vs `04-right-drawer-email.png` |

### 1.6 文档编辑器（System Files → HEARTBEAT.md / IDENTITY.md）

- **布局 P1**：本地仍保留 280px 资源库侧栏，header 从 x=352 起（宽 1088）；live 编辑器为整页（仅 72px rail，header x=72、宽 1368，无侧栏）。实测 `evidence/metrics-desktop.editor` 对照 `metrics-desktop.json`；截图 `evidence/20-editor-heartbeat.png` vs live `41-heartbeat-file-view.png`。
- 正文列本地 `x=560, w=672`（受侧栏挤压与容器宽度），live `x=396, w=720`。
- 头部多出 `已保存` 状态文字 + 独立保存按钮（`document-editor.tsx:199-219`），live 为自动保存、仅 `…` + 关闭。
- 返回按钮 `aria-label="返回系统文件"` 但 `title="打开并排聊天"`（`document-editor.tsx:174-175`），语义混淆。
- 内容排版（blockquote 3px 斜体、H1 30/34 margin-top 56、16/26 正文）✅ 已对齐；工具栏因 P0 字体 bug H1/H2/H3 呈 16px 400。
- `…` 菜单多出 `保存/还原` 两项，顺序为「查看源代码 → 复制/下载/PDF/打印 → 保存/还原 → 删除」，live 为「查看源代码 → 复制/下载/PDF/打印 → 删除」。

### 1.7 设置弹窗（800×600 ✅）

- 尺寸/导航：实测 `[320,55,800,600]`，左栏 217、条目 192×32 ✅；圆角实测 **32px** 而 live computed **39.8px**（squircle-32；`settings-modal.tsx:135` 用 `rounded-[32px]`，`.muse-squircle` 定义后未被任何组件使用）。
- 导航项 y=109（live 115）、x=332（live 336）；关闭钮 `[1064,75]`（live `[1076,71]`）。多出「模型与服务商」为产品决策，可接受；退出文案「退出登录」vs live「退出」。
- **通用**：`主人账号` 卡/用量/语言/外观内容功能齐全，但整段是旧样式（`general-settings-panel.tsx:57-105`：`rounded-2xl bg-[var(--fill-secondary)] text-[12px] dark:text-zinc-400`），字号 12/14 vs live 14/16；`主题颜色` 仅 **6 个** swatch（live 8），且见 §1.11 accent bug。
- **浏览器**：本地是自造 `实时浏览器` 卡 + 原生 `<select>` 权限矩阵；live 为「其他设备上的浏览器 / 读取权限 / 写入和删除权限 / 后台操作」分组与下拉值（`settings-panels.tsx:39-140`，旧 `Card` 样式）。
- **连接器**：把新硬编码目录（仅 Gmail/Google Calendar/MCP 3 卡 + Google Workspace 1 行）与旧 `ConnectorsView embedded`（Google OAuth 卡 + MCP 面板）**上下叠放**；`查看全部` 是不可点的 `<span>`；featured 图标为字母圆角块而非品牌图标（`settings-panels.tsx:615-782`）；截图 `evidence/25-settings-connectors.png` vs live `44-settings-connectors.png`。
- **权限**：多出重复标题「权限」+ 右上 `恢复默认审批` 按钮；措辞与 live 不同；底部本应是「管理权限：连接器 3 / 网站 2 / 空间 0 / 定时任务 2 / 直接网络协议 8」列表，本地变成 4 个滚动按钮且被截断（`settings-panels.tsx:371-470`）；截图 `26-settings-permissions.png` vs live `47-settings-permissions.png`。
- **数据控制**：本地直接嵌入整页 `MemoryView`（`settings-panels.tsx:597-613`），没有 live 的「我们重视你的隐私 / 帮助改进我们的 AI 模型开关 / 导入记忆 / 导出你的信息 / 重置 Muse」四卡结构；截图 `33-settings-data.png` vs live `50-settings-data-controls.png`。
- **帮助/法律/钱包/设备**：`SimpleInfoPanel`（`settings-modal.tsx:69-105,205-265`）全部由无 `onClick`、无箭头/外链图标的静态 `<div>` 行组成（`SettingRow` 无 onClick 时渲染 div）；live 帮助有 `↗/›`、法律每行有 `↗`、可跳转；本地纯占位。截图 `28-settings-help.png` / `29-settings-legal.png` / `30-settings-wallet.png` vs live `51/52/45`。

### 1.8 资源库（Library）

- **默认视图错位（P1）**：`shell.tsx` 初始 `libraryFilter = "all"`；`FILTER_TITLES.all = "Spaces"`（`library-view.tsx:46-47`），`use-library.ts` 对 `all` 返回全部产物。结果：点击资源库默认进入标题「空间」+ 按钮「创建空间」+ 侧栏高亮「全部产物」+ 网格展示所有类型（实测 `evidence/17-library-default.png`，还展示了图片 artifact；移动端 `39-mobile-library.png` 同）。
- 头部多出 搜索框 + 类型下拉 + 刷新按钮（`library-view.tsx:329,360-380`），live 仅 `选择 / 排序 / 创建 X`。
- 侧栏多「全部产物」；`媒体`→应为 `影音内容`，`音频与播客`→应为 `播客`；搜索旁多 collapse 箭头。
- 卡片：3 列、圆角 20 ✅；markdown 预览卡使用硬编码 `#9A7B4F / #1F2937`、`emerald-*`（`library-view.tsx:165-182`），与 Muse token 不一致。
- 移动端：390×844 下 H1「空间」被右侧 4 个动作按钮挤成竖排单字，搜索/筛选横向溢出（`evidence/39-mobile-library.png`）。

### 1.9 Feed / Goals / Ideas

- **Feed**（`evidence/12-feed.png` vs live `25-feed-view.png`）：页面标题显示「简报」；常驻 `动态版块说明` 提示卡（y=104 h=82）把首帖下推到 y=202（live 首帖约 y=124），live 仅在右上齿轮打开弹窗；帖子正文为纯文本（`whitespace-pre-wrap`），可见原始 `**` 与表格管道符，live 为富文本/链接；额外 `feed-edit-hint` 占位卡；提示词弹窗实测 `512×454` vs live `512×442`（`13-feed-guidance-dialog.png` vs live `26-feed-filter-popover.png`），内为英文默认 Prompt。
- **Goals**（`evidence/15-goals.png`、`16-goal-create-dialog.png` vs live `32-goals-view.png`、`33-goals-create-view.png`）：
  - 内容列 `max-w-[848px] px-6` → 内宽 800（H1 x=356）vs live 768（x=372）。
  - 多出「长期目标」分区与 3 个常显操作（蓝色 `追踪`、铅笔、垃圾桶），live 仅行 + `…`；分类术语见 §1.3。
  - 创建弹窗是 **420×474** 完整表单（标题/说明/类型/分类/Cron/关联例程/复选），live 是 **420×210** 的轻量提示弹窗（标题+描述+`立即开始`主按钮）；且提交按钮显示英文 `Create goal`（§4）。
- **Ideas**（`evidence/14-ideas.png` vs live `30-ideas-view.png`）：标题「构想」；`max-w-[768px] px-6` → 内容 720，H1 x=396（其余页面 372），比 live 窄 48px 且整体右偏 24px；内容为 2 组 8 条硬编码模板（无后端数据/hook），live 为动态点子流；副标题文案不同。

### 1.10 命令面板 / 快捷键 / 系统文件表

- **⌘K**（`evidence/06-command-palette.png`、`07-command-palette-query.png` vs live `23/24`）：外框 512×高度 461.6（live 最近访问态 355）、y=178、radius 32 ✅；行高 50 vs 48；但空查询显示的是「最近访问」分组里的 **跳转视图/设置/快捷键**（`use-command-palette.ts:110-150`），不是 live 的最近会话（带头像、摘要、时间）；输入框受字体 bug 为 16/24；无 ↑↓ 键盘选择。
- **快捷键**（`evidence/05-shortcuts-modal.png` vs live `12-shortcuts-modal.png`）：448×646 外框 ✅，但分组内容与 live 完全不同；列出未实现快捷键：`⌘B 关闭导航`、媒体 Space/←/→、全选等，而 `shell.tsx` 键盘处理仅实现 ⌘K/⌘,/⌘//⌘J/Esc/Shift+Esc；键位显示 `⌘K / Ctrl+K` 而非 live 的纯 `⌘K`。
- **系统文件**（`evidence/19-system-files.png` vs live `39/40`）：表格整体对齐（行高 48、圆角 16、列名/类型/大小）；但 H1 x=384（live 376）、表宽 1024（live 1020）；多出刷新按钮；`上次修改` 本地显示 `3h/29m`（live 截图为 `11月27日/周四`）；部分 `.md` 文件大小显示 `0 B`；行内类型 `Text/Image` 未本地化（与 live `Text` 一致但中文 UI 混排）。

### 1.11 交互/主题细节

- **Accent 选择器失效（P1，已实测）**：`theme.ts:133-141` 只设置 `--accent/-hover/-soft`，但新组件用 Tailwind `@theme` 的 `--color-accent`（`styles.css:48`）。实测选择玫瑰红后 `--accent = #E11D48` 而 `--color-accent` 仍为 `#0064d4`（`accent-check.mjs` 输出）；旧 `var(--accent)` 组件变色、新 `text-accent/bg-accent` 组件不变，视觉分裂。另仅有 6 个色点且是 Tailwind 调色板 hex（`theme.ts:20-63`），live 为 8 个品牌色点。
- **暗色模式**：主聊天/设置外框/抽屉 token 层基本正常（`evidence/35-main-dark.png`、`34-settings-dark.png`）；但 `task-detail-modal.tsx` 等旧视图大量 `bg-white / bg-[#fafafa] / text-zinc-700` 无暗色变体，实测 Task Detail 暗色下白底（`evidence/42-task-detail-dark.png`）；`styles.css` 中 `.muse-glass/.muse-glass-strong` 为固定白色且无任何组件使用。
- **移动端（390×844）**：底部导航胶囊 `fixed bottom-4` 与输入栏间距极小、视觉上挤在一起（`evidence/37-mobile-main.png`；`shell.tsx:779-800` 只在 composer 聚焦时隐藏，未预留安全底部空间）；资源库头部错位（见 §1.8）；移动端设置可用，横向 tab 可滚动（`evidence/41-mobile-settings.png`）。

---

## 2. 坏控件 / 占位 / 假交互清单

| # | 控件 / 位置 | 现象与证据 | 源码 | 级别 |
| --- | --- | --- | --- | --- |
| 1 | 助手消息「留下心情」😊 | `onClick: () => undefined`，点了无任何反应 | `views/main-chat-view.tsx:680` | P1 |
| 2 | 用户消息 `…`（More options） | 实际执行「复制」，没有更多菜单；与「复制」重复 | `main-chat-view.tsx:675` | P1 |
| 3 | 输入框右侧麦克风（空输入时） | 是 `<button type="submit">`，空文本提交被 `handleSubmit` 直接 return；`micLabel` 传的是「Send message」；点麦克风无任何声音/提示 | `common/chat-composer.tsx:142-168`、`main-chat-view.tsx:1190` | P1 |
| 4 | 侧栏旁聊 `…` 菜单「保持显示聊天面板」 | `onSelect` 只处理 `show-archived`，`keep-panel` 无分支直接关闭 | `sidebar.tsx:391-414` | P1 |
| 5 | 资源库「选择」按钮 | 只把 `selecting` 置 true 并给**所有**卡片加 ring；没有选中状态/复选框/批量操作，点击卡片仍打开预览 | `library-view.tsx:111,270,311` | P1 |
| 6 | Feed 提示词「编辑/保存」 | 只读写 `localStorage["muse.feed.prompt"]`，从不传给控制面，不会影响 Feed 生成；默认值还是英文 | `hooks/use-feed.ts:7-17,57-65` | P1 |
| 7 | Feed 点赞 / 删除 / 我为何创建此内容 | 点赞仅 `useState`；删除仅 `setHidden` 本地隐藏，刷新即回；`我为何创建此内容` 打开左侧讨论栏而非原因说明 | `feed-view.tsx:55-56,248,296-309,120` | P1 |
| 8 | 抽屉「邮箱」Tab | `EmailInboxPanel loading` 硬编码为 true，无任何邮件数据 hook → 永远骨架；齿轮「邮箱设置」实际打开设置「消息渠道」；下面多出云电脑/连接器卡 | `assistant-drawer.tsx:712-760` | P1 |
| 9 | 设置 钱包/设备/帮助/法律 行 | `SimpleInfoPanel` 全部静态文本行，无 onClick / 外链 / chevron；`Muse 帮助中心/提交反馈/报告问题/隐私政策…` 点击无反应 | `settings-modal.tsx:69-105,205-265` | P1 |
| 10 | 设置 连接器 `查看全部` 与 3 张精选卡 | `查看全部` 是 `<span>`；精选卡「连接」只 scrollIntoView 到下方旧 Google 卡；目录仅硬编码 3+1 项；分类列表固定 1 行 | `settings-panels.tsx:622-782`（`查看全部` 在 744） | P1 |
| 11 | Rail 底部 `下载应用` / 菜单 `下载应用` | 只弹 3.2 秒 Toast「Use your browser menu to install Muse Local as an app.」，不触发安装/下载 | `shell.tsx:551-560,594-597` | P2 |
| 12 | 快捷键弹窗 | 列出的 ⌘B 导航、媒体播放/暂停、全选等在全站无实现；文案/分组与 live 不同 | `shortcuts-modal.tsx:7-48`、`shell.tsx:340-410` | P2 |
| 13 | ⌘K 结果项（artifact / goal） | 只 `onNavigate("library"/"goals")`，不会打开对应 artifact 或定位 goal；无方向键导航 | `hooks/use-command-palette.ts:98-160`、`command-palette-dialog.tsx` | P2 |
| 14 | 文档编辑器返回按钮 | `aria-label=返回系统文件` 但 `title=打开并排聊天`；实际是关闭编辑器；无并排聊天能力 | `document-editor.tsx:170-180` | P2 |
| 15 | Feed「讨论」停靠栏发送 | `sendDock` 把消息拼进主对话 prompt 后跳到 Main Chat 并关闭停靠栏，不是 live 的原地停靠对话 | `feed-view.tsx:134-150` | P2 |
| 16 | 设置「浏览器」权限矩阵 | 使用原生 `<select>`、旧 Card 样式、与 live 分组结构不一致；无其他设备/后台操作/重置浏览器 Cookie 等 live 项 | `settings-panels.tsx:39-140` | P2 |
| 17 | 数据控制 | 嵌入整页 `MemoryView` + `MemorySettingsPanel` + `SandboxResetPanel`，无 live 的隐私说明/改进模型开关/导入导出/重置 Muse 四卡 | `settings-panels.tsx:597-613`、`evidence/33-settings-data.png` | P1 |
| 18 | 移动端底部导航 | 固定胶囊与 composer 间距几乎为零、未预留安全区，底部操作拥挤（截图 37） | `shell.tsx:779-800` | P1 |

---

## 3. 中文本地化全量审计

**方法与规模**：AST 扫描 `packages/web/src` 151 个 `.ts/.tsx` 文件；`zhTranslations` 共 1,253 条；`i18n-coverage.test.ts` 仅匹配 `t("字面量")`，会漏掉 `t(cond ? "A" : "B")`、`t(variableLabel)`、`translateError("…")` 与非 `t()` 直出文案。

### 3.1 真实界面可见英文（P0，直接击穿 Ticket 25「全站中文零漏译」）

| 文案 | 位置 | 触发路径 / 证据 | 修复 |
| --- | --- | --- | --- |
| `Passkeys need a domain name such as localhost or an HTTPS hostname; browsers reject IP-address Relying Party IDs.` 及 HTTPS 版本 | `lib/passkey.ts:4,10` | 以 IP `http://127.0.0.1:8787` 打开 设置→通用→安全与访问；QA `21-settings-general-passkey-english.png` | 返回 i18n key 并在组件 `t()`；`use-passkeys.ts:17,25,74` 同 |
| `Make me a feed about my interests. Keep the tone clear and direct. Ensure that it is quick to skim. Try to avoid clickbait.` | `hooks/use-feed.ts:8-9` | Feed 顶部说明卡 + 说明弹窗（`evidence/12-feed.png`、`13-feed-guidance-dialog.png`；QA `16-feed-realtime.png`） | 按 locale 提供中文默认（或走 `t()`），并把提示词真正接入后端 |
| `Create goal` | `views/goals-view.tsx:266`（`t(form?.id ? "Save changes" : "Create goal")`，词典缺 key） | 目标→创建目标弹窗主按钮（`evidence/16-goal-create-dialog.png`） | 补 `"Create goal": "创建目标"`（或文案改「立即开始」）；扩测试支持三元/变量 key |
| `Needs reauthorization` | `views/connectors-view.tsx:40` | 连接器 `needs_reauth` 状态徽章（`t(statusBadge(...).label)` 缺词典） | 补翻译：「需要重新授权」 |
| `Master switch` | `views/notification-settings-panel.tsx:201` | 设置→消息渠道→投递偏好开关（`t(label)` 缺词典） | 补翻译：「总开关」 |
| `Main Chat` | `settings/general-settings-panel.tsx:212-214`、`views/usage-view.tsx:431-432` | Usage「按对话」直接显示 DB 标题；QA `02-settings-general.png` | `row.threadId === "main"` 时优先 `t("Main Chat")`，或迁移 DB 默认标题 |
| `Make me a feed…` 同源（对话来源） | `feed-view.tsx` 提示卡 | 同上 | 同上 |

### 3.2 `t()` / `translateError()` 动态 key 与兜底英文未入词典（P1）

AST 找出 `t(...)`/`translateError(...)` 实参中不在词典的字面量：
- `translateError("Google authorization failed. Try connecting again.")` — `hooks/use-connectors.ts:64`
- `translateError("Passkeys need a domain name … IP-address origins.")` — `hooks/use-passkeys.ts:17`
- `translateError("This authenticator already has a Passkey registered for Muse Local.")` — `hooks/use-passkeys.ts:25`
- `translateError("Passkeys require HTTPS (or localhost) and a WebAuthn-capable browser.")` — `hooks/use-passkeys.ts:74`
- `t(form?.id ? "Save changes" : "Create goal")` — `views/goals-view.tsx:266`

未包 `t()` 的 hook/lib 兜底错误（多数会在 UI 直出）：
- `lib/use-thread-chat.ts:198,387,445,526,556,579`：`Unable to load Thread` / `Unable to send message` / `Unable to raise the Run budget` / `Unable to start browser Takeover` / `Unable to hand the browser back to Muse` / `Unable to delete Artifact`
- `lib/use-threads.ts:52,130,145,161`：`Unable to load/create/update/delete Side Chat(s)`
- `hooks/use-approval-history.ts:46,71`：`Unable to load approvals` / `Unable to decide approval`
- `components/assistant-avatar.tsx:98`：`alt="Assistant avatar"`（读屏/alt）
- `components/common/chat-list-item.tsx:40`、`common/context-panel.tsx:39` 等默认 props 英文 fallback（目前父组件有传 `t()`，但仍有泄漏风险）
- `views/module-view.tsx:20,52-56` 整屏英文占位（`Foundation milestone`…）；**组件当前无任何引用**，属死代码（但若被接入即整页英文）
- `lib/navigation.ts:54-210` 约 50 条英文 UI 元数据未入词典（仅被 `ModuleView`/类型使用）

### 3.3 中文词典值里的英文残留与格式

- `i18n-zh-extra.ts:627-638` 多条把 `Prompt` 直接留在中文译文里（「简报 Prompt」「对此 Prompt 的修改」「未来的简报会依照这个 Prompt」）；建议统一为「指令 / 提示词」。
- `views/main-chat-view.tsx:750`、`task-detail-modal.tsx:361,437`：硬编码英文单位 `in / out`（真实可见 `38.4k in / 376 out`）。
- `lib/time.ts:30-48`：`formatRelativeShort` 返回 `1m / 3h / 2d`（英文缩写）并直接用于侧栏旁聊相对时间；live 悬停显示 `周三 / 7小时前` 等中文相对时间；应本地化（中文 `1分钟 / 3小时 / 2天` 或与 live 一致的「周X/昨天」）。
- `lib/time.ts:51-80`：`formatFileModifiedLabel` 最近条目输出 `3h/29m`（live 系统文件截图使用「11月27日/周四」）；en 模式外 `formatRelativeZh` 仍输出中文（反向 i18n 问题）。
- 系统文件类型 `Text / Image / PDF / Binary`（`common/system-file-row.tsx:17-34`）、`Owner #`、`SOUL`/`Memory`（身份说明）等中英混排；专有名词（Muse、API、Token、Cron、Markdown、MCP、DuckDuckGo 等）可保留。
- `test/i18n-coverage.test.ts` 只扫描 `t("…")` 直接字面量：建议新增扫描 `t(`, `tr(`, `translateError(` 的**所有**字符串字面量/三元分支，以及 `zhTranslations` 值中的 `Prompt` 等禁用词；并补一个 grep 规则禁止 `lib/passkey.ts`/`hooks/use-*` 直接返回英文句子。

---

## 4. AGENTS.md + shadcn 架构卫生

**统计（`packages/web/src`）**

| 指标 | 结果 |
| --- | --- |
| 文件/行数 | 151 文件，约 31,613 行（`.css/.ts/.tsx`） |
| 色阶类（zinc/slate/gray/violet/indigo/emerald/amber/sky/red…） | **1,729 处 / 27 个文件**（main-chat-view 76 行、task-detail 65、usage 61、settings-view 58、connectors 53、mcp 49、notification 48、sentinel 47、approval-card 42、memory 37、settings-panels 37、routines 32、artifact-preview 28、rich-cards 25、general-settings 23、auth-screen 21、live-browser 17、shell 11…） |
| 原始 hex | 168 处总计：93 在 `styles.css`（token 定义，合理）、22 在头像插画、19 在 `theme.ts`；**34 处散落在 11 个组件**（task-detail 15、settings-view 5、App 4、library 2（`#9A7B4F/#1F2937`）、shell 2、main-chat 1、live-browser 1、auth-screen 1、approval-card 1、brand-mark 1） |
| 旧 `var(--…)` 任意值 | 280 处（`bg-[var(--fill-secondary)]` 等） |
| 旧圆角类 vs 半径 token | `rounded-2xl/3xl/xl/lg` **310 处** vs `rounded-8/10/12/16/22/32` 73 处 |
| `space-y-*` / `space-x-*` | **0** ✅ |
| `w-N h-N` 成对 | **0**（按 ll 匹配）✅ |
| `fixed inset-0` | 5 处（ModalDialog、移动端遮罩、Live Browser、Soul Editor 等）|
| `components/ui` & `common` 直接 `lib/api` / WebSocket / fetch | **0** ✅ |
| 未引用/死代码 | `views/module-view.tsx`（含 violet/fuchsia 渐变与英文占位）无引用；`lib/navigation.ts` 大段英文元数据；`styles.css` `.muse-squircle` 无引用 |
| hooks 位置 | `lib/use-main-chat.ts`、`lib/use-thread-chat.ts`、`lib/use-threads.ts`、`lib/use-approval-alerts.ts` 仍留在 `lib/`（其余已迁入 `hooks/`） |

**超长文件（>400 行）**：`views/main-chat-view.tsx` 1357、`ui/markdown-content.tsx` 1006、`lib/i18n-zh-extra.ts` 977、`shell.tsx` 942、`assistant-drawer.tsx` 927、`views/settings-view.tsx` 926、`task-detail-modal.tsx` 811、`settings/settings-panels.tsx` 782、`views/sentinel-view.tsx` 657、`artifact-preview.tsx` 575、`views/usage-view.tsx` 535、`views/memory-view.tsx` 525、`views/connectors-view.tsx` 520、`views/notification-settings-panel.tsx` 506、`views/routines-view.tsx` 499、`connectors/mcp-connector-panel.tsx` 495、`views/library-view.tsx` 441、`settings/general-settings-panel.tsx` 413。

**规范差距**
- **公用原语已建立但旧视图未迁移**：新增的 `Button/Input/Select/Card/SectionCard/ModalDialog` 等只覆盖 v13 新页面；`settings-view`、`sentinel-view`、`mcp-connector-panel`、`notification-settings-panel`、`memory-view`、`usage-view`、`general-settings-panel`、`task-detail-modal`、`rich-cards`、`artifact-preview` 仍自造 input/button/card/颜色，导致视觉双轨。
- **暗色模式双轨**：新 token 层（`html.dark`）完整，但旧组件靠 `dark:bg-white/[0.06]` 等补丁；`task-detail-modal.tsx` 实测暗色白底（`evidence/42-task-detail-dark.png`），`settings-view/usage/sentinel/connectors/memory` 同类风险。
- **shadcn 约定**：仓库无 `components.json`（非 shadcn CLI 项目，组件为手写 shadcn 风格）；`Select` 为原生 `<select>` 而非可访问 listbox，`ModalDialog` 无焦点陷阱/焦点归还，`Tabs`/`Toast` 原语缺失；`components/ui` 纯净性达标。
- **主题色失联**：见 §1.11，Accent 选择器只改旧 `--accent` 不改 `--color-accent`；暗色下 `--color-accent-action` 未做暗色映射。

---

## 5. 可直接转 /to-tickets 的优先级清单

### P0
- **VX-P0-1 全局字体继承覆盖**：修复 `styles.css:226-231` unlayered `font: inherit`，补按钮/输入/工具栏计算样式测试；验收：H1/H2/H3 12/16 600、按钮 14/20 500、⌘K 输入 17/22。
- **VX-P0-2 中文零漏译收口**：修 §3.1 全部可见英文（Passkey、Feed 默认 Prompt、`Create goal`、`Needs reauthorization`、`Master switch`、Usage `Main Chat`）并扩 `i18n-coverage` 扫描三元/动态/`translateError`。
- **VX-P0-3 Task Detail 弹窗**：解除 `ModalDialog` 默认 `max-w-[512px]` 限制到 960×646、统一 `rounded-32`/阴影/遮罩；修暗色白底；补右栏浏览器/子智能体结构（对照 live 参考图 03）。
- **VX-P0-4 术语统一**：按 GLOSSARY/live 修正 `i18n.tsx`/`i18n-zh-extra.ts` 中 Feed=动态、Ideas=点子、Library=资源库、Main Chat=主聊天、Side Chat=旁聊、影音内容/播客、Goals 分类与权限选项措辞；同步更新现有测试断言。

### P1
- **VX-P1-1 主聊天外壳对齐**：补左侧 `聊天` pill/右侧邀请+免费胶囊（或明确记录不实现）、浮动头像名称/状态、日期分隔器；移除或收纳 `RunStatusCard`/token 统计到详情；输入栏恢复 768×58 并移除 footer；修 composer 高度链路。
- **VX-P1-2 右抽屉比例与内容**：头部高度 302（头像 y=70）、身份卡改正方形（aspect-square）、去掉多余资料卡/说明段；邮箱接真实数据或明确空态而非永久骨架；`查看所有预定任务` 移到预定任务分组下方；活动/批准图标与尺寸对齐。
- **VX-P1-3 文档编辑器全屏化**：打开系统文件时隐藏资源库侧栏（整页仅 rail）；正文列 720；去掉/收纳 `已保存`+保存按钮与多余菜单项；修正返回按钮 title；同步修复 SoulEditor 覆盖 rail 的问题。
- **VX-P1-4 资源库修正**：默认过滤改为 `web`（空间）或给 `all` 正确标题；恢复 live 头部按钮组合（去掉主区搜索/类型/刷新或收纳）；修移动端头部换行/溢出；卡片去 hex。
- **VX-P1-5 设置面板对齐**：连接器改为单一目录数据驱动（去旧 `ConnectorsView` 叠放）、`查看全部` 可点；权限页按 live 分组与「管理权限」列表；数据控制按 live 四卡（或明确本地映射）；帮助/法律/钱包行改为真实链接或按钮；Broswer 面板对齐 live 分组。
- **VX-P1-6 Feed 差异**：去掉常驻说明卡（只保留齿轮弹窗）、提示词接入后端且默认中文、渲染 Markdown/媒体、点赞/删除持久化、`我为何创建此内容` 显示原因；停靠讨论真实会话或明确降级。
- **VX-P1-7 Goals / Ideas 对齐**：Goal 创建弹窗改 420×210 轻量提示（或产品确认保留表单但补中文按钮/术语）；追踪行收敛为 `…` 菜单；内容列 768；Ideas 宽度改 768、接入数据/接口或标注为静态模板并统一文案布局。
- **VX-P1-8 假控件修复**：§2 表中 #1–#10、#17、#18（mood、owner more、mic、keep-panel、library 选择、email 订阅、settings 静态行、连接器查看全部、数据控制、移动端底部安全区）。
- **VX-P1-9 Accent 主题色**：`applyAccent` 同步设置 `--color-accent*`（或改为直接覆盖 `--color-accent`），补齐 live 8 色 swatch；回归验证 `text-accent/bg-accent` 同步变化。
- **VX-P1-10 暗色回归**：清理 Task Detail 及旧视图无暗色变体的 `bg-white/#fafafa/zinc` 表面；补视觉回归。

### P2
- **VX-P2-1 ⌘K/快捷键**：空查询展示真实最近会话（含摘要/时间）；补 ↑↓ 键盘导航；快捷键弹窗按 live 分组与真实实现对齐，删掉未实现条目。
- **VX-P2-2 细节 polish**：rail tooltip x=68、图标从 lucide 描边升级为 Muse 风格填充/Lottie；modal radius 用 39.8px squircle 近似（替换 `rounded-32`）；统一 `muse-glass`/暗色；系统文件去刷新按钮/对齐 376/1020；Feed 弹窗 512×442；Settings nav 4–6px 偏移；头像状态闪电圆底；移动端细节。
- **VX-P2-3 架构治理**：分批将 20+ 旧组件迁移到语义 token（优先 main-chat-view、task-detail-modal、settings-view、settings-panels、usage/sentinel/connectors/memory/notification/routines/mcp/general-settings/rich-cards/artifact-preview），目标 0 palette 类/0 散落 hex/0 旧 `var()`；拆分 >800 行文件（main-chat-view/shell/assistant-drawer/settings-view/task-detail/settings-panels）；迁移 `lib/use-*.ts` 到 `hooks/`；删除 `module-view.tsx` 与未用导航元数据；旧视图改用 `ui/*` 原语（Button/Input/Select/Card/Modal）；补 `ModalDialog` 焦点陷阱与 `Tabs`/`Toast`。
- **VX-P2-4 i18n 收尾**：`in/out`、侧栏 `1m/3h/2d`、`Prompt` 中文值、alt fallback、`formatRelativeZh` 英文模式、`lib/navigation` 文案；把 docs/GLOSSARY 的中英术语表纳入 i18n 回归。

---

## 6. 证据索引

- **本地实拍（1440×710，本次）**：`.scratch/muse-parity-audit/evidence/01`–`42`（`01` 主聊天侧栏开、`02` 收起、`03` rail tooltip、`04` 底部菜单、`05` 快捷键、`06/07` ⌘K、`08` 抽屉动态、`09` 批准、`10` 身份、`11` 邮箱、`12` Feed、`13` Feed 弹窗、`14` Ideas、`15` Goals、`16` Goal 弹窗、`17` 资源库默认、`18` 文档、`19` 系统文件、`20/21` 编辑器+菜单、`22` Task Detail、`23`–`33` 设置各页、`34/35` 暗色、`36` 侧栏、`37`–`41` 移动端、`42` Task Detail 暗色）
- **本地量测**：`.scratch/muse-parity-audit/evidence/metrics-desktop.json`
- **live 对照**：`.scratch/muse-live-audit/screenshots/`（01–60）、`.scratch/muse-live-audit/data/*.json`、`.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md`
- **QA v15 对照**：`.scratch/local-qa-v15/01`–`21` 与 `QA_REPORT.md`
- **复现脚本**：`.scratch/muse-parity-audit/parity-shots.mjs`、`mobile-shots.mjs`、`task-detail-shot.mjs`、`font-check.mjs`、`accent-check.mjs`、`dark-detail.mjs`
- **说明**：为截屏创建的一次性会话记录已从 `muse-control` SQLite 删除，`/tmp` 临时 token 已清理；未修改任何业务数据与源码。
