# Muse Local v1 规格说明

Status: ready-for-agent

## Problem Statement

**Owner** 希望拥有一个像 Meta Muse 一样能够「持续在后台自主干活、操作真实浏览器、连接个人日常服务、长期记住个人偏好」的个人 AI 代理助理，但云端托管方案存在三个核心痛点：

1. **隐私与数据主权不可控**：邮件、日程、个人文件、浏览器登录态与长期个人记忆全部托管在第三方云厂商服务器上，**Owner** 无法完全掌控数据存放位置、留存策略与模型调用路径。
2. **现有自部署代理缺乏“推理与权限分离”的硬安全边界**：开源自托管代理通常直接运行在宿主机进程中，将真实 API 密钥、OAuth 令牌和外网访问权直接暴露给模型执行环境；一旦浏览网页或读取邮件时遭遇 Prompt Injection，攻击者即可静默窃取密钥、外发敏感数据或执行不可逆的外部写操作。
3. **交互体验停留在传统问答框**：多数自托管工具只有一问一答的聊天框，缺少 Meta Muse 标志性的连续工作流体验——无法按主题拆分 **Side Chat** 同时共享全局 **Memory**，无法实时观看并随时通过 **Takeover** 接管代理的浏览器，也无法在聊天流里直接审批、修改或驳回代理即将执行的高风险外部动作。

## Solution

构建 **Muse Local v1**：一套面向单 **Owner** 的自部署个人 AI 代理系统，高保真复刻 Meta Muse 的 Web 工作台交互体验与安全边界，支持通过双容器编排一键部署在个人主机或 Linux 服务器上。

系统通过以下四个核心设计解决上述痛点：

1. **推理与权限硬隔离**：将负责编排、存储、密钥管理与审批的 **Control Plane** 置于沙箱之外，将提供文件、终端与真实浏览器的 **Sandbox** 放入物理无直连外网的隔离环境中。所有云端 LLM 请求、**Connector** 调用与沙箱出站 HTTP/HTTPS 流量均经 **Sentinel** 统一审计、按 **Policy** 执行放行/拒绝/询问，并在沙箱边界外将 **Stand-in Token** 动态替换为 **Vault** 中的真实凭证。
2. **高保真复刻 Meta Muse Web 工作台**：提供可折叠侧边栏导航（**Main Chat** / **Side Chat** / Library / **Routine** / **Connector** / **Memory** / **Sentinel**）、连续消息流、三层任务状态展示、聊天内联三态 **Approval** 卡片、可停靠/展开的实时浏览器画面与 **Takeover** 人工接管、结构化 **Memory** 管理与 **Artifact** 产物库，并将云端计费页替换为自部署 Token 消费与预算硬熔断面板。
3. **后台长效自主执行与主动触达**：支持在关闭网页后由后台持续推进 **Run**，支持运行中途随时插话纠偏，支持按周期或条件触发 **Routine**，并通过 Web Push 与通用 Webhook 在需要 **Approval** 或任务完成时第一时间通知 **Owner**。
4. **可控的外部能力扩展**：v1 首批内置读写分权的 Google Workspace（Gmail 与 Google Calendar）**Connector** 以及受 **Sentinel** 约束的通用 MCP **Connector**，在不牺牲安全边界的前提下打通个人日常高频工作流。

## User Stories

### 一、部署、认证与系统初始化

1. 作为 **Owner**，我希望通过标准的双容器编排一键启动 **Control Plane** 与 **Sandbox**，以便在个人 macOS 开发机或 Linux 自部署服务器上零手工依赖地跑起整套系统。
2. 作为 **Owner**，我希望 **Sandbox** 容器默认运行在无外网路由的隔离网络中，所有出站流量强制指向 **Sentinel**，以便从网络拓扑层面杜绝沙箱绕过审计直连互联网。
3. 作为 **Owner**，我希望首次访问 Web 界面时能完成单 **Owner** 初始口令（及可选 Passkey）设置，以便在把服务通过反代暴露到公网后防止未授权访问。
4. 作为 **Owner**，我希望 **Control Plane** 启动时能通过宿主机提供的加密主密钥自动解锁 **Vault**，以便服务器意外重启后后台 **Routine** 与长任务能无人值守地自动恢复。
5. 作为 **Owner**，我希望在设置页配置多个云端模型 Provider 的 API 密钥（如 Anthropic、OpenAI、Gemini、OpenRouter）并将其加密存入 **Vault**，以便在绝不将密钥暴露给 **Sandbox** 的前提下自由切换和组合模型。
6. 作为 **Owner**，我希望为主对话推理、浏览器视觉理解和后台记忆提炼分别指定不同云端模型，以便在保证核心任务质量的同时显著降低后台维护成本。
7. 作为 **Owner**，我希望在设置页设定单次 **Run** 最大步数、单次 **Run** 费用上限以及日度/月度总 Token 消费硬上限，以便防止后台例程或异常循环无限消耗云端 API 账单。
8. 作为 **Owner**，我希望在 Web 界面的用量仪表盘中查看按模型、按天、按 **Thread** 和按 **Routine** 聚合的 Token 消耗与估算费用，以便透明掌握自部署运行成本。

