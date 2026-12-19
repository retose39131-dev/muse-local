# Meta Muse ↔ muse-local 1:1 对齐审计（Area 1/4：Chat、Side Chats、Sub-agents、Built-in Tools、Proactive Steering & Multimodal）

> **审计时间**：2026-12-18 · **仓库基线**：`muse-local@043506b`（只读静态代码核查）
> **方式**：逐文件阅读 `packages/control-plane/src/{chat,agent,artifacts,memory,goals,feed,routines,system-files,web,sandbox,browser,notifications,assistant,llm}` 与 `packages/web/src/components/{views/main-chat-view.tsx,common/*,task-detail-modal.tsx,sidebar.tsx,assistant-drawer.tsx,shell.tsx}` 及对应 hooks；**未修改任何源码、未触碰 Chrome CDP 9333**。
> **Live 基线**：`.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md`（2026-12-18 登录态实测）、`.scratch/muse-ai-research/REPORT.md`（官方 Help Center/设计博客/安全博客，下称「官方文档」）、`.scratch/muse-local-v1/ui-reference/`（`MUSE_RESEARCH_REPORT.md`、`MUSE_WEBUI_REDESIGN_SPEC.md`、官方实拍图 `03-desktop-task-detail-subagent-modal-zh.jpg`、`02-task-detail-subagent-modal.jpg`、`v13-feedback/`）。
> **状态图例**：✅ 对齐 / 🟡 部分实现或行为不一致 / ❌ 缺失、占位或不可用 / ⚪ 非 live Web 核心能力或 live 未直接实测（仅备注）
> **说明**：live 实测未捕获到任务详情弹窗真实内容（仅 loading 外壳）与邮箱真实列表；涉及这两处的 live 基线采用官方参考图/官方文档并已逐项标注来源。跨 Area 2 的 Library/System Files/Goals/Feed 数据与右抽屉细节见同目录 `02-library-files-goals-feed.md`，本报告只在影响 Area 1 行为时引用。

---

## 0. 结论摘要

1. **后端骨架真实且深**：non-turn-based 主对话（Run 进行中可插话，`run_steering` 持久化并在下一步注入）、Side Chat 独立 Thread + 自动中文标题、流式消息 + 重连恢复、Sentinel 权限闸门、跨 Thread Memory（FTS5 + 可选混合向量 + 自动蒸馏 + 固定画像注入）、8 个核心 System Files、Artifacts/Spaces/Documents、Google Workspace + MCP 动态工具、Web Search/Fetch、Sandbox 文件/Shell、Browser 5 工具 + Takeover 硬锁、Cron Routine、Heartbeat、子智能体（depth=1）均已落在真实代码与 SQLite 表上，且对应测试文件存在。
2. **P0 级真实缺口集中在 3 处**：
   - **多模态链路基本未打通**：附件只以「workspace 路径清单」文本注入模型（`llm/gateway.ts:27-32` 仅 `content: string`，无 image/audio content parts），聊天内只渲染 `name + size` chip，没有内联图片/音频卡；Composer 的麦克风按钮是假按钮（无任何 `MediaRecorder`/`SpeechRecognition`）；无图像/视频/音频/播客生成或转写工具，且 Artifact 类型/MIME/预览不支持 audio/video。
   - **Proactive 调度不完整**：无一次性提醒、无地点提醒、Cron 仅 5 字段 UTC；Goal 的 `checkInCron` 是**死字段**（全仓无调度器消费）；Heartbeat 为内存态固定 30 分钟定时且把 HEARTBEAT.md 任意非标题行当清单；无防打扰阈值（每次 Run 完成都发通知）；Feed 版块说明仅存 `localStorage`、**从未注入 Agent**；Ideas 为前端硬编码静态数据。
   - **消息级交互缺口**：Quick Options 选中态只存在组件 state，刷新即丢且可重复点击发送；消息 hover 操作轨中「留下心情」是空回调（无 reaction 数据模型/API）；「更多选项」实际执行「复制」；Reply 只是把 `> 摘要` 拼进输入框，无结构化引用；无未读状态/徽标。
3. **子智能体**：编号/标签/时间轴/详情双栏/共享 Sentinel+预算/最大深度 1 已实现；但**严格串行**（`for...of` 逐个 await，无并行）、无实时状态短语（悬浮头像仅 `Connected/Working/Warming up`，抽屉只在 20s 轮询中显示 run 标题），Task Detail 打开后不订阅实时事件、尺寸为 `1240×92dvh` 而 live 为 `960×646`。
4. **视觉残留**：主聊天仍保留 live 已移除的 token 统计、内联 RunStatusCard/Action log 与大量 zinc/violet 旧样式类（`main-chat-view.tsx`、`rich-cards.tsx` 等）。

---

## 1. 主聊天与 Side Chats（Main Chat & Side Chats）

### 1.1 1:1 对照表

