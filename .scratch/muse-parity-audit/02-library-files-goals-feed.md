# Meta Muse ↔ muse-local 1:1 对齐审计（Area 2/4）

> 范围：Library（Spaces / 文档 / 图片 / 视频 / 播客）、System Files & Document Editor、Memory、Goals、Ideas、Feed、右侧 Status Drawer。
> 方式：**纯只读静态代码核查**（未改源码、未触碰 Chrome CDP 9333）；基线为 `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` 与 `MUSE_AI_RESEARCH_REPORT.md` 的 live 实测。
> 状态图例：✅ 完整对齐 / 🟡 部分实现或行为不一致 / ❌ 缺失或仅占位 / ⚪ 非 live 必备或额外差异（仅标注）

---

## 0. 结论摘要

1. **视觉壳层基本到位，但多处交互是「假按钮 / 本地假状态」**：Library 的「选择」只切换边框不进入多选（无批量删除），「排序」仅按标题 A/Z 翻转；创建按钮仅把 prompt 发到主聊天；Ideas 为源码内硬编码 8 条英文条目，「不感兴趣」只存在组件 state；Feed 的点赞/删除只改本地 state、guidance prompt 仅 localStorage、从未服务端注入。
2. **System Files + DocumentEditor 是「格式可编辑、数据链可保存」的半成品**：全宽表格、8 个核心文件、目录导航、保存/自动保存/下载/删除（非核心）真实可用，但**无新建文件/上传、无实时 `system_file.updated`、`?file=` 深链缺失、编辑器始终保留 280px 侧栏不是全屏面板**；工具栏是 `contentEditable + execCommand` 而非 Lexical，markdown 互转丢代码块/引用/链接/表格；「打开并排聊天」按钮 title 误导且实际执行返回；「下载为 PDF」与「打印」同为 `window.print()`。
3. **Memory 后端强、前端弱且入口错位**：FTS5 + 可选混合向量检索、跨 Thread 注入、pinned、自动蒸馏、memory_search/save/forget、MEMORY.md 双向同步均真实存在；但 MemoryView 仍是旧 zinc/violet 样式；抽屉「记忆」渐变卡打开结构化 Modal 而非 MEMORY.md 全屏编辑器，「人设」卡打开 textarea 弹窗而非统一 DocumentEditor；「记忆」卡日期取的是 `profile.updatedAt`（`use-assistant-drawer.ts:329`），不是 MEMORY.md 更新时间。
4. **Goals 数据模型与 CRUD 完整，但 live 的轻量 420×210 创建体验缺失**：7 分类齐全、Tracking/Long-term 分组、checkbox 状态持久化、Routine 创建可关联；但创建分类后弹出的是完整长表单（远超 210 高），无「立即开始」主按钮；`checkInCron` 仅存储展示，**无任何调度器消费**；Routine 关联后不自动回写目标进度。
5. **Feed 后端只有「存取帖子」**：SQLite `feed_posts` + REST GET/POST/DELETE + Agent `publish_feed_post` + realtime 已有；但无默认 digest Routine / 生成逻辑、无版块说明持久化与注入、无点赞表/接口、无 media/url/tags 展示、帖删除不调 API；378px 停靠聊天壳存在但发送时跳回 Main Chat 而非创建独立讨论 Thread。
6. **右抽屉 360px flex 兄弟列已落地（P0 已还债）**：动态/批准/身份/邮箱 4 Tab 基本结构、活动行/批准历史/身份双渐变卡均真实；但 **Email Tab 是纯占位**——`EmailInboxPanel` 写死 `loading`，无任何 inbox API，虽后端有 Gmail connector 工具却未接 REST；Tab 4 混入云电脑/连接器；身份 Tab 无 IDENTITY.md 编辑器入口。

---

## 1. Library（资源库）

### 1.1 1:1 对照表