### 二、Main Chat、Side Chat 与连续对话体验

9. 作为 **Owner**，我希望拥有一个全局唯一的 **Main Chat** 作为与个人助理持续交流的主流，以便像和真人助理聊天一样自然交办日常事务而无需反复新建会话。
10. 作为 **Owner**，我希望能够从侧边栏随时创建、重命名、置顶、归档和删除多个按主题拆分的 **Side Chat**，以便把复杂专项任务与日常主线隔离开来同时继续共享全局 **Memory**。
11. 作为 **Owner**，我希望在对话输入框中发送文本、上传附件文件，并在聊天流中接收流式响应与结构化富交互卡片（对比表格、步骤清单、进度卡片），以便直观消化代理整理的信息。
12. 作为 **Owner**，我希望在某个 **Run** 正在后台多步执行时，仍能在同一 **Thread** 里直接发送新消息插话纠偏，以便及时调整代理的方向而不用粗暴中止重来。
13. 作为 **Owner**，我希望即使关闭浏览器标签页或切换设备，正在执行的 **Run** 依然在 **Control Plane** 与 **Sandbox** 中持续推进，重新打开后自动恢复完整实时状态流，以便真正把耗时的调研与操作交给后台完成。
14. 作为 **Owner**，我希望在聊天界面中看到清晰的三层任务状态视图——高层目标进度、实时动作与工具日志、以及可展开的实时浏览器画面，以便随时掌握代理做到哪一步、为何这样操作。
15. 作为 **Owner**，我希望可以在任何时候手动暂停或取消正在运行的 **Run**，以便在需求变化或发现代理跑偏时立即止损。
16. 作为 **Owner**，我希望 Web 界面完整复刻 Meta Muse 现代极简的布局美学，支持浅色/深色主题切换、可折叠侧边栏与移动端 PWA 自适应布局，以便在电脑和手机上都获得顺手的日常体验。

### 三、Sentinel 安全闸门、策略与三态审批

17. 作为 **Owner**，我希望 **Sandbox** 内只持有无害的 **Stand-in Token**，由 **Sentinel** 在放行边界外将其替换为 **Vault** 中的真实密钥或 OAuth 令牌，以便即便沙箱遭遇 Prompt Injection 攻击也不会泄露任何真实凭证。
18. 作为 **Owner**，我希望 **Sentinel** 使用仅在 **Sandbox** 内部受信任的自签根 CA 对沙箱出站 HTTPS 流量进行边界解密审计，以便能够区分公开网页的只读 `GET` 请求与外发提交的 `POST/PUT/DELETE` 请求，并支持对脚本请求头进行 **Stand-in Token** 替换。
19. 作为 **Owner**，我希望能够将少数采用证书固定（Certificate Pinning）或我明确不想解密的域名加入 **Sentinel** 的直通（Passthrough）例外列表，以便避免特殊站点因自签 CA 而无法访问，同时继续保留域名级的放行/拒绝/询问控制。
20. 作为 **Owner**，我希望系统开箱即具备合理的默认 **Policy**：浏览器对公开网页的 `GET` 浏览默认放行，非白名单域名的表单 `POST` 提交与沙箱内脚本/终端的任意非白名单外网请求默认触发 **Approval**，**Connector** 读操作默认放行而写操作默认触发 **Approval**，以便在安全底线与日常流畅度之间取得平衡。
21. 作为 **Owner**，我希望当 **Run** 命中判定为 Ask 的 **Policy** 时，聊天流内立即出现内联 **Approval** 卡片（并在全局待审批队列中高亮提示），清晰展示目标域名/服务、动作类型、精确请求参数或待发邮件正文，以便我在充分知情的前提下做决定。
22. 作为 **Owner**，我希望在 **Approval** 卡片上能够选择「批准（Approve）」、「修改参数后批准（Edit & Approve）」或「拒绝并附带反馈理由（Deny with feedback）」，以便既能微调待发内容再放行，也能在驳回时指导代理换一种方式继续完成目标。
23. 作为 **Owner**，我希望在批准一次 **Approval** 时可以选择「仅本次放行」或「记住规则（对该域名或该动作后续自动放行）」，以便在日常使用中渐进式沉淀个人信任白名单。
24. 作为 **Owner**，我希望某个 **Run** 进入 `waiting_approval` 挂起态等待我确认时，完全不阻塞我在其他 **Side Chat** 或同一 **Thread** 中继续发起新对话与新任务，以便多个事务可以并行推进。
25. 作为 **Owner**，我希望长时间未处理的 **Approval** 在超过可配置的超时阈值（默认 24 小时）后自动失效并中止对应的挂起 **Run**，以便防止过期操作在几天后被误点执行。
26. 作为 **Owner**，我希望在控制中心的 **Sentinel** 页面查看、创建、编辑、排序和删除所有 **Policy** 规则，并检索包含时间、来源 **Run**、目标、方法、判定结果与审批记录的完整审计日志，以便随时复盘代理的每一笔外部交互。

