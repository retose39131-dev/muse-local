# Muse Local v2.0（Tickets #26–#34）本地实机 QA 报告

- 日期：2026-12-19（本地时间，Asia/Shanghai）
- 环境：macOS arm64，本机 Apple containers（`muse-control` + `muse-sandbox`），live 地址 `http://127.0.0.1:8787`
- 浏览器：独立 headless Playwright Chromium（`chromium-1259`），视口 **Desktop 1440×710**、**Mobile 390×844**，并含 Light / Dark 两套主题
- 安全约束遵守：
  - 未连接、未触碰 Chrome CDP **9333** 或用户已登录的 `https://muse.ai` 标签页；全部测试使用 Playwright 自启的独立浏览器上下文。
  - **未修改任何源码**（仅在本目录生成 QA 脚本、截图、日志和本报告）。
  - **未触发** `Reset Muse`，也未真正执行“清除浏览器 Cookie”（仅打开确认条后取消）。
  - 所有临时会话/记录已清理，数据库已恢复到测试前状态（见文末“数据清理”）。

## 总体结果

| 区域 | 结果 |
| --- | --- |
| 1. 容器隔离/健康/迁移 | **PASS** |
| 2. Vitest Browser Mode（13 files / 33 tests） | **PASS**（最终运行全绿；首轮出现 1 次 420→419 子像素抖动，复测通过，见备注） |
| 3. #26 视觉基线/术语/英文/暗色/移动端 | **部分 PASS**：尺寸、术语、暗色、移动端通过；发现 2 处英文残留（见 F2/F3） |
| 4. #27 安全凭证存储/浏览器权限/权限预设 | **PASS** |
| 5. #28 全屏编辑器/打印/抽屉身份/邮箱 | **PASS** |
| 6. #29 主聊天交互/旁聊搜索与删除 | **PASS** |
| 7. #30 活动摘要/预定任务/TaskDetail | **部分 PASS**：折叠、尺寸、暗色通过；**活动 AI 摘要缺失**（见 F1） |
| 8. #31 资源库筛选/搜索/排序/多选 | **PASS** |
| 9. #32/#33 Feed/Ideas/Goals/Reminder/时区/防噪音/心跳 | **PASS** |
| 10. #34 连接器/导出/设备/帮助/法律/⌘K/⌘B/快捷键 | **部分 PASS**：功能通过；⌘K 最近对话显示英文 `Main Chat`（见 F2） |

> 主要问题集中在 3 个可修复项：**F1 活动 AI 摘要缺失**、**F2 ⌘K 显示原始英文 `Main Chat`**、**F3 Sentinel 审计日志默认理由英文**。其余功能与视觉项实测通过。

---

## 1. 容器安全与健康

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `scripts/container/verify-isolation.sh` | **PASS**（exit 0；Sandbox 无直连外网、仅挂 `muse-internal`、代理与 CA 正常、Control→Sandbox health 可达） | `.scratch/local-qa-v2/container-verification.log` |
| `scripts/container/verify-rpc.sh` | **PASS**（ASCII/二进制 RPC 读写列目录往返 + `../escape.txt` 返回 403 `PATH_ESCAPE`） | `.scratch/local-qa-v2/container-verification.log` |
| `GET http://127.0.0.1:8787/api/health` | **PASS**：`200 {"status":"ok","service":"muse-control","version":"0.1.0"}` | `.scratch/local-qa-v2/container-verification.log` |
| SQLite `__drizzle_migrations` | **PASS**：共 **24** 条（`0000`–`0023`）；24 个 SQL 文件的 SHA-256 与 `__drizzle_migrations.hash` **24/24 完全匹配**；数据库 57 张表 | `.scratch/local-qa-v2/migrations.json` |

