# Meta Muse ↔ muse-local 1:1 对齐审计（Area 3/4）

> **范围**：Sentinel & Approvals、Vault/Stand-in Token、Browser & Takeover、Connectors/MCP、Settings 全部分区、全局 ⌘K、快捷键 ⌘/、移动端 <768px 与 PWA。
> **方式**：纯只读静态代码核查（未修改任何源码、未触碰 Chrome CDP 9333）；基线为 `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` 的 live 实测与 `.scratch/local-qa-v15/QA_REPORT.md` 的实机 QA。
> **状态图例**：✅ 完整对齐 ｜ 🟡 部分实现 / 行为不一致 / 仅 UI 假状态 ｜ ❌ 缺失或仅占位 ｜ ⚪ 额外能力或 live 非必备差异。

---

## 0. 结论摘要（先看这里）

1. **Sentinel 引擎是真的，但「5 档 HITL」只落地了 2 档**：后端不可变审计（SQLite 触发器）、AES-256-GCM Vault、Stand-in Token 边界替换、策略优先级（Deny > 最具体规则 > 默认）都是真实可用的；但前端只有 `Allow once`（与 `Allow for this task` 实际同一个调用！）、`Always allow`、`Deny`、`Edit & Approve` + 一个独立的「Remember」复选框。**没有 `Allow for this site`，`approved_task` 永远不会被生成，没有 Sensitive Write 分类/禁止 Always allow，没有结构化 Checkout/高风险预览卡**。
2. **浏览器权限矩阵和权限预设都是「本地假状态」**：Settings → 浏览器 的 5 项权限只存 `localStorage["muse.browser.permissions"]`，后端 browser 工具完全不读；Settings → 权限 的两个单选预设同样只存 localStorage；高级网络区的「Sentinel 代理 / CA」开关是未持久化的 `useState(true)`。唯一真实接入 Sentinel 的细粒度权限是连接器页的 Gmail/Calendar read/write（DB + `connectorDefaultEffect`）和 MCP per-tool policy。
3. **Live Browser / Takeover 本体是真货**：Xvfb + x0vncserver + websockify + `@novnc/novnc` 经鉴权 WebSocket 隧道；Takeover 会同步锁死 Sandbox 侧所有浏览器工具（423）+ 把 Run 置为 `waiting_takeover`；VNC 客户端 `viewOnly` 随锁切换；CJK 字体已装、接管态有 IME/剪贴板粘贴框。缺口在于：顶部浮动 pill 的缩略图是**渐变假图**（非实时截图）、无独立「清除浏览器 Cookie」按钮（只有整机沙盒重置里勾选清理 profile）、无上传/下载权限控制（仅 `acceptDownloads: true`，无 browser upload 工具）。
4. **Connectors 只有「Google Workspace + 通用 MCP」是真实能力**：Gmail/Calendar BYO OAuth、MCP HTTP/SSE/stdio + Vault 凭据 + 工具级策略矩阵都真实。**Settings → 连接器 catalog 是硬编码占位**（3 张 Featured 卡 + 1 行 Google Workspace；`View all` 是不可点的 `<span>`；「可用」筛选写成 `!item.connected || true` 恒真；点击「Connect」只是滚动到下方真实卡片）；**没有 Custom Connector 创建**（无接口、无 UI、无 Agent 自建工具能力）。
5. **Settings 12 个 Tab 里 5 个半是占位/静态**：钱包、设备、帮助与支持、法律信息是 `SimpleInfoPanel` 纯文本行；「消息渠道」其实是通知（Web Push + Webhook）+ 定时任务（真实）；数据控制只真实支持 **记忆 Markdown 导出/导入** 与 **Sandbox 工作区重置**，没有「导出全部数据 / Reset Muse / 从其他 AI 导入记忆」；通用里的 Owner 账户卡只是滚动锚点；Passkey 在 IP origin 下弹出硬编码英文告警（QA P1）；用量按对话直接显示 DB 原始标题 `Main Chat`（QA P2）。
6. **⌘K 只搜 3 类对象且不支持方向键**：threads / artifacts / goals，**不搜 System Files、Memory、Routines、消息内容**；无 `↑↓` 选择（只有 Enter 跑第一条）、无最近访问时间、无 cmdk 语义。
7. **快捷键面板 13 条里至少 4 条是「写了但没实现」**：`⌘B`（关闭导航）、媒体 `Space / → / ←` 均无任何监听；`⌘A` 仅依赖原生 textarea 行为；其余 `⌘K / ⌘, / ⌘/ / ⌘J / Shift+Esc / Esc / Enter / Shift+Enter` 真实生效。
8. **移动端 + PWA 完成度较高**：<768px 有毛玻璃 5-icon 胶囊底栏（Chat/Feed/Ideas/Goals/Library，输入聚焦时上滑隐藏）、顶部抽屉/更多按钮、Settings 移动横滑 Tab；`manifest.webmanifest` + `sw.js`（离线壳 + Web Push + 通知点击）+ VAPID 订阅 + 深链解析（`/threads/main`、`/sentinel`）齐全；「下载应用」只是 toast 提示用浏览器菜单安装（无 `beforeinstallprompt`）。

---

## 1. Sentinel & Approvals