### 四、Live Browser 实时画面与人工接管（Takeover）

27. 作为 **Owner**，我希望当代理在 **Sandbox** 中启动浏览器执行检索、比价或填表任务时，Web 界面自动呈现可停靠或全屏展开的实时浏览器画面，以便透明观察代理的网页操作过程。
28. 作为 **Owner**，我希望在遇到第三方网站登录、双因素认证、图形验证码或需要我亲自确认的页面步骤时，可以点击「接管（Takeover）」按钮直接通过鼠标、键盘和中文输入法操作该浏览器，以便在不把密码告诉模型的前提下完成登录与验证。
29. 作为 **Owner**，我希望在 **Takeover** 期间系统自动锁定并暂停所有代理对该浏览器的工具调用，直到我点击「交还给 Muse」后再恢复执行，以便彻底避免人机抢鼠标导致的误点击。
30. 作为 **Owner**，我希望通过 **Takeover** 完成登录后的第三方网站会话态能够持久化保存在 **Sandbox** 的专属浏览器配置目录中，以便后续任务无需每次重复登录同一网站。
31. 作为 **Owner**，我希望当多个后台 **Run** 同时需要使用浏览器时，系统能够通过独立标签页与主配置排他锁自动协调并发访问，以便既支持多任务并存又不会互相破坏页面状态。

### 五、沙箱工作区与 Artifact 产物库

32. 作为 **Owner**，我希望代理能够在 **Sandbox** 的隔离工作区中读写文件、运行终端命令与脚本（如处理表格、生成报告、抓取整理数据），以便把纯文本回答升级为可交付的真实工作成果。
33. 作为 **Owner**，我希望代理将最终交付文件通过显式发布机制沉淀为带元数据（标题、类型、大小、来源 **Thread** 与 **Run**、创建时间）的 **Artifact**，以便在聊天中直接卡片预览并在侧边栏的 Library 页面集中管理。
34. 作为 **Owner**，我希望在 Library 页面按类型与关键词筛选 **Artifact**，并在浏览器内直接预览 Markdown、图片、PDF、CSV 表格与代码文件或一键下载到本地，以便无需进入容器就能消费代理产出。
35. 作为 **Owner**，我希望在设置页可以一键重置 **Sandbox** 的临时工作区（清空临时文件与残留进程），并可自由选择是否保留已发布的 **Artifact** 与浏览器登录态，以便在沙箱环境变脏或异常时快速恢复干净状态。

### 六、持久 Memory 管理

