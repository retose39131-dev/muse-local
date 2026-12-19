# Meta Muse (`muse.ai`) ↔ Muse Local 1:1 全功能对齐审计总报告

- **审计日期**：2026-12-18
- **基线版本**：`muse-local` v1.5（本地 Apple `container` 运行于 `http://127.0.0.1:8787`，`master@ac0438f`）
- **对标基线**：真实登录态 `https://muse.ai` 实机采样（`.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` + 64 张 1440×710 实拍截图）与官方文档调研（`.scratch/muse-ai-research/REPORT.md`）
- **审计方式**：4 路并行本机 `pi` 深度只读审计（逐文件静态源码核查 + 本机 `http://127.0.0.1:8787` 实机 Playwright 43 张桌面/暗色/移动端截图与 computed-style 量测；全程只读、未改源码、未触碰 CDP 9333 真实账号）

---

## 一、四路专项分报告索引

| 审计域 | 专项报告 | 核心覆盖 |
| --- | --- | --- |
| **Area 1** | [01-chat-agents-tools.md](./01-chat-agents-tools.md)（56 KB） | 主聊天、旁聊、Sub-agents、Task Detail、内置工具、Proactive（Routines/Heartbeat/Anti-noise）、多模态 |
| **Area 2** | [02-library-files-goals-feed.md](./02-library-files-goals-feed.md)（35 KB） | 资源库、系统文件、DocumentEditor、记忆与人设、目标、点子、动态、右抽屉身份/邮箱 |
| **Area 3** | [03-security-browser-connectors-settings.md](./03-security-browser-connectors-settings.md)（42 KB） | Sentinel 5 级审批与敏感写、实时浏览器与接管、连接器与 MCP、设置全面板、数据控制、⌘K 与快捷键 |
| **Area 4** | [04-visual-ux-parity.md](./04-visual-ux-parity.md)（36 KB） | 1:1 逐屏视觉/computed-style 量测（43 张实拍证据）、假/死控件清单、全站中文化 AST 审计、`AGENTS.md`/`shadcn` 架构卫生 |

---

## 二、总体对齐度评分卡

| 模块 | 当前状态 | 真实完成度 | 核心问题一句话总结 |
| --- | :---: | :---: | --- |
| **安全隔离架构（双容器 / Vault / Stand-in Token / Takeover 硬锁）** | 🟢 | ~88% | 底层双容器隔离、MITM CA 代理、Vault 加密、Takeover 硬锁扎实；但 Sentinel 缺少 `Allow for this task/site`、`Sensitive Write` 禁永久放行，且 Remember 规则存在受保护系统文件绕过漏洞 |
| **主聊天与旁聊（Main Chat / Side Chats）** | 🟡 | ~70% | 非回合制、Steering、流式恢复、自动中文标题、右键菜单可用；缺 Quick Options 选中持久化、Emoji Reaction、结构化 Reply、输入框流式停止钮、未读点/计数、服务端消息搜索、`保持显示聊天面板` 空操作 |
| **Sub-agents 与 Task Detail** | 🟡 | ~62% | 编号/分组/持久化/Takeover 联动已实现；但 `ModalDialog` 把弹窗截断成 512px（应为 960×646）且暗色模式白底、严格串行无并发、无实时状态短语、打开后不订阅实时 WS |
| **内置工具与多模态** | 🟡 | ~58% | 文本/Thread/Memory/Goal/Feed/Space/Document/WebSearch/Sandbox/Gmail/Calendar/MCP 已真实落库；但**多模态全断**（图片/音频仅传路径文本给模型、无视觉输入、无音视频预览与生成、麦克风是假 submit 按钮） |
| **系统文件与 DocumentEditor** | 🟡 | ~55% | 8 个系统文件表格与保护策略已落地；但 **`markdown-editor.ts` 往返会静默丢弃代码块/引用/链接/表格**、未隐藏侧栏非全屏、`打开并排聊天` 实为关闭、缺 `system_file.updated` 实时推送 |
| **资源库（Library）** | 🟡 | ~50% | 卡片网格与预览弹窗可用；但默认 `all` 错标为「空间」、`选择` 仅切边框无多选批量删除、侧栏搜索从未传给视图、排序仅 A/Z、移动端头部挤爆、无全屏 Space 预览 |
| **动态（Feed）/ 点子（Ideas）/ 目标（Goals）** | 🔴 | ~35% | **存在大量本地假状态**：Feed 提示词只存 localStorage 且默认英文、点赞/删除不落库、正文纯文本；Ideas 100% 硬编码 8 条英文静态模板；Goals `checkInCron` 是死字段无人调度 |
| **右抽屉（Status Drawer）** | 🟡 | ~65% | 360px Flex 兄弟重排、活动/审批真实数据良好；但**邮箱 Tab 硬编码 `loading={true}` 永远骨架**、身份双卡为 3:4 竖卡而非正方形、点人设/记忆未进 DocumentEditor、`记忆` 日期用错字段 |
| **设置中心 / 浏览器权限 / 数据控制** | 🔴 | ~42% | 外框 800×600 已对齐；但**浏览器 5 项权限与权限默认预设 100% 仅存 `localStorage` 未接后端**、连接器新旧两套上下叠放且 `查看全部` 不可点、数据控制缺一键导出与重置 Muse、帮助/法律/钱包/设备全是死文本 |
| **Proactive（Routines / Heartbeat / Anti-noise）** | 🟡 | ~55% | 5 字段 UTC Cron + 连续失败自动暂停 + 预算熔断扎实；缺一次性提醒（`runAt`）、用户时区、Heartbeat 精准 `- [ ]` 复选框解析与持久化、防打扰/静默门控 |
| **视觉 Token / 字体 / 主题色 / 中文化 / 移动端** | 🔴 | ~58% | **全局未分层 `font: inherit` 击穿所有按钮/输入框字号字重**；**Accent 主题色选择器完全失效**；6 处页面可见英文漏译 + 8 组核心术语与 live/GLOSSARY 不一致；移动端底栏遮挡输入框；仍有 1,729 处旧色阶类 |

