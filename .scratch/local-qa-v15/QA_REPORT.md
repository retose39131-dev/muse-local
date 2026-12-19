# Muse Local v1.5（Tickets 24 & 25）实机 QA 报告

- 日期：2026-12-18
- 环境：macOS arm64 本机，`http://127.0.0.1:8787`（Apple container：`muse-control` + `muse-sandbox`）
- 约束遵守：未连接/未触碰 CDP 9333 上已登录的 `https://muse.ai/` 标签页；全部使用独立 headless Chromium（Playwright Chromium 1259）。
- 代码改动：无，仅生成 `.scratch/local-qa-v15/` 下的脚本、截图与报告。
- QA 数据清理：已删除 QA 创建的旁聊/记忆/目标/动态/产物、恢复 `HEARTBEAT.md` 与 `autoExtract` 设置并注销测试会话；不可篡改的 Sentinel 审计记录按设计保留。

## 1. 依赖、自动化测试与构建

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 通过 | pnpm 12.30.1（corepack），lockfile up to date；Playwright Chromium 1259 下载到 `~/Library/Caches/ms-playwright` |
| `pnpm --filter @muse/web run test:browser` | 通过 | 3 个测试文件 / 8 个测试（真实 Chromium） |
| `pnpm --filter @muse/web run test` | 通过 | 14 个测试文件 / 119 个测试（含 `i18n-coverage.test.ts`） |
| `pnpm build` | 通过 | shared / control-plane / sandbox / web 全量构建 |
| `pnpm test:e2e` | 通过 | 全流程 smoke E2E 绿灯，包括 GFM、Space、搜索设置、实时内置工具 |

## 2. Apple Containers 与网络/RPC/数据库

- `GET /api/health` → `200 {"status":"ok","service":"muse-control","version":"0.1.0"}`。
- `./scripts/container/verify-isolation.sh`：全部 PASS（Sandbox 无直连外网、仅挂 `muse-internal`、代理环境与 Sentinel CA 挂载正确、Control → Sandbox health 可达）。
- `./scripts/container/verify-rpc.sh`：PASS（文件写/读/列目录 roundtrip + `../escape.txt` PATH_ESCAPE 403）。
- 容器状态：`muse-control`、`muse-sandbox` 均 running；`muse-sandbox` 仅 `muse-internal`，`muse-control` 同时挂默认出网网络与 `muse-internal`。
- 迁移：`__drizzle_migrations` 共 **19** 条（journal 19 个条目），`0014`–`0018` 的 SHA-256 与 `packages/control-plane/drizzle/0014..0018*.sql` 逐条完全一致：
  - `0014 b71264…1c23e`：`custom_providers`、`assistant_profile`
  - `0015 f9439d…336c`：`run_subagents`
  - `0016 3b7cc8…6920`：`goals`
  - `0017 2781a5…b635`：`system_files`
  - `0018 116125…6c52`：`feed_posts`、`search_settings`
- 已核对上述表结构列（含 `feed_posts` 9 列、`search_settings` 4 列）与索引；库中还确认 `custom_providers` 1 行、`assistant_profile` 1 行、`system_files` 8 行、`run_subagents/goals/feed_posts/search_settings` 空表但结构完整。

## 3. 实时浏览器视觉与功能 QA

脚本：`.scratch/local-qa-v15/live-qa.mjs`（真实 Chromium 驱动 live 页面 + live API + 真实 LLM 执行内置工具）。
自动化断言结果：**18/18 PASS**（`live-qa-run.log` / `live-qa-results.json`）。
所有截图已逐张用 Read 审阅（`01`–`21`，无 `13`）。

### (a) 主/危险小按钮对比度

- 实测 `搜索设置保存`：`color: rgb(255, 255, 255)`，`background-color: rgb(0, 90, 191)`（#005abf）→ PASS（`03-settings-search.png`）。
- 实测 `模型 → 保存密钥`（`size=sm`，高 32px）：同为白字 `rgb(255,255,255)` / `rgb(0,90,191)` → PASS（`04-settings-models-savekey.png`）。
- 实测 `记忆 → 添加记忆`：同为白字 `rgb(255,255,255)` / `rgb(0,90,191)` → PASS（`09-memory-modal.png` / `14-memory-realtime.png`）。

### (b) 聊天 GFM Markdown

真实聊天回复中确认：`<table data-testid="markdown-table">`（2 列两行数据、`overflow-x: auto` 可横向滚动）、`<strong>` 渲染中文标点加粗 `**以后都用中文回复你。**`、`ts` 围栏代码块与复制按钮；真实点击复制后按钮显示「已复制」→ PASS（`01-chat-gfm-markdown.png`）。

### (c) 设置页简体中文与英文残留

已审阅并提取 DOM 文本：`通用`、`联网搜索`、`帮助与支持`、`设备`、`法律信息` 均无已知英文长句残留，截图 `02`/`03`/`05`/`06`/`07` 视觉为全中文；`帮助与支持 / 设备 / 法律信息` 完整中文。