36. 作为 **Owner**，我希望代理在跨所有 **Main Chat** 与 **Side Chat** 推理时能够自动结合我的长期个人画像与相关 **Memory**，以便不必反复向助理重复我的饮食习惯、常用机场、项目背景和沟通偏好。
37. 作为 **Owner**，我希望每轮对话静默结束或 **Run** 完成后，系统能够使用指定的轻量云端模型异步提炼新的 **Memory** 候选并自动与既有条目去重合并，以便记忆库随日常使用自然生长。
38. 作为 **Owner**，我希望在控制中心的 **Memory** 管理页查看每一条 **Memory** 的内容、分类（偏好 / 事实 / 联系人 / 长期目标 / 行为规则）、来源 **Thread** 与更新时间，并支持搜索、手动新增、修改、置顶（始终注入核心画像）与彻底遗忘（硬删除），以便对代理“记住我什么”拥有 100% 掌控力。
39. 作为 **Owner**，我希望能在设置页一键关闭或重新开启自动记忆提炼，并支持将全部 **Memory** 一键导出为 Markdown 备份或从 Markdown 导入恢复，以便轻松迁移和离线留档我的个人记忆。
40. 作为 **Owner**，我希望记忆检索在仅配置任意一家云端对话模型时也能凭借全文检索开箱即用，并在我额外配置云端 Embedding 模型后自动增强为全文 + 向量混合排序，以便不被强制绑定特定云厂商。

### 七、Routine 后台例程与主动触达通知

41. 作为 **Owner**，我希望能够通过自然语言对话让代理创建，或在控制中心的 **Routine** 页面手动创建、启用、暂停、编辑、删除与「立即试运行」周期性例程（如每天 8 点汇总重要邮件与日程、每周监控某商品降价），以便让代理主动替我盯住长期事项。
42. 作为 **Owner**，我希望每次 **Routine** 触发后都会生成一个独立可追溯的 **Run**，执行完成后将摘要结果、生成的 **Artifact** 或待决 **Approval** 自动回推到关联的 **Thread**，以便我在熟悉的对话上下文里直接跟进处理。
43. 作为 **Owner**，我希望在 **Routine** 连续失败或触及费用熔断上限时收到明确告警并自动暂停后续触发，以便避免无人值守期间反复报错或浪费额度。
44. 作为 **Owner**，我希望在设置页一键开启浏览器 Web Push（支持桌面与手机 PWA 系统通知）以及配置通用 Webhook 通知地址（用于接入 Bark、ntfy、Pushover 或自定义机器人），以便在关掉网页时也能秒级收到 **Approval** 请求、**Takeover** 协助请求与 **Routine** 完成通知，并点击直达对应界面。

### 八、首批外部连接器（Google Workspace + 通用 MCP）

45. 作为 **Owner**，我希望在 **Connector** 页面按照清晰的分步引导填入自己创建的 Google Cloud OAuth Client 凭证并完成授权，将 Refresh Token 加密存入 **Vault**，以便在不依赖第三方中心化审核应用的前提下安全接入自己的 Gmail 与 Google Calendar。
46. 作为 **Owner**，我希望能够对 Gmail 与 Google Calendar 分别精细配置读/写权限策略（例如读取邮件与查询日程默认 Allow，发送邮件、删除邮件、创建/修改/取消日程默认 Ask），以便放心地让代理整理收件箱与规划日程，同时死守外发审批红线。
47. 作为 **Owner**，我希望在 **Connector** 页面添加、测试、启停与移除标准 MCP 服务——既支持远程 HTTP/SSE MCP（凭据存于 **Vault** 并经 **Sentinel** 注入），也支持由 **Control Plane** 托管运行的本地 stdio MCP 服务，以便低成本扩展 Notion、GitHub、Linear 等外部工具。
48. 作为 **Owner**，我希望所有接入的 MCP 工具在自动发现后都能按只读/写入属性映射到 **Sentinel** 的 **Policy** 策略中，支持我逐个工具覆写为 Allow / Ask / Deny，以便任意新增外部工具都不会破坏系统的统一安全边界。

## Implementation Decisions

### 1. 仓库与模块划分

采用 `pnpm` Monorepo 与 `Node.js 22 LTS` 全栈 TypeScript 架构，按职责边界拆分为四个顶层模块，共享领域模型与严格校验的通信契约：