| 能力 | Live（实测） | muse-local 代码证据 | 状态 |
| --- | --- | --- | --- |
| 5 档 HITL：Allow once / this task / this site / Always allow / Deny | 官方 Help Center 五档；Sensitive write 永不可 Always allow | `packages/web/src/components/approval-card.tsx:218-266` 只有 `Deny`、`Allow once`、`Allow for this task`、`Always allow`、`Edit & Approve`；`use-approval-card.ts:29-36` 中 `handleApprove` 与 `handleApproveAlways` 唯一差别是 `remember: true`；`Allow for this task`（`approval-card.tsx:232-238`）直接调用 `handleApprove` → 与 Allow once 完全相同；没有 this site 按钮 | 🟡 |
| task 级授权（Run 内记住） | `Allow for this task` 只对本任务生效 | `packages/control-plane/src/chat/orchestrator.ts:2300-2322`：只要 `remember` 就创建持久策略并写入 `policyId`；`packages/control-plane/src/sentinel/approval-service.ts:192-198` 的 `approved_task` 分支要求 `remember && !policyId`，现有路径**永远不会产生** `approved_task` | ❌ |
| Sensitive Write 禁止 Always allow | 发送/发布/支付类操作强制每次询问，平台侧不可设 Always | 全仓无 `sensitive` / `SENSITIVE_WRITE` 分类；`approvalDecisionRequestSchema`（`packages/shared/src/sentinel.ts:139-156`）任意动作都可 `remember: true`；连受保护系统文件 `SOUL.md/IDENTITY.md/AGENTS.md` 的审批勾「Remember」后也会生成 allow 规则（`policy.ts:417-448` tool 规则只记 `action=method`，`ruleMatches` `policy.ts:93-115` 不校验 tool 的 `target`/`path`），会绕过默认的受保护文件 Ask | ❌（安全缺口） |
| 「Remember this rule」独立复选框 | live 无此独立复选框（语义合并在档位里） | `approval-card.tsx:192-201` 独立 checkbox；即使点 `Allow once` 只要勾选也会 `remember: true`，可能意外生成永久策略 | 🟡 |
| 结构化 Checkout / 高风险审批预览卡 | 官方图 `05-checkout-approval.png` 展示商品、金额、商户、一次性卡等结构化预览 | `approval-card.tsx:111-115` 仅按 `method` 包含 `order/checkout/pay` 换 `ShoppingCart` 图标；正文只渲染通用 `pre` JSON（`:154-167`）+ 编辑 JSON textarea；无商品/金额/商户结构 | ❌ |
| 批准记录（抽屉「批准」Tab） | 批准历史列表 + 状态行（已允许一次 / 始终允许网站 · 5天前） | `packages/web/src/components/assistant-drawer.tsx:643-678` 使用 `ApprovalHistoryItem`；`common/approval-history-item.tsx:75-119` 展示图标/标题/描述/`decisionLabel`/相对时间，可展开；状态文案 `approved_always → 始终允许网站`（`:42-44`） | ✅ |
| 展开参数 + 代码块 | 展开显示等宽代码块完整参数 | `approval-history-item.tsx:120-170` 展开后 `CodeBlock` 显示 `actionKind:method path target + JSON`；列表 `data-testid="approval-history-details"` | ✅ |
| 撤销已记录的 Always allow | live 可撤销持久授权（`policyRevoked` / 撤销） | `approval-history-item.tsx:86-90,140-150` 仅 `approved_always && policyId && !policyRevoked` 显示「撤销」；`app.ts:2007-2012` → `orchestrator.ts:2343-2395` 真删 Policy 并追加一条 deny 审计记录；`approval-service.ts:226-236` 回填 `policyRevoked` | ✅ |
| 抽屉内待审批卡片 | live 卡片直接在抽屉/聊天流处理 | `assistant-drawer.tsx:600-623` 抽屉内待审批只有 `Deny` / `Allow` 两键，无编辑/档位/Remember；聊天流内 `ApprovalCard` 才是完整（但仍是 2 档+Remember） | 🟡 |
| 不可篡改审计日志 | 全量审计，参数脱敏 | `packages/control-plane/drizzle/0003_sentinel_policy_approvals_audit.sql:70-78` 有 `BEFORE UPDATE` / `BEFORE DELETE` 触发器 `RAISE(ABORT, 'sentinel audit log is immutable')`；`sentinel/audit-service.ts` 仅 append/list；`sentinel-view.tsx` 有决策/目标/Run/时间过滤（服务端 `audit-service.ts:121-184`，上限 200/页） | ✅ |
| 审批记录服务端筛选（once/task/always/denied…） | live 仅按历史展示 | `app.ts:1959-1985` + `approval-service.ts:346-380` 支持 9 种 filter，但前端 `use-approval-history.ts:39` 固定 `status: "all"`，无筛选 UI | 🟡 |
| Vault（AES-256-GCM，主机密钥） | 凭据库在 Sandbox 外 | `packages/control-plane/src/vault/vault.ts` AES-256-GCM + AAD（scope/name/keyVersion）；`vault/master-key.ts` 要求 `MUSE_MASTER_KEY(_FILE)` 32 字节，不隐式生成；`settings-panels.tsx:374-438` 只展示掩码密钥/连接器/MCP 凭据，不显示明文 | ✅ |
| Stand-in Token + 边界替换 | Sandbox 只拿到占位令牌，Sentinel 边界注入真值 | `sentinel/standin-service.ts` 生成 `muse_st_…`、只存 SHA-256、绑定 allowedHosts/allowedMethods；`sentinel/proxy.ts:546-690` 在出站**请求头**中校验绑定（跨域/跨方法/未知令牌 → 403 + `security` 审计）并用 Vault 真值替换，审计用 `[stand-in-token]`/`[redacted]`；`settings-panels.tsx:440-520` 创建/删除真实调用 `/api/sentinel/standin-tokens` | ✅（仅 header 替换，body/query 不替换） |
| 策略引擎（Deny 优先 / 最具体规则 / 默认层） | Sentinel Allow/Deny/Ask | `sentinel/policy.ts:360-405` 算法完整；`policy-service.ts` CRUD/重排真实；`sentinel-view.tsx` 下拉+表单+上下移+启停真实；`policy.ts:258-274` 内置工具 `sandbox/browser/routine/thread/memory/goal/feed/artifact` 默认 allow、`system_file` 受保护 3 文件默认 ask（`:303-337`）、connector 读 allow 写 ask、http GET/CONNECT 按 browser/script 区分 | ✅（但 tool 规则无法约束 target/path，见上） |
| Proxy / 审计 / 自定义规则页 | live 无 Sentin​el 独立页，审批与审计在抽屉；我方额外有 Sentinel 工作区 | `packages/web/src/components/views/sentinel-view.tsx` 完整策略/审计/挂起审批页面（⚠️ 仍是旧 zinc/violet 色阶样式，未迁移语义 token） | ⚪/🟡 |

### 关键缺口（Sentinel/Approvals）
- **P0**：补齐 5 档里真正缺失的 `Allow for this site` 与 task 级 remembering；`Allow for this task` 目前是 Allow once 的假按钮；`approved_task` 分支是死代码。
- **P0**：Sensitive Write 分类与「禁止 Always allow」完全缺失；且 Remember 规则对 tool 丢失 `target/path`，勾选后可能绕过受保护 System File 的默认 Ask（安全回归）。
- **P1**：Checkout/高风险结构化预览（金额、商户、收货/支付摘要、一次性卡）缺失，仅有通用 JSON 代码块与购物车图标。
- **P1**：抽屉待审批只有 Allow/Deny，无法编辑参数/选择档位；`ApprovalHistoryItem` 无筛选和搜状态，撤销入口只在展开后且仅 approved_always。
- **P2**：Sentinel 独立页样式仍是旧设计语言；审计 params 展示未做折叠。