| 能力 | Live 基线（实测/官方） | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 持续 Main Chat、非回合制 | 全局唯一 Main Chat，非回合制；Agent 回复中可继续追问/打断；Side Chat 独立主题共享 Memory（live 审计 §3.3；Research §3.3） | `chat/orchestrator.ts:634` 固定 `main`；`sendOwnerMessage`（`:1379`）在有 activeRun 时插入 owner 消息 + `run_steering` 并返回 `steering: true`（`:1417-1484`）；Side/主聊共享 `messages` 表与 Memory | ✅ |
| 中途纠偏（Steering）语义 | Run 进行中可随时插话纠偏；应尽快影响下一步推理 | `run_steering` 仅在下一轮模型调用前由 `consumePendingSteering` 消费（`orchestrator.ts:2503-2538, 3749-3775`），并生成 `kind:"steering"` 步骤；`sendOwnerMessage` **不 abort 当前流或正在执行的工具**（只有 `stopRun` 在 `:1895` abort `controller`）→ 长流/长工具期间插话要等当前步骤结束；UI 文案已写明「steer the next reasoning step」（`main-chat-view.tsx:1175,1315`），测试覆盖 `main-chat.test.ts:365-448` | 🟡 |
| 流式回复与刷新恢复 | 实时流式气泡；刷新后恢复历史与 Run 状态 | `processRun` 增量 `thread.message.delta`（`orchestrator.ts:3910-3945`），`getThreadState` 返回 thread/messages/activeRun/latestRun/approvals/artifacts（`:1065-1095`）；`use-thread-chat.ts` WebSocket 事件 + 重连（`:220-330`） | ✅ |
| 停止/暂停 | live 输入区流式时右侧切停止按钮、`Esc` 中断（WEBUI 规范 §3.1/§3.5） | `Esc` 全局派发 `muse-stop-streaming` → `chat.stopRun(activeRun.id,"cancel")`（`shell.tsx:391-415`；`main-chat-view.tsx:860-868`）；`RunStatusCard` 有暂停/取消（`:1071-1079`）；浏览器悬浮 pill 有停止任务；**输入区流式期间没有停止按钮**，`ChatComposer` 只有「有文字→上箭头发送 / 空→麦克风」两态（`chat-composer.tsx:142-160`） | 🟡 |
| 气泡样式与连续分组圆角 | 助手 `#e9eaeb`、用户 `#B8DBFE` 黑字、22px 圆角、组内收紧 6px、助手 max 720/用户 max 520（live 审计 §3.3） | `common/chat-bubble.tsx:17-46` 完整实现 `ChatBubble` 与 `groupPosition` 收紧；`main-chat-view.tsx:1089-1107` 按相邻角色计算分组位置 | ✅ |
| 消息 hover 操作轨 | 助手：心情/回复/更多；用户：更多/复制/回复；hover 气泡旁出现 28×28 按钮（live 审计 §3.3，截图 `09`） | `common/message-actions.tsx:20-52` 支持 hover 显隐（默认 `visible=false` → `opacity-0 group-hover:opacity-100`）；但 `main-chat-view.tsx:664-688`：助手「Leave a reaction」`onClick: () => undefined`（空操作）、「More options」绑定 `copyContent`（实际复制，标签误导）；用户「More options」同样只复制；所有按钮在 `opacity-0` 时仍可 Tab 聚焦/点击 | 🟡 |
| 复制消息 | hover 复制可用 | `main-chat-view.tsx:664-668` `navigator.clipboard.writeText(message.content)`；无「已复制」反馈 | ✅ |
| 结构化回复/引用 | 引用/回复对应消息（live hover 回复轨） | `handleReply` 仅往草稿拼 `> ${content.slice(0,160)}\n`（`main-chat-view.tsx:949-956`）；`ChatComposer.quote` 属性已实现（`chat-composer.tsx:31,93-101`）但 **MainChatView 未传 `quote`**，仅 Feed 停靠栏使用；回复消息无 `replyToMessageId` 等结构字段 | 🟡 |
| Emoji Reaction / 留下心情 | 消息 hover 可留下心情（live 截图 `09`） | 全仓无 reaction 表/API/事件；唯一相关代码是空回调（`main-chat-view.tsx:680`） | ❌ |
| Quick Options 呈现（present_options） | 助手气泡底部全宽虚线按钮组；选中 2px 实线黑边 + 黑色圆形对勾；点击把 `sendText` 作为下一条用户消息发出（live 审计 §3.3 及截图 `09`） | 工具 `present_options`（`agent/control-tools.ts:88-127`，仅主 Agent 可用）→ `persistPresentedOptions` 写 `messages.options`（`orchestrator.ts:2713-2778`）→ 实时 `thread.message.updated`；`QuickOptionList` 虚线/实线/对勾/disabled 样式完整（`common/quick-option-list.tsx:33-62`）；点击 `QuickOptionList onSelect` → `handleQuickOption` → `chat.sendMessage(sendText)`（`main-chat-view.tsx:944-948, 1110-1116`）；测试见 `muse-primitives.test.tsx:166-182` | ✅ |
| Quick Options 选择态持久化 & 一次性 | 已选项应保持选中、避免重复提交（live 参考图选中态） | `selectedOptions` 是 `MainChatView` 内 `useState<Record<number,string>>`（`main-chat-view.tsx:802`），无服务端字段/无 localStorage → 刷新或切换 Thread 即丢；点击后按钮未禁用、`selectedValue` 仅本地高亮，发送完成后仍可再次点击重复发送（`quick-option-list.tsx:35-45` 仅受 `disabled={sending}` 短时限制） | ❌ |
| 消息内文件/图片/音频/产物卡片 | 助手消息可内嵌文件卡片、生成图片、播客播放器卡、Artifact 交互预览卡（WEBUI 规范 §3.1；live 参考图 `01`） | 已发布产物在消息下渲染 `ArtifactCard`（`main-chat-view.tsx:753-775`，含图片缩略图、预览弹窗、下载、删除、右键菜单）；但**普通附件**只渲染 `FileText` 图标 + 名称 + 大小 chip（`:711-731`），无图片缩略图、无音频播放器、无文件预览卡；`attachment.kind` 全无 | 🟡 |
| 附件上传（+ 按钮 / 拖拽 / 待发 chip / 删除） | `+` 附件按钮支持上传（live 审计 §3.3 输入栏 32×32 `+`） | `use-attachments.ts` 上传；`main-chat-view.tsx` 支持 file input 多选、拖拽 drop、待发 chip、删除、大小显示；限制 10MB/个、单条最多 20 个（`shared/chat.ts:8-11`），任意 MIME 均带 base64/二进制写入 Sandbox `attachments/`（`attachment-service.ts:96-150`） | ✅ |
| 附件来源菜单 / 语音 / 相机等 | 输入区 `+` 附件菜单（live 截图仅见 `+` 按钮，菜单未实测 ⚪） | 点击 `+` 直接触发隐藏 `<input type=file multiple>`，无任何来源菜单/截图/剪贴板按钮（`main-chat-view.tsx:1231-1240`） | 🟡 |
| 附件进入模型（多模态理解） | 图像/音频应被模型实际看到/听到（官方文档：Muse 多模态模型 Muse Spark/Image/Voice） | 模型中仅注入文本清单：`[Attachments in the Sandbox workspace — read with sandbox_read_file]\n- name: path (mime, bytes)`（`attachment-service.ts:70-80`；`orchestrator.ts:2475-2478`）；`LlmConversationMessage.content` 为纯字符串（`llm/gateway.ts:27-32`），`toModelMessages` 无 image/audio part（`:115-160`）；模型要读二进制只能 `sandbox_read_file`，但网关无视觉/听觉输入能力 → 上传图片/音频对模型不可见 | ❌ |
| Composer 外形与行为 | 768×58 玻璃胶囊、radius 32、blur 36、elev-1；`+` / textarea 15/24 / 右按钮；Enter 发送、Shift+Enter 换行 | `common/chat-composer.tsx:77-162` 完整实现（玻璃 0.76+36px、radius 32、shadow-elevation-1、32px `+`/右按钮、15/24 textarea）；`main-chat-view.tsx:1169-1320` 接入 placeholder/steer 提示与底部状态行；Enter 提交、Shift+Enter 换行（`chat-composer.tsx:129-134`） | ✅ |
| 语音输入（麦克风） | live 输入区右侧麦克风按钮 aria-label「语音输入一条消息」（live 审计 §3.3）；官方多端支持实时语音/语音转写 | `chat-composer.tsx:142-160`：空文本时渲染 `<Mic />` 的按钮，但它是 `type="submit"`，点击触发 `handleSubmit` → 空文本直接 return（`main-chat-view.tsx:927-928`），**没有任何语音采集/转写实现**（全仓 grep 无 `MediaRecorder`/`SpeechRecognition`/`getUserMedia`/`speechSynthesis`/`AudioContext`） | ❌ |
| Side Chat 创建与实时出现 | 左上聊天 pill 开面板，旁聊分组 `+` 新建；创建后实时出现在侧栏（live 审计 §3.2） | `sidebar.tsx` `+` 调 `threads.createSideThread` → `POST /api/threads`；`orchestrator.ts:739-778` 创建 side thread 广播 `thread.created`；`use-threads.ts` WebSocket 处理 `thread.created/updated/deleted`；Agent 工具 `create_side_chat`（`chat/thread-tools.ts:41-134`） | ✅ |
| Side Chat 自动中文标题 | 创建后自动生成标题（Ticket 要求；live 截图示例多样中文标题） | `sendOwnerMessage` 首条 owner 消息生成 16 字内临时标题并广播（`orchestrator.ts:1408-1435`），随后后台用 memory/reasoning 路由生成 4–12 字纯中文标题（`:1275-1364`），`titleManuallySet` 保护手动重命名；仅接受中文标题（非中文/长度不符丢弃） | ✅ |
| 自动标题延迟/即时性 | 首次发送后标题应尽快稳定 | 临时标题按原文截断 16 字；LLM 标题为异步 fire-and-forget（`:1545-1550`），无失败重试/超时提示；仅首条 owner 消息触发 | 🟡 |
| Side Chat 列表行 hover：时间 + `…` | 行 hover 才显示相对时间与 `…` 菜单（live 审计 §3.2 截图 `14`） | `common/chat-list-item.tsx:118-145`：相对时间始终渲染（opacity 80→100），`…` 默认 `opacity-0 group-hover:opacity-100`；当前选中行显示 `…`；行高 36、radius 12、14/20、激活 `bg-fill-secondary-elevated`（`:54-62`） | 🟡（时间常显，未完全对齐 hover 才显） |
| 右键菜单（置顶/重命名/归档/删除） | 旁聊右键菜单 224 宽 4 项，含图标，删除红色 `#c01f37`（live 审计 §3.2 截图 `15`） | `sidebar.tsx:410-452` 复用 `FloatingMenu` 224 宽；`ChatListItem` `onContextMenu` 打开；4 项带 `Pin/Pencil/Archive/Trash2` 图标、删除 `danger`；`…` 按钮打开同一菜单；pin 排序由 `use-threads.ts:5-15` 保证；**删除/归档无确认弹窗**，删除会立即取消该 Thread 的 Runs 与待审批（`orchestrator.ts:900-935`） | ✅ / 🟡（无确认） |
| 内联重命名 | 重命名（live 截图 `15` 菜单项） | `sidebar.tsx:106-114` + `chat-list-item.tsx:66-106`：输入框 Enter 保存、Esc 取消、按钮保存/取消；提交 `PATCH /api/threads/:id` 并 `titleManuallySet=true`（`orchestrator.ts:853-878`） | ✅ |
| 置顶排序与归档 | 置顶优先；归档聊天可切换显示（live 审计 §3.2 截图 `16`） | `use-threads.ts` 按 kind/main→side、pinned、updatedAt 排序；`sidebar.tsx:360-383` 归档区默认折叠，可展开；选项菜单第二项切换 `显示/隐藏已归档的聊天`（`:396-408`） | ✅（显示偏好未持久化） |
| 旁聊选项「保持显示聊天面板」 | 菜单项「保持显示聊天面板」（live 审计 §3.2 截图 `16`） | `sidebar.tsx:391-394` 存在菜单项，但 `onSelect` 只处理 `show-archived`，**点击 keep-panel 无任何效果**（`:404-409`） | ❌ |
| 未读徽标 / 未读加粗 / 蓝点 | 左 Rail 聊天图标右侧蓝色未读点；列表未读项加粗 500 + 蓝点（live 审计 §3.1/§3.2） | `threads` 表无 read/unread/lastReadAt 字段（`db/schema.ts:127-138`）；全仓 grep `unread` 在 `packages/{web,control-plane,shared}/src` 下零命中；`AppRail` 的 `badge` 实际是 activeRuns 指示（`shell.tsx:493-500`）；`ChatListItem` 无未读加粗/蓝点 | ❌ |
| 侧栏搜索 | 搜索 pill 179×36；支持搜索（live 审计 §3.2） | `sidebar.tsx:101-105` **只在已加载的全部 thread 上按标题客户端过滤**；服务端 `GET /api/threads?q=` 实际支持标题 + 消息内容 `instr` 搜索（`orchestrator.ts:667-689`），但前端 `use-threads.ts:44` 只拉 `archived=all`、从不带 `q`；不搜消息内容、无 loading/无结果计数 | 🟡 |
| 全局搜索 ⌘K | 512 宽，最近访问 + 结果列表，↑↓ 导航/Enter 打开（live 审计 §3.6，截图 `23`/`24`） | `common/command-palette-dialog.tsx` 外壳/尺寸/输入区 64h/行 48h 已对齐；`use-command-palette.ts:59-190` 搜索已加载 threads/artifacts/goals + 跳转/设置/快捷键项；**无「最近访问」/无时间标签/无 ↑↓ 高亮选择**（仅 Enter 执行首项，无结果时 Enter 把 query 当消息发给当前 Thread，`:194-200`）；每次打开重新拉 artifacts/goals | 🟡 |
| 侧栏当前 Run 指示 | live 活动日志在右抽屉；侧栏是否显示运行指示未直接实测 ⚪ | `chat-list-item.tsx:126-136` 活动 pulse 图标 + `data-run-status`；`sidebar.tsx` 传 `activeRunByThread`；主聊天行 `main-active-run` | ⚪ / 增强 |
| 主聊天顶部/空态/旧视觉残留 | live 主聊天无 token 统计、无内联 RunStatusCard/Action log；内容列 768（live 审计 §3.3/§4.1） | `main-chat-view.tsx:401-632` 渲染 `RunStatusCard`（状态胶囊/暂停/取消/预算/步骤列表）；`:735-751` 渲染 `message-token-stats`（live 已无）；`:660-770` 大量 zinc 色与旧边框；空态建议卡/Suggestion 与 live 不同（额外增强）；`computeGoalProgress` 是本地启发式（`:279-304`） | 🟡（P1/P2 视觉对齐） |