| 能力 | Live（实测） | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 280px 专属二级栏 | 280px，搜索 pill 215×36；分组 文件：空间/文档；影音内容：图片/视频/播客；底部固定：系统文件 | `sidebar.tsx:192-260` 渲染 library 变体；`context-panel.tsx:41-46` library `md:w-[280px]`；顶搜索 pill 存在 | ✅ |
| 侧栏分组项 | 空间 / 文档 / 图片 / 视频 / 播客 / 系统文件（无「全部」） | 多出 `library-filter-all`「All artifacts」；搜索框 `librarySearch` 仅存于 `sidebar.tsx:86,193`，**未传给 LibraryView**，侧栏搜索对资源库无效 | 🟡 |
| 顶部 H1 34/40 + 右上动作 | 选择 / 排序 icon / `+ 创建空间` | `library-view.tsx:303-357` 有 `WorkspaceHeader` + Select + Sort + Refresh + Create 蓝按钮；多出 Refresh 按钮 | 🟡 |
| 「选择」多选 + 批量删除 | live 审计确认存在「选择」按钮；语义为多选 | `library-view.tsx:270,311,428` 仅 `selecting` 布尔切换卡片描边；无 selection set、无批量删除、点击卡片仍是打开预览 | ❌ |
| 「排序」 | live 排序按钮（预期弹排序菜单） | `library-view.tsx:271,322` 仅 `sortAsc` 翻转，按 `title.localeCompare` 升/降序（`library-view.tsx:285-289`）；无按时间/大小/类型排序菜单 | 🟡 |
| `+ 创建空间/文档/图片/视频/播客` | 真实创建入口 | `library-view.tsx:59-72,341` 仅 `onSendPrompt(t(LIBRARY_CREATE_PROMPTS[filter]))` → `shell.tsx:331-339` 切回 Main Chat 发消息；后端仅 `create_space` / `create_document` 两个专用工具（`artifacts/builtin-tools.ts:20-21`），图片/视频/播客无专用创建工具，只靠 agent 自行 `publish_artifact` | 🟡 |
| 资源列表/真实数据 | 卡片网格 + 空态 + 骨架 | `use-library.ts:57-123` 调 `api.artifacts`；realtime 监听 `artifact.published/deleted`（`use-library.ts:72-74`）；空态 `library-view.tsx:398-413`；加载态仅一条 `Skeleton h-4 w-40`（`library-view.tsx:392`），非 3 列卡片骨架 | 🟡 |
| 卡片删除/下载/预览 | 卡片操作 | `ArtifactGridCard` 预览/下载/删除/右键菜单均真实；删除调 `api.deleteArtifact`（`use-library.ts:86-108`） | ✅ |
| Space 交互预览 | iframe 实时 HTML 交互 | `library-view.tsx:118-143` 卡片 `iframe sandbox="allow-scripts" srcDoc`；`artifact-preview.tsx:456-467` 预览弹窗同 sandbox；`use-artifact-preview.ts:70-90` 拉取 HTML 文本 | ✅ |
| Space 预览态 | live 审计未确认可直接编辑；当前仅只读预览 | 无编辑 HTML/文档能力：无 PUT artifact 接口（`control-plane/src/app.ts` 仅 GET/POST/DELETE `/api/artifacts`），旧区编辑不可用 | 🟡/⚪ |
| Space 全屏 | 全屏预览/演示 | `artifact-preview.tsx:495-570` 仅 `ModalDialog` `max-w-3xl`、`max-h-[88vh]`，无 fullscreen 路由/按钮 | ❌ |
| Space 下载 | 下载 | 卡片 `<a href=artifactContentUrl(id,true)>`、预览头部下载按钮、菜单下载均真实 | ✅ |
| 卡片按 filter 过滤 | 空间=HTML，文档=markdown/pdf/csv，图片/视频/播客 | `use-library.ts:14-38`；「播客」用 `audio/*` 或文件名含 `podcast` 兜底 | ✅ |
| 卡片样式对齐 live | 圆角 20，无 border 卡片？live 审计空态/骨架卡圆角 20 上半灰下半白 | 卡片样式混合旧色（emerald/serif `#9A7B4F/#1F2937`，`library-view.tsx:165-181`） | 🟡 |

### 1.2 关键缺口

- **P0**：Library「选择」是空操作（无多选态与批量删除）；侧栏搜索未接入列表；创建按钮只是发 prompt 的跳转，未形成可跟踪的创建任务/反馈。
- **P1**：排序仅标题 A/Z；缺全屏 Space 预览；图片/视频/播客无专用创建工具；加载骨架与卡片视觉残留旧配色。

---

## 2. System Files、DocumentEditor 与 SOUL/Memory 编辑器

### 2.1 1:1 对照表