- **Shared Protocol & Domain 模块**：定义全部领域实体类型、状态机枚举、**Control Plane** ↔ **Sandbox** RPC 契约、前后端 REST 与 WebSocket/SSE 事件 Schema、以及 **Sentinel** 策略与审批数据结构（使用运行时 Schema 校验确保边界安全）。
- **Control Plane 模块**：基于 `Hono` 构建的受信任核心服务，内部按深模块组织为：
  - **认证与会话模块**：单 **Owner** 初始化向导、密码哈希（Argon2id/scrypt）与可选 Passkey 登录、安全会话 Cookie 签发。
  - **存储与 Vault 模块**：基于 SQLite（WAL 模式 + FTS5）与 `Drizzle ORM` 管理全部状态与审计数据；**Vault** 采用 AES-256-GCM 加密敏感载荷，启动时从宿主机密钥文件或环境变量加载主密钥自动解锁。
  - **Sentinel 网关模块**：内置独立监听端口的 HTTP/HTTPS 正向拦截代理（含内部自签根 CA 证书签发与域名证书动态签发缓存、Passthrough 直通例外表）、**Stand-in Token** 映射与边界外 Header 凭证替换引擎、统一的 **Policy** 判定器（Allow / Deny / Ask）、**Approval** 生命周期管理器与不可篡改审计日志写入器。
  - **Cloud LLM Gateway 模块**：基于 `Vercel AI SDK` 封装的纯云端多 Provider 路由层（Anthropic / OpenAI / Gemini / OpenRouter），按角色（主推理 / 浏览器视觉 / 记忆提炼 / 可选 Embedding）读取 **Vault** 密钥转发调用，并实时核算 Token 用量与强制执行单次/日度/月度硬费用熔断。
  - **Agent Orchestrator 模块**：驻留于沙箱外（遵循 ADR-0002），管理 **Run** 状态机、上下文与 **Memory** 装配、工具分发（沙箱执行工具 + **Connector** 工具 + **Artifact** 发布工具）、审批挂起与恢复、运行时插话纠偏（Steering）队列以及步骤上限保护。
  - **Memory 模块**：管理结构化 **Memory** CRUD、置顶核心画像注入、FTS5 全文检索 + 可选云端 Embedding 混合排序、后台异步提炼去重管道、以及一键 Markdown 导入/导出。
  - **Routine 与 Notification 模块**：内置 Cron 调度引擎（依托可注入时钟，启动时支持安全恢复与失败退避）、Web Push（VAPID）推送服务与通用 Webhook 派发器。
  - **Connector Runtime 模块**：内置 Google Workspace（Gmail + Calendar）OAuth 2.0 授权/自动刷新与读写动作封装，以及统一 MCP 客户端（支持远程 HTTP/SSE 与控制面受控本地 stdio 子进程管理）。
  - **实时通信与 VNC 代理模块**：提供 WebSocket/SSE 实时推送三层事件流、审批提醒与未读状态；提供经 **Owner** 会话鉴权的 WebSocket 隧道将 **Sandbox** 内部的 VNC 流安全转发至前端。
- **Sandbox Executor 模块**：运行于无外网路由容器内的极简无信任执行器，暴露最小化内部 RPC 接口供 **Control Plane** 调用：工作区路径受限的文件读写、受超时与输出截断限制的 Shell 命令执行、Playwright Headed Chromium 浏览器控制（含单实例多标签页与主 Profile 排他锁，以及 **Takeover** 期间的硬锁暂停）、工作区清理重置与 Xvfb/TigerVNC 图形会话保活。
- **Web Client 模块**：基于 `React 19 + Vite + Tailwind CSS v4 + shadcn/ui` 构建的 PWA 单页应用，生产构建产物直接由 **Control Plane** 静态托管，避免额外部署前端容器。

### 2. 双容器部署拓扑与网络隔离（遵循 ADR-0001、ADR-0002、ADR-0003）

- 生产与本地自部署均仅包含两个 OCI 容器：`muse-control` 与 `muse-sandbox`，采用标准 `Dockerfile` 构建，本地通过 macOS 原生 `container` CLI 编排脚本（替代 `docker compose`）管理生命周期与就绪检查。
- 隔离网络使用 `container network create --internal` 创建宿主机内部私有网络：
  - `muse-control` 同时接入默认出网网络与内部私有网络：对外发布应用端口（由用户自选 Caddy / Tailscale / Cloudflare Tunnel 挂载公网 HTTPS），对内部网络监听 **Sentinel** 正向代理端口与内部 CA 公钥分发机制。
  - `muse-sandbox` 仅接入 `--internal` 私有网络（物理无直连公网路由），通过启动脚本经 `container inspect` 注入的 `muse-control` 内部 IP 访问 **Sentinel** 代理端口，并接受来自 `muse-control` 的内部 RPC / VNC 连接（注意：Apple `container` 自定义网络不支持容器名 DNS 解析，须显式按 IP 互联）。容器启动脚本自动信任挂载进来的 **Sentinel** 根 CA 公钥，并将 `HTTP_PROXY` / `HTTPS_PROXY` 指向 **Sentinel**，确保终端脚本与 Chromium 浏览器所有出站流量必经 **Sentinel**。