### 1.2 关键证据速查

- Steering：`packages/control-plane/src/chat/orchestrator.ts:1379-1558`（发送/steering 写入）、`:2503-2538`（消费写入 steering step）、`:3749-3775`（processRun 每轮模型前消费）；`handleToolCalls` 循环 `:2955` 串行，且无中途 abort。
- Quick Options：`packages/control-plane/src/agent/control-tools.ts:88-127`；`packages/control-plane/src/chat/orchestrator.ts:2713-2778`；`packages/web/src/components/views/main-chat-view.tsx:802, 944-948, 1109-1116`；`packages/web/src/components/common/quick-option-list.tsx:33-62`。
- 消息操作轨/回复/复制：`packages/web/src/components/views/main-chat-view.tsx:664-688, 949-956, 1117`；`packages/web/src/components/common/chat-composer.tsx:31, 93-101`。
- 附件：`packages/control-plane/src/chat/attachment-service.ts:70-80, 96-150`；`packages/control-plane/src/llm/gateway.ts:27-32, 115-160`；`packages/web/src/components/views/main-chat-view.tsx:711-731, 1231-1285`；`packages/shared/src/chat.ts:8-11`。
- 语音缺失：`packages/web/src/components/common/chat-composer.tsx:142-160`（Mic 为 submit）；`packages/web/src/components/views/main-chat-view.tsx:927-928`（空草稿直接 return）；全仓无语音 API。
- 自动标题：`packages/control-plane/src/chat/orchestrator.ts:1275-1364`、`:1408-1435`。
- Sidebar 搜索/归档/菜单：`packages/web/src/components/sidebar.tsx:101-105, 193, 360-408, 410-452`；服务端搜索 `packages/control-plane/src/chat/orchestrator.ts:667-689`；无未读字段 `packages/control-plane/src/db/schema.ts:127-138`。

---

## 2. Sub-agents 与 Task Detail 双栏弹窗

### 2.1 1:1 对照表