---

## 2. Browser & Takeover

| 能力 | Live（实测） | muse-local 代码证据 | 状态 |
| --- | --- | --- | --- |
| Settings → 浏览器 5 项权限矩阵 UI | 后台操作 / 读取权限 / 写入与删除权限（预存凭证、下载、上传）/ 其他设备浏览器 | `settings-panels.tsx:36-140` 有 5 项（Visit websites / Submit forms / Download / Upload / Fill credentials）+ Allow/Ask/Deny 下拉 | ✅ UI |
| **5 项权限真实接入 Sentinel/浏览器工具？** | 真实拦截 | `hooks/use-settings-panels.ts:30-54` 只读写 `localStorage["muse.browser.permissions"]`，**全仓仅此一处引用**；后端无对应 API/表；`sandbox/browser-tools.ts:190-200` 仅生成 `kind:"tool", target:"browser", access:read|write`；`sentinel/policy.ts:268-274` 对 `target==="browser"` 默认恒为 `allow`；`orchestrator` 不读前端存储 | ❌（纯 UI 假状态） |
| 浏览器权限探测/守卫（fill credentials、upload/download 拦截） | 读取权限/写入删除权限/后台同步分档，填写密码与支付时接管 | `packages/sandbox/src/browser.ts` 只有 `navigate/read/click/fill/screenshot` 与 takeover 锁；`browser-fill` 不区分普通文本与密码/支付；没有 `setInputFiles`（上传）、没有下载拦截/审批；`acceptDownloads: true`（`:272`）静默接受下载 | ❌ |
| Settings「打开 Live Browser」按钮 | live 浏览器面板可随时拉起 | `settings-panels.tsx:94-104` dispatch `muse-open-browser`；`main-chat-view.tsx:913-920` 监听并打开 Modal；但与「权限矩阵」同屏容易造成已受管错觉 | 🟡 |
| 顶部居中浮动浏览器 pill（标题 + 当前动作 + 停止按钮） | live 顶部 active browser pill/缩略图 + Stop task | `main-chat-view.tsx:968-999` `data-testid="browser-floating-pill"` 使用 `FloatingPill`，由 `lib/browser-activity.ts:55-116` 计算可见性/标题/动作；带「停止任务」调用 `chat.stopRun(runId,"cancel")`；位置 `sticky top-[92px]`（抽屉开 `top-4`）居中 | ✅ |
| pill 实时缩略图 | live 有真实页面缩略图 | `main-chat-view.tsx:981-988` `thumbnail` 是写死的渐变 span 伪图（三条色块），不是实时截图；无轮询截图流 | ❌ |
| Live Browser 面板（noVNC 实时画面） | 云端 Chromium 实时 TCP/画面 | `views/live-browser-panel.tsx`（header 标题/URL/模式徽章、viewport、footer Takeover/Hand back）；`hooks/use-live-browser.ts:14-100` 用 `@novnc/novnc` RFB 连 `/api/browser/vnc`，`viewOnly=!locked`；`browser/vnc-proxy.ts` 鉴权（session cookie）WebSocket 隧道；`docker/sandbox-entrypoint.sh:51-88` 起 Xvfb + x0vncserver + websockify；`Dockerfile.sandbox:45-62` 真实 Chromium/noVNC/websockify | ✅ |
| Takeover 硬锁 Agent | 接管期间 Agent 暂停、浏览器输入不经模型 | `sandbox/src/browser.ts:190-202` `assertAgentAccess()` 在 navigate/read/click/fill/screenshot 入口抛 423 `BROWSER_TAKEOVER_LOCKED`；`chat/orchestrator.ts:2001-2098` `startBrowserTakeover` 调 `lockTakeover()` 并把 running Run 置 `waiting_takeover` + 步骤 `waiting_takeover` + 通知；`endBrowserTakeover`（`:2099-2190`）恢复带 `browser_takeover_sync` 步骤；有自动化测试 `packages/control-plane/test/browser-takeover.test.ts` | ✅ |
| 接管态 IME 中文输入 | live Takeover 输入密码/验证码 | `live-browser-panel.tsx:190-222` 接管态显示 `browser-ime-input` 输入框 + 粘贴按钮（`clipboardPasteFrom`，`use-live-browser.ts:92-102`）；`onKeyDown` 检查 `isComposing` | ✅ |
| 沙盒 CJK 字体 | 中文页面正常显示 | `docker/Dockerfile.sandbox:47-51` 安装 `fontconfig`、`fonts-dejavu-core`、`fonts-liberation`、`fonts-noto-cjk`、`fonts-noto-color-emoji`，`fc-cache -f` | ✅ |
| 下载/上传文件能力 | 下载、上传文件均有权限项 | 下载：Chromium `acceptDownloads: true`（`browser.ts:272`）但无下载落盘/归属 UI；上传：无 browser upload 工具（只有 `browser_fill` 文本）；无相关 Sentinel 审批 | ❌ |
| Clear Browser Cookies 按钮 | live 设置→浏览器有「重置为默认」「清除云浏览器 Cookie」 | 无独立清除 Cookie 按钮/接口；仅 Data controls 的 `SandboxResetPanel`（`views/sandbox-reset-panel.tsx:37-85`）勾选「同时清除浏览器登录状态」调用 `POST /api/sandbox/reset {clearBrowserProfile:true}`（`app.ts:1653-1699`），底层 `sandbox/src/workspace.ts:715-739` 清 `browser-profile` 目录（会连工作区一起清） | 🟡 |
| 浏览器面板打开方式 | 聊天内按钮/顶栏 | `main-chat-view.tsx:1337-1350` Modal 版 `LiveBrowserPanel`；Task detail 弹窗也嵌入 `LiveBrowserPanel`（`task-detail-modal.tsx:767`）；设置页可拉起 | ✅ |