**但发现 2 处真实英文残留（需修复，见下节）**：
1. **通用 → 安全与访问**：当通过 `http://127.0.0.1:8787` 访问时显示英文告警：
   `Passkeys need a domain name such as localhost or an HTTPS hostname; browsers reject IP-address Relying Party IDs.`
   来源 `packages/web/src/lib/passkey.ts:10` 的硬编码英文，未经过 `t()`；因此 `i18n-coverage.test.ts` 只扫描 `t("...")` 字面量时漏掉了它。截图：`21-settings-general-passkey-english.png`。
2. **通用 → 用量 → 按对话**：显示持久化的默认主对话标题 `Main Chat`（原始 DB 标题），而侧栏等位置已显示 `主对话`；截图 `02-settings-general.png`。此外品牌/技术名（Muse、Anthropic、OpenAI、DuckDuckGo、Tavily、Brave、SearXNG、API、USD、Token 等）属于正常专有名词或技术单位，不计入英文残留。

### (d) 右侧抽屉 Identity 360px

实测：抽屉宽 `360px`（`left=1080, right=1440`），两列网格 `width=328px`；`人设` 与 `记忆` 卡片各 `158px`，`soul.left=1097`、`memory.right=1425`，均在 grid 内且距抽屉右边缘有 15px 余量；`grid.scrollWidth=328 == clientWidth`、`drawer.scrollWidth=360 <= clientWidth+1`、页面无横向溢出 → PASS（`08-drawer-identity-360.png`）。视觉确认右侧无裁切。

### (e) 资源库「+ 创建空间」中文指令与 Space iframe

- 拦截点击请求确认发送内容为：`请在我的产物库中创建一个新的空间（Space），并直接调用 create_space 工具发布到产物库的「空间」。`，不含 `Create a new 空间` 或 `Create a new spaces in my Library.` → PASS；按钮截图 `20-library-create-button.png`。
- 真实 LLM 调用 `create_space` 后，资源库卡片渲染 `<iframe sandbox="allow-scripts" srcdoc=...>`；打开预览弹窗后 iframe 内点击「点击 +1」，计数由 `0` 变为 `1` → PASS（`11-library-space-iframe.png`、`12-space-preview-interactive.png`、`20-library-create-button.png` 中可见渲染后的 Space 卡片）。

### (f) 内置工具端到端与实时 UI

真实 LLM + live 服务 + live SQLite/WebSocket 逐项实测（均 PASS）：

| 工具 | 结果与实时 UI 证据 |
| --- | --- |
| `create_side_chat` | 新建 `QA-V15 旁聊` 并立刻出现在侧栏（无刷新）→ `10-realtime-side-chat.png` |
| `memory_save` | 写入 SQLite/FTS/MEMORY.md；在已打开的「记忆」弹窗中实时出现卡片（1 条记忆）→ `14-memory-realtime.png` |
| `create_space` | 发布 `QA-V15 空间`，Library 实时出现卡片与 sandboxed iframe；预览内交互计数 0→1 → `11`/`12`/`20` |
| `create_document` | 发布 `QA-V15 文档`（`text/markdown`），Library 实时出现文档卡片 → `17-library-document-realtime.png` |
| `create_goal` | 创建 `QA-V15 目标`，目标页实时出现（无刷新）→ `15-goals-realtime.png` |
| `publish_feed_post` | 写入 `feed_posts`，动态页实时出现 `QA-V15 动态` → `16-feed-realtime.png` |
| `update_system_file` | 成功向 `HEARTBEAT.md` 追加 `- QA-V15 系统文件验证`，API 与打开文件后 UI 均可读到；**注意：系统文件列表页没有 WebSocket 实时刷新，需手动点刷新/重新打开才看到更新** → `18-system-file-heartbeat.png` |
| `web_search` | 真实 DuckDuckGo HTML 搜索返回 3 条结果，运行详情步骤显示「找到 3 个网页结果：…」；Task Detail 时间轴显示中文「搜索网页 / 已完成」→ `19-web-search-step.png` |

## 4. 发现的问题 / 建议

1. **P1（阻断“全站中文零漏译”验收）**：`General` 页在 IP 地址 origin（`http://127.0.0.1:8787`）下显示英文 Passkey 告警；建议把 `packages/web/src/lib/passkey.ts` 返回文案改为 i18n key，并在组件中 `t(...)` 或让 `i18n-coverage` 扫描非 `t()` 的 UI 字面量。证据：`21-settings-general-passkey-english.png`。
2. **P2（中文覆盖）**：`packages/web/src/hooks/use-feed.ts` 的 `DEFAULT_PROMPT` 是英文默认 prompt，中文界面的「简报 → 动态版块说明」直接显示英文 `Make me a feed about my interests...`；建议按 locale 提供中文默认值或走 `t()`。证据：`16-feed-realtime.png`。
3. **P2（中文覆盖/一致性）**：`General → 用量 → 按对话` 直接显示数据库中的 `Main Chat` 标题，未按 locale 显示「主对话」（侧栏已正常显示「主对话」）。证据：`02-settings-general.png`。
4. **P2（实时性）**：`update_system_file` 没有对应实时事件，`System Files` 浏览器打开期间不会自动刷新（`liveRefreshed=false`）；当前需手动刷新后可正常看到变更。若 Ticket 25 要求所有内置工具都触发实时 UI，需要补充 `system_file.updated` 事件与订阅刷新。

除上述问题外，Tickets 24/25 的核心功能、实时更新、迁移、隔离网络与真实浏览器视觉均通过。