| 能力 | Live 基线（实测/官方） | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 子智能体派生工具 | live 任务详情时间轴展示 `子智能体 01`（官方参考图 `03-desktop-task-detail-subagent-modal-zh.jpg` / `02-task-detail-subagent-modal.jpg`） | `agent/control-tools.ts:12,31-85` `spawn_subagent`（`task` 1–8000 字、`label` ≤80）；仅主 Agent 注入 `runSubagent`（`orchestrator.ts:2815-2827`），子智能体无该能力 | ✅ |
| 自动编号与标签 | `子智能体 01`、`02`…（官方参考图；live 弹窗 loading 未展开，按参考图） | `orchestrator.ts:3292-3310` `max(subagentIndex)+1`，编号 `String(index).padStart(2,"0")`；默认 label `子智能体 NN`，可自定义 label；持久化 `run_subagents`（`db/schema.ts:301-324`） | ✅ |
| 上下文隔离 | 子代理独立执行聚焦任务并返回摘要 | `orchestrator.ts:3344-3357` 独立 system prompt + 仅 `task` 用户消息，不继承主对话；但工具集除 `spawn_subagent`/`present_options` 外**全部开放**（`:3331-3343`，包含 thread/memory/goal/feed/routine/artifact/web 等控制类工具），比 live 描述的「文件、shell、浏览器或连接器任务」更宽 | 🟡 |
| 共享 Sentinel 策略 / Approval / 预算 | 沿用同一 Run 的权限和预算 | 子智能体复用同一 `runId` 与主 `controller`；其工具调用走同一 `handleToolCalls` → `sentinel.evaluate` + `approvals.create`/`waitForApproval`；每轮循环 `usage.evaluateRunBudget(input.runId)`（`:3310-3420` 前后）；token 累加到 `run_subagents` 与 `runs` | ✅ |
| 最大嵌套深度 | live 未确认嵌套能力（参考图仅 01 分组）⚪ | `AgentToolContext.runSubagent` 仅主 Agent 注入（`orchestrator.ts:2815-2827`），且 `handleToolCalls` 对子代理显式拦截 `spawn_subagent` 并返回「max depth 1」（`:2990-3005`）；`executeSubagent` 的 `allowedTools` 排除 spawn/present | ✅（depth=1） |
| 并行 vs 串行派生 | live 是否并行未直接实测；参考图按 `子智能体 01/02` 分组 ⚪ | `handleToolCalls` 用 `for (const call of input.toolCalls) { ... await ... }` 逐个执行（`orchestrator.ts:2955-2958`）；同一 assistant turn 内多个 `spawn_subagent` 也会被依次 await，无 `Promise.all`、无并发上限/并行时间轴；执行期间子智能体仍共享全局 `nextStepIndex` 串行插入步骤 | 🟡（支持多个但严格串行） |
| 结果回传父 Agent | 子代理返回摘要供主代理继续 | `executeSubagent` 返回 `{subagentIndex, number, label, status, summary, inputTokens, outputTokens}` JSON（`orchestrator.ts:3660-3686`）作为 `spawn_subagent` 工具结果写回父对话；失败时抛 `ToolExecutionError` 带 JSON output；子代理内部消息不写入主 thread（只写 `run_steps`） | ✅ |
| 子智能体时间轴与持久化 | 任务详情左栏展示主时间线 + `子智能体 01` 分组的独立时间轴（官方参考图） | `run_steps` 带 `subagent_index/subagent_label`（`db/schema.ts:290-292`）；每个子代理模型/工具步骤复用同一 Run 时间轴；`getRunDetail` 按 `subagentIndex` 分组返回 `subagents[].steps`（`orchestrator.ts:1232-1258`）；实时 `run.subagent`（`:3280-3286`）+ `run.step` 事件；`task-detail-modal.tsx:276-309` 渲染 `子智能体 NN` 分组 + label + task 摘要 + 步骤时间线 + summary | ✅ |
| 子代理实时状态短语（如「核对抽奖结果」）/ 活跃头像状态 | live 头像/状态行可显示当前任务短语（Prompt 基线；官方 UI 参考图 `状态短语 Checking price / Is working / Updating memory`；Research §3.2）；悬浮头像按钮反映活跃态 | 后端状态仅有 `connected/warming/working` 三态（`assistant/service.ts:377-390`）；悬浮头像只显示静态 `Connected / Warming up / Working`（`shell.tsx:718-728`）；抽屉头部仅在有 running/queued activity 时显示 `⚡ runningActivity.title`（`assistant-drawer.tsx:270-276`），而 title 是 `deriveRunTitle(content)` 对首条输入截断 80 字（`chat/presentation.ts:29-35`），不是实时任务短语；抽屉无 WebSocket，靠 20s 轮询（`use-assistant-drawer.ts:149-152`）；无子代理级状态短语 | ❌ |
| Task Detail 弹窗结构与数据 | 960×646 居中 `squircle-32`；状态胶囊 + 标题 + 右上关闭；左栏时间线 + `子智能体 01`；右栏摘要/输出/工具列表/实时浏览器缩略图（live 审计 §3.4.2、官方参考图） | `task-detail-modal.tsx`: `ModalDialog` 加载态 spinner（`:207-212`）；两栏 `md:grid-cols-[minmax(250px,32%)_1fr]`（`:243`）；左栏 Summary 按钮 + 主步骤时间线 + 子智能体分组 + 「显示底层模型轮次」开关（`:250-343`）；右栏摘要/推理/输出/工具调用/Artifacts/错误（`:345-620`）；步骤标题用 `toolName` 经 `t()` 翻译（`task-detail-modal.tsx:122-124, 422, 673-676`，`i18n-zh-extra.ts:885-900` 有 `web_search`/`memory_save`/`create_space` 等，但未覆盖全部工具名）；未使用 `tool.describeStep` 的中文 detail 作为时间轴标题 | ✅（结构）/ 🟡（细节） |
| Task Detail 尺寸/视觉对齐 | live 实测外壳 `960×646`、`squircle-32`（live 审计 §3.4.2） | `task-detail-modal.tsx:166` `w-[min(1240px,96vw)] h-[min(860px,92dvh)] rounded-[24px]`，与 live 尺寸不一致；大量 `#fafafa`、zinc 旧色类 | 🟡 |
| Task Detail 实时更新 / 运行中行为 | live 活动详情有 loading 态后展示数据；运行中任务可能持续更新（live 审计 §3.4.2 仅捕获 loading）⚪ | `use-task-detail.ts:14-29` 仅挂载时 `api.runDetail(runId)` 拉一次，无 WebSocket/轮询；弹窗打开后运行中步骤不会刷新（需关闭重开）；点击活动卡片才打开（抽屉活动行） | 🟡 |
| Task Detail 浏览器区 | 右栏实时浏览器缩略图 + 可接管（官方参考图；live 审计 §3.4.2） | `task-detail-modal.tsx:688-817`（`BrowserDetailBlock`，`:715` 起）：有 `browser.available` 时嵌入 `LiveBrowserPanel`，否则展示 `browserSnapshot`（url/title/text）与空态；提供 `Takeover`/`Hand back to Muse` 按钮；`orchestrator.ts:1194-1260` 用 `parseBrowserSnapshot(step.output)` 提取工具输出快照（`browser_read/click/fill/navigate` JSON 含 url/title/text；`browser_screenshot` 仅 path 不能解析）；**模型无法查看截图 PNG（无视觉输入）**，仅文本快照 | ✅（接管/快照）/ 🟡（无视觉） |
| Takeover 硬暂停 | 用户接管期间 Agent 硬暂停，浏览器工具不可执行 | `sandbox/src/browser.ts:198-205` `assertAgentAccess()` 在 `takeoverLocked` 时抛 `BROWSER_TAKEOVER_LOCKED`，所有浏览器操作先断言；`orchestrator.ts` 的 `enterTakeover`/`waitForRunResume` 与 `waiting_takeover` 状态；`browser/service.ts` 广播 `browser.updated` | ✅ |

### 2.2 关键证据速查

- 派生/串行/工具集/深度限制：`packages/control-plane/src/chat/orchestrator.ts:2815-2827, 2955-3005, 3300-3360`。
- 摘要回传：`orchestrator.ts:3660-3686`；run detail 汇总：`:1164-1262`。
- 抽屉/头像状态：`packages/web/src/components/assistant-drawer.tsx:270-276`；`packages/web/src/hooks/use-assistant-drawer.ts:149-152, 329-334`；`packages/web/src/components/shell.tsx:718-728`；`packages/control-plane/src/assistant/service.ts:377-390`。
- Task Detail：`packages/web/src/components/task-detail-modal.tsx:164-166, 243-343, 345-620, 626-817`；`packages/web/src/hooks/use-task-detail.ts:14-130`。

---

## 3. Built-in Tools 完整度对照（Muse Local `AgentToolRegistry`）

注册总入口：`packages/control-plane/src/app.ts:529-625`（按顺序注册 Sandbox、Browser、Artifacts、Control、Google、MCP、Thread、Memory、Goal、Feed、System Files、Artifacts library、Web、Routines）。