### 关键缺口（Browser）
- **P0**：浏览器 5 项权限矩阵是 localStorage 假状态，未接入 Control Plane/Sentinel/browser 工具；需后端持久化 + 在 `browser-tools` 执行前按 visit/form/download/upload/credentials 映射评估并触发 Ask/Deny。
- **P0**：无 upload/download 能力与审批；无「清除浏览器 Cookie」独立按钮（仅整机沙盒重置可选清 profile）。
- **P1**：浮动 pill 缩略图是假图；需真实截图（可复用 `browser_screenshot` 到内存或定时 JPEG）。
- **P1**：接管期间 Agent 工具被锁（后端真锁），但 UI 没有明确的「Agent 已暂停/恢复同步」状态展示（只有 footer 提示文案）。

---

## 3. Connectors & MCP

| 能力 | Live（实测） | muse-local 代码证据 | 状态 |
| --- | --- | --- | --- |
| Gmail OAuth | live 可一键连接 Google（Meta 托管） | `connectors/service.ts` 真实 OAuth 授权码流程（`beginAuthorization`/`completeAuthorization`、refresh token/access token 存 Vault scope `connector_google`、自动刷新/needs_reauth）；但需 Owner 自备 Google Cloud OAuth Client ID/Secret（`connectors-view.tsx:345-500` 4 步指南 + 表单）；`connectors/google-api.ts` 真实 Gmail API（list/search/get/draft/send/archive/star/delete）；`connectors/tools.ts` 注册为 agent 工具并经 Sentinel（读 allow/写 ask） | ✅（BYO，非一键） |
| Google Calendar OAuth | 同上 | 同服务，Calendar scopes（`google-api.ts:16-24`），工具 list/freebusy/create/update/delete（`connectors/tools.ts:386-486`），写操作默认 Ask | ✅ |
| 通用 MCP HTTP (Streamable) | 无（live 用官方审核 Connectors） | `connectors/mcp/service.ts` + `http-transport.ts` 真实 MCP JSON-RPC over Streamable HTTP；`app.ts:2253-2318` 全 CRUD/test/enable/disable/refresh/tool policy；UI `mcp-connector-panel.tsx` | ✅ |
| 通用 MCP SSE (legacy) | 无 | `http-transport.ts` 支持 SSE（`MCP SSE endpoint is not available` 错误路径）；transport `sse` 可选 | ✅ |
| 本地 stdio MCP | 无 | `mcp/stdio-transport.ts` 在 Control Plane 起子进程；`service.ts:419-455` 校验 command/args/env；env/headers 存 Vault（`mcp/service.ts:198-224`，不暴露明文，界面只显示 header/env 名称） | ✅ |
| MCP 工具级策略矩阵 | 无 | `mcp/service.ts` 每个发现工具写入/关联 Sentinel Policy（allow/ask/deny 并可改，`app.ts:2309-2318`）+ `mcp/tools.ts` `buildAction` `kind:"connector", target:"mcp:<serverId>", access=readOnly?read:write`，真实过 Sentinel | ✅ |
| Custom Connector（自然语言/手工创建工具） | live 支持 Agent 自建 API Connector | 全仓无 custom connector/tool 创建接口、UI 或内建工具（grep 无匹配）；仅 Google + MCP 两类 | ❌ |
| 连接器 read/write 分档策略（后端真实） | live 四层/permission | `connectors/service.ts:743-790` 读写权限存 `connector_permission_settings`；`app.ts:459-462` 注入 `SentinelService.connectorDefaultEffect` → `policy.ts:130-150`；`connectors-view.tsx:401-478` 4 个下拉可改，真实生效 | ✅ |
| Settings → 连接器：搜索框 / 可用|已连接分段 | live 527 宽搜索 + 2 段分割条 + Featured 3 列卡 + 分类列表 | `settings-panels.tsx:598-750` 搜索框/分段/Featured 3 卡/Productivity 列表都渲染；但数据全硬编码；`featured` 过滤条件 `(tab === "available" ? !item.connected || true : item.connected)`（`:640-643`）恒真，「可用」不会排除已连接；`listRows` Filter 正常；搜索仅本地 | 🟡（占位） |
| Featured / 分类卡 / 「查看全部」 | live 十余家分类目录（Instagram/Spotify/GitHub/Notion…），查看全部可点 | 仅 Gmail / Google Calendar / MCP Server 三张硬编码卡；Productivity 仅 1 行 Google Workspace；`查看全部` 是不可交互 `<span>`（`:723`）；卡片「Connect」只 `scrollIntoView` 到下方真实卡片，不发起 OAuth | ❌（占位） |
| 连接器页（独立工作区视图） | — | `views/connectors-view.tsx` 真实呈现 Google Workspace 卡 + OAuth 指南 + 凭据表单 + read/write 策略 + `McpConnectorPanel`；嵌在设置里同样可用 | ✅ |

### 关键缺口（Connectors）
- **P0**：Settings→连接器 目录卡与筛选是占位（2 类硬编码、假筛选、假「查看全部」、Connect 只滚动）；应要么收敛为真实能力介绍，要么接入服务端 catalog + 真实 OAuth 启动。
- **P1**：无 Custom Connector 创建能力（自然语言/表单定义 HTTP 工具并受 Sentinel/Vault 约束）。
- **P2**：Google 连接器仅单账号 BYO OAuth client，缺多服务/一键 OAuth；连接器页仍混用旧视觉样式（zinc/violet）。

---

## 4. Settings 全部分区