| 能力 | Live（实测） | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 系统文件全宽表格 | 列：名称/类型/上次修改/大小；行 48px、圆角 16 hover；`text-footnote` 13/18 | `system-file-table.tsx:76-114` 表头 4 列 + `SystemFileRow` `h-12 rounded-16 hover:bg-fill-secondary-elevated`（`system-file-row.tsx:52-53`）；列宽 52/14/18/16% | ✅ |
| 8 个核心 `.md` | AGENTS/HEARTBEAT/IDENTITY/MEMORY/PROACTIVE_PREFERENCES/SOUL/TOOLS/USER | `shared/src/system-files.ts:3-12`；后端初始化 `system-files/service.ts:93-130` | ✅ |
| 工作区目录/文件 | agents/assets/config/data/docs/dreams/hooks/memory/subscriptions/user/workspace + 顶层排序 | 后端 `list()` 合并 `listWorkspaceEntries()`（`system-files/service.ts:174-208`）来自沙箱根目录实际列目录；前端 `use-system-files.ts:66-128` 根目录用 `/api/system-files`，子目录用 `/api/sandbox/files`；仅目录置前+字母序 | ✅ |
| 文件夹导航 | 点击文件夹进入、返回上级 | `use-system-files.ts:129-150` folderHistory 栈 + `system-file-table.tsx:38-52` 返回按钮/路径徽章 | ✅ |
| 打开文件 | 点击文件打开编辑器 | `system-files-workspace.tsx:113-129` → `DocumentEditor` | ✅ |
| 创建文件/文件夹/上传 | live 审计未见明确「新建」按钮，属能力边界；当前无 UI | 无新建/上传入口，也无后端 create 接口（仅 list/get/put，`app.ts:1035-1079`） | ⚪/❌ |
| 删除 | 系统文件行可有删除；live 审计未见直接删除，仅编辑器更多菜单删除 | 行右键菜单删除仅对非核心非目录（`system-files-workspace.tsx:159`），走 `DELETE /api/sandbox/files`；**核心 8 文件不可删**（`isCore` 拦截，`use-system-files.ts:156,222`；后端无核心 delete API）；编辑器菜单删除同样 `canDelete=!isCore` | 🟡 |
| 下载 | 编辑器菜单下载 | `use-system-files.ts:188-201` 核心文件用 `downloadTextFile(name, draft)`，工作区文件走 `/api/sandbox/files/raw?download=1`；二进制页有下载链接 | ✅ |
| 实时更新 `system_file.updated` | Task 要求核查 | 无此事件：`shared/src/realtime.ts` 无 system_file 事件；`use-system-files.ts` 未订阅 `useRealtimeEvents`；保存接口不广播。文件列表仅在挂载/手动刷新/删除后重载 | ❌ |
| 全屏编辑器占位 | Rail(72) 保留，**无左侧二级栏**，全宽 1440 | `shell.tsx:440` library 视图始终显示 ContextPanel；`system-files-workspace.tsx` 无隐藏侧栏机制 → 实际为「侧栏 + 内容区」，非全屏 | ❌ |
| `?file=` 深链 | 点击文本文件后 URL 带 `?file=%2FHEARTBEAT.md` | `deep-link.ts:1-70` 只解析 thread/view/approval/run；shell 无 `file` query 处理；`system-files-workspace.tsx` 打开文件不写 URL | ❌ |
| 编辑器 Header | 60px、返回/并排 36、文件名 16/22 600、居中工具栏、`…` 36、关闭 36 | `document-editor.tsx:163-237` 60px 三栏；额外显示保存状态文本 + 保存按钮（live 自动保存无可见标签） | 🟡 |
| 工具栏 B/I/H1/H2/H3/UL/OL | 36×36 圆角 8，分隔线 | `editor-toolbar.tsx` 全部实现，`document-editor.tsx:113-131` 用 `document.execCommand`（已废弃 API，但 Workspace/Chrome 有效）；仅桌面 `sm:flex` | ✅/🟡 |
| 富文本 WYSIWYG vs raw markdown | live 为 Lexical contenteditable | `document-editor.tsx:8-35,282-288` `contentEditable` + `dangerouslySetInnerHTML(markdownToHtml)`；非 Lexical。`lib/markdown-editor.ts` 仅支持 h1-h3/ul/ol/**/斜体/行内代码；**不解析也不回写代码块、引用、链接、表格**，编辑会丢失这些结构（严重数据风险） | 🟡 |
| 查看源代码 | 菜单项（查看源码） | `document-editor.tsx:108-111,248` 切换显示只读 `CodeBlock`（`document-editor.tsx:283-290`），**不是可编辑源码模式** | 🟡 |
| 复制 | 复制 Markdown | `document-editor.tsx:251-257` clipboard 写 `value` + Copied 状态 | ✅ |
| 下载 | 下载 Markdown/原文 | `document-editor.tsx:119-121` → `use-system-files.ts:188-201` | ✅ |
| 下载为 PDF | 导出 PDF | `document-editor.tsx:260` `id==="pdf" || id==="print"` 同为 `window.print()`；无真实 PDF 导出 | ❌ |
| 打印 | 打印 | `window.print()`（会把整个应用壳一起打印，非仅文档列） | 🟡 |
| 删除菜单项 | 红色删除 | 菜单项存在但核心文件 `disabled: !canDelete`；非核心走 sandbox delete | 🟡 |
| 自动保存 | live 自动保存 | `use-system-files.ts:238-248` 1.5s debounce save + Cmd/Ctrl+S（250-259）；但 **只对系统文件**生效；SOUL 编辑器仍手动保存 | ✅ |
| 打开并排聊天 | 头部左侧按钮（live aria-label=打开并排聊天） | `document-editor.tsx:170-179` 按钮 title 写「打开并排聊天」但 `onClick={onBack}`（返回文件列表），**完全没有并排聊天功能** | ❌ |
| SOUL.md 编辑器统一 | live 走同一全屏文档编辑器 | 抽屉「人设」卡打开 `SoulEditorModal`（`soul-editor-modal.tsx`）：`fixed inset-0 z-[80]` 盖住 Rail、plain `<textarea>` 非 WYSIWYG、工具栏仅插入 Markdown 文本、无更多菜单/源码/复制/下载/PDF/打印/删除、手动保存；`use-soul-editor.ts` 读写 `/api/assistant/soul`（后端会同步 SOUL.md） | 🟡 |
| IDENTITY.md / USER.md 等编辑器入口 | 抽屉「身份→编辑」进入 IDENTITY.md 编辑器 | 抽屉 Identity 的「编辑」按钮打开 profile 编辑（名字/头像），不是 IDENTITY.md；IDENTITY.md 只能在 Library→System files 中编辑 | ❌ |
| 文件打开联动 | 打开二进制有下载提示 | `system-files-workspace.tsx:32-112` 二进制页存在但用旧 `bg-background/border-border` 类（旧 token），图片内联预览 | 🟡 |

### 2.2 关键缺口

- **P0**：DocumentEditor 假「并排聊天」按钮；markdown 互转丢代码块/引用/链接（数据损坏）；核心系统文件无创建/上传、保存/更新无实时事件；编辑器非全屏（侧栏未收起）。
- **P1**：无 `?file=` 深链；PDF 导出假实现；SOURCE 模式只读；SOUL 编辑器与 DocumentEditor 两套割裂；IDENTITY.md 无抽屉入口；二进制预览页旧 token 样式。

