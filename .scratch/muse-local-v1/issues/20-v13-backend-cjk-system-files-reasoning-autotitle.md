# 20: 沙箱中文字体、安全文件读写、System Files 持久化与心跳巡检、Side Chat 自动命名与置顶、思维链捕获及审批历史接口

**What to build:** 补齐 v1.3 用户实机反馈的全部后端、协议与 Sandbox 基础能力，为 Ticket-21 的 1:1 Meta Muse 前端打磨提供完整支撑：
1. **Sandbox 中文字体与 UTF-8 环境**：修复 Chromium 网页截图中文方块字，以及容器内默认 `POSIX` locale 导致的中文编解码隐患；
2. **安全二进制识别与在线写入**：修复读取图片/二进制系统文件时直接按 UTF-8 解码导致满屏乱码的 Bug，新增图片直出与文本在线编辑写入 API；
3. **真实生效的 System Files（系统文件）与 30 分钟 `HEARTBEAT.md` 巡检**：对齐真实 Muse 顶层系统文档（`SOUL.md`、`IDENTITY.md`、`USER.md`、`PROACTIVE_PREFERENCES.md`、`MEMORY.md`、`HEARTBEAT.md`、`AGENTS.md`、`TOOLS.md`）与工作区目录，统一提供列表/读取/保存 API，自动注入编排系统提示词并驱动后台心跳巡检（空清单静默跳过不花 Token）；
4. **Side Chat 自动命名与置顶**：新增 `threads.pinned` 列与置顶接口；首条消息发出时立刻用前 ~16 字去除默认名 `New side chat`，同时后台异步调用轻量模型精炼 4–12 字中文短标题（不覆盖手动改名）；
5. **真实思维链捕获与步骤输出持久化**：升级 `CloudLlmGateway` 捕获各云端厂商的思维链（DeepSeek `reasoning_content`、Anthropic `thinking`、OpenAI 兼容 `reasoning`），将思维链与本轮工具/文本决策写入 `run_steps.detail`，消灭空白「推理」输出；
6. **审批历史（Approval History）与撤销接口**：返回完整 `批准记录`（含可读标题、意图说明、站点/连接器图标类型、决定、创建时间与关联 Policy ID），支持一键撤销「始终允许」类授权。

**Blocked by:** 19: 完整 1:1 Meta Muse Web UI 架构升级

**Status:** ready-for-agent

- [x] **Sandbox 中文字体与 UTF-8 Locale**：在 `docker/Dockerfile.sandbox` 安装 `fonts-noto-cjk`、`fonts-noto-color-emoji`、`fontconfig` 并执行 `fc-cache -f`，设置 `ENV LANG=C.UTF-8 LC_ALL=C.UTF-8`（同样确保 `Dockerfile.control` 为 `C.UTF-8`）
- [x] **Sandbox 文件二进制识别与写入/直出接口**：
  - `GET /api/sandbox/files/content` 识别二进制/图片 MIME（按扩展名与前 8KB NULL 字节/有效 UTF-8 检测）：对文本文件返回 `isBinary: false, mimeType, content`；对图片/二进制文件返回 `isBinary: true, mimeType, size` 且不再塞入 UTF-8 乱码字符串；
  - 新增 `GET /api/sandbox/files/raw?path=...`（仅鉴权 Owner 访问）以正确 `Content-Type`（文本附带 `; charset=utf-8`，图片返回真实 `image/*` 字节）直出文件供 `<img>` 预览与下载；
  - 新增 `PUT /api/sandbox/files/content` 支持在线保存编辑后的工作区文本文件，以及 `DELETE /api/sandbox/files?path=...` 删除文件（严格沿用路径逃逸防护）