| 分区 | Live 审计实测 | muse-local 证据 | 状态 |
| --- | --- | --- | --- |
| 外壳与导航 | 800×600，`squircle-32`，左 217 导航（11 项+退出），右 527 | `settings/settings-modal.tsx:75-240` `ModalDialog size="lg"` `h-[min(600px,90vh)] max-w-[800px] rounded-[32px]`，18/26 标题，右上 28 关闭；`SettingsNav` 左栏 + 底部退出；Tab 共 **12** 个（多「Models & providers」）；移动端横滑 Tab（`:168-190`） | 🟡（12 vs 11） |
| 通用 → Owner 账户 | Meta 账户卡（容量/链接） | `general-settings-panel.tsx:42-66` 卡片只 `scrollIntoView` 到同页底部 Passkey 面板，无账户资料/改密入口/容量 | 🟡（占位入口） |
| 通用 → Passkey（WebAuthn） | live 无 Passkey（Meta 账号） | `views/passkey-settings-panel.tsx` + `app.ts:752-880` 真实注册/登录/重命名/删除（`auth/service.ts` SimpleWebAuthn，E2E 已验证）；**但 IP origin 告警英文硬编码**：`lib/passkey.ts:3-16` 未走 `t()`，`passkey-settings-panel.tsx:107-115` 直接渲染；QA_REPORT §4 P1 已实证截图 `21-settings-general-passkey-english.png` | 🟡 |
| 通用 → 用量（今日/月/按对话/预算） | 使用情况进度条 + 骨架 | `general-settings-panel.tsx:68-280` 调 `/api/usage/overview`（真实计量 `usage/service.ts`）；含预算表单 `/api/usage/budgets` 真实；QA P2：按对话 `row.threadTitle` 直接显示 DB 原始 `Main Chat`（`:205-213`），未本地化 | ✅ / 🟡（标签） |
| 通用 → 语言 | 语言行 | `general-settings-panel.tsx:286-318` 中/英切换 `handleLocale` 真实持久化 | ✅ |
| 通用 → 外观（模式 + 主题色点） | 3 段模式 + 8 色点 | `general-settings-panel.tsx:320-379` `SegmentedControl` + `ColorSwatchPicker`，`lib/theme.ts` 持久化 | ✅ |
| 模型与服务商 | live 无独立项（产品决策：保留） | `settings-modal.tsx:214` → `SettingsView embedded modelsOnly`；`app.ts:1081-1165` provider key/自定义 provider/模型/路由真实 API，密钥入 Vault（masked） | ✅（⚪ 额外 Tab） |
| 联网搜索（在通用内） | live 无（产品差异） | `settings/search-settings-card.tsx` + `hooks/use-search-settings.ts` + `app.ts:1284-1326` provider（DuckDuckGo/Tavily/Brave/SearXNG）+ 密钥入 Vault + 测试连接；`web/tools.ts` `web_search` 真实走该设置 | ✅（⚪） |
| 浏览器 | 见 §2 | `settings-panels.tsx:36-140` 权限矩阵仅 localStorage（见 §2 P0） | ❌ 假状态 |
| 连接器 | 见 §3 | `settings-panels.tsx:598-750` catalog 占位 + 下方真实 `ConnectorsView embedded` | 🟡 |
| 钱包 | 支付方式 / 购买记录 / 预先批准购买 | `settings-modal.tsx:218-233` `SimpleInfoPanel` 纯文本静态行（「未添加 / No purchases / None」），无任何业务 API | ❌ 占位 |
| 安全存储（Vault） | 安全凭证存储空间 + 添加 | `settings-panels.tsx:142-354` 真实：列出 provider 掩码密钥、Google OAuth、MCP 凭据计数；Stand-in Token 创建/列表/删除调真实 API；**无通用「添加任意密钥到 Vault」表单**（只能靠 provider/连接器/MCP 流程写入）；无「删除/轮换 provider key」入口（需去模型页） | 🟡 |
| 权限：连接器默认设置（2 单选） | live 连接器默认设置两行单选卡 | `settings-panels.tsx:357-570` RadioCardGroup UI；`use-settings-panels.ts:186-228` 仅存 `localStorage["muse.permission.connectors"]`（值 `partial|always`），**全仓无服务端读取**；真实 connector 读写策略在连接器页另一套 DB 设置 | ❌ 假状态 |
| 权限：网页访问默认设置（2 单选） | live 两行单选 | 同上 `localStorage["muse.permission.network"]`，未接入 Sentinel；后端网络默认写死在 `policy.ts:157-250`（browser GET/CONNECT allow，script 请求 ask，非 GET ask） | ❌ 假状态 |
| 权限：管理权限列表（连接器 N / 网站 N / 空间 N / 定时任务 N / 直连协议 N） | live 带计数与进入详情 | `settings-panels.tsx:447-469` 4 个按钮（无计数、无「空间/直接网络协议」），点击仅 `scrollIntoView` 到 `sentinel-view`；「恢复默认」只重置 localStorage（`use-settings-panels.ts:228-232`） | ❌ 占位 |
| 权限：高级网络（代理/CA 开关 + 直通域名） | live 无此项 | `settings-panels.tsx:471-560` 直通域名真实 CRUD（`app.ts:2094-2131`，`sentinel/passthrough-service.ts`）；但 `sentinel-proxy-toggle` / `sentinel-ca-toggle` 绑定 `useState(true)`（`use-settings-panels.ts:202-203`），不持久化、无 API、不控制运行时 | 🟡（半假） |
| 权限：Sentinel 策略/审计内嵌 | live 无独立 Sentinel 页 | `settings-panels.tsx:563-566` 嵌入 `SentinelView`（策略/审计/待审批真实） | ✅（⚪） |
| 通知与定时（Tab 中文标签为「消息渠道」） | live「消息渠道」= WhatsApp 等外部渠道；通知/定时在别处 | `settings-panels.tsx:570-583` 组合 `NotificationSettingsPanel` + `RoutinesView`：Web Push（VAPID 自动生成、订阅/退订/测试推送、`app.ts:2425-2512`、`notifications/web-push.ts`）与 Generic Webhook（Vault 存 header、模板、测试）真实；事件开关 5 类真实；`RoutinesView` Cron CRUD/enable/pause/run-now/失败阈值真实（`app.ts:1880-1957`、`routines/cron.ts`）；**无 WhatsApp/Telegram 等渠道**；标签语义与 live 的「消息渠道」不同 | ✅（能力真，⚪ 缺外部渠道） |
| 数据控制：导入记忆 / 导出 | live Import memory（从其他 AI 导入 zip）/ Export your information（全量数据） | `settings-panels.tsx:585-600` → `MemoryView` + `MemorySettingsPanel` + `SandboxResetPanel`；记忆导出/导入真实但仅限本应用 Markdown（`hooks/use-memory.ts:205-284`、`app.ts:2337-2367`）；自动蒸馏/embedding 设置真实（`app.ts:2389-2417`）；**无全量数据导出（chat/artifacts/files/logs）**；**无从其他 AI 平台导入** | 🟡 |
| 数据控制：Reset Muse | 永久删除全部 Muse 数据（聊天/文件/任务） | 仅有 `SandboxResetPanel` 清沙盒临时工作区（可选清浏览器 profile），保留产物/记忆/对话；**无 Reset Muse 全量重置接口/二次确认危险按钮**；无「帮助改进 AI 模型」训练开关（自托管可标注 N/A 但无隐私说明卡） | ❌ |
| 设备 | 手机和电脑设备列表 | `settings-modal.tsx:234-246` `SimpleInfoPanel` 静态一行「这台设备 · 当前浏览器 · 已登录」；无 sessions/devices API | ❌ 占位 |
| 帮助与支持 | Muse 帮助中心 / 提交反馈 / 报告问题（可点） | `settings-modal.tsx:251-262` `SimpleInfoPanel` 三行纯文本，无链接/动作；侧栏底部另有 `diagnostics` 弹窗（本地健康信息） | ❌ 占位 |
| 法律信息 | 5 条链接卡（带 ↗） | `settings-modal.tsx:263-278` `SimpleInfoPanel` 四行纯文本，无链接、无 ↗ | ❌ 占位 |
| 退出登录 | 底部「退出」 | `SettingsNav onSignOut` → `handleSignOutFlow`（`shell.tsx:353-356`）真实登出 | ✅ |