---

## 3. Memory

### 3.1 1:1 对照表

| 能力 | Live / 需求 | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 跨 Thread 检索与注入 | 主聊 + Side Chat 共享 | `memory/service.ts:732-768` `retrieveContext`（pinned 最多 24 + 相关最多 8）；`chat/orchestrator.ts:3788-3813` 每步以 `latestOwnerQuery` 注入 system message | ✅ |
| FTS5 | 全文检索 | `memory/fts.ts` ensureMemoryFts/searchMemoryFts/searchMemoryLike；`service.ts:507-548` search 组合 FTS→LIKE→子串 | ✅ |
| Embedding 混合排序 | 可配置云 embedding | `service.ts:292-378` settings；`630-731` FTS 0.45 + cosine 0.55，阈值 0.1；`memory-settings-panel.tsx` + `use-memory-settings.ts` 可配 provider/model | ✅ |
| 自动蒸馏 | Run 结束提取 | `service.ts:791-990` `triggerExtraction` → `extractFromRun`，memory 角色模型、JSON 解析、dedupe/merge；`orchestrator.ts:4222` 触发 | ✅ |
| 手动 CRUD / forgot | 编辑/新增/遗忘 | `use-memory.ts` create/update/delete/pin；`app.ts:2319-2387` API；`memory/tools.ts:150-176` memory_forget 按 id/关键词批量删 | ✅ |
| Import / Export | 导出/导入 | `memory/markdown.ts` 自定义 `<!-- muse-memory:start/end -->` 标记格式；`service.ts:550-606` 导入去重（可选 replace）；`memory-view.tsx:118-123,161-229` 支持粘贴/选 `.md` 文件 + 导出下载。**不兼容通用 Markdown/外部 AI 记忆 zip**（必须带标记才会导入） | 🟡 |
| MEMORY.md 双向同步 | 系统文件 ↔ 记忆库 | `system-files/service.ts:133-139` 读取时动态 `memory.exportMarkdown()`；`280-292` 保存 MEMORY.md 时 `memory.importMarkdown(content,{replace:true})` + 写 row；`coreUpdatedAtMs` 取 memories max(updatedAt) | ✅ |
| SOUL.md 双向同步 | Assistant Profile ↔ SOUL.md | `system-files/service.ts:109-129, 144-148` syncSoulFromAssistant/ensureCoreRows；`app.ts:1234` 更新 soul 时同步 | ✅ |
| 身份渐变卡 人设/记忆 | 红/蓝渐变 24 圆角、标题/副标题/日期/心形 | `identity-gradient-card.tsx` 完整；`assistant-drawer.tsx:843-870` 两卡；日期「人设」取 `soulUpdatedAt`（真实），「记忆」取 `updatedDate = shortcutDate(profile?.updatedAt)`（`use-assistant-drawer.ts:329`），**取错数据源** | 🟡 |
| 人设/记忆卡点开 | 进入全屏编辑器（IDENTITY/MEMORY.md） | 人设→`SoulEditorModal`（textarea 弹窗）；记忆→`ModalDialog size=lg` 包裹 `MemoryView`（结构化列表 Modal）；均非全屏 DocumentEditor | 🟡 |
| MemoryView 视觉 | Muse 语义 token / 风格 | `memory-view.tsx` 全篇 zinc/violet/emerald 色阶、渐变光晕、旧圆角/阴影，不符合 Muse 设计系统 | 🟡 |
| 遗忘 UI | 可编辑、可遗忘 | 直接 `api.deleteMemory`，无二次确认/撤销；无按话题批量 forget UI（仅 agent 工具） | 🟡 |

### 3.2 关键缺口

- **P0**：抽屉「记忆」卡日期错误 + 应打开 MEMORY.md 全屏编辑器；身份「编辑」应进入 IDENTITY.md（或 FILE）编辑器。
- **P1**：MemoryView 迁移 Muse token；Import 仅接受自有 marker 格式（与外部记忆迁移不兼容）；删除加确认；把 Memory 视图/设置入口与 live 信息架构对齐。

---

## 4. Goals

### 4.1 1:1 对照表