---

## 三、P0 级严重缺陷与真实缺口汇总（必须优先解决）

### 1. 全局视觉、术语与中文化击穿（Area 4）
1. **全局未分层 `font: inherit` 覆盖 Tailwind v4 工具类**：`packages/web/src/styles.css:226-231` 导致全站按钮、输入框、编辑器 H1/H2/H3 全部退化为 `16px/400`（应为 14/20 500、17/22、12/16 600）。
2. **`TaskDetailModal` 尺寸被截断 + 暗色白底**：未向 `ModalDialog` 传 `size` 导致被 `max-w-[512px]` 夹死（live 为 `960×646`），暗色模式下 `bg-white`/`bg-[#fafafa]` 全白回归。
3. **Accent 主题色选择器失效**：`theme.ts` 只写 `--accent`，新组件读取 `--color-accent`，切换主题色视觉分裂；仅 6 色而非 live 8 色。
4. **核心术语全局错位**：`简报→动态`、`构想→点子`、`产物库→资源库`、`主对话→主聊天`、`侧边对话→旁聊`、`媒体→影音内容`、`音频与播客→播客`、Goals 5 分类与 Permissions 措辞未对齐 live/`GLOSSARY.md`。
5. **真实界面可见英文漏译**：Passkey IP/HTTPS 告警、`Feed` 默认 Prompt、`Create goal`、`Needs reauthorization`、`Master switch`、Usage `Main Chat`、`1m/3h/2d`、`in/out` 及 15+ hook 兜底错误。

### 2. 安全治理与真实后端生效缺口（Area 3）
6. **Sentinel `Allow for this task` 死代码 + 受保护系统文件 Remember 绕过**：`approved_task` 未生效（与 `Allow once` 相同）；缺少 `Allow for this site` 与禁永久放行的 `Sensitive Write` 级别；勾选 Remember 批准受保护文件（`SOUL.md/IDENTITY.md/AGENTS.md`）时会生成无 `target` 约束的宽泛工具规则，后续修改受保护文件不再询问！
7. **Settings → 浏览器 5 项权限与权限默认预设纯前端假状态**：全部只读写 `localStorage`，控制面 Sentinel 与 Browser 工具从未读取或执行；Advanced Network 开关同理。