- 宿主机持久化卷分离为两类（通过 `container volume` 或宿主机目录绑定挂载）：控制面数据卷（SQLite 数据库文件、内部 CA 密钥对、VAPID 密钥）与沙箱数据卷（明确区分持久产物区、可清理临时工作区与持久化浏览器 Profile 目录）。

### 3. 核心状态机与交互协议

- **Run 状态机**：`queued` → `running` ↔ `waiting_approval` / `waiting_takeover` → 终态（`completed` / `failed` / `cancelled` / `budget_exceeded`）。
  - 当 **Owner** 在 **Run** 处于 `running` 时向同一 **Thread** 发送新消息，该消息写入当前 **Run** 的 Steering 队列，并在下一个推理步开始前注入上下文，而不中断或覆盖已有步骤历史。
  - 当 **Run** 命中 Ask **Policy** 时，持久化一条 `pending` 状态的 **Approval** 记录，挂起当前工具调用并推送内联卡片与外部通知；若 **Owner** 选择「修改参数后批准」，校验修改后的载荷并直接作为本次执行参数继续；若选择「拒绝并附理由」，将拒绝原因作为工具错误结果回喂给模型，让 **Run** 继续推理调整策略；若超过超时阈值，自动将 **Approval** 标为 `expired` 并将 **Run** 转为 `cancelled`。
- **Sentinel 判定顺序**：
  1. 命中域名 Passthrough 列表的 HTTPS 连接跳过 TLS 解密，仅按域名级 **Policy** 判定；其余 HTTPS 连接由内部 CA 签发站点证书在边界解密检查方法、路径与请求头。
  2. 请求头中检测到合法 **Stand-in Token** 时，校验其绑定范围（允许的目标域名与动作），待 **Policy** 放行或 **Approval** 通过后在出站边界动态替换为 **Vault** 真实凭证；若检测到 **Stand-in Token** 被发往未绑定域名，立即硬拒绝并记录高危安全审计事件（防凭证渗漏）。
  3. 规则匹配按优先级执行：显式 `Deny` > 显式 `Allow` / `Ask`（最具体匹配优先，如 `connector:action` > `method + host + path` > `host`）> 系统分层默认策略。
- **Takeover 互斥协议**：**Owner** 点击接管后，**Control Plane** 向 **Sandbox** 施加浏览器独占接管锁并切换相关 **Run** 为 `waiting_takeover`，前端激活 noVNC 键鼠输入；**Owner** 点击「交还给 Muse」后释放锁，前端切回只读画面预览，**Control Plane** 向模型注入页面当前最新快照/URL 并继续 **Run**。

### 4. 核心数据模型概要

控制面 SQLite 数据库维护以下核心集合：
- **Owner & Auth**：单主人凭据、Passkey 公钥、会话表、全局配置（默认模型路由、预算上限、通知配置、自动记忆开关）。
- **Threads & Messages & Runs**：`Thread`（区分唯一 `main` 与多个 `side`）、消息流（含富卡片载荷与附件索引）、`Run` 状态与费用统计、`RunStep` 细粒度事件日志（支撑三层任务视图回放）。
- **Sentinel & Vault**：`VaultSecret`（AES-256-GCM 密文 + IV + AuthTag + 作用域）、`StandInToken`（无害令牌哈希到密文与允许域名的映射）、`Policy`（优先级、目标类型、动作/方法匹配模式、判定结果）、`Approval`（状态、原始参数、修改后参数、决策理由、过期时间）、`AuditLog`（全量出站与工具调用审计记录）。
- **Memory & Artifacts & Routines**：`Memory`（内容、分类、置顶标记、来源关联、可选向量 Blob、FTS5 虚拟索引表）、`Artifact`（元数据、沙箱持久路径、MIME 类型、来源关联）、`Routine`（Cron 表达式、指令模板、关联 **Thread**、启停状态、连续失败计数、下次触发时间）、`ConnectorConfig`（连接器类型、OAuth/MCP 配置引用、工具级权限覆写）、`UsageRecord`（模型、角色、输入/输出 Token 与估算费用）。

### 5. Web UI 复刻结构与交互规范