| 能力 | Live / 需求 | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 数据模型/CRUD/实时 | Tracking vs Goal | `shared/src/goals.ts:3-25` kinds `tracking|goal`、statuses、7 categories；`control-plane/src/goals/service.ts` 完整 CRUD + realtime `goal.created/updated/deleted`；`goals/tools.ts` list/create/update（无 delete tool） | ✅ |
| 分组展示 | 绿 `追踪` 标题 18/26 600 + 绿点；Long-term Goals | `goals-view.tsx:159-211` Tracking（`bg-status-success-tint` 圆+绿点+`text-success`）与 Long-term goals（蓝 accent）两段；行 `GoalTrackingRow` `-mx-2 min-h-[68px] rounded-12 hover:bg-fill-secondary` | ✅ |
| Checkbox 勾选完成 | 20px 方框，状态持久化 | `goal-tracking-row.tsx:18-32` Checkbox；`use-goals.ts:143-163` 调 `api.updateGoal(status: completed/active)`；完成态删除线 | ✅ |
| 7 个分类行 | 健康/人际关系/金融/职业/兴趣/效率提升/其他，24 icon + 16/22 + chevron | `goals-view.tsx:24-32` CATEGORY_META 7 类；`goal-category-row.tsx` 52px 行、icon 24（lucide）、`text-body-medium-muse`、chevron | ✅ |
| 420×210 创建弹窗 | 点击分类 → 420×210 标题 + 描述 + `立即开始`（魔法棒） | `goal-create-dialog.tsx` `max-w-[420px] p-6` 但内容是完整表单：标题/描述/类型/分类/cron/关联 Routine/勾选创建 Routine/取消/提交，高度远超 210；无「立即开始」按钮；无魔法棒 icon | ❌ |
| 创建入口 | 分类行触发 | `goals-view.tsx:224-236` 分类点击 `setForm(emptyGoalForm("goal", category))`；右上 `…` 也能新建 | ✅/🟡 |
| 编辑/删除 | live 行右侧 `…` 菜单 | 当前行内直接展示 3 个按钮：`Track` 文字胶囊 + 铅笔 + 垃圾桶（`goals-view.tsx:99-144`），无统一 `…` 菜单；点击行主体发送「帮我推进目标」prompt 到主聊天 | 🟡 |
| Routine 关联 | 可关联 Routine | 表单可选已有 routine 或勾选创建；`use-goals.ts:100-108` 创建 routine + update goal.routineId；行内 `Track` 按钮（`use-goals.ts:175-210`）创建并关联；关联名称显示在行 meta（`goals-view.tsx:91-97`） | ✅ |
| check-in 调度 | 定期 check-in | `checkInCron` 仅存 DB/展示/作为新建 routine 的 cron 默认值（`use-goals.ts:104,189`）；全仓 grep 无调度器读取 goal.checkInCron，无自动 check-in 运行或进度回写 | ❌ |
| 进度/状态汇报 | 状态变化主动汇报 | Goal 无 progress/lastCheckedIn 字段；Routine 执行结果不会更新 goal（仅 agent 可用 update_goal 自行改） | ❌ |
| 创建弹窗其他字段 | live 极简 | 额外字段（Type/Category/Cron/Routine）在产品上算我方增强，但视觉/交互需二选一或分层 | ⚪ |

### 4.2 关键缺口

- **P0**：420×210「创建<分类>目标」轻量弹窗与「立即开始」流程缺失（现为长表单）。
- **P1**：`checkInCron` 无调度执行；Routine→Goal 进度回写缺失；行操作改为 `…` 菜单。
- **P2**：Goal 无 progress 字段/历史记录；agent 工具缺 delete_goal。

---

## 5. Ideas

### 5.1 1:1 对照表

| 能力 | Live / 需求 | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 个性化 AI 生成 | 基于 memory/goals/chat 主动生成点子 | **完全静态**：`ideas-view.tsx:20-116` `IDEA_GROUPS` 硬编码 2 组 8 条英文文案；`packages/control-plane/src` 无任何 ideas service/route/tool（grep 仅 i18n/command palette 命中） | ❌ |
| 分组 | live 有动态分类（如财务管理） | 硬编码 Everyday life / Productivity | ❌ |
| 行样式 | 40 灰圆头像 + 18/26 标题 + 14/20 描述 + 右侧 24×24 `…` | `idea-row.tsx` 满足：灰圆 40、`text-title-3-medium`、`text-subheadline`、`size-6` 按钮；hover bg | ✅ |
| 页头 | H1 34/40 + 18/26 副标题 | `ideas-view.tsx:104-110` `WorkspaceHeader title + subtitle`；容器 `max-w-[768px]` | ✅ |
| 立即开始 | 发起到聊天/运行 | `ideas-view.tsx:172` `onSendPrompt(t(item.prompt))` → 主聊天 | ✅ |
| 更多类似内容 | 菜单项 | `ideas-view.tsx:174-176` 发 prompt「Give me more ideas like: …」到主聊天 | 🟡 |
| 不感兴趣 + 持久化 | 隐藏并持久 | `ideas-view.tsx:97,177` 仅 `setHidden` React state；刷新即恢复，无 API 持久化 | ❌ |
| 头像/配图 | live 40 圆形占位（可真实头像） | 纯灰圆占位 `idea-row.tsx:27-30` | 🟡 |
| `…` 菜单 3 项 | 立即开始/更多类似内容/不感兴趣（红） | `ideas-view.tsx:148-161` 三项 + danger 红，全部存在 | ✅ |

### 5.2 关键缺口

- **P0**：Ideas 需要真实 AI 生成后端（可为每个用户由 memory/goals/chat 摘要生成的候选条目 + 存储），当前是静态假数据。
- **P1**：「不感兴趣」/「更多类似内容」需持久化并对生成生效（dismissed ids / 反馈），外加空态/加载态。

---

## 6. Feed（动态）

### 6.1 1:1 对照表