### 3. 数据丢失风险与假功能/死控件（Area 1 / 2 / 3 / 4）
8. **`DocumentEditor` Markdown 往返静默丢内容**：`lib/markdown-editor.ts` 保存时会丢弃代码块、引用、链接与表格；未隐藏侧栏（非全屏）；`打开并排聊天` 实际调用 `onBack`；缺 `system_file.updated` 实时 WS。
9. **右抽屉「邮箱」Tab 永驻骨架**：`EmailInboxPanel` 硬编码 `loading={true}`，无 Gmail 数据接入或空态引导；身份双卡 `aspect-[3/4]` 过长且未直达 `SOUL.md/MEMORY.md/IDENTITY.md`。
10. **Feed / Ideas / Goals 假状态**：Feed 提示词只存 `localStorage` 且从未注入模型、点赞/删除只改 React 本地 state（后端 `DELETE /api/feed/:postId` 已存在却未调）、正文不渲染 Markdown；Ideas 硬编码 8 条英文静态项；Goals `checkInCron` 无人调度。
11. **Library 假控件与错位**：默认 `all` 标题写「空间」却列全部产物；`选择` 仅切边框无多选/批量删除；侧栏搜索框从未传入 `LibraryView`；移动端头部挤成竖排溢出。
12. **主聊天交互与多模态断链**：Quick Options 选中态刷新即丢且可重复点击；消息「留下心情」空回调、用户 `…` 实为重复复制、Reply 仅拼 `>` 无结构化引用；Composer 麦克风是无反应 `type="submit"`、流式期间缺停止钮、回车缺 `isComposing` 中文输入法保护；附件仅向模型传路径文本（无视觉/多模态 content parts），聊天与产物不支持 `<audio>`/`<video>`。
13. **Sub-agents 与 Proactive 缺口**：子智能体严格串行、无实时状态短语（悬浮头像仅 `已连接/工作中`）、抽屉靠 20s 轮询、Task Detail 打开不实时刷新；缺少一次性提醒（`runAt`）、用户时区、Heartbeat 精准 `- [ ]` 解析与持久化、Anti-noise 通知防打扰阈值。

---

## 四、用户确认的边界与专项校正（2026-12-18 实拍补充）

1. **不需要语音功能**：彻底移除主聊天输入框的假麦克风按钮，不实现语音录音/转写/TTS。
2. **右抽屉「活动」任务标题与成果由 AI 自动提炼，不照抄用户原文**（参考实拍 `user-refs/drawer-activity-scheduled-and-summary.jpg`）：
   - 顶部「N项预定任务」折叠分组：周期任务用时钟图标（如 `每6小时`），一次性任务用铃铛图标（`一次`），紧跟全宽「查看所有预定任务」胶囊按钮。
   - 下方按日期折叠分组（`今天` / `昨天` / `M月D日`）：每条记录展示 AI 提炼的简洁中文任务标题（如 `整理 Apple Pay 买礼品卡清单`）+ 单行执行成果摘要（如 `创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单`）+ 时间戳（`19:57`），而非截取用户发送的原始消息。
3. **「安全凭证存储空间」按 Muse 网站凭证实拍 1:1 对齐**（参考实拍 `user-refs/secure-credential-storage-form.png`）：
   - 表单字段为「网址 / 名称 / 账号 / 密码（含显隐眼图标）」+「取消 / 添加」操作，底层走 Vault AES-256-GCM 加密存储，并由 Sentinel 按域名校验、受审批地安全填充到浏览器（明文密码永不暴露给 LLM 或 Sandbox）。
4. **刻意保留的 Out-of-Scope（自部署不强行复刻的云端/原生项）**：
   - 顶栏「免费的/邀请」裂变按钮、云端钱包/账单支付、语音输入/播客生成、美国电话代打、macOS 原生桌面 Computer Use、Meta 专有 Poppy 协议、手机 GPS 地点围栏提醒、Meta 闭源生图/生视频大模型。

---

## 五、已发布的 `/to-tickets` 垂直切片路线图（Tickets #26 – #34）

所有 Ticket 已发布至 `.scratch/muse-local-v1/issues/26`–`34`，均遵循垂直切片（Schema → API/后端 → UI/Hooks → TDD 单测与 `@vitest/browser-playwright` 浏览器测试 → 双轴 Code Review）原则：