### 关键缺口（Settings）
- **P0**：权限 Tab 的网页/连接器默认单选预设未接入 Sentinel 引擎（localStorage 假状态）；应映射到真实默认策略设置（服务端持久化 + `SentinelService` 默认层读取）。
- **P0**：Browser 权限同问题（见 §2）。
- **P1**：数据控制缺「导出全部数据」「Reset Muse（全量清除，含二次确认）」「从其他 AI 导入记忆」；「高级网络」代理/CA 开关是死控件。
- **P1**：钱包 / 设备 / 帮助与支持 / 法律信息 全是静态占位；至少补真实链接（文档/反馈/GitHub issue）与当前会话设备信息；帮助/法律行应可点。
- **P1**：Passkey IP-origin 英文告警入 i18n（QA 已报，阻断中文零漏译验收）；用量「Main Chat」标题按 locale 显示「主对话」。
- **P2**：「消息渠道」命名与内容不一致（实为通知+定时）；Vault 缺通用密钥增删/轮换入口；Settings 外壳 `squircle` 用 32px 圆角近似。

---

## 5. 全局搜索 ⌘K

| 能力 | Live（实测） | muse-local 证据 | 状态 |
| --- | --- | --- | --- |
| 快捷键打开/关闭 | ⌘K | `shell.tsx:361-366` `mod+k` 切换 palette（`setPaletteOpen(v=>!v)`） | ✅ |
| 视觉壳层（512 宽、64 头、17px 输入、48 行、36 圆图标、13/18 次文本） | `[464,178,512,355]` 等 | `common/command-palette-dialog.tsx:44-139` `ModalDialog size="md"` `max-w-[512px]`、`h-16` header、`size-9` 圆图标、`min-h-12` 行、`rounded-12`、Floating 关闭/清除 × | ✅ |
| 搜索对象 | 聊天/旁聊 + 空间/文件夹（Artifacts）+ 最近访问 | `hooks/use-command-palette.ts:60-190` 打开时拉 `api.artifacts()` + `api.goals()`；threads 由 `shell.tsx` 传入；对 `title/fileName`、`title/description`、thread title 子串过滤，结果 `slice(0,20)`；**不查 System Files、Memory、Routines、消息正文**；无服务端搜索 | 🟡 |
| 空查询首屏「最近访问」 | 按时间排序的最近聊天列表 + 右侧时间 | 空查询直接列 5 个视图跳转 + 设置/快捷键 + 全部 threads/artifacts/goals，无时间排序/无 `timeLabel`（组件支持但未传） | 🟡 |
| 输入查询行为 | 即时过滤，Enter 打开首条；无结果不发送 | 输入后第一条固定是 `Send to Muse: "{query}"`（发给当前 thread），随后过滤 threads/artifacts/goals；无结果时按 Enter 会把查询当消息发送（`command-palette.tsx:78-84` hook `runFirst`）——与 live 纯检索语义不同 | 🟡（⚪ 额外发送） |
| 键盘 ↑↓ 选择 / 高亮 | cmdk 键盘导航 | `command-palette.tsx:65-73` 仅传 `onKeyDown` 处理 `Enter` → `runFirst()`；无选中索引、无 ArrowUp/Down/高亮、无 `role=combobox/option` 语义；点击可用 | ❌ |
| 分组标题 | `最近访问` 13/18 500 | `command-palette.tsx:49-63` 一个组，`label: t("Recent")`（无查询时）；查询时无组标题 | ✅/🟡 |
| 清除按钮 / Esc 关闭 | 清除 ×、Esc 关闭 | `command-palette-dialog.tsx:87-95` 有查询清除 ×；Esc 由 `shell.tsx:385-389` 关闭；点外遮罩由 ModalDialog | ✅ |

### 关键缺口（⌘K）
- **P1**：补系统文件、Memory、Routines（及可选消息全文）搜索；网格/高亮与 ↑↓/Home/End 键盘导航；`timeLabel` 相对时间与按最近访问排序；`role=combobox/listbox` 语义。
- **P2**：分离「搜索」与「发送到对话」——避免输入即时首条永远是发送，且无结果 Enter 发送与 live 不符（可映射为 ⌘⇧K 或显式项）。

---

## 6. 快捷键 ⌘/