| 能力 | Live / 需求 | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 帖子持久化存储 | SQLite + REST + realtime | `feed/service.ts` list/get/create/delete + 广播 `feed.created/updated/deleted`；`app.ts:1264-1281` GET/POST/DELETE `/api/feed`；`use-feed.ts:52-54` 实时刷新 | ✅ |
| Agent 发布帖子 | Routine/对话生成 | `feed/tools.ts` `publish_feed_post` 注册为 built-in tool（`app.ts:606`），支持 title/content/summary/url/source/category/tags | ✅ |
| Routine 自动 digest 生成 | 按 Routine/版块说明生成动态 | 无任何默认 digest Routine / 生成服务；`grep feed` 在 routines/heartbeat 无命中；只有 agent 主动调工具才产生帖子 | ❌ |
| 动态版块说明持久化 | 服务端保存 | `use-feed.ts:7-15,57-69` 存 `localStorage["muse.feed.prompt"]`；无 API/DB 字段；换浏览器/设备丢失 | ❌ |
| 版块说明注入生成 | 真实影响未来 digest | 全仓无服务端读取该 prompt 的代码（grep `Make me a feed` 仅 hook 默认值）；**从未注入任何生成流程**；卡片却宣称「future Feed posts will follow this prompt」 | ❌ |
| 默认文案 | 中文产品默认 | `use-feed.ts:8-9` 默认英文 `"Make me a feed about my interests..."` | 🟡 |
| 版块说明弹窗 | 512×442、textarea 464×260、取消/保存 | `feed-guidance-dialog.tsx` `max-w-[512px]`、`Textarea min-h-[260px]`、双按钮；复用 `ModalDialog` | ✅ |
| 帖子列表（真实帖子） | 无卡片文章流 | `feed-view.tsx:70-94` 合并 posts + activities + routines 为 entries；`FeedPost` 40 灰头像/18 标题/16 正文/40 操作钮 | ✅/🟡 |
| 帖子媒体/链接/标签/分类 | live 有媒体占位/真实图、author handle、链接 | `FeedPost` 有 `media` prop 但 FeedView 从不传；post.url/tags/category 完全未展示；正文把 `summary || content` 纯文本展示 | ❌ |
| 点赞 persistence | live 心形点赞，应持久化 | `feed-view.tsx:55,248` 仅本地 `liked` state；DB/接口无 like 字段与端点（`shared/src/feed.ts` 无 like） | ❌ |
| 我为何创建此内容 | 菜单项，解释生成原因 | `feed-view.tsx:310-312` 点它只是 `openDiscuss(menu.post)` 打开讨论停靠栏，无 provenance 解释 | 🟡 |
| 删除帖子 | 菜单项删除 | `feed-view.tsx:305-306` 仅 `setHidden` 本地隐藏；**后端已有 DELETE `/api/feed/:postId` 但前端 api.ts 无 deleteFeedPost，未调用** | ❌ |
| 讨论停靠聊天 378px | 点击「讨论」左侧停靠栏 + 引用条 + 回复 | `ChatDockPane` 378px `w-[378px]` flex 兄弟列（`chat-dock-pane.tsx`）；`feed-view.tsx:130-183` 含 quote label + 关闭；ChatComposer 含 quote dismiss X | ✅ |
| 讨论 → 独立旁聊 | 应创建/复用 Side Chat Thread | `feed-view.tsx:123-133` `sendDock` 生成字符串调 `onSendPrompt` → `shell.tsx:331-339` 切回 Main Chat 发送；停靠栏无历史消息、无独立 thread；引用仅为标题/摘要非选中文本 | 🟡 |
| 「讨论」草稿区 | 引用正在回复 Muse + 引用摘要 | 显示标题+line-clamp-4 摘要；无对话消息流 | 🟡 |
| Routine/Activity 混入 Feed | live feed 为 Agent/Routine 产出结构化简报 | `feed-view.tsx:95-121` 无真实帖时把 route/activity 直接伪装成 FeedPost 卡片，并把 `hint` 教学卡始终追加为一条 entry | 🟡 |
| 空态 | live 友好空态 | `feed-view.tsx:58-69` 内置 empty post + 常驻 hint 卡 | 🟡 |

### 6.2 关键缺口

- **P0**：版块说明仅 localStorage 且从不参与生成；无任何 digest 生成 Routine/服务；点赞/删除全部假持久化（后端 DELETE 未接）。
- **P1**：讨论应创建真实 Side Chat Thread（保留 378px dock 与引用）；「我为何创建此内容」需真实 provenance；Feed 展示媒体/URL/分类/标签；帖子删除与点赞 API；清理常驻 hint 教学卡与 routines 伪装条目。

---

## 7. 右侧 Status Drawer（4 Tab）

### 7.1 1:1 对照表