| 能力域 | Live / 官方能力基线 | 当前工具与代码证据 | 状态 |
| --- | --- | --- | --- |
| Thread 管理 | 管 Thread（create/list/post/update） | `chat/thread-tools.ts:16-19, 41-309`：`create_side_chat`、`list_threads`（q/archived/kind）、`post_to_thread`、`update_thread`（title/pinned/archived） | ✅ |
| Memory | 跨 Thread 记忆搜索/保存/遗忘；自动抽取；固定核心画像注入每步（live 审计 §4.1；Research §3.3） | `memory/tools.ts:10-187`：`memory_search`（FTS5/LIKE + category/limit）、`memory_save`（写 SQLite+FTS5+同步 MEMORY.md+广播）、`memory_forget`（id 或关键词批量）；`memory/service.ts:732-768` 每步注入 pinned + FTS/embedding 检索；`:791-990` Run 结束自动蒸馏（`autoExtract` 开关）；`orchestrator.ts:4222` 触发；`memory-view.tsx` 支持导入/导出/手动 CRUD | ✅ |
| System Files | 读写 8 个核心系统文件；保护核心人设/边界；更新可审计 | `system-files/tools.ts:11-170`：`list_system_files`、`read_system_file`、`update_system_file`（replace/append）；核心文件 `SOUL.md/IDENTITY.md/AGENTS.md` 写入默认 `ask`（`sentinel/policy.ts:303-335`，`PROTECTED_SYSTEM_FILES`），其余自动审审计；**无**新建/删除文件、无 workspace 任意文本文件工具（需走 sandbox）；无 `system_file.updated` 实时事件（QA 报告 §4.4 已记录） | 🟡 |
| Goals | 创建/列出/更新目标（含 tracking） | `goals/tools.ts:18-179`：`list_goals`、`create_goal`、`update_goal`（title/description/kind/category/status/checkInCron/routineId）；**无 `delete_goal` 工具**；`checkInCron` 只存不调度（见 §4） | 🟡 |
| Feed | 向动态发布简报/内容 | `feed/tools.ts:11-79`：仅 `publish_feed_post`（title/content/body/summary/url/source/category/tags → `feed_posts` + realtime）；无 list/update/delete 工具；无默认 digest 生成器（Area 2 已详述） | 🟡 |
| Artifacts / Space / Document | 发布 Artifacts、生成可交互 Space、创建文档、读取/删除产物 | `artifacts/tool.ts:11-72` `publish_artifact`；`artifacts/builtin-tools.ts:20-382`：`list_artifacts`、`read_artifact`（文本截断）、`delete_artifact`、`create_space`（HTML 写入 Sandbox + 发布 text/html）、`create_document`（Markdown + 发布 text/markdown）；**无 update/edit artifact 工具**，无图片/视频/音频专用生成工具（见 §5） | ✅（基础）/ 🟡 |
| Routines | 定时/周期例程、查询、启停、立即运行 | `routines/tools.ts:27-189`：`routine_create`/`update`/`delete`/`enable`/`pause`/`list`/`run`（含 `create_routine` 等旧别名，避免模型用别名失败）；限制见 §4（仅 5 字段 UTC cron、无一次性/地点/时区） | ✅（cron 子集）/ 🟡 |
| Web Search / Fetch | 受控轻量联网检索与抓取 | `web/tools.ts:11-350`：`web_search`（DDG HTML 默认 + 可配 Tavily/Brave/SearXNG，`shared/src/search.ts`）；`web_fetch`（SSRF 私网/回环/元数据拦截 + 重定向逐跳 Sentinel audit + 2MB 上限 + HTML→Markdown）；`sentinel/policy.ts` HTTP GET 默认放行、脚本来源/写请求 ask | ✅ |
| Sandbox FS / Shell | 隔离工作区文件、终端执行 | `sandbox/tools.ts:11-377`：`sandbox_list_dir`、`sandbox_read_file`、`sandbox_write_file`、`sandbox_run_command`（超时/输出截断 16k）；孤立容器无直连外网；**缺** delete/move/copy/glob/pipe 编辑工具（RPC 已有 `fs.delete`，`sandbox/src/app.ts:187-190`，但未暴露为 AgentTool）；大文件/二进制读取限制见 `sandbox/files.ts` | ✅（基础）/ 🟡 |
| Browser | 浏览器自动化 + 用户接管；live 浏览器工具更细（截图、滚动、标签页等） | `sandbox/browser-tools.ts:11-394` 仅 5 个：`browser_navigate`、`browser_read`、`browser_click`、`browser_fill`（可 submit）、`browser_screenshot`（存 PNG）；无 scroll/back/forward/tabs/closeTab/keyboard/hover/select/upload/download/wait 工具（`browser.state`/`closeTab` 仅给 UI）；`browser_read` 用 Playwright `body.innerText`（`sandbox/src/browser.ts:302-329`）而非 only Accessibility Tree，未按 live 架构禁页面 JS/DOM 读取（Research §4.3 描述的 CDP Broker 隔离未实现）；Takeover 硬锁已实现（`browser.ts:198-205`） | 🟡 |
| 控制工具 | 派生 Sub-agent、交互 Quick Options | `agent/control-tools.ts:12-127`：`spawn_subagent`、`present_options` | ✅ |
| Connectors（Google Workspace） | 连接器读写，敏感写审批 | `connectors/tools.ts:246-490`：Gmail 8 工具（list/search/get/create_draft/send/archive/star/delete）+ Calendar 5 工具（list/get_free_busy/create/update/delete）；写操作默认 `ask`（`connectors/service.ts`）；**无**邮箱 OTP/重置链接过滤（Research §4.3）；无 Google Drive/Docs/Sheets 工具 | 🟡 |
| MCP 连接器 | 通用 MCP 接入（HTTP/SSE/stdio） | `connectors/mcp/service.ts:619-621` 动态注册/卸载 MCP 工具；`app.ts:2253-2282` 管理 API；工具描述 `<serverName>: <tool>`；Sentinel 审计 | ✅ |
| 自建工具 / Custom Connector / Skills | 官方：Custom Connector（自然语言让 Muse 自建 API 连接器）、内置 Skills 零安装自动触发（播客/图像/深度研究/文档/浏览器/简报/定时/电话，Research §3.3） | **无 Skill 系统/注册表**（全仓 `packages/**` 无 `skill` 实现引用）；无「创建连接器/工具」元工具；仅可用 `sandbox_run_command` 编写/运行任意脚本（Shell 隔离），以及 MCP UI 配置；`TOOLS.md` 只是系统提示上下文文件，不是可执行技能 | ❌ |
| 图像 / 视频 / 音频 / 播客生成、转写、TTS | 官方文档：Muse Image/Video/Voice 模型，支持商品图、播客制作、语音转写/实时语音（Research §3.3/§5.3）；Live Library 有图片/视频/播客创建入口（live 审计 §3.10） | **无任何生成/转写/TTS 工具**；Library「+ 创建图片/视频/播客」只是把一句中文 prompt 发到主聊（`library-view.tsx:59-72`），后端只有 `create_space`/`create_document`；`ArtifactKind` 仅 `markdown|image|pdf|csv|code|other`（`shared/artifacts.ts:3-11`），Artifact MIME 表无 mp3/wav/mp4/webm（`:38-80`，而 sandbox/files 有 audio/video MIME）；预览不支持 `<audio>`/`<video>`（`artifact-preview.tsx:434-507`）；播客仅靠 `fileName.includes("podcast")` 或 mime 前缀兜底（`use-library.ts:31-37`） | ❌ |
| 电话代打 / 本地 Computer Use / Poppy | 官方支持：美国电话代打、macOS 原生 Computer Use、Poppy 协议（Research §3.3/§5.2） | 均不在本仓库 Web 产品范围（`⚪`，若作为 diff 产品目标需另立 ticket）；无 `poppy.json` 探测/支持 | ⚪ |

**默认 Sentinel 工具策略核对**（`sentinel/policy.ts:251-350`）：`sandbox`/`browser`/`routine`/`thread`/`memory`/`goal`/`feed`/`artifact` 与只读工具默认 `allow`；受保护系统文件写入默认 `ask`；非白名单 HTTP 写请求 `ask`；脚本来源 GET `ask`。与「低风险内置工具直接放行、敏感动作需审批」方向一致。

---

## 4. Proactive 行为：Steering、Routines、Heartbeat、Anti-noise

> Steering 的完成度见 §1.1（🟡：下一步边界生效，不打断当前流/工具）。

### 4.1 Routines / Reminders 1:1 对照表