## 2. Local Mac Vitest Browser Mode

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm --filter @muse/web test:browser`（macOS Chromium） | **PASS**：**13 test files / 33 tests passed** | `.scratch/local-qa-v2/vitest-browser.log` |

**备注（测试稳定性）**：本任务首次执行时 `test/browser/ticket32.browser.test.tsx` 的 `420×210` 断言偶发得到 `419`（子像素舍入），单独复测及最终全量运行均通过。建议后续把该断言改成 ±1 容差或统一整数化，避免极小概率抖动。

---

## 3. 实时浏览器逐项验证（http://127.0.0.1:8787）

### Ticket #26 视觉基线、术语、英文与移动端

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| 共享文本按钮 computedStyle | **PASS** | `website-credential-submit`（"添加"）：`fontSize=14px`、`lineHeight=20px`、`fontWeight=500`（非 16px/400） |
| ⌘K 输入框字号 | **PASS** | `command-palette-input`：`17px / 22px` |
| 编辑器工具栏 H1/H2/H3 | **PASS** | 三个按钮标签均 `12px / 16px / 600`（截图 `26-editor-toolbar-live.png`） |
| 8 个强调色色块同步 | **PASS** | `accent-blue/indigo/violet/emerald/rose/amber/sand/charcoal` 共 8 个；逐个点击均同步 `documentElement.dataset.accent`、`--color-accent`、`--accent` 与配置值完全一致 |
| 简体中文术语 | **PASS** | 侧栏/主区：`主聊天`、`旁聊`、`搜索`、`动态`、`点子`、`目标`、`资源库`、`影音内容`、`播客`；设置导航：`消息渠道`、`安全存储`、`连接器` 等 |
| Goals 分类 | **PASS（数量备注）** | 实际 UI 展示 **7** 个中文分类：健康、人际关系、金融、职业、兴趣、效率提升、其他（清单文字写“5 categories”，实现为 7；均无英文） |
| Passkey IP 告警 | **PASS** | 显示中文：`通行密钥需要 localhost 等域名或 HTTPS 主机名；浏览器会拒绝 IP 地址形式的依赖方标识。`，英文原句消失 |
| Feed prompt 中文 | **PASS** | 引导弹窗标题/说明/默认提示词均为中文；默认：`根据我的兴趣为我生成动态。语气清晰直接，内容便于快速扫读，尽量避免标题党。` |
| 创建目标弹窗中文 | **PASS** | 标题 `创建健康目标`，提交按钮 `立即开始`，尺寸 420×210 |
| Usage 按对话显示 | **PASS** | 通用设置用量区分组显示 `主聊天`，不再出现 `Main Chat` |
| 可见文本英文残留 | **FAIL** | 已确认旧泄漏项（Passkey、Feed、Create goal、Usage Main Chat）全部修复；但仍有 2 处实时英文残留：<br>① Settings → 权限 → 审计日志：50 处 `Default: ...` 英文理由（如 `Default: Built-in memory tools are allowed`），截图 `26-settings-permissions-audit-log-english.png`；<br>② ⌘K 最近对话标题显示 `Main Chat`（截图 `34-command-palette-recent.png`）。<br>说明：主聊天历史消息里的英文是用户/助手真实对话内容，不是界面文案；`iceman-contributor-free` 为 provider 标识，`title/body/deepLink` 为 webhook 字段名，均属技术标识。 |
| 暗色模式（主聊天/设置/TaskDetail） | **PASS** | `html.dark=true`；主聊天 body `rgb(17,17,18)`、composer `rgba(28,28,30,0.76)`；设置面板 `rgb(17,17,18)`；TaskDetail panel `rgb(17,17,18)`、pane/timeline `rgb(28,28,30)`；无白底回退。截图：`26-main-dark-1440x710.png`、`26-settings-dark-1440x710.png`、`30-task-detail-dark-1440x710.png` |
| 移动端 390×844 底部导航不遮输入框 | **PASS** | composer bottom=`768px`，bottom-nav top=`774px`（间距 6px；`composer-dock` padding-bottom=`76px`）。截图 `26-mobile-main-390x844.png` |
| 移动端资源库头部无横向溢出 | **PASS** | `documentElement.scrollWidth=390`、`clientWidth=390`；`library-view` scroll/client 均 390；`create` 按钮范围 132–236px。截图 `26-mobile-library-390x844.png` |

证据截图：`26-main-light-1440x710.png`、`26-settings-general-light-1440x710.png`、`26-settings-permissions-audit-log-english.png`、`26-mobile-main-390x844.png`、`26-mobile-library-390x844.png` 等。

### Ticket #27 Sentinel、安全凭证存储与浏览器/权限设置

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| 安全凭证表单 | **PASS** | Settings → 安全存储 → 安全凭证存储空间，字段为 `网址 / 名称 / 账号 / 密码`；密码默认 `type=password`，点眼睛切 `type=text` 可显示 |
| 临时凭证保存（https://example.com / QA 测试凭证 / qa-user / qa-secret-123） | **PASS** | 提示 `网站凭证已保存。`；列表显示名称/host/username，**不显示明文密码**；截图 `27-vault-saved-1440x710.png` |
| 加密落库 | **PASS** | SQLite `website_credentials` 仅存 `password_ciphertext / password_iv / password_auth_tag / password_key_version`，整行不包含 `qa-secret-123`；`GET /api/credentials` 不返回密码字段 |
| 显示密码 | **PASS** | 点显示按钮后 `website-credential-revealed-password` = `qa-secret-123`；截图 `27-vault-revealed-1440x710.png` |
| 删除临时凭证 | **PASS** | 删除后列表为空，`website_credentials` 行数回到 0 |
| 浏览器权限持久化 | **PASS** | Settings → 浏览器：`form` 由 `ask` 改 `allow`，SQLite `browser_permission_settings` 写入行；`page.reload()` 后仍为 `allow`；随后恢复 `ask` 并最终删行使表回到测试前 0 行。截图 `27-browser-settings-persisted-1440x710.png` |
| 清除浏览器 Cookie 按钮 | **PASS** | 点击出现确认条：`清除全部浏览器 Cookie 与站点存储？沙箱文件与产物将保留。`（取消，未实际清除）；截图 `27-browser-clear-cookies-confirm-1440x710.png` |
| 权限预设持久化 | **PASS** | Settings → 权限：`connectorDefault` 由 `partial` 改 `always` 写入 SQLite，reload 后仍 `always`（`aria-checked=true`），随后恢复 `partial` 并清理表行。截图 `27-permissions-presets-persisted-1440x710.png` |
| 管理权限分组 | **PASS** | 5 个真实分组均渲染：连接器 / 网站 / 空间 / 定时任务 / 直接网络 |

### Ticket #28 全屏无损 DocumentEditor 与右侧抽屉

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| System Files → 打开 HEARTBEAT.md | **PASS** | 280px 侧栏折叠隐藏（`data-collapsed=true`、宽度 0），保留 72px 左轨；正文列宽 720px（外层 768px）；URL `?file=HEARTBEAT.md`；`contentEditable=true`。截图 `28-document-editor-heartbeat-fullscreen.png` |
| Source 模式切换 | **PASS** | 更多菜单 → 查看源代码：显示可编辑 `TEXTAREA`（`readOnly=false`、`disabled=false`），可切回可视化编辑。截图 `28-document-source-mode.png`、`28-document-more-menu.png` |
| 打印 CSS | **PASS** | `@media print` 规则含 `data-print-hidden/surface/document/column`；模拟 print 介质下 header/rail/sidebar/drawer 的 computed `display=none`，文档 `display=block`。截图 `28-document-print-medium.png` |
| 返回恢复侧栏 | **PASS** | 点返回回到系统文件，sidebar `data-collapsed=false` |
| 右侧抽屉几何 | **PASS** | 抽屉宽 360px，header 高 **302px**，128×128 头像 top=70px；截图 `28-drawer-activity-tab.png` |
| Identity 卡片 | **PASS** | SOUL/MEMORY 卡片 158×158 正方形，显示真实时间戳 `12.18.26`（非 `—`）；截图 `28-drawer-identity-cards.png` |
| 点击 Identity 卡片 | **PASS** | 点击人设卡打开 `SOUL.md` 全屏 DocumentEditor（侧栏折叠、抽屉关闭、`?file=SOUL.md`）；截图 `28-drawer-soul-fullscreen.png` |
| 邮箱 Tab | **PASS** | 不再卡在无限骨架屏；0 个 skeleton，显示 `尚未连接 Gmail 收件箱` + `连接 Gmail` CTA；点击 CTA 打开设置 → 连接器。截图 `28-drawer-email-tab.png`、`28-email-connect-opens-connectors.png` |

### Ticket #29 主聊天交互（无语音）与旁聊搜索/删除

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| 假 Mic 按钮 | **PASS** | 全页 `语音 / microphone / voice` 按钮数 0；composer 仅 `添加附件`、`发送消息` 两个按钮 |
| 空输入发送禁用 | **PASS** | 主聊天空输入时 `send-message` disabled；新建临时旁聊空态 `msgs=0` 且发送禁用，输入文字后启用。截图 `29-sidechat-empty.png` |
| 旁聊搜索 | **PASS** | 创建临时旁聊并 PATCH 标题为 `QA 临时旁聊`，搜索框命中并仅显示该行；搜不存在关键词显示 `没有匹配搜索的旁聊。`。截图 `29-sidechat-search.png` |
| 保持显示聊天面板 | **PASS** | 菜单项文字 `保持显示聊天面板`；点击后 localStorage `muse.sidebar.keepPanelOpen=true`，切换 Feed 视图后侧栏仍展开；截图 `29-sidechat-keep-panel.png` |
| 删除确认对话框 | **PASS** | 弹出 `删除旁聊？` + `将永久删除 QA 临时旁聊。此操作无法撤销。`；点取消保留，再确认后临时旁聊删除（GET 返回 404）。截图 `29-sidechat-delete-dialog.png` |
| Emoji Reaction picker | **PASS** | 越点消息“留下心情”打开 8 个表情：👍❤️😂🎉🤔👀🔥😢；选 👍 写入并显示 reaction pill，再点 pill 移除，数据库 `message_reactions` 回到 0。截图 `29-emoji-picker.png`、`29-reaction-pill.png` |
| 结构化 Reply 引用条 | **PASS** | 点击消息“回复”，composer 顶部出现 `composer-quote`（`Muse: ...`），可点 × 取消。截图 `29-composer-reply-quote.png` |

### Ticket #30 活动 AI 摘要、预定任务与 960×646 Task Detail

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| 活动 Tab 预定任务折叠区 | **PASS** | 显示 `0项预定任务`（有任务时显示数量），可折叠/展开；`查看所有预定任务` 胶囊按钮位于列表正下方（实测间距 **4px**，圆角胶囊背景非透明），下方才是活动分组。截图 `30-drawer-routines-expanded.png` |
| 查看所有预定任务弹窗 | **PASS** | 点击打开 `scheduled-tasks-dialog`，标题 `预定任务`；截图 `30-scheduled-tasks-dialog-empty.png` |
| 日期分组可折叠 | **PASS** | 当前分组标签为 `昨天`（owner 时区 2026-12-19，分组日期 2026-12-18），点击折叠后 activity-card 从 11→0，再点恢复 11 |
| 活动条目的简洁标题 + AI 结果摘要 | **FAIL** | Live API `/api/activities` 共 11 条活动，**11/11 的 `activitySummary` 都是 null**；UI 回退显示原始长标题截断（如 `主聊天只做分诊 新话题第1轮在主聊天确认 …`）和原始长 summary 截断（`已存入长期记忆…`），不是简洁任务标题 + AI 结果摘要。截图 `30-drawer-activity-light.png` |
| 临时周期/一次性任务在抽屉中的时钟/铃铛行 | **PASS** | 创建临时 cron（`每天 8:00`，lucide-clock）与 once（`一次`，lucide-bell）任务后，抽屉同时显示两条对应图标/节奏。截图 `30-drawer-scheduled-rows.png`（临时任务已删除） |
| TaskDetailModal 几何 | **PASS** | 1440×710 下 computed 宽度 **960px**（非 512px），圆角 32px；高度被 `90dvh` 限制为 639px（`min(646, 90dvh)`）；含 Markdown 摘要与时间线。截图 `30-task-detail-light-1440x710.png` |
| TaskDetail 深色模式 | **PASS** | panel `rgb(17,17,18)`、pane/timeline `rgb(28,28,30)`、drawer `rgb(17,17,18)`，零白底回退。截图 `30-task-detail-dark-1440x710.png` |

### Ticket #31 资源库真实多选/搜索/排序

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| 默认筛选与标题一致 | **PASS** | 点左轨“资源库”进入默认“空间”筛选，标题 `空间`，空态 `还没有空间`，侧栏宽 280px，无“全部产物/空间”矛盾。截图 `31-library-default-spaces.png` |
| 全部产物 | **PASS** | 切到 `全部产物` 标题同步，显示后端真实产物 1 个（`百度首页截图`）。截图 `31-library-all.png` |
| 侧栏搜索过滤 | **PASS** | 搜 `百度` 命中 1 张卡片；搜 `不存在产物XYZ` 显示中文空态 `没有符合筛选条件的产物。`。截图 `31-library-search-hit.png`、`31-library-search-empty.png` |
| 排序下拉菜单 | **PASS** | 5 个中文选项：`最新优先 / 最早优先 / 名称 A-Z / 名称 Z-A / 文件大小`；选“文件大小”后菜单关闭并恢复默认。截图 `31-library-sort-menu.png` |
| 选择多选模式 + 批量栏 | **PASS** | 点 `选择` 出现复选框与批量工具栏（`已选 0 项 | 全选 | 批量删除`）；点卡片变 `已选 1 项 | 取消全选`；点批量删除弹出 `删除 1 个产物？` 确认框（取消，未删除真实产物）；退出恢复卡片。截图 `31-library-multiselect-empty.png`、`31-library-multiselect-one.png`、`31-library-batch-delete-dialog.png` |
| 系统文件切换 | **PASS** | 资源库侧栏点击“系统文件”显示真实表格（15 行）。截图 `31-library-system-files.png` |

### Ticket #32 & #33 Feed / Ideas / Goals / Reminder / 时区 / 心跳 / 防噪音

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| Feed 无永久提示卡/横幅 | **PASS** | 无 `feed-prompt-card`；页面仅空态中文 `你的动态还在准备中`。截图 `32-feed-empty.png` |
| Feed 引导弹窗中文默认且服务端持久化 | **PASS** | 默认提示词中文；改临时提示词保存后 `PUT /api/feed/settings` 成功，`updatedAt` 非空；reload 后再次打开弹窗仍为保存值；随后恢复原提示词并清理表行。截图 `32-feed-guidance-dialog.png` |
| Ideas 真实后端中文点子 | **PASS** | API 7 条默认点子全部出现在页面；均为中文、无硬编码英文模板；内容区宽 768px（扣除 72px 左轨后左右居中差 0）。截图 `32-ideas.png` |
| Goals 768px 布局 + 420×210 对话框 | **PASS** | `goals-view` 宽 768px，扣除 72px 左轨后居中差 0；点“健康”打开 `创建健康目标` 弹窗，计算尺寸 **420×210**，按钮 `立即开始`。截图 `32-goals-quick-start.png` |
| 预定任务/一次性提醒创建 | **PASS** | 通过真实 UI 创建临时周期任务（cron `0 8 * * *`）与一次性任务（`2026-12-25T09:30`）；卡片分别 lucide-clock / lucide-bell，节奏 `每天 8:00` / `一次`；抽屉同步显示；测试后两条均删除，`/api/routines` 回到空数组。截图 `33-routines-two-types.png`、`30-drawer-scheduled-rows.png` |
| Owner 时区设置 | **PASS** | 通用设置 `owner-timezone-card` 显示 `Asia/Shanghai`；改为 `Asia/Tokyo` 保存成功，reload 后仍为 Tokyo；再恢复 `Asia/Shanghai` 并清理表行。截图 `33-settings-timezone.png` |
| Anti-noise 防噪音设置 | **PASS** | 消息渠道页存在 `anti-noise-settings-card`；开启静默 + `22:30–07:30` + dedup `10` 保存后 API 返回一致，reload 后 UI 仍为 `true / 22:30 / 07:30 / 10`；随后恢复原始 `false / 23:00 / 08:00 / 5`。截图 `33-settings-notifications-anti-noise.png`、`33-settings-notifications-persisted.png` |
| Heartbeat 心跳设置 | **PASS** | `heartbeat-settings-card` 可见；关闭开关 + interval `45` 保存后 API `enabled=false, intervalMinutes=45`，reload 后保持；随后恢复 `true / 30` 并恢复原始时间戳。画面上同“消息渠道”截图 |

### Ticket #34 连接器 / 数据导出 / 设备 / 帮助 / 法律 / ⌘K / ⌘B / 快捷键

| 检查项 | 结果 | 实测 |
| --- | --- | --- |
| 统一 Connectors 目录（无重复旧面板） | **PASS** | 页面仅 1 个 `connectors-view` / 1 个 `connector-catalog` / 1 个 `google-connector-card` / 1 个 `mcp-connector-panel`。为验证“查看全部”，临时建 1 个 MCP server：出现 `查看全部(1)`，点击后目录行 1→2 且按钮变 `收起`（`aria-expanded=true`）；随后删除临时 MCP。截图 `34-connectors-catalog-collapsed.png`、`34-connectors-catalog-expanded.png` |
| Data Controls 4 张卡片 + 导出有效 JSON | **PASS** | 桌面/390px 移动端均渲染 `data-privacy-card / data-memory-card / data-export-card / data-reset-card`，无横向溢出；Reset 按钮初始 disabled、未触发。测试凭证存在期间调用 `GET /api/data/export` 返回 200 JSON（含 `schemaVersion/exportedAt` 等），全文不含 `qa-secret-123`、`passwordHash`、`ciphertext`；UI 点击“导出全部数据”实际下载 `muse-export-*.json`（66,875 bytes）同样不含密钥/密码，页面提示 `已导出 1 个对话、1 条记忆与 1 个产物。不包含任何密钥。`。截图 `34-data-controls.png`、`34-mobile-settings-data-390x844.png` |
| Devices（设备） | **PASS** | 3 条真实会话（当前浏览器 1 条 + 其他已登录设备 2 条），3 个 `撤销` 按钮均启用可点击；文案 `这台设备` / `其他已登录设备`。截图 `34-settings-devices.png` |
| Help（帮助） | **PASS** | `复制系统诊断` 点击出现提示 `系统诊断信息已复制到剪贴板。`；`本地安全架构与隐私` 打开弹窗；文档/反馈/Issue 外链 href 有效。截图 `34-help-panel.png`、`34-help-architecture-modal.png` |
| Legal（法律） | **PASS** | 4 条本地政策行（Muse 隐私政策、Muse 补充条款、服务条款、隐私政策）均可点击打开中文弹窗；开源许可外链 href 有效。截图 `34-legal-modal.png` |
| ⌘K 命令面板 | **PASS（除 F2）** | `Meta+K` 打开；输入框 `17px/22px`；默认显示最近对话；搜索 `HEARTBEAT` 命中系统文件、搜索临时 Goal 命中 goal、搜索 `分诊` 命中 Memory；`md` 查询结果 10 条，ArrowDown 高亮 0→1、ArrowUp 1→0；回车打开 `HEARTBEAT.md` 全屏编辑器；空搜索无结果时显示中文空态。**失败子项**：最近对话标题显示原始英文 `Main Chat`（F2），截图 `34-command-palette-recent.png`；其余截图 `34-command-palette-systemfile.png`、`34-command-palette-goal.png`、`34-command-palette-memory.png`、`34-command-palette-navigation.png`、`34-cmdk-enter-opens-file.png` |
| ⌘B 侧栏切换 | **PASS** | 主聊天 `sidebar data-collapsed`: false → true → false。截图 `34-cmdk-sidebar-collapsed.png` |
| Shortcuts 弹窗准确性 | **PASS** | `Meta+/` 打开，面板宽 448px；列出全局搜索 ⌘K、打开设置 ⌘,、键盘快捷键 ⌘/、快速跳回主聊天 ⌘J、收起侧边栏 ⌘B、聚焦消息输入框 Shift+Esc、Esc、发送消息 Enter、换行 Shift+Enter；实测 ⌘J 从 Feed 跳回主聊天、Shift+Esc 聚焦 `chat-composer`。截图 `34-shortcuts-modal.png` |

---

## 需要修复/确认的问题（Findings）

### F1（中）活动条目缺少 AI 摘要，回退显示原始长文本截断 — #30
- 证据：`GET /api/activities` 11 条活动，`activitySummary` **0/11 有值**（全为 `null`）；抽屉行标题为原始 prompt 截断（100+ 字符加省略号），meta 为原始 summary 截断。
- 截图：`.scratch/local-qa-v2/screenshots/30-drawer-activity-light.png`
- 影响：不满足“简洁任务标题 + 结果摘要，非原始截断 dump”的验收项。需要为历史 Run 回填 AI 摘要，或在新逻辑下确保所有活动都有 `activitySummary` 并处理旧数据回退（避免显示原始长标题/长 summary 截断）。

### F2（中）⌘K 最近对话显示英文 `Main Chat` — #26/#34
- 证据：`Meta+K` 最近对话条目标题显示 `Main Chat`，而其他区域已规范化显示 `主聊天`。根因在 `packages/web/src/hooks/use-command-palette.ts` 的 `threadTitle()` 直接返回 `thread.title`，而 main 线程 DB 标题就是英文 `Main Chat`。
- 截图：`.scratch/local-qa-v2/screenshots/34-command-palette-recent.png`
- 建议：当 `thread.kind === "main"` 时始终使用 `t("Main Chat")` 作为展示标题（或在展示层把原始默认标题映射为本地化标题）。

### F3（低-中）Settings → 权限 → Sentinel 审计日志存在英文默认理由 — #26
- 证据：审计日志可见文本中 50 处 `Default: ...` 英文理由，例如 `Default: Built-in memory tools are allowed`、`Default: Built-in artifact tools are allowed`、`Default: Sandbox workspace tools are allowed` 等；这些是服务端 `sentinel/policy.ts` 生成的英文 reason 字段直接渲染。
- 截图：`.scratch/local-qa-v2/screenshots/26-settings-permissions-audit-log-english.png`
- 建议：审计理由改为结构化 reason code + 前端中文翻译，或在服务端按 owner locale 生成中文说明。

### F4（规格确认）Goals 分类数量
- 检查清单写“Goals 5 categories”，实际 UI 显示 **7** 个中文分类（健康、人际关系、金融、职业、兴趣、效率提升、其他）。均无英文；如需严格 5 个需产品确认是否删减分类。

### F5（测试稳定性）Vitest Browser ticket32 420→419 子像素抖动
- 首次运行单测失败 `expected 419 to be 420`，复测及最终全量通过。建议断言加 ±1 容差。

### 说明：历史对话/审计数据中的非界面英文
- 主聊天历史消息、活动条目中的用户/助手真实内容包含英文片段（例如 `Create a new 空间 in my Library.`、`create_side_chat`），属于用户/模型内容而非本地化文案；本次 `english-scan.txt` 记录了原始扫描清单，技术与专有名词（Muse、Gmail、OAuth、MCP、WebAuthn、API、JSON 等）不视为英文泄漏。

---

## 数据清理与最终状态

所有临时测试记录已清理，容器数据库已恢复到与测试前一致的状态：

| 表/项 | 测试前 | 测试后（已清理） |
| --- | --- | --- |
| `sessions` | 2 条既有会话 | **2 条既有会话**；本次临时 QA session 已删除（`.scratch/local-qa-v2/session.json` 已移除） |
| `website_credentials` | 0 | 0（临时 `QA 测试凭证` 已删除） |
| `routines` | 0 | 0（临时周期/一次性任务均已删除） |
| `goals` | 0 | 0（临时 Goal 已删除） |
| `threads` | 仅 `main` | 仅 `main`（临时旁聊已删除） |
| `message_reactions` | 0 | 0（测试 reaction 已移除） |
| `connector_mcp_servers` | 0 | 0（临时验证用 MCP server 已删除） |
| `browser_permission_settings` | 空（默认值） | 空（已删除测试行，恢复默认） |
| `permission_preset_settings` | 空（默认值） | 空（已删除测试行，恢复默认） |
| `owner_settings` | 空（默认 Asia/Shanghai） | 空 |
| `feed_settings` | 空（默认中文提示词） | 空 |
| `heartbeat_settings` | enabled=1, interval=30, 原始时间戳 | 已恢复原始字段与时间戳 |
| `notification_settings` | quiet=false, 23:00–08:00, dedup=5, 原始时间戳 | 已恢复原始字段与时间戳 |

- 未执行 Reset Muse；未清除真实浏览器 Cookie / 登录态；未触碰任何真实产物（资源库批量删除仅打开确认框并取消）。
- 最终 `/api/health` 返回 `{"status":"ok","service":"muse-control","version":"0.1.0"}`。

## 产物索引

- 本报告：`.scratch/local-qa-v2/QA_REPORT.md`
- 容器验证日志：`.scratch/local-qa-v2/container-verification.log`
- 迁移校验：`.scratch/local-qa-v2/migrations.json`（24/24 hash match）
- Vitest browser 日志：`.scratch/local-qa-v2/vitest-browser.log`（13 files / 33 tests passed）
- 自动断言 JSON：`results-security.json`、`results-documents-drawer.json`、`results-chat.json`、`results-library.json`、`results-proactive.json`、`results-settings34.json`、`results-activity.json`、`results-visual-extra.json`、`results-mobile.json`、`results-core.json`（说明：`results-core.json` 的 `26-btn` 为首次脚本选错 `budget-save` 11.5px 迷你按钮的测量；共享 `<Button>` 正确结果见 `results-mobile.json` 的 `26-btn-shared`：14px/20px/500。`26-english-scan` 原始清单为 `english-scan.txt`，已人工复核归类，真实英文残留为 F2/F3。）
- 截图：`.scratch/local-qa-v2/screenshots/`（含 Light/Dark、Desktop/Mobile 与各 Ticket 关键界面）
