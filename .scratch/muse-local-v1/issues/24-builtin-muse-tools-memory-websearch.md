# 24: 补齐 Muse 全套 Built-in Tools（旁聊/记忆/目标/系统文件/动态/产物/轻量联网搜索）与 Memory 记忆闭环修复

**What to build:** 为 Control Plane 的 Agent 编排器补齐真实 Meta Muse 的完整 **Built-in Tool（内置工具）** 套件，同时彻底解决“让助理记住偏好却写到沙箱杂文件、`记忆` 列表 0 条”的断链问题：
1. **Thread（对话）内置工具**：`create_side_chat`、`list_threads`、`post_to_thread`、`update_thread`；
2. **Memory（记忆）内置工具 + 自动提炼回退修复**：`memory_search`、`memory_save`、`memory_forget`，实时广播 WebSocket 更新并在系统提示词中明确告知助理拥有跨对话持久记忆与全套内置工具；修复后台 `memory_extract` 在未单独配置密钥时静默失败导致 0 条记忆的问题（自动回退到已配置的主力 `reasoning` 路由）；
3. **Goal（目标）内置工具**：`list_goals`、`create_goal`、`update_goal`；
4. **System File（系统文件）内置工具与分级 Sentinel 审批**：`list_system_files`、`read_system_file`、`update_system_file`——其中写入 `HEARTBEAT.md` / `USER.md` / `MEMORY.md` / `PROACTIVE_PREFERENCES.md` 默认 **Allow**（记审计日志），修改核心人设/边界文件 **`SOUL.md` / `IDENTITY.md` / `AGENTS.md`** 默认走 **Sentinel `Ask`**（需 Owner 批准，防 Prompt Injection 篡改）；
5. **Feed（动态）与 Artifact（产物）内置工具**：`publish_feed_post`（持久化到 SQLite `feed_posts` 表并接入 `/api/feed`）、`list_artifacts`、`read_artifact`；
6. **轻量联网工具（`web_search` / `web_fetch`）**：全部经 **Sentinel** 出口域名策略与审计记录管控；`web_fetch` 抽取网页正文 Markdown；`web_search` 默认开箱即用免 Key（DuckDuckGo HTML 解析），同时支持在 Vault 中可选配置 Tavily / Brave / 自定义 SearXNG 端点（新增 `/api/settings/search` 读写与测试接口）。

**Blocked by:** 23: 基于真实登录态 `muse.ai` 实机审计的 1:1 像素级 Token、公用组件库与全页体验补齐

**Status:** ready-for-agent

- [x] **Thread 内置工具**：注册 `create_side_chat`（支持 `title`、`pinned?`、`initialMessage?`、`startRun?`，立刻写入 DB 并广播 `thread.created` 刷新侧栏）、`list_threads`、`post_to_thread`、`update_thread`（重命名/置顶/归档），全带中文可读步骤标题与输出
- [x] **Memory 内置工具与自动提炼回退**：
  - 注册 `memory_search`（在任务时间轴生成「找到 N 条关于“...”的记忆结果」步骤与摘要）、`memory_save`（支持 `category`、`content`、`pinned?`，立即落库 SQLite + FTS5 + 同步 `MEMORY.md` + 广播实时更新）、`memory_forget`（按 ID 或关键词遗忘）；
  - 修复后台自动提炼（`memory_extract`）：当 `memory_extract` 角色自身所指 Provider 未配置 API Key 时，自动回退到已配置的主力 `reasoning` 路由（不再静默放弃导致“自动提炼开启但永远 0 条记忆”）；
  - 更新 Orchestrator 基础系统提示词：清晰告知代理自身具备跨对话持久 **Memory**、**Side Chat**、**Goal**、**System File**、**Feed**、**Routine**、**Web Search/Fetch** 与 **Sub-agent** 内置工具，明确指示遇到“记住/偏好/以后都…”时必须调用 `memory_save`（或更新 `USER.md`），绝不随意在 Sandbox 写零散备忘文件或声称没有长期记忆
- [x] **Goal、Feed、Space（空间）与 Document / Artifact 内置工具**：
  - 注册 `list_goals`、`create_goal`、`update_goal`（支持 `status` 切换完成/进行中、关联 `routineId`）；
  - 新增 Drizzle 迁移 `0018`（使用 `drizzle-kit generate`）持久化 `feed_posts` 表（如尚未落库）并接入 `GET/POST/DELETE /api/feed` 与 `publish_feed_post` 内置工具；
  - 注册 **`create_space`**（接收 `title`、`html` 完整单页交互应用代码、`fileName?`，写入 Sandbox 并发布为 `text/html` Artifact，广播 `artifact.published`，直接在资源库「空间」展示与交互预览）与 **`create_document`**（接收 `title`、`content` Markdown 正文、`fileName?`，写入 Sandbox 并发布为 `text/markdown` Artifact，直接在资源库「文档」展示）；同时注册 `list_artifacts`、`read_artifact`、`delete_artifact`（确保主人点「+ 创建空间 / + 创建文档」或在聊天里要求建空间/文档时，助理 100% 真正能建成并交付！）
- [x] **System File 内置工具与 Sentinel 分级策略**：
  - 注册 `list_system_files`、`read_system_file`、`update_system_file`（支持 `mode: "replace" | "append"`）；
  - 所有 `update_system_file` 调用经由 Sentinel 评估：`HEARTBEAT.md`、`USER.md`、`MEMORY.md`、`PROACTIVE_PREFERENCES.md`、`TOOLS.md` 默认 `Allow` 并写入不可篡改审计日志；**`SOUL.md`、`IDENTITY.md`、`AGENTS.md`** 默认 `Ask`（生成高可读审批请求，需 Owner 批准后才写入）
- [x] **轻量联网 `web_search` 与 `web_fetch` 工具（受 Sentinel 约束）**：
  - 实现 `web_fetch`（经 Sentinel 域名策略评估与审计、防 SSRF 拦截私网 IP，抽取 HTML 标题与干净正文 Markdown）；
  - 实现 `web_search`（支持 `duckduckgo` 免 Key 默认源 + `tavily` / `brave` / `searxng` 可选源，密钥加密存 Vault，经 Sentinel 评估与审计，在任务详情时间轴展示「找到 N 个网页结果：...」）；
  - 新增 `GET/PUT /api/settings/search` 与 `POST /api/settings/search/test` 接口管理搜索引擎配置
- [x] **遵循 Matt TDD 与双轴 Code Review**：
  - 为上述所有新增内置工具（含 `create_side_chat`、`memory_save`/`memory_search`/`memory_forget`、`memory_extract` 路由回退、`update_system_file` 对 `SOUL.md` 触发 `Ask` 而对 `HEARTBEAT.md` 直接 `Allow`、`create_goal`、`publish_feed_post`、`web_search`/`web_fetch` 桩测试与 SSRF 拦截）编写完整集成测试；
  - `pnpm build && pnpm typecheck && pnpm test` 全量通过，完成 Standards + Spec 双轴 Code Review 后提交到 `master`