- **三段式自适应布局**：
  - **左栏（可折叠导航）**：**Main Chat** 固定入口、**Side Chat** 列表（支持新建/搜索/置顶/归档）、核心视图入口（Library 产物库、**Routine** 例程、**Connector** 连接器、**Memory** 记忆、**Sentinel** 策略与审计、用量与设置），顶部带安全状态与待审批数量角标。
  - **中栏（主工作舞台）**：连续消息流、消息顶部/折叠式三层进度条（目标进度 → 实时步骤日志 → 浏览器缩略窗）、聊天内联三态 **Approval** 卡片与富交互数据卡片（表格/清单/对比卡）、支持附件上传的底部输入框。
  - **右栏 / 画中画（Live Browser 视图）**：当代理使用浏览器或 **Owner** 主动打开时展开，支持停靠侧栏或模态放大，顶部固定显示当前页面标题、URL、只读/接管状态徽章以及一键「Takeover / 交还给 Muse」控制条。
- **控制中心页面**：**Memory** 卡片列表（支持分类筛选、内联编辑、置顶、遗忘与 Markdown 导入/导出）、**Connector** 网格面板（含 Google BYO OAuth 引导与 MCP 工具权限矩阵）、**Sentinel** 规则管理与可过滤审计流水、**Token 用量与预算熔断仪表盘**（替代云端计费与邀请码页）。

### 6. v1 分阶段竖切里程碑

- **M1 — 骨架与基础对话**：Monorepo 搭建、基于 macOS 本地 `container` CLI 的双容器编排脚本与 `--internal` 无外网隔离验证、单 **Owner** 认证、SQLite + **Vault** 自动解锁、云端 LLM 代理路由、**Control Plane** ↔ **Sandbox** 基础文件/Shell RPC、高保真基础 Web UI（**Main Chat** / **Side Chat** + 连续流式对话 + 中途插话纠偏）。
- **M2 — Sentinel 闸门与实时浏览器**：**Sentinel** 自签 CA HTTPS 拦截代理 + Passthrough 例外 + **Stand-in Token** 注入 + 分层 **Policy** 引擎 + 聊天内联三态 **Approval** 卡片 + 审计日志；Playwright Headed Chromium + Xvfb/TigerVNC + 鉴权 noVNC 实时画面与 **Takeover** 互斥控制。
- **M3 — 记忆、产物与例程**：结构化 **Memory**（FTS5 + 可选 Embedding + 轻量模型异步提炼 + 管理页 + Markdown 导入导出）、**Artifact** 显式发布与 Library 多格式预览/沙箱重置、**Routine** Cron 调度与失败熔断、Web Push + 通用 Webhook 通知、Token 消费统计与预算硬熔断。
- **M4 — 首批连接器与体验打磨**：Google Workspace（Gmail + Calendar）BYO OAuth 引导与读写分权接入、远程 HTTP/SSE 与本地 stdio MCP **Connector**（含工具级策略覆写）、三层任务状态流与 Meta Muse Web 视觉细节精修。

## Testing Decisions

### 什么是好测试

测试只验证模块对外的可观察行为与状态契约（HTTP/WebSocket 响应、数据库持久结果、真实出站代理拦截与凭证替换效果、UI 交互闭环），**不测试私有实现细节、内部函数调用次数或具体 Prompt 拼接字符串**，确保内部重构不导致测试大面积脆弱失败。

### 顶层测试接缝（仅 3 个）

1. **`LlmGateway`（最高层云端模型接缝）**：在 **Control Plane** 组合根注入可脚本化的确定性模型桩（支持返回流式文本、工具调用序列、模拟 Token 消耗与记忆提炼结果），借此端到端驱动真实的 Agent 编排循环、工具执行、**Sentinel** 策略判定、**Approval** 挂起恢复、Steering 纠偏、预算熔断与 **Memory** 提炼。
2. **`SandboxClient`（Control Plane ↔ Sandbox 唯一 RPC 接缝）**：日常快速集成测试注入基于真实临时目录的轻量本地执行器，毫秒级验证工作区路径越权拦截、文件/命令结果截断、**Artifact** 注册、浏览器锁与 **Takeover** 状态转换；同时建立独立的容器 E2E 测试套件绕过该接缝，直接连接真实的 `muse-sandbox` 容器验证真实网络隔离、Playwright 与 noVNC。
3. **`Clock`（控制面统一时钟接缝）**：在组合根注入可控时间源，用于毫秒级确定性验证 **Routine** 的 Cron 定时触发、连续失败暂停与 **Approval** 24 小时超时自动失效。