| 能力 | Live 基线（官方/实测） | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 周期性 Cron 循环任务 | 支持周期性 Cron 调度（Research §3.3；live 抽屉「预定任务」+「每15分钟」等） | `routines/service.ts:106-639`：持久化 SQLite `routines`，1s sweep `tick()`；5 字段 UTC Cron + 常见 macro（`routines/cron.ts:1-268`）；`nextRunAt` 持久化；`recoverEnabledSchedules` 重启时把过期时间推到未来**不补跑**（`:168-217`）；`routine_updated/created/deleted` 实时广播 | ✅（基础）/ 🟡（跳过过期不补跑） |
| 一次性提醒 | 一次性提醒（如「10 分钟后提醒我」）（Research §3.3） | **无 reminder 实体/API/工具**；Routine schema 只有 `cronExpression` + `nextRunAt`，`routineCreateRequestSchema` 必填 cron（`shared/routines.ts:10-59`），无 `runAt`/`once` 字段；`@once` 不支持 | ❌ |
| 基于地点的提醒 | 「下次到超市提醒我」（Research §3.3 明确列出） | 无位置/geofence/设备端触发模型或工具 | ❌ |
| 时区/本地时间设置 | live 设置/任务以本地时间展示；当前 cron 仅 UTC（live 审计 §3.10 预定任务示例） | `routines/cron.ts:1-6` 明确 UTC；`routines-view.tsx:169`「Cron (UTC)」；无用户时区字段/转换 | 🟡 |
| 提醒/例程发送到指定 Thread 并回推 | 每次触发创建 Run，进度/产物/待审批回推指定 Thread（GLOSSARY；live 抽屉活动流） | `orchestrator.ts:1566-1636` `startRoutineRun`：写入 owner 消息 `[Routine: ${name}]\n${instruction}` 到目标 Thread（或 main）→ 创建带 `routineId` 的 Run → 实时 `thread.message.created`/`run.updated`；结果写入正常 assistant 消息并在活动流出现；**UI 把 `[Routine: ...]` 作为原始用户气泡呈现，无 Routine 专用卡片/标签** | ✅（回推）/ 🟡（无卡片） |
| 立即运行 / 启停 / 删除 / 编辑 | 查看所有预定任务、停止/启停、编辑、立即运行（live 审计 §3.4.2；WEBUI 规范 §3.2） | 工具：`routine_create/update/delete/enable/pause/list/run` + 别名（`routines/tools.ts:173-189`）；REST：`GET/POST/PUT/PATCH/DELETE /api/routines`、`/enable`、`/resume`、`/pause`、`/run`（`app.ts:1880-1957`）；UI `routines-view.tsx:261-441` 内联表单编辑 + Run now/Pause/Enable/Delete；抽屉「查看所有预定任务」打开 `ScheduledTasksDialog`（仅展示名称/时间/频率） | ✅ |
| 编辑例程「在聊天框填入修改草稿」 | live 点击任务「编辑」自动在聊天框填入修改草稿（WEBUI 规范 §3.2 行 108） | 无此交互；抽屉预定任务行点击直接跳设置（`assistant-drawer.tsx:447-453` `onOpenSettings("notifications")`）；RoutinesView 是独立页面表单；Agent 可通过 `routine_update` 工具自然语言改，但无聊天草稿 UI | ❌ |
| 失败阈值自动暂停 & 预算熔断 | 连续失败/预算超限自动暂停并通知（Ticket/UX 目标；GLOSSARY 预算） | `routines/service.ts:505-600`：`failureThreshold`（1–50，默认 3）连续失败达阈值 → `enabled=false, pausedReason=consecutive_failures` + 通知；预算超限时 `pauseAllForBudget` 暂停全部（`:558-596`）；`lastError` 显示 | ✅ |
| 目标 Check-in 调度 | 目标 Check-in 周期性巡检并主动汇报（Research §3.3；live Goals/Tracking 联动） | `goals` 表存 `checkInCron`、`routineId`（`goals/service.ts:102-160`、`shared/goals.ts`）；但全仓 grep 无任何调度器读取 `checkInCron`（只有存储/展示/新建 Goal 时手填 cron 或 `use-goals.ts:100-108, 175-210` 手动点「Track」创建普通 Routine）；**`checkInCron` 实际是死字段**，不触发 check-in、不回写进度 | ❌ |

### 4.2 Heartbeat 1:1 对照表

| 能力 | Live 基线（官方） | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| 周期性主动巡检 | 官方有周期性检查/主动行为与 HEARTBEAT.md 巡检文件（live 系统文件含 `HEARTBEAT.md`，live 审计 §3.10；Research §3.3 Proactive Routines） | `heartbeat/service.ts:4` 默认 `30 * 60 * 1000` ms，`setInterval` 每 60s 检查；**间隔只能由构造 options 配置，无 API/UI 设置**；`nextCheckAt` 仅在内存（新进程重置为「启动+30 分钟」，`:43-53` 无持久化） | 🟡 |
| 跳过条件 | 有实质进展或需关注才主动通知；避免打扰（Research §3.3） | `tick()` 仅跳过：未到点、Main 有 activeRun、`HEARTBEAT.md` 为空（`:91-126`）；**`extractHeartbeatChecklistItems`（`:7-23`）把所有非标题/非分隔线的普通行都当巡检项**（不只是 `- [ ]` 复选框），有任意正文就会触发；运行固定 `threadId=main`（`orchestrator.ts:1639-1694` 写入 `[Heartbeat]` owner 消息）；prompt 指示「只有出现实质结果或需要主人关注时才在汇报」（`heartbeat/service.ts:121-124`），但没有结构化抑制/结果过滤 | 🟡 |
| Heartbeat 持久化/恢复 | 应有可恢复调度语义 ⚪（live 未直接实测） | `nextCheckAt` 内存态；重启后重新等待完整 30 分钟，不补跑；无 per-run 记录类型区分 heartbeat（run 表无 `isHeartbeat`，只有消息前缀 `[Heartbeat]`，`routineId=null`） | 🟡 |
| Heartbeat 运行预算/审批 | 受预算/策略约束 | 走标准 `processRun`：`evaluateRunBudget` 每步检查；工具走 Sentinel 与审批；只 `hasActiveRun("main")` 防并发，不与 Side Chat Run 冲突检查（仅查 main） | ✅ |

### 4.3 其他 Proactive 与 Anti-noise

| 能力 | Live 基线 | 当前代码证据 | 状态 |
| --- | --- | --- | --- |
| PROACTIVE_PREFERENCES.md 注入 | 用户偏好指导主动行为 | 作为核心系统文件每步注入（`orchestrator.ts:432-434`）；但只是自然语言提示，无结构化阈值/静默时段/白名单 | ✅（提示层） |
| 通知推送（Push/Webhook） | 审批/完成/预算等通知 | `notifications/service.ts`：Web Push + Webhook + 事件偏好（`approval_created/waiting_takeover/budget_exceeded/run_completed/routine_paused`，`shared/notifications.ts:3-11`）；`orchestrator.ts:4227-4240` 每次 Run 完成（含 Routine 与 Heartbeat）调用 `notifyRunCompleted` | ✅ |
| 防打扰阈值 / 静默 / 去重 | 「有实质进展或需决策才通知」的 anti-noise 阈值（Research §3.3） | `notifyRunCompleted` **无条件 dispatch**（`notifications/service.ts:1079-1117`：无论 summary 是否为空都发；仅 body 不同）；没有最小进展阈值、安静时段、去重/合并窗口、heartbeat 专用静默；唯一过滤是全局 enabled 与事件开关（`:896-900`） | ❌ |
| Feed 版块说明注入 / 自动内容 | live Feed 版块可编辑并影响内容生成（live 审计 §3.7 弹窗；`16`/`26`） | prompt 仅存 `localStorage`（`use-feed.ts:7-17, 57-65`），**无服务端字段/接口/从未进入 system prompt**；Agent 只有 `publish_feed_post` 工具，没有默认创建 feed 的 Routine/digest 调度；Feed 页面数据由 `feed_posts` + activities + routines 混合显示（Area 2 已详述） | ❌ |
| Ideas 主动建议 | live Ideas 页展示可执行点子，Agent 会主动产生/更新（live 审计 §3.8；Research §3.3） | `ideas-view.tsx:15-90` 源码内硬编码 2 组 8 条英文静态 `IDEA_GROUPS`；`hidden` 仅组件 state（`:97,177`）；无后端模型/工具/API | ❌ |

---

## 5. Multimodal 能力专项审计