| 能力 | Live / 需求 | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 360px flex 兄弟列推挤主区 | flex shrink-0，不覆盖 | `status-drawer.tsx:47-53` `md:static md:w-[360px] md:shrink-0`，关闭时 `md:w-0`，`fixed` 仅移动端；已对齐 live audit P0 | ✅ |
| 头部头像 128 + 编辑钮 + 名称 22/28 + 状态 | 128 圆头像、32 编辑、22/28 500、状态绿/灰 | `assistant-drawer.tsx:298-352` `size-32`=128、编辑圆 32、`text-title-2-medium`、状态文案/图标（含 runningActivity 实时标题） | ✅ |
| 关闭钮 36 位置右上 | 36×36 end-3 top-3 | `status-drawer.tsx:58-66` `right-3 top-3 size-9` | ✅ |
| 4 等分 Tab 滑块 | 327×36 条，79×28 白滑块 elevation-1；顺序 动态/批准/身份/邮箱 | `status-drawer.tsx:70-103` `h-9 rounded-full bg-fill-secondary p-1` + 激活 `bg-fill-primary shadow-elevation-1`；tabs 顺序 ListTodo/ShieldCheck/Fingerprint/Mail（`assistant-drawer.tsx:242-271`），但 label 用 aria 描述性文字「Activity and routines」而非 live 的「动态/批准/身份/邮箱」；批准 tab 有未读红点（live 无） | 🟡 |
| Tab 1 动态：预定任务 + 活动列表 + 查看全部 | 折叠分组、40 图标 74 行、512×233 弹窗 | `assistant-drawer.tsx:459-601` routines 折叠、`ScheduledTaskRow`/`ActivityRow` 74px 行 40 瓦片、`View all` 打开 `ScheduledTasksDialog`（`scheduled-tasks-dialog.tsx` `max-w-[512px]`，非精确 233 高）；图标用 lucide Clock 而非 40 PNG | 🟡 |
| 动态：运行中任务停止按钮 | live 实时任务可 Stop | `assistant-drawer.tsx:571-588` 运行中显示方形 Stop，调 `handleStopActivity` | ✅ |
| 动态：点击活动 → TaskDetailModal | 960×646 双栏（参考图） | `assistant-drawer.tsx:885-893` `TaskDetailModal`（`task-detail-modal.tsx`） | ✅ |
| Tab 2 批准：批准记录 + 展开代码块 | 343×116 行 + 展开代码块；状态行 | `assistant-drawer.tsx:604-682` 含 Pending 区（额外）、`ApprovalHistoryItem`、Policies 统计 chips（额外）、Open Sentinel 按钮（额外）；`ApprovalHistoryItem` 展开代码块见 `approval-history-item.tsx` | 🟡 |
| Tab 3 身份：名称/编辑 + 双渐变卡 | 编辑进入全屏编辑器 | `assistant-drawer.tsx:756-869`：profile 名 + 「编辑」按钮 → `setEditingProfile(true)`（头像/名字编辑，不是 IDENTITY.md 编辑器，`assistant-drawer.tsx:378-457`）；双卡 → SOUL textarea 弹窗 / MemoryView Modal（见 §3） | ❌ |
| Tab 4 邮箱：收件箱 + 齿轮 + 列表 | live Tab 4 是「邮箱」，收件箱标题+齿轮按钮+真实邮件行（骨架） | `assistant-drawer.tsx:706-715`：`<EmailInboxPanel … loading emptyTitle=… onOpenSettings={() => onOpenSettings?.("notifications")} />`，`loading` **硬编码 true**，永远渲染骨架，无 items 传入；后端无 inbox REST（虽 `connectors/tools.ts` 有 Gmail 9 个 agent 工具）；点击齿轮跳通知设置而非邮箱设置 | ❌ |
| Tab 4 额外内容 | live Tab 4 仅邮箱 | `assistant-drawer.tsx:717-753` 额外塞入「云电脑」（live browser 状态/接管/打开）与「Connectors」摘要；接管功能我方增强但混入邮箱 Tab | ⚪ |
| 预定任务弹窗、批准历史、活动详情交互 | live 存在 | 均存在且接真实 hooks（`use-approval-history.ts`、`use-assistant-drawer.ts`） | ✅ |
| 时间/日期真实源 | 身份卡日期来自文件 updatedAt | 记忆卡日期 `updatedDate = shortcutDate(profile?.updatedAt)`（`use-assistant-drawer.ts:329`），非 MEMORY.md 更新时间 | 🟡 |

### 7.2 关键缺口

- **P0**：Email Tab 写死骨架、未接任何数据源（需 inbox 数据 API + 可选 Gmail connector 接入或明确空态/配置引导）；身份 Tab「编辑」应进 IDENTITY.md 文档编辑器而非 profile 编辑。
- **P1**：Tab 标签/图标/tab 4 职责对齐 live（去掉或移走云电脑/连接器）；身份日期取真实 MEMORY.md updatedAt；live 批准记录去掉 Pending/策略/跳转冗余或改到 Sentinel 页。

---

## 8. 跨层能力核查（按审计清单）

- **Library 创建按钮真实 vs stub**：全部为 `onSendPrompt` 跳回 Main Chat（`library-view.tsx:341` + `shell.tsx:331-339`）；后端只实现了 `create_space` / `create_document` 两个工具（`artifacts/builtin-tools.ts:19-22,273-376`），图片/视频/播客必须依赖 `publish_artifact` 通用工具，且按钮无进度/失败反馈。
- **Space 能力**：交互预览 ✅（iframe allow-scripts）；下载 ✅；删除 ✅；**无编辑、无全屏**；无 artifact 更新 API（只有 publish/delete）。
- **System Files 实时**：无 `system_file.updated` 事件（`shared/src/realtime.ts` 无定义；`system-files/service.ts` 无 RealtimeHub 依赖；前端无订阅）。
- **DocumentEditor 菜单逐项**：查看源代码 🟡（只读展示）；复制 ✅；下载 ✅；下载 PDF ❌（同 Print=window.print）；打印 🟡；删除 🟡（仅非核心）；额外保存/还原真实；**并排聊天 ❌**（按钮 title 假、onClick 返回）。
- **Memory 跨 Thread/检索/同步**：全部真实 ✅；Import/Export 为私有 marker 格式 🟡；UI 旧样式 🟡。
- **Goals**：见 §4；`checkInCron` 无消费者；Routine 关联真实但无进度回写。
- **Ideas**：见 §5；硬编码 + 本地隐藏。
- **Feed**：见 §6；prompt 不服务器持久化、不注入；点赞/删除假；讨论跳主聊；无默认 Routine digest 生成。
- **Right Drawer / EmailInboxPanel**：见 §7；EmailInboxPanel 是纯展示壳，唯一调用方写死 `loading`，未接 Gmail connector 数据（Gmail 仅有 agent 工具层，无 REST 收件箱接口）。