### 明确走真实实现、不设 Mock 接缝的链路

- **数据与加密层**：全部使用真实 SQLite（内存或临时文件）与真实 Drizzle 迁移、FTS5 索引及 AES-256-GCM **Vault** 加解密。
- **Sentinel 网络与安全层**：起真实本地 HTTP/HTTPS 目标测试服务端，验证 **Sentinel** 真实自签 CA 签发、HTTPS `GET` 放行 vs `POST` 触发 **Approval**、Passthrough 域名直通、**Stand-in Token** 边界外 Header 替换，以及将 **Stand-in Token** 发往非绑定域名时触发硬拒绝与安全审计记录。
- **Connector 与通知层**：针对 Google OAuth/Gmail/Calendar、远程 HTTP/SSE MCP、本地 stdio MCP 子进程以及 Webhook 通知，全部通过本地测试 HTTP 服务端或真实本地测试 MCP 进程走真实 Socket 端到端验证，不在业务代码中造第三方 SDK Mock。
- **Web UI 端到端层**：使用 Playwright 针对真实运行的 **Control Plane**（注入 `LlmGateway` 确定性桩）覆盖核心用户旅程——初始化登录、**Main Chat**/**Side Chat** 切换与中途插话、聊天内联三态 **Approval** 卡片（批准/修改后批准/拒绝）、Library 预览、**Memory** 编辑与遗忘、**Sentinel** 策略配置以及 **Takeover** 交互状态切换。

### 既有测试参考

本仓库为全新项目，尚无历史测试代码；本节确立的 3 接缝策略与真实 Socket 端到端测试范式即作为全仓库的测试基线。

## Out of Scope

以下能力明确不在 Muse Local v1 范围内：

- **多用户 / 多租户与商业化计费**：不做多账号注册、团队权限隔离、订阅套餐页与邀请码体系。
- **本地离线大模型推理**：不内置 Ollama / vLLM / llama.cpp 等本地模型运行时或适配器，v1 专注纯云端模型 Provider。
- **Spaces（生成式独立交互看板 Tab）**：留待 v1.5，v1 仅在聊天流内提供结构化富交互卡片。
- **并行 Sub-agent 派生**：留待 v1.5，v1 聚焦单流多步 **Run**、后台 **Routine** 与中途插话纠偏的稳定性。
- **独立自建专属邮箱服务（Muse Mail）**：留待后续可选扩展，v1 通过 BYO OAuth 接入个人 Gmail。
- **原生客户端与外部 IM 渠道**：v1 不开发 iOS / Android / macOS 原生客户端，也不接入 Telegram / WhatsApp / 飞书等 IM 渠道（架构层面保持通信渠道抽象以便后续扩展）。
- **硬件级 MicroVM 隔离**：v1 不依赖 Linux KVM / Firecracker / Cloud Hypervisor（遵循 ADR-0001，未来可在保持 **Sentinel** 与 RPC 契约不变的前提下替换底层隔离驱动）。
- **浏览器侧 Cookie 虚拟替身化与在线支付虚拟卡**：普通网站登录态通过 **Takeover** 留存在沙箱持久浏览器 Profile 中，不引入 Stripe 虚拟卡等支付代扣能力。

## Further Notes

- **领域文档遵循**：所有后续 Ticket 拆解、命名与实现均须严格遵循仓库根目录 `GLOSSARY.md` 中的标准术语以及 `docs/adr/` 下的 3 份架构决策记录（ADR-0001 沙箱与 **Sentinel** 边界、ADR-0002 控制面编排器与无信任执行器分工、ADR-0003 内部自签 CA HTTPS 边界解密）。
- **自部署运维前提**：
  - 宿主机上的 **Vault** 主密钥文件须配置严格权限（仅运行用户可读）并由 **Owner** 自行做好异地备份；丢失主密钥将导致 **Vault** 密文不可恢复。
  - 若需使用 Web Push 推送或 Passkey 登录，**Owner** 须通过反向代理（如 Caddy、Tailscale HTTPS 或 Cloudflare Tunnel）为 **Control Plane** 提供合法 HTTPS 域名。
  - Google Cloud 测试模式 OAuth App 的 Refresh Token 存在官方 7 天过期限制，引导文档中须提醒 **Owner** 将个人自用测试应用切为仅限个人使用的「生产未验证模式（或按需重新一键授权）」以获得长期有效的 Refresh Token。