| # | 标题 | 前置依赖（Blocked by） | 核心交付 |
| --- | --- | --- | --- |
| **26** | 全局视觉基线修复、术语统一与零漏译收口 | 无（可立即启动） | 修复未分层 `font: inherit`、修复 Accent 8 色联动与暗色回归、统一 GLOSSARY/live 全站中文术语、清零全部可见英文漏译与强化 i18n AST 测试、修复移动端底栏与资源库溢出 |
| **27** | Sentinel 5 级审批、安全凭证存储空间（网址/账号/密码）与浏览器/权限设置后端真正落地 | 无（可立即启动） | 1:1 安全凭证存储空间（网址/名称/账号/密码 + 显隐 + AES-256-GCM + Sentinel 域名校验浏览器填充）；修复 `approved_task` / `Allow for this site` / 受保护文件 Remember 绕过漏洞 / `Sensitive Write` 结构化预览卡；持久化并真正在 Sentinel & Browser 执行 5 项浏览器权限与默认审批预设；补独立清除 Cookie、真实浏览器缩略图、高频 Browser/Sandbox 工具 |
| **28** | 文档编辑器无损 Markdown、全屏体验与右抽屉身份/邮箱真实化 | #26 | 修复 `markdown-editor.ts` 往返丢内容；编辑器隐藏侧栏全屏化 + `?file=` 深链 + 可编辑源码 + 干净 PDF 导出 + `system_file.updated` 实时推送；右抽屉 302px 头部 + 正方形 SOUL/MEMORY 卡直开编辑器 + 邮箱 Tab 接真 Gmail 或清晰连接空态 |
| **29** | 主聊天交互收口：Quick Options 持久化、消息操作轨、结构化回复、流式停止与未读状态 | #26 | Quick Options 落库持久化防重提交；真实 Emoji Reaction + 修正 `更多` 菜单 + 结构化 `replyToMessageId` 引用 + IME `isComposing` 护栏；移除假麦克风 + 输入栏流式停止钮 + `DateSeparator`；旁聊未读点/计数 + 服务端消息搜索 + `保持显示聊天面板` 真生效 |
| **30** | 子智能体并行执行、AI 摘要活动流、实时状态短语与 Task Detail 弹窗实时对齐 | #26, #27 | AI 自动提炼简洁任务标题 + 单行成果摘要 + 按日期分组 + 周期时钟/一次铃铛图标；同轮多 `spawn_subagent` 并发执行 + 收敛工具范围；WebSocket 实时任务状态短语驱动悬浮头像/抽屉/侧栏；Task Detail 修复为 `960×646` `squircle-32` + 实时订阅 + 中文 `describeStep` 标题与 Markdown 摘要 |
| **31** | 资源库真实多选/搜索/排序、音视频预览与多模态视觉输入链路 | #26, #29 | `CloudLlmGateway` 多模态视觉 content parts（OpenAI/Anthropic/Gemini）+ 聊天内联图片缩略图/音视频播放器；`ArtifactKind` 扩展 `audio`/`video` + `update_artifact` 工具；Library 修复默认视图错位、接通侧栏搜索、真多选批量删除、多维排序、全屏 Space 预览 |
| **32** | 动态（Feed）、点子（Ideas）与目标（Goals）真实后端持久化与主动调度 | #26, #28 | Feed 版块说明落库并注入系统提示、点赞/删除调真实后端、Markdown 富文本渲染与真实停靠讨论；Ideas 落库与 AI 动态生成/持久化「不感兴趣」；Goals `checkInCron` 真正接入调度器 + `delete_goal` 工具 + `420×210` 轻量「立即开始」弹窗 |
| **33** | Proactive 主动调度升级：一次性提醒、用户时区、Heartbeat 精准化与防打扰门控 | #27, #32 | 一次性提醒（`runAt` 工具/API/UI）+ Owner 本地时区支持；Heartbeat 仅解析 `- [ ]` 清单项 + 持久化 `nextCheckAt` 与设置开关；`NotificationService` 实质进展/静默时段/去重防打扰门控 |
| **34** | 设置中心 1:1 完整对齐、⌘K 全局搜索与旧组件架构治理收尾 | #26, #27, #28, #31 | 单一数据驱动连接器目录 + `查看全部`；数据控制四卡（含全量导出 ZIP/JSON + 二次确认重置 Muse）；帮助/法律/钱包/设备可交互落位；⌘K 最近访问 + 系统文件/记忆检索 + `↑↓` 键盘导航 + 真实 `⌘B` 快捷键对齐；清零剩余旧视图色阶/散落 hex、迁 `lib/use-*.ts` 到 `hooks/`、删死代码并补 `ModalDialog` 焦点陷阱 |