---

## 9. 优先级 Gap 清单（可直接拆 Ticket）

### P0（功能真实性/数据正确性，必须先修）

1. **P0-1 Library 侧栏搜索接入 + 移除伪「All artifacts」或对齐 live 分组**：`sidebar.tsx:86,193` 的 `librarySearch` 下沉到 `useLibrary`/LibraryView；同时把「选择」升级为真实多选 + 批量删除（`library-view.tsx:270,311,428` 目前纯高亮）。
2. **P0-2 DocumentEditor 真全屏 + 真并排聊天 + markdown 保真**：`system-files-workspace.tsx`/`shell.tsx` 打开文档时隐藏 280px 侧栏并支持 `?file=`；实现并排聊天（或至少去掉假 title 并接 ChatDockPane）；`lib/markdown-editor.ts` 改 Lexical/成熟 markdown 编辑器或补全代码块/引用/链接/表格互转，防数据丢失。
3. **P0-3 System Files 创建/删除/实时闭环**：新增新建文件/文件夹（含核心文件保存后广播 `system_file.updated`）、核心文件删除策略与确认、前端 `useSystemFiles` 订阅实时事件；删除/保存操作统一错误与成功反馈。
4. **P0-4 Memory 身份入口与日期修正**：抽屉「记忆」卡改打开 MEMORY.md 全屏编辑器（复用 DocumentEditor + 保存→`importMarkdown replace` 已有能力），日期用 MEMORY.md/最新 memory 时间；「人设」卡复用统一编辑器（或让 SoulEditorModal 与 DocumentEditor 共用壳）；「编辑」按钮进入 IDENTITY.md。
5. **P0-5 Goals 轻量创建弹窗（420×210）**：点击分类弹出 live 风格 420×210 说明 +「立即开始」（可保留高级表单为「更多选项」）。
6. **P0-6 Feed 版块说明服务端化 + 真删除/点赞 API + 默认 digest 生成链路**：新增 feed guidance 存储与 API、注入 Routine/生成 prompt（含中文默认）；接入已有 `DELETE /api/feed/:postId` 与 like 持久化；补默认/可创建的 Feed digest Routine（或明确由某 Routine 调 `publish_feed_post`）。
7. **P0-7 Ideas 真实生成 + 持久反馈**：新增 ideas service/API/tool 或基于 memory/goals/chat 的生成任务；「不感兴趣」写库并过滤。

### P1（核心体验与信息架构）

8. **P1-1 右抽屉对齐 live**：Tab 标签/图标改「动态/批准/身份/邮箱」；把云电脑/连接器移出邮箱 Tab；批准 Tab 精简；预定任务图标与弹窗尺寸对齐。
9. **P1-2 Email Tab 接真实数据源**：后端新增收件箱读取 API（复用 connectors Gmail 操作，经 Sentinel 管控）或明确「连接 Gmail」引导态；`EmailInboxPanel` 传真实 loading/items/empty，齿轮跳邮箱相关设置。
10. **P1-3 DocumentEditor 菜单真值化**：PDF 导出用打印专用布局/服务端渲染（不要与 Print 共用整页 `window.print()`）；Print 时仅打印文档正文；源码模式支持双向编辑（或明确只读）。
11. **P1-4 Goals check-in 调度与 Routine 回写**：调度器消费 `checkInCron`、生成 Run/通知并在完成时更新目标进度/状态；行操作收敛为 `…` 菜单。
12. **P1-5 Feed 讨论真 Thread + provenance**：讨论创建/复用 Side Chat Thread（378px dock 留原处显示真实消息流）；「我为何创建此内容」展示帖子 run/thread 来源；展示 media/url/category/tags。
13. **P1-6 MemoryView 视觉迁移 + Import 兼容**：去 zinc/violet 改 Muse token；支持普通 Markdown/外部记忆导入与覆盖提示；删除二次确认。
14. **P1-7 Library 排序菜单与创建反馈**：按时间/名称/类型真实排序菜单；创建按钮发消息后给出明确进行中/完成状态或直接调用创建接口；补齐图片/视频/播客创建能力路径。

### P2（打磨与增强）

15. **P2-1 Space 全屏预览/演示模式与下载体验**；卡片加载骨架网格对齐 live。
16. **P2-2 Goals 进度字段与历史记录**；agent 工具补齐 `delete_goal`；完成态/归档视图。
17. **P2-3 Ideas 分组动态化、配图/头像、空态与「更多类似」生成结果回流**。
18. **P2-4 二进制文件预览页迁移语义 token；系统文件表头/列宽微调；移除 core 文件刷新闪烁**。
19. **P2-5 Feed 移除常驻 hint/教学卡及 routines 伪装条目；无真实帖时给真实空态并引导配置 Routine**。
20. **P2-6 SOUL/IDENTITY/MEMORY 统一自动保存状态与快捷键（⌘S）**。