- [x] **System Files（系统文件）统一读写、实时注入与 `HEARTBEAT.md` 巡检**：
  - 定义 8 个核心 **System File**（`AGENTS.md`、`HEARTBEAT.md`、`IDENTITY.md`、`MEMORY.md`、`PROACTIVE_PREFERENCES.md`、`SOUL.md`、`TOOLS.md`、`USER.md`）并持久化（Drizzle 迁移 `0017` 新增 `system_files` 表，且 `SOUL.md` 与 `assistant_profile.soul_markdown` 双向同步，`MEMORY.md` 与 `MemoryService` Markdown 视图双向同步并支持保存回写）；
  - 新增 `GET /api/system-files`（合并返回核心 `.md` 系统文件 + Sandbox 顶层工作区目录如 `workspace/` 等，含 `name / path / kind / size / updatedAt / description / editable`）、`GET /api/system-files/content?path=...`、`PUT /api/system-files/content`；
  - Orchestrator 每次发起对话时自动把非空的 `SOUL.md`、`IDENTITY.md`、`USER.md`、`PROACTIVE_PREFERENCES.md`、`AGENTS.md`、`TOOLS.md` 拼入系统上下文；
  - 内置 `HEARTBEAT.md` 后台巡检调度（依托现有 `Clock` / Routine 机制，默认每 30 分钟检查一次；若清单去除注释/标题后为空则完全静默跳过，不触发 LLM 调用、不消耗 Token；非空时创建 Run 执行并在有实质结果时推送到 Main Chat）
- [x] **Side Chat 置顶与首条消息自动命名**：
  - Drizzle 迁移 `0017` 为 `threads` 表新增 `pinned`（boolean default false）与 `title_manually_set`（boolean default false）列；`PATCH /api/threads/:threadId` 支持 `pinned` 开关并在手动修改 `title` 时置 `titleManuallySet = true`；线程列表按 `pinned DESC, updatedAt DESC` 排序；
  - 当 **Side Chat** 尚未手动改名且仍是默认标题（`New side chat` / `新侧边对话`）并收到第一条 Owner 消息时：先同步用首条消息清洗后的前 16 字符更新标题并推送 `thread.updated` 事件，再异步调用轻量模型角色（`memory_extract` 优先，否则主力模型）生成 4–12 字中文短标题（不覆盖后续已被用户手动修改的标题）
- [x] **思维链捕获与模型步骤输出持久化**：
  - 扩展 `LlmStreamEvent` 支持 `{ type: "reasoning-delta"; text: string }`；在 `CloudLlmGateway` 中捕获 OpenAI 兼容端点（`reasoning_content` / `reasoning`）、Anthropic（`thinking` / `reasoning`）及 AI SDK `reasoning-delta` 流式思考内容；
  - Orchestrator 在完成 `kind: "model"` 步骤时将结构化 JSON 写入 `run_steps.detail`（含 `reasoning` 思维链文本、`textPreview` 回复摘录、`toolCalls` 本轮决定的工具名与参数摘要、`hasVisibleContent` 标记），并在 `GET /api/runs/:runId/detail` 完整返回 `reasoning`、`summaryText`、`toolCallSummary`、`isEmptyModelTurn`
- [x] **审批历史（Approval History）与一键撤销接口**：
  - `GET /api/approvals` 支持 `status=all|pending|resolved`（含 `approved_once` / `approved_task` / `approved_always` / `denied` / `expired`）并附带 `humanTitle`（如「把信息分享给 xxx.com」）、`humanDescription`、`iconKind`（`web` / `gmail` / `calendar` / `mcp` / `shell`）、`policyId`（若由「始终允许」生成）；
  - 新增 `POST /api/approvals/:approvalId/revoke`（或复用 Policy 删除）一键撤销某条审批产生的持久放行策略并记录审计日志
- [x] **全量测试验收**：新增覆盖 System Files 读写与 Heartbeat 空清单静默/非空触发、二进制文件识别、Side Chat 置顶与自动命名、思维链捕获与步骤输出、审批历史与撤销的集成测试；`pnpm build && pnpm typecheck && pnpm test` 全部通过并提交到 `master`