| 能力 | Live / 官方基线 | 当前实现证据 | 状态 |
| --- | --- | --- | --- |
| 文本对话 + Markdown/GFM 渲染 | 完整 Markdown、表格、代码块、链接（live 审计 §3.3；QA 报告 §3(b) GFM 已验证） | `ui/markdown-content.tsx` + `RichMessageContent`（`rich-cards.tsx` 支持 comparison_table/checklist/progress）；QA 报告实测 GFM 表格、加粗、复制代码块通过 | ✅ |
| Rich cards（对比表/清单/进度） | live 参考图 `/business` 提到富交互，但 live 主聊未见此类魔改标记 ⚪ | `rich-cards.tsx` + `shared/src/rich-cards.ts` 支持 `comparison_table`/`checklist`/`progress` 解析渲染（额外能力） | ⚪ / 增强 |
| 图片/音频/文件附件输入 | 上传并让 Agent 理解（官方多模态模型 Muse Spark/Image/Voice；live 输入 `+` 附件） | 可上传保存到 Sandbox（10MB/20 个，任意 MIME，`attachment-service.ts:96-150`）；但模型只看到 `[Attachments in the Sandbox workspace — read with sandbox_read_file]` 路径清单（`:70-80`；`orchestrator.ts:2475-2478`）；`LlmConversationMessage` 为纯字符串（`llm/gateway.ts:27-32`），无多模态 content parts/vision/audio 转写 | ❌（模型不可见） |
| 聊天内图片缩略图 / 音频播放器 | live 消息气泡内嵌生成图片、播客播放器卡（WEBUI 规范 §3.1；live 参考图 `01`） | 普通附件只显示 `FileText` + name + size chip（`main-chat-view.tsx:711-731`）；已发布 image artifact 才在 ArtifactCard 显示缩略图（`artifact-preview.tsx:67-96`）；无 `<audio>`/`<video>` 预览（`:434-507`） | ❌ |
| 语音输入 / 实时语音 / TTS | 官方多端语音模式、语音输入、播客（Research §3.3/§5.3） | 无任何 Web 语音实现；麦克风按钮是提交表单（`chat-composer.tsx:142-160`）；全仓无关 `MediaRecorder/SpeechRecognition/getUserMedia/speechSynthesis` 命中 | ❌ |
| 图像/视频生成与编辑工具 | 官方 Image/Video 生成与商品图/虚拟试穿（Research §3.1/§5.3） | 无生成工具；Artifact MIME/kind/preview 不支持 video/audio（`shared/artifacts.ts:3-11, 38-80`；`artifact-preview.tsx:434-507`）；无模型 provider 图像/视频路由（仅有文本 reasoning/memory/embedding 路由） | ❌ |
| 播客制作/音频产物 | 官方内置播客 Skill（Research §3.3）；live Library 播客入口（live 审计 §3.10） | Library「+ 创建播客」仅发中文 prompt（`library-view.tsx:59-72`）；无音频生成/拼接/上传工具；`ArtifactKind` 无 audio，MIME 映射无 mp3/wav/m4a；Sandbox `files.ts` 认识 audio mime 但 artifact 不保真；播客过滤仅为文件名/mime 启发式（`use-library.ts:31-37`） | ❌ |
| 浏览器截图/视觉理解 | live 浏览器子代理可看页面快照/截图（Research §4.3）；截图在 Task Detail 浏览器区展示 | 有 `browser_screenshot` 写 PNG 到工作区（`sandbox/browser-tools.ts:230-256`；`sandbox/src/browser.ts:405-430`）；但模型无图片输入能力，无法查看该 PNG；Task Detail 只能显示 LiveBrowserPanel 或文本 snapshot；Agent 无截图读取工具 | 🟡 |
| 附件与 Artifact 的类型/预览统一 | live 富媒体产物（PDF/DOCX/XLSX/CSV/图片/音视频） | ArtifactKind 只有 `markdown/image/pdf/csv/code/other`；预览支持 image/pdf/html/markdown/csv/code（`artifact-preview.tsx:434-507`）；无音频/视频/Office 运行预览；发布任意文件时 `mimeTypeForFileName` 对未收录后缀回退 `application/octet-stream`（`shared/artifacts.ts:131-136`）→ 音频/视频被归 `other`（`kind` 判定 `:136-146`） | ❌ |

---

## 6. 优先级缺口清单（可直接用于 `/to-tickets`）

### P0（核心能力 / 数据正确性 / 与 live 主路径差异）

1. **[P0] 多模态消息输入/渲染链路打通**
   - 证据：`attachment-service.ts:70-80` 仅注入路径清单；`llm/gateway.ts:27-32` 纯文本；`main-chat-view.tsx:711-731` 仅 name/size chip；`artifact-preview.tsx:434-507` 无音频/视频。
   - 要求：附件消息按 MIME 生成多模态 content parts（图片 base64/URL、音频转写或音频 part）传入模型（需同步扩展 `LlmConversationMessage` 与 provider 适配）；聊天内联渲染图片缩略图/音频 player/文件卡片；附件可下载预览、模型可读；新增对应控制面/Web 测试（对齐 live 参考图 `01` 文件卡/生成图/播客卡）。
2. **[P0] Composer 麦克风语音输入（真实现或移除假按钮）**
   - 证据：`chat-composer.tsx:142-160`；`main-chat-view.tsx:927-928`；全仓无语音 API。
   - 要求：二选一——实现浏览器录音/语音识别→转写进草稿（带录音态/取消/错误处理）并补浏览器测试；或明确裁剪为“无语音”并移除 Mic 按钮/aria-label，避免误导。
3. **[P0] 媒体生成/产物类型补齐（图像、音频/播客、视频）**
   - 证据：`shared/artifacts.ts:3-11, 38-80` 无 audio/video kind/MIME；`library-view.tsx:59-72` 创建按钮只是发 prompt；无生成/转写工具；`artifact-preview.tsx:434-507` 无 media 播放器；`use-library.ts:31-37` 播客依赖文件名。
   - 要求：扩展 `ArtifactKind`/MIME（mp3/wav/m4a/ogg/mp4/webm 等）与预览播放器；新增可用模型/工具或明确的 provider 适配（如 image generation、TTS/podcast 生成/audio 转写）；Library 创建按钮接入可追踪的创建任务与错误反馈；补齐 agent 工具或明确把该能力标为 out-of-scope。
4. **[P0] Proactive 调度补齐：一次性提醒、Goal check-in 调度、时区**
   - 证据：`shared/routines.ts:10-59` 仅 cron；`routines/cron.ts:1-18` 仅 UTC 5 字段；`goals/service.ts:102-160` `checkInCron` 无调度器消费（全仓 grep 仅存储/展示）；无 location/reminder 模型。
   - 要求：新增 reminder/one-shot 调度（含 `runAt`/一次性触发语义与工具+API+UI）、用户时区支持；让 Goal `checkInCron` 真正创建/驱动 check-in Run（或在产品上移除死字段并明确用 Routine 联动），补演进/到点测试；若产品要地点提醒，单独评估设备端能力。
5. **[P0] 防打扰（anti-noise）与主动通知门控 + Feed prompt 服务端注入**
   - 证据：`notifications/service.ts:1079-1117` 每次 run 完成都 `dispatch`；`heartbeat/service.ts:108-124` 仅 prompt 约束且任意行触发；`use-feed.ts:7-17, 57-65` prompt 仅 localStorage，服务端无字段/无注入。
   - 要求：定义并实现通知/Heartbeat 的最低实质进展阈值、去重/静默期（可配置并在 engine 侧判定，而非只写 prompt）；Heartbeat 只解析 `- [ ]` 清单项、持久化 nextCheckAt、提供间隔/开关配置；Feed guidance 存服务端并在 thread/Routine system prompt 注入，建立默认 digest 机制（或明确移除未使用 UI）。
6. **[P0] Quick Options 选中态持久化 + 消息操作轨修复**
   - 证据：`main-chat-view.tsx:802, 1110-1116` 选中态仅本地 state；`quick-option-list.tsx:35-55` 点击后可重复发送；`main-chat-view.tsx:664-688` mood 空回调、More options 实为 copy、无 reaction 模型；Reply 仅草稿插入 `> 引用`（`:949-956`）。
   - 要求：服务端记录 selected option / answered 状态（或消息级选项 `answered`/`selectedOption` 字段）并回推实时事件；UI 刷新/切换 Thread 后保持选中且禁止重复点击（或明确改为可重新发送并更新选中）；实现 reaction（后端表/API/事件 + 表情选择器）或移除「留下心情」；修正「更多选项」行为与 aria/label，补复制成功反馈；将 Reply 改为结构化引用（`replyToMessageId` + 引用块渲染 + 可取消），并在 MainChatView 使用 `ChatComposer.quote`。
7. **[P0] 子智能体实时状态短语与活跃头像/抽屉状态**
   - 证据：`assistant/service.ts:377-390` 仅三态；`shell.tsx:718-728` 静态 `Connected/Working/Warming up`；`assistant-drawer.tsx:270-276` 仅轮询到的 `run.title`（首句截断 80 字）；`use-assistant-drawer.ts:149-152` 20s 轮询、无 WebSocket；无子代理级 live status。
   - 要求：新增/派生实时任务状态短语（如「核对抽奖结果」）字段与事件，更新悬浮头像胶囊、抽屉名称下状态行、侧栏当前 Run 指示；抽屉与 Task Detail 订阅实时推送（去掉 20s 依赖）；区分主 Run 与子智能体活跃状态并在 UI 展示（`run.subagent` 已广播但无人消费）。
8. **[P0] 子智能体并行执行与工具范围收敛**
   - 证据：`orchestrator.ts:2955-2958` 工具调用循环串行 await；`:3331-3343` 允许除 spawn/present 外所有工具。
   - 要求：支持同一 turn 多个 `spawn_subagent` 并发执行（`Promise.allSettled`/并发上限 + 统一 abort + 步骤时间轴并发安全），或若产品明确仅串行则在工具描述与任务详情中显式说明；将子智能体工具集收敛为聚焦子集（sandbox/browser/connector/web + 只读信息工具可选），并补测试。

### P1（体验/一致性/可操作性）

