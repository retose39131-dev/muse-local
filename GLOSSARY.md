# Muse Local

自部署的单用户个人 AI 代理系统（复刻 Meta Muse 体验与安全边界），由推理与执行分离的沙箱运行时和外部权限闸门组成。

## 核心边界

**Owner（主人）**:
这套自部署实例唯一的拥有者与最终授权人，拥有对所有数据、**Policy** 与 **Approval** 的最高控制权。
_Avoid_: User、Tenant、Account、Customer

**Control Plane（控制面）**:
运行在 **Sandbox** 之外的受信任核心服务，承载 Web 界面、Agent 编排循环、**Memory**、**Vault**、**Routine** 调度与 **Sentinel**，掌握全局状态与预算控制权。
_Avoid_: Backend、Server、API Server、Host

**Sandbox（沙箱）**:
运行在受隔离环境中的无信任执行器，提供工作区文件系统、终端与浏览器能力，无直接外网路由，也不持有任何真实密钥或 OAuth 令牌。
_Avoid_: VM、Worker、Runner、Container

**Sentinel（哨兵网关）**:
独立于 **Sandbox** 之外的安全闸门与权限权威，统一拦截并审计所有出站网络流量、**Connector** 调用与模型请求，按 **Policy** 决定放行、拒绝或请求 **Owner** 审批，并在放行边界动态注入真实凭证。
_Avoid_: Proxy、Firewall、Middleware、Gateway

## 对话与执行

**Thread（对话）**:
**Owner** 与代理持续交流的上下文流，分为全局唯一的 **Main Chat（主聊天）** 和按主题拆分的多个 **Side Chat（旁聊）**；支持在 **Run** 进行中途随时插话纠偏。
_Avoid_: Session、Conversation、Room、Channel

**Run（任务执行）**:
由 **Thread** 中的消息或 **Routine** 触发的一次异步多步执行，可在后台持续推进、派生子执行，并在命中高风险 **Policy** 时暂停等待 **Approval**。
_Avoid_: Job、Task、Workflow、Execution

**Routine（例程）**:
按时间周期或事件条件自动触发的后台自动化规则，每次触发会创建一次 **Run**，并将进度、产物或待审批事项回推到指定 **Thread**。
_Avoid_: Cron、Schedule、Automation、Trigger

**Event Hook（事件钩子）**:
面向外部 HTTP 接口、RSS/Atom 订阅或网页内容的有状态周期监测原语，经 **Sentinel** `tool.hooks` 策略域授权后在 **Control Plane** 内完成基线播种（Baseline Seeding）与游标去重（Cursor Deduplication），仅在检测到新增条目或内容变化时才触发 **Run** 或主动通知，避免空轮询消耗模型额度。
_Avoid_: Webhook Poller、Scraper、Cron Job

**Reminder（一次性提醒）**:
仅触发一次的 **Routine** 特例，持有绝对 `runAt` 时间点；到点创建一次 **Run** 后自动标记完成并停用，不再重复触发。
_Avoid_: Alarm、Timer、Cron job

**Heartbeat（心跳巡检）**:
按 **Owner** 配置的间隔唤醒并解析 `HEARTBEAT.md` 中显式未勾选清单项（`- [ ]`）的主动调度机制；启用状态、间隔与下次巡检时间持久化在 **Control Plane**，空清单或 `[NO_ACTION]` 巡检不打扰 **Owner**。
_Avoid_: Polling、Watcher、Cron

**Anti-noise（防打扰门控）**:
**Control Plane** 通知引擎在投递前执行的门控：按 **Owner** 本地时区静默时段、短时去重冷却窗口与实质进展判定抑制噪音；高风险 **Approval** 与 **Takeover** 可绕过静默时段。
_Avoid_: Rate Limit、Mute、Filter

**Browser Session（浏览器会话）**:
**Sandbox** 内一次 Chromium 运行上下文及其打开的浏览器标签页集合；由首次浏览器操作创建，空闲超时后自动销毁，销毁后聊天中的浏览器入口卡与右侧实时浏览器面板一并消失。
_Avoid_: Browser Window、Tab Context、Persistent Browser