| Live 列表项 | 实际是否生效 | 代码证据 | 状态 |
| --- | --- | --- | --- |
| 弹窗壳层 448×646 / 4 分组 / 右侧纯文本快捷键 | ✅ | `common/shortcuts-dialog.tsx` 448×646、分组、行 16/22 + 14/20 快捷键 | ✅ |
| ⌘K / Ctrl+K 全局搜索 | ✅ | `shell.tsx:361-366` | ✅ |
| ⌘, / Ctrl+, 打开设置 | ✅ | `shell.tsx:367-371` | ✅ |
| ⌘/ / Ctrl+/ 快捷键弹窗 | ✅ | `shell.tsx:372-376` | ✅ |
| ⌘J 跳回 Main Chat | ✅ | `shell.tsx:377-383` 设 view=main / thread=main / 关设置与 palette | ✅ |
| Shift+Esc 聚焦输入框 | ✅ | `shell.tsx:384-388` `focusComposer()`（同时切回 main view） | ✅ |
| Esc 停止流式/关弹窗 | ✅ | `shell.tsx:389-412` 依序关 palette/settings/shortcuts/diagnostics/menu，否则 dispatch `muse-stop-streaming`；`main-chat-view.tsx:863-868` 取消 activeRun | ✅ |
| ⌘B 关闭导航 | ❌ | `shell.tsx` 仅处理 k/`,`/`/`/j`；全仓无 `key==="b"` 监听；侧栏仅按钮开关（`sidebar.tsx` 无键盘） | ❌ 假 |
| Enter 发送消息 | ✅ | `common/chat-composer.tsx:129-135`（Enter 提交表单；⚠️ 未检查 `isComposing`，中文输入法选词 Enter 可能误发送） | 🟡 |
| Shift+Enter 换行 | ✅ | 原生 textarea 行为（同上未拦截） | ✅ |
| ⌘A 全选 | 🟡 | 依赖 textarea 原生行为，无显式处理；不在输入框内无效 | 🟡 |
| 媒体 Space / → / ← | ❌ | 全仓无媒体按键监听；`artifact-preview.tsx` 只渲染 `<video>`/`<audio>` 原生控件无键盘逻辑 | ❌ 假 |

### 关键缺口（Shortcuts）
- **P1**：⌘B 与媒体三条（Space/→/←）未实现，面板却展示；要么实现（侧栏开合、Artifact 音视频控制），要么从列表移除避免误导。
- **P2**：聊天输入 Enter 需加 `event.nativeEvent.isComposing` 守卫，避免中文 IME 组合期误提交。

---

## 7. 移动端 <768px 与 PWA

| 能力 | Live（实测） | muse-local 证据 | 状态 |
| --- | --- | --- | --- |
| <768px 5-icon 胶囊底栏 | live 移动端底栏 5 图标 | `shell.tsx:782-818` `data-testid="mobile-bottom-nav"` `fixed bottom-4 ... rounded-full ... backdrop-blur-xl md:hidden`，5 项：Chat / Feed / Ideas / Goals / Library（`MessageCircle/Newspaper/Lightbulb/CheckSquare/LayoutGrid`）；激活态灰底；`composerFocused && activeView==="main"` 时上滑隐藏（`:786-789`）；`md` = 768px | ✅ |
| 移动端顶部导航 | — | `shell.tsx:652-674` 左上 `sidebar-toggle` 打开抽屉侧栏；右上 `mobile-more-button` 弹 224px 菜单（快捷键/设置）；`mobile-sidebar`（`:638-648`）带遮罩 | ✅ |
| 移动端 Settings | — | `settings-modal.tsx:168-190` 横向滚动 Tab 胶囊；面板全屏式滚动 | ✅ |
| 移动端 Live Browser | — | `live-browser-panel.tsx:60-66,133` modal 模式 `fixed inset-0 z-50 h-dvh w-screen`；接管态 IME 输入栏 `pt-[max(0.625rem,env(safe-area-inset-top))]` 安全区适配 | ✅ |
| PWA manifest | 官方 iOS/Android/桌面 App（原生） | `packages/web/public/manifest.webmanifest`：`standalone`、`display_override`、192/512/maskable/svg 图标、`shortcuts`（`/threads/main`、`/sentinel`）；`index.html:12-34` 有 manifest/apple-touch/status-bar/theme-color meta；`lib/deep-link.ts:26-70` 支持 `/threads/:id` 与 `/sentinel` 路径，shortcut 可落地 | ✅ |
| Service Worker 离线壳 | — | `packages/web/public/sw.js`：`muse-shell-v2`/`muse-runtime-v2`，安装时预缓存 `/`、`/index.html` 与构建 assets，导航 network-first，`activate` 清理旧缓存 + `clients.claim`；`main.tsx:16-22` 注册 `/sw.js` | ✅ |
| Web Push / 通知点击 | live 多端推送（WhatsApp/App） | `sw.js` 含 push/notificationclick 处理（`sw.js:150-200`）；`notifications/web-push.ts` + VAPID 自动生成；设置页订阅/测试真实（`app.ts:2425-2512`） | ✅ |
| 安装提示 | live 提供 App 下载链接/商店 | `shell.tsx:548-560,578-584`「Download app」/菜单 install 只弹 toast「Use your browser menu to install Muse Local as an app.」，未监听 `beforeinstallprompt`，无显式安装 CTA | 🟡 |
| 移动端 ⌘K / 快捷键 | — | 快捷键是桌面键盘；移动端顶部菜单无搜索入口（`mobile-menu-popover` 仅快捷键/设置），⌘K 仅键盘 | 🟡 |

---

## 8. 优先级 Gap 清单（可直接切 Ticket）

### P0（安全/真实性，必须修）
1. **P0-Sentinel-5档**：实现真正 5 档审批（Allow once / Allow for this task（Run 作用域，非永久 policy）/ Allow for this site（host 作用域 policy）/ Always allow / Deny），修复 `Allow for this task` 与 Allow once 重复调用；让 `approved_task` 真正可产生。
2. **P0-Sensitive-Write**：引入 `Read / Write / Sensitive write` 动作分级（支付/发送/发布/系统文件核心修改等），Sensitive write 强制禁止 `remember: true`（后端校验 + UI 隐藏）；同时修复 tool 的 Remember 规则丢失 `target/path` 导致可绕过受保护 System File 默认 Ask 的漏洞。
3. **P0-Browser-PerfMatrix**：将 Settings→浏览器 5 项权限改为服务端持久化设置并真实接入 `browser-tools` 执行前评估（visit/form/download/upload/credentials → Allow/Ask/Deny），默认策略与 Sentin​el 规则共同生效；同步补 upload/download 能力或从 UI 移除对应承诺。
4. **P0-Permissions-Presets**：把「连接器默认设置 / 网页访问默认设置」两单选与会话后端真实默认层接通（替代 localStorage），并让「恢复默认」真正调用后端重置；连接器默认值统一到这套设置（避免连接器页/权限页两套默认）。
5. **P0-Connectors-Catalog**：Settings→连接器 的 catalog 停止用硬编码/假筛选/假「查看全部」/假 Connect；改为真实目录（至少仅展示真实可连接项 + 正确过滤 + 查看全部展开/跳转）。

### P1（1:1 体验与承诺兑现）
6. **P1-Checkout-Preview**：高风险/Checkout 审批结构化预览卡（商户、商品/明细、金额、支付方式、披露信息、一次性卡提示），保留现有 JSON 参数折叠作为技术细节。
7. **P1-Approvals-UX**：抽屉待审批支持完整档位/编辑/拒绝反馈（或统一跳转聊天内卡片）；批准历史增加筛选（once/task/always/denied/expired）与撤销可见性。
8. **P1-Browser-Pill-Thumb**：顶部浮动浏览器 pill 使用真实页面缩略图（非渐变假图），并显示 Agent 暂停/恢复同步状态。
9. **P1-Browser-Cookies**：Settings→浏览器 增加独立「清除云浏览器 Cookie/登录状态」按钮（后端仅清 profile 不清工作区，二次确认）。
10. **P1-Data-Controls**：补「导出全部数据」（对话/记忆/产物/系统文件/审计）、「Reset Muse」全量清除（危险确认）、「从其他 AI 导入记忆」（通用 Markdown/JSON 导入）；「高级网络」代理/CA 开关要么真实持久化生效，要么移除。
11. **P1-Settings-Stubs**：钱包/设备/帮助与支持/法律信息不再是静态无动作行：法律/帮助接真实链接，设备显示当前会话与可撤销登录，钱包标注「自托管无需」并移除死交互。
12. **P1-Passkey-i18n & Usage-label**：`lib/passkey.ts` 文案走 i18n（修复 IP origin 英文告警，QA P1）；用量「按对话」标题按 locale 显示「主对话」（QA P2）。
13. **P1-CommandPalette-Search**：⌘K 增加 System Files、Memory、Routines 搜索；实现 ↑↓/Enter 选中与高亮、完整 `role=combobox/listbox` 语义、最近访问排序与时间；拆分「搜索」与「发送到对话」。
14. **P1-Shortcuts-Real**：实现或移除 ⌘B 与媒体 Space/→/←；保证面板所列每条快捷键都有代码路径与测试。
15. **P1-Custom-Connector**：新增 Custom Connector 创建（HTTP 工具定义/自然语言生成 → 存 Vault 凭据 + Sentinel 工具策略 + 审计），补齐与 live 能力差距。
16. **P1-Vault-Manage**：安全存储补通用密钥新增/删除/轮换入口（不再只读展示 provider/Google/MCP）。

### P2（打磨与一致性）
17. **P2-Sentinel-Visual**：`sentinel-view.tsx` / `connectors-view.tsx` / `passkey-settings-panel.tsx` 迁移新语义 token（去掉 zinc/violet），对齐 11 分区视觉规范。
18. **P2-Composer-IME**：聊天输入框 Enter 增加 `isComposing` 守卫，避免中文输入法选词误发。
19. **P2-PWA-Install**：监听 `beforeinstallprompt` 提供真正安装按钮（或在菜单中保留浏览器安装指引），移动端补搜索入口。
20. **P2-Channels**：明确「消息渠道」Tab 命名（通知与定时）或增加外部渠道（WhatsApp/Telegram）以对齐 live 语义。
21. **P2-Audit-Explorer**：Sentinel 审计记录 params 折叠、分页/游标（当前最多 200）、按审批状态筛选与导出。

---

## 9. 证据索引（关键文件）

- Sentinel 策略/审批：`packages/control-plane/src/sentinel/{policy.ts,policy-service.ts,approval-service.ts,audit-service.ts,standin-service.ts,proxy.ts}`、`packages/control-plane/src/chat/orchestrator.ts:2214-2395`、`packages/control-plane/drizzle/0003_sentinel_policy_approvals_audit.sql:70-78`
- 前端审批：`packages/web/src/components/approval-card.tsx`、`packages/web/src/hooks/use-approval-card.ts`、`packages/web/src/components/common/approval-history-item.tsx`、`packages/web/src/hooks/use-approval-history.ts`、`packages/web/src/components/assistant-drawer.tsx:580-690`、`packages/web/src/components/views/sentinel-view.tsx`
- Vault：`packages/control-plane/src/vault/{vault.ts,master-key.ts}`、`packages/web/src/components/settings/settings-panels.tsx:142-354`
- Browser：`packages/control-plane/src/sandbox/browser-tools.ts`、`packages/sandbox/src/browser.ts`、`packages/control-plane/src/browser/{service.ts,vnc-proxy.ts}`、`packages/web/src/components/views/live-browser-panel.tsx`、`packages/web/src/hooks/use-live-browser.ts`、`packages/web/src/lib/browser-activity.ts`、`packages/web/src/components/views/main-chat-view.tsx:968-999`、`docker/Dockerfile.sandbox:45-62`、`docker/sandbox-entrypoint.sh:51-88`
- Connectors/MCP：`packages/control-plane/src/connectors/{service.ts,google-api.ts,tools.ts}`、`packages/control-plane/src/connectors/mcp/*`、`packages/control-plane/src/app.ts:2014-2318`、`packages/web/src/components/views/connectors-view.tsx`、`packages/web/src/components/connectors/mcp-connector-panel.tsx`、`packages/web/src/components/settings/settings-panels.tsx:598-750`
- Settings：`packages/web/src/components/settings/{settings-modal.tsx,general-settings-panel.tsx,search-settings-card.tsx,settings-panels.tsx}`、`packages/web/src/hooks/{use-settings-panels.ts,use-general-settings.ts,use-memory.ts,use-search-settings.ts}`、`packages/web/src/components/views/{passkey-settings-panel.tsx,notification-settings-panel.tsx,routines-view.tsx,sandbox-reset-panel.tsx,memory-settings-panel.tsx,memory-view.tsx}`、`packages/web/src/lib/passkey.ts`
- Search/Shortcuts/Mobile/PWA：`packages/web/src/components/command-palette.tsx`、`packages/web/src/hooks/use-command-palette.ts`、`packages/web/src/components/common/command-palette-dialog.tsx`、`packages/web/src/components/shortcuts-modal.tsx`、`packages/web/src/components/common/shortcuts-dialog.tsx`、`packages/web/src/components/shell.tsx:360-413,638-820`、`packages/web/src/components/common/chat-composer.tsx:129-135`、`packages/web/public/{manifest.webmanifest,sw.js}`、`packages/web/src/lib/deep-link.ts`
- 实机 QA 对照：`.scratch/local-qa-v15/QA_REPORT.md` §3(c)(e)(f)、§4