9. **[P1] 未读/已读状态与徽标**
   - 证据：`db/schema.ts:127-138` 无 read 字段；零 `unread` 命中；`ChatListItem` 无未读样式；Rail 蓝点为 activeRun。
   - 要求：`threads` 增 `lastReadAt`/`unreadCount`（或按 lastReadAt + messages 计算），打开聊天标已读；左 Rail 聊天图标蓝点、侧栏未读加粗+蓝点、实时更新；补迁移/API/测试。
10. **[P1] Side Chat 侧栏完整交互：搜索服务端化、归档偏好、keep-panel、删除确认**
    - 证据：`sidebar.tsx:101-105` 仅本地标题过滤，`orchestrator.ts:667-689` 服务端支持标题+消息 q；`sidebar.tsx:391-408` keep-panel 空操作；`:410-452` 删除无确认。
    - 要求：搜索调用 `GET /api/threads?q=`（带 debounce/loading/空结果），支持消息内容匹配；实现「保持显示聊天面板」状态与行为（或移除）；归档显示偏好持久化；删除/归档加确认（或可撤销 toast）；侧栏搜索支持 main/side 过滤一致。
11. **[P1] Task Detail 对齐 live 与实时化**
    - 证据：`task-detail-modal.tsx:164-166`（1240×92dvh vs 960×646）；`use-task-detail.ts:14-29` 仅拉一次；时间轴标题用 `t(toolName)`（未覆盖全部工具且未用 `describeStep` 中文 detail）；`orchestrator.ts:1164-1262` 数据完整。
    - 要求：按 live `960×646`/`squircle-32` 调整（或与 Area 2 统一样式）、订阅 `run.step`/`run.subagent`/`run.updated` 实时刷新；时间轴优先展示 `detail`（describeStep 中文标题）并补齐全工具 i18n；展示子智能体实时状态/耗时；failed/denied/cancelled 状态与浏览器快照正确落位。
12. **[P1] 内置工具补全（低风险与高频缺口）**
    - 证据：`goals/tools.ts` 无 delete；`feed/tools.ts` 仅 publish；`artifacts` 无 update/edit；`sandbox/tools.ts` 无 delete/move/glob（RPC `fs.delete` 已有）；`sandbox/browser-tools.ts` 仅 5 工具；`system-files/tools.ts` 无 create/delete 且无实时事件。
    - 要求：补 `delete_goal`、`feed_list/delete/update`、`update_artifact`（或版本化编辑）、`sandbox_delete_file/move_file/glob`；Browser 工具补 scroll/back/forward/tabs(keyboard/hover/select/upload/download/wait)，把 `browser_read` 改为受限 A11y-tree/文本策略并按 Research §4.3 评估禁页面 JS 隔离；`system_file.updated` 实时事件（QA 报告 §4.4）；同步更新工具描述/系统提示。
13. **[P1] 主聊天去除旧 RunCard/Token 统计、输入区停止按钮与附件菜单**
    - 证据：`main-chat-view.tsx:401-632`（RunStatusCard）、`:735-751`（token-stat，live 已无）；`:1169-1320` Composer 无流式停止按钮；`:1231-1240` 仅 file input；`rich-cards.tsx`/`main-chat-view` 大量 zinc/violet。
    - 要求：把 Run 状态/步骤/预算信息收敛到抽屉与 Task Detail（或默认折叠），按 live Audit §3.3 移除/迁移消息下 token 统计；流式时 Composer 右侧按钮变停止（可暂停/取消，`Esc` 同步）；`+` 打开附件来源菜单（文件/图片等，若支持语音另设）；清理旧色阶与 `#hex` 类。
14. **[P1] 全局搜索补齐 live 行为**
    - 证据：`use-command-palette.ts:59-190` 无最近访问、无时间标签、无 ↑↓ 选择；`command-palette.tsx:110-160` 无键盘高亮；空结果 Enter 发消息副作用（`:194-200`）。
    - 要求：记录最近访问（Thread/Artifact/Goal，可复用 threads.updatedAt/artifacts.createdAt），首屏按最近访问展示带时间；支持 ↑↓/Home/End 选择 + Enter 打开、Esc 关闭；无结果时的发送动作需显式确认/独立项，避免误发。
15. **[P1] 自建 Skills / 自定义连接器（或明确范围）**
    - 证据：全仓无 Skill 系统；仅 `sandbox_run_command` 可跑脚本；`TOOLS.md` 仅提示文本；MCP 提供动态工具但无「让 Agent 创建连接器」元工具；官方 Research §3.3 列有 Custom Connector + 内置 Skills。
    - 要求：若对标官方，落地最小 Skills/脚本注册机制（创建/命名/触发/权限与审计）以及受控 custom connector 生成流程；若本期不做，在系统提示与文档中明确能力边界，避免模型声称拥有不存在的能力（当前 BASE_SYSTEM_PROMPT 宣称的已列工具与代码基本一致，但未列 skills）。

### P2（打磨 / 国际化 / 测试）

16. **[P2] i18n 与文案残留**
    - 证据：主聊 DB 标题 `Main Chat`（`orchestrator.ts:634`）在用量等页面直接显示英文（QA 报告 §3(c)）；`shell.tsx:391-415` 快捷键 `⌘/` 等已覆盖；工具名 i18n 只覆盖部分（`i18n-zh-extra.ts:885-900`）；`passkey.ts:10` 硬编码英文（QA 报告 P1，可随 P1 一起修）。
    - 要求：按 locale 渲染主聊标题、补全所有 22+ 工具名的中文时间轴标签（`spawn_subagent`/`browser_*`/`sandbox_*` 等）、清掉非 `t()` 英文 UI 字符串；清理 `MessageActions` 隐藏态可聚焦问题（`disabled`/`pointer-events-none` 或 `tabIndex=-1`）。
17. **[P2] 抽屉/列表视觉与轮询细节（Area 2 已单列的部分此处仅记 Area 1 交叉项）**
    - 证据：`assistant-drawer.tsx:270-276` 实时活动/状态行；`activity-row.tsx` 图标使用 lucide 而非 live 40×40 PNG；`assistant-drawer.tsx:714` 邮箱面板写死 loading（Area 2 P0）。与 Area 2 合并排期。
18. **[P2] 测试补齐**
    - 现有测试覆盖 steering（`main-chat.test.ts:365-448`）、subagent/activities（`subagents-activities.test.ts`）、routines（`routines.test.ts`）、quick-options 样式（`muse-primitives.test.tsx:166-182`）。建议新增：Quick Options 选中持久化、reaction/reply 行为、附件多模态 content parts、一次性提醒/Goal checkIn 调度、Heartbeat 空/非复选框清单与 anti-noise 通知门控、子代理并行、Task Detail 实时更新、未读状态迁移。

---

## 7. 已对齐/可复用的强项（避免误判）

- **非回合制 + Steering 数据模型**：`run_steering` 持久化、mid-run 插话绑定 activeRun、下一步注入且测试覆盖（`orchestrator.ts:1417-1484, 2503-2538, 3749-3775`；`main-chat.test.ts:365-448`）。
- **Memory 深度**：SQLite + FTS5 + 可选 embedding 混合（`memory/service.ts:292-378, 507-548, 630-768`）、自动蒸馏（`:791-990`）、pinned core profile 每步注入、MEMORY.md 双向同步、import/export（`memory-view.tsx`）。
- **权限边界**：所有内置工具走 Sentinel `evaluate` + 审计（`orchestrator.ts:3050-3240`），受保护 System Files / 写 HTTP / Google 写操作默认 `ask`；Sandbox 无直接外网；Browser Takeover 硬锁（`sandbox/src/browser.ts:198-205`）。
- **Side Chat 生命周期**：自动中文标题、实时创建/更新/删除、置顶/重命名/归档/删除菜单、运行中脉冲指示；`use-threads.ts` WebSocket 完整。
- **子智能体持久化与详情**：`run_subagents` + `run_steps.subagentIndex` 分组、Task Detail 时间轴/摘要/工具调用/浏览器区结构完整，future 可增量补实时与并行。
- **Connectors / Web / Sandbox 基础工具**：Google Gmail/Calendar 13 工具、MCP 动态注册、Web Search 多 provider + SSRF/Sentinel 重定向审计、Sandbox 4 工具与超时/截断、Browser Takeover 联动。