**Takeover（人工接管）**:
**Owner** 临时接管 **Sandbox** 内实时浏览器交互权的状态，用于在需要输入网站密码、完成验证码或人工确认页面操作时，确保敏感输入不经过模型上下文。
_Avoid_: Remote Control、Screen Share、Manual Mode

## 记忆与产物

**Memory（记忆）**:
跨所有 **Thread** 共享、且对 **Owner** 完全可读、可编辑、可遗忘的结构化个人认知条目（如偏好、事实、联系人、长期目标与行为规则）。
_Avoid_: Note、Fact、Context、Knowledge

**Artifact（产物）**:
**Run** 在 **Sandbox** 中生成并沉淀到资源库（Library）的可交付文件或结构化结果（如文档、表格、PDF、截图），供 **Owner** 浏览、预览与下载。
_Avoid_: Output、Attachment、Asset、Blob

**System File（系统文件）**:
由 **Control Plane** 与 **Sandbox** 协同维护、**Owner** 可在资源库直接浏览与在线编辑的核心配置与认知文档（如 `SOUL.md`、`IDENTITY.md`、`USER.md`、`PROACTIVE_PREFERENCES.md`、`MEMORY.md`、`HEARTBEAT.md`、`AGENTS.md`、`TOOLS.md`），直接驱动代理的人格边界、记忆视图与周期性巡检行为。
_Avoid_: Config File、Dotfile、Prompt File、System Asset

**Goal（目标）**:
**Owner** 设定并交由代理长期推进或持续追踪（Tracking）的个人事项，可关联 **Routine** 定时巡检并在状态变化时主动汇报。
_Avoid_: Todo、Objective、KPI、Tracker

**Feed（动态）**:
由代理或 **Routine** 后台研究、汇总并主动推送给 **Owner** 的结构化简报与进展流，支持点赞、阅读与一键拉起停靠讨论。
_Avoid_: Timeline、Newsfeed、Digest、Stream

**Idea（点子）**:
由代理结合 **Memory** 与 **Goal** 主动提出、或由 **Owner** 保留的个性化可执行建议，支持开始、忽略与持久化过滤。
_Avoid_: Suggestion、Template、Prompt Idea

## 安全与连接器

**Built-in Tool（内置工具）**:
由 **Control Plane** 直接提供、面向代理自身工作台与受控联网能力的一等工具（如管理 **Thread**、**Memory**、**Goal**、**System File**、**Feed**、**Artifact**、**Routine** 及经 **Sentinel** 管控的轻量网页检索/抓取），区别于对接第三方账号或协议的 **Connector**。
_Avoid_: Internal Plugin、Native Action、Function

**Connector（连接器）**:
面向外部服务（如邮件、日历或外部工具协议）的能力抽象，按读/写维度划分细粒度权限，并始终受 **Sentinel** 约束。
_Avoid_: Integration、Plugin、Tool、Extension

**Vault（凭证库）**:
位于 **Sandbox** 之外的加密存储区，集中保管 **Owner** 的第三方 OAuth 令牌、API 密钥与模型访问密钥，绝不向 **Sandbox** 明文暴露。
_Avoid_: Secret Store、Keychain、Wallet、Credentials

**Stand-in Token（替身令牌）**:
由控制面发给 **Sandbox** 的无害占位凭证；在出站请求经 **Sentinel** 放行后，由 **Sentinel** 在边界外动态替换为 **Vault** 中的真实凭证。
_Avoid_: Fake Token、Dummy Key、Placeholder Secret

**Policy（策略）**:
定义某类出站域名、**Connector** 动作或高风险操作应由 **Sentinel** 直接放行（Allow）、直接拒绝（Deny）还是挂起询问（Ask）的权限规则。
_Avoid_: Rule、Permission、ACL、Guardrail

**Approval（审批）**:
当 **Run** 触发了判定为 Ask 的 **Policy** 时产生的待决授权请求，展示待执行动作的精确参数并挂起执行，直至 **Owner** 做出批准、修改或拒绝决定。
_Avoid_: Confirmation、Prompt、Review、Consent
