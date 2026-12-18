# Muse（muse.ai）安全、隐私与架构深度调研

> 调研子代理 2 · 所有事实均来自下方一手页面，逐条附来源 URL；页面外推测以「待核实」标注。
> 抓取日期：2026-12-18。

## 0. 来源清单（均为一手）

| 编号 | 页面 | 说明 |
|---|---|---|
| S1 | https://muse.ai/security-and-privacy | 安全与隐私总览页 |
| S2 | https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse | 《How We Built Safety Into Muse》（作者 Tarek Sheasha，2026-09-08 发布） |
| S3 | https://muse.ai/blog/securing-muse | 实际标题为《Muse's Bug Bounty Program Has Paid Over $1 Million》（见 §7 说明） |
| S4 | https://muse.ai/privacy | Muse Privacy Policy，Effective November 16, 2026 |
| S5 | https://muse.ai/terms | Muse Supplemental Terms of Service，Effective November 17, 2026 |
| S6 | https://muse.ai/blog/how-we-designed-muse | 《How We Designed Muse》（产品设计博客，辅助来源） |
| H1 | https://www.meta.com/help/superintelligence/1385290430137537/ | Meta Help：How Muse works with your guidance and approval |
| H2 | https://www.meta.com/help/superintelligence/1047255454427887/ | Meta Help：How Muse handles your privacy, safety and security |
| H3 | https://www.meta.com/help/superintelligence/947796291517569/ | Meta Help：Learn more about Confidential Virtual Machine for Muse |
| H4 | https://www.meta.com/help/superintelligence/1687253048996149/ | Meta Help：How Muse works with Connectors |
| H5 | https://www.meta.com/help/superintelligence/2225571704857152/ | Meta Help：数据管理与训练开关（Your choice to help improve Meta's AI models / manage data） |

---

## 1. 安全与隐私总览页（S1）核心承诺

来源：https://muse.ai/security-and-privacy

S1 把 Muse 的安全叙事压缩为 5 条核心信息：

1. **Muse 运行在 Secure Virtual Machine（VM）里**——"一台云端的专用计算机"。页面原话："It has first of its kind safeguards and protections so no one else's agent can reach it."（没有其他人的 agent 能访问它）。来源：S1。
2. **Defense in Depth（纵深防御）**——"分层安全保护，避免依赖任何单一故障点（single points of failure）"。来源：S1。
3. **Sentinel**——"每一次与外部世界的交互都经过 Sentinel，Sentinel 是独立于 Muse 的另一套 agent。Muse 提出动作，但只有 Sentinel 能授权执行动作。" 来源：S1。
4. **用户掌控权限**——"You stay in control of your Muse and decide the access it gets, what apps it connects to, and how much it's able to do for you on its own. You set your permissions per connector..."（按连接器（connector）维度设置权限）。来源：S1。
5. **改设置只需在主对话里说话**——"all you have to do is write in your main Muse chat"。来源：S1。

S1 同时链接到三份扩展阅读：S2（安全架构）、S6（设计理念）、S4（隐私政策），以及 Meta AI 帮助中心。来源：S1。

---

## 2. Muse Secure VM：整体架构分层

> 主来源：S2（https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse）。原文架构图标题：*Muse system architecture showing user controls, the isolated runtime cell, host-side safety and credential services, Sentinel, and connections to external services.*

### 2.1 宏观定位：每个用户一台独立 VM

- 每个用户和其 Muse 共享"你自己的云计算机"（your own dedicated computer in the cloud），Muse 以及所有连接服务的数据和凭证都安全地存储在其中。来源：S2。
- "Each Virtual Machine(VM) is an isolated linux box with a browser and enough storage, CPU, and memory to do real work"——可以做编译代码、开发自定义 skills、处理并发子代理（sub-agents）和 cron 任务。来源：S2。
- VM 是用户放进 Muse 的所有内容的 **system of record（记录系统）**；仅在推理和遥测必要时向外发送有限数据（"Muse sends limited data out of the VM when necessary for inference and telemetry"）。来源：S2。
- 隐私政策 H2/S4 也重申："Every Muse user's virtual machine is isolated so no one else's agent can access it." 来源：S4、H2。

### 2.2 客户端与连接器

- **客户端**（iOS / Android App、Web UI）通过安全传输层**直连**用户自己的 VM（"connect directly to your VM via a secure transport layer"）。来源：S2。
- **连接器（Connectors）**：接入第三方系统以及 Meta 自家应用（如 Instagram、Facebook）；每个 connector 与对方服务商合作集成 API，并配有写给 Muse 的 SKILL 指令。用户也可以让 Muse 自己编写自定义 Connector（如果目标服务有 API/CLI）。来源：S2。

### 2.3 核心心智模型：一台机器上的两个隔离安全域

- 原话："The right mental model is **two isolated security domains on one box, not an LLM powered agent with root**."（一台机器上两个隔离安全域，而不是一个带 root 的 LLM 驱动 agent）。来源：S2。
- 隔离由 **Linux isolation primitives** 实现。来源：S2。
- 代码内部把 Muse 核心 agentic harness 称为 **Hatch**（"Hatch is our internal name for Muse in the codebase"）。来源：S2 脚注 1。

### 2.4 运行时隔离单元（Runtime Cell）

- Hatch daemon（核心 agentic harness）、保存用户 workspace 与文件的文件系统、Muse 代执行的所有二进制与工具，全部运行在一个 **`systemd-nspawn` 运行时容器**中。来源：S2。
- **Root 映射**：运行时单元内的 root 被映射为宿主机上的非特权用户（"Root inside the runtime cell is mapped to an unprivileged host user so runtime cell root is not host root"）。来源：S2。
- **独立根文件系统**：cell 有独立 rootfs（包含完整 Debian 镜像），与存放更敏感数据的宿主机文件系统分离。来源：S2。
- **虚拟网络接口** + **系统调用过滤**（例如禁用 `io_uring`）+ **受限内核能力**（例如无 `CAP_SYS_PTRACE`、无 `CAP_NET_ADMIN`）。来源：S2。
- 设计前提：runtime cell 预期会处理**不可信数据**。来源：S2。

### 2.5 运行时单元之外的宿主侧安全服务（各自独立 systemd unit）

| 服务 | 职责 | 来源 |
|---|---|---|
| `hatch-safety` | 运行一套独立于主模型的模型与分类器，检查核心模型推理的请求/响应；用于前沿风险控制并识别 prompt injection 等威胁。放在 runtime cell 之外使攻击者无法关闭这些防护 | S2 |
| `privsep` workers | 以严格限定的权限执行内置 connector 代码，让连接凭证处于 agent 可见范围之外 | S2 |
| `hatch-authd` | 凭证存储（含用户选择连接的第三方服务的 OAuth token——**存在用户自己的 VM 里，不在 Meta 集中式基础设施中**）与凭证替代（credential surrogation），主 agent 永远看不到敏感凭证 | S2 |
| **Sentinel** | 连接器动作与所有网络出站的**唯一权限权威** | S2 |
| Postgres | 所有持久化应用状态存放在独立于 runtime cell、也独立于凭证库的 postgres 数据库 | S2 |
| 推理/遥测代理 | 暴露受限路径通往外部基础设施 | S2 |

### 2.6 进程间通信：Unix domain socket + 内核认证

- 运行时单元与 VM 内其他服务之间的所有通信都走 **Unix domain sockets**，并启用 **`SO_PEERCRED` 与 peer ACLs**。
- 效果：内核认证的、最小权限的 IPC，"**no secrets to steal**"（没有可偷的秘密）。来源：S2。

### 2.7 独立 worker 与凭证边界（Least Privilege 的工程落地）

- 每个 worker 以 **cgroup** 标识，并配有**显式凭证白名单**："A calendar worker cannot ask authd for an email credential simply by changing a request parameter."（日历 worker 不能通过改参数就向 authd 要邮件凭证）。来源：S2。
- 职责三分（原文）：
  - **Privsep** decides where credential capable code executes
  - **Authd** decides which credential material the authenticated caller can receive
  - **Sentinel** decides whether the requested action may be taken
  来源：S2。
- 内置 connector 的 CLI 在 runtime cell 中只做「解析参数、打开调用者本已被允许访问的文件、把类型化参数和 file descriptor 通过 Unix socket 传出」；真正的业务逻辑由 systemd 沙箱化的 worker 执行。来源：S2。
- **浏览器同样模式**：CDP（Chrome DevTools Protocol）访问放在 runtime cell 之外的 broker 中，browser agent 只能通过一个狭窄可控的接口访问。来源：S2。

---

## 3. Sentinel：内置的独立权限代理

来源：S2、S1

### 3.1 定位

- Sentinel 是**宿主机侧**、独立于 Muse 的另一套 agent；是连接器动作与**所有网络 egress** 的唯一权限权威。来源：S2。
- Muse 提出动作，Sentinel 裁决为 **allowed / denied / ask（询问用户）** 三态之一。来源：S2。

### 3.2 连接器请求的裁决流程

1. Muse 想通过 connector 行动 → 在 runtime cell 中调用相应 connector tool；
2. 向 Sentinel 提交请求，描述：connector、要调用的方法、动作类别（class of action）、作用域（scope）、以及"用户当初提请求时的上下文"；
3. Sentinel 据此生成**用户可见的用途说明（user-visible purpose）**；
4. Sentinel 评估**用户设定的 connector 策略**，裁决 allowed / denied / ask。来源：S2。

### 3.3 网络出站控制（Network Egress）

- 每一个具体网络请求都在出站处由 Sentinel 治理；运行时流量经由配置了 **Linux 网络控制（userns、veth 边界、eBPF 过滤）**的前向代理到达 Sentinel。来源：S2。
- Sentinel 可同时在 **L4 与 L7** 评估目标：主机名、解析后与最终的 IP、端口、协议、HTTP 方法、路径、以及**实际解码后的请求**。来源：S2。
- **SSRF 防护**：阻止"看似公网的主机名在 DNS 解析后指向私有基础设施"。来源：S2。

### 3.4 即时凭证注入（Just-in-time credential insertion）

- 对需要密钥或 auth token 的请求，Sentinel 在**网络边界**做即时凭证替换：
  - runtime cell 或 worker 中的代码**只能看到 surrogate token**（由 authd 铸造的替代令牌）；
  - 真实网络请求被授权后，Sentinel 才向 authd 取真实凭证并在边界处替换；
  - 结果："The agent never sees real tokens"，任何通过 prompt injection 或其它方式诱骗 agent 泄露真实 secret 的企图"**futile**"（徒劳）。来源：S2。

### 3.5 Tainted Egress（污点出站）与审批信号降噪

- 为平衡用户审批的"信噪比"，Muse 使用**内核级数据流跟踪**，称为 **tainted egress**。来源：S2。
- 机制：每次工具执行进程从干净（clean）状态开始；**若读到用户数据则被标记为 tainted**。
- 干净（clean）且已符合**窄范围自动放行策略**、并通过其他出站 URL 检查的网络请求，可以不经用户打扰直接放行；**被污点标记或无法验证的进程失去 auto-allow 资格，回落到正常审批流程**。
- 实现：**eBPF cgroup 程序**用于网络拦截与进程归属（process attribution），加上附加在 **Linux Security Module hooks** 上的 eBPF 程序做污点传播。来源：S2。

---

## 4. 人在回路（Human-in-the-loop / Action Approval）

来源：S2、S1、S6、H1

### 4.1 审批通道是独立于对话的 UI

- 当 Sentinel 裁决为 **ask**，它创建一个 pending approval，**执行停止**。来源：S2。
- Sentinel 将该请求**直接发往 Muse 客户端**，说明要批准的精确动作；对话框出现在客户端 UI 里，**不是**通过用户与 Muse 的聊天对话，用户回答也**直接回到 Sentinel**。来源：S2。
- Sentinel 随后更新自己的权威审批状态（authoritative approval state），放行或拒绝。来源：S2。
- 设计博客 S6 也强调：必要处使用**确定性 UI**——"structured approval cards with clear accept/reject actions, and secure storage for your credentials"；且默认允许普通网页浏览、遇到难以撤销的动作就停下；避免"banner blindness"（用户为了消掉弹窗什么都点允许）。来源：S6。

### 4.2 授权是「严格能力」而非对话建议

- "Approvals granted via the human in the loop system are **strict capabilities, not conversational suggestions**."（批准是通过 HITL 获得的严格能力，而不是聊天里的建议）。来源：S2。
- 授权**绑定**到特定的 connector/目标与用途；Sentinel 支持：**一次性（one-time）、会话范围（session-scoped）、任务范围（task-scoped）、时间受限（time-bounded）、永久（perpetual）**授权；由 Sentinel 决定向用户呈现哪些授权类型，并确保后续调用**精确匹配**授权范围。来源：S2。
- "The point is not to ask the user about everything"：只读、此前已允许、或可证明低风险的动作可以无打扰进行——**把摩擦力放在同意真正重要的地方**。来源：S2。

### 4.3 设置层级的审批选项（H1）

来源：https://www.meta.com/help/superintelligence/1385290430137537/

- 用户可读/写区分：**读动作**让 Muse 查看信息（查日历、读邮件）；**写动作**让 Muse 代做修改（发消息、购物）。Muse 会随使用逐步学习哪些决策需要用户签字。来源：H1。
- **Settings → Permissions** 中管理：
  1. **Connectors**：可选 "Ask for some actions"（每次写动作与重要读动作前询问）或 "Always ask"（任何动作前都询问）；
  2. **Web access defaults**：可选 "Ask for some actions"（当信息可能被分享、或访问不熟悉的网站时询问）或 "Always ask"（访问任何网站前都询问）；
  3. **Manage permissions**：按 Connector、按 Artifacts and scheduled tasks、以及 Allowed websites（查看并撤销已允许 Muse 访问的网站）。来源：H1。
- **审批选项（H1 列出的 5 档）**：
  - **Allow once**：这一次放行；
  - **Allow for this task**：整个任务期间可取此类动作；
  - **Allow for this site**：未来在此网站取此类动作不再问；
  - **Always allow**：未来对此 Connector 取此类动作不再问；
  - **Deny**：这一次不执行。
  - 还有 "See task details" 可展开查看任务详情再决定。来源：H1。
- **S1 的补充**：问"Allow always 包含什么？"——"Allow always" 只适用于**那个特定网站或任务**，可随时查看与修改权限。来源：S1（S1 页面 FAQ 文字）。
- **默认设置**：S4 说 "By default, Muse will not take many important actions, like sending an email, without your approval"；"Many Connectors can also be set up so that Muse is only able to retrieve data, but not take actions"。来源：S4。

### 4.4 用户还可以做的控制

- **Undo / Stop**：可在聊天里要求 Muse 撤销或停止某些动作（读网站、比价等）；**发邮件之类不可逆动作无法撤回**，与本人操作一样。来源：H1。
- **Disconnect Connectors**：随时断开，阻止未来动作。来源：H1。
- **Reset**：永久删除全部信息、聊天历史、文件与活动任务，不可恢复。来源：H1。
- 如何改权限：S1 说"只要在主 Muse 聊天里写出来即可"；H1/S4 给出了 Settings 里的具体路径。来源：S1、H1、S4。

---

## 5. 审计日志与透明度机制

来源：H1、S6、S2、S4、H5

- **Activity log（活动日志）**：点击助手头像即可看到"Muse 已采取动作与已授予权限"的**按时间顺序的记录**（"a chronological record of actions your Muse has taken and permissions you've given it"）。来源：H1。
- **实时状态**：屏幕顶部的助手头像显示实时状态（如 "Is working"、"Making something"、"Is updating memory"）。来源：H1。
- **Upcoming**：同一入口里查看计划任务与提醒（scheduled tasks and reminders）。来源：H1。
- **See task details**：任何权限请求上可展开看任务详情。来源：H1。
- **System Files**：在 Library 中浏览 System Files 可更深入查看 Muse 的活动文件。来源：H1、H5。
- S6 的说法：点击头像能看到"完整 activity log 以及你已批准的权限（permissions you've approved）"，并且 permissions UI、Settings、可读可改的 Memory 文件都提供透明度；Goals 标签页展示 Muse 在追踪的一切及其计划。来源：S6。
- S2 提到 Sentinel 维护"authoritative approval state"（权威审批状态），并生成"用户可见的用途说明"随每个 connector 请求呈现。来源：S2。
- **持久化与可携带性**：所有用户文件、Muse 生成/使用的内容（包括 Muse 关于你的 memory）都在你的 VM 中，可**自由查看、编辑、下载**；VM 数据**持续备份**以便恢复。来源：S2。
- 官方帮助中心 H5 给出导出路径：Settings → Data controls → **Download your Muse data**；或通过 Accounts Center 导出账号信息。来源：H5。
- **合约层面的日志保留（重要）**：服务条款第 10 条 "Monitoring and Intervention" 规定：在适用法律允许范围并受用户 Muse 配置约束，(a) Meta 保留但无义务随时监控、记录、审查、暂停、阻止或修改 Muse 动作（安全、安保、合规、运营理由）；(b) Meta 可以访问并**保留 Muse 动作日志**用于安全监控、滥用预防、服务改进与法律合规。来源：S5 第 10 条。
- **待核实**：官方一手页面未说明 Activity log 的**确切保存时长、是否可导出/导出格式、是否有管理员/组织级视图**。第三方页面（如 pluto.security、safeaicheck.com）声称"未说明保存时长与导出"，未作为本笔记事实来源。

---

## 6. 纵深防御细节（S2 为主）

来源：https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse

### 6.1 训练层面的前置能力

- 模型训练重点：**zero-shot tool calling（CLI 与 skills）**、**长上下文**、**带内在 prompt injection 觉察的长轨迹指令遵循**、**多 agent 协调**。来源：S2。
- 明确前提："any agent like this will still make mistakes, and it will sometimes be attacked via the data it reads"→ 系统按"假设 agent 可能正被攻击"来设计，限制潜在损害（harness 在隔离 cell、看不到真实凭证、每次外部交互经过不可被 agent 覆盖的 Sentinel）。来源：S2。

### 6.2 Prompt Injection：模型级 + harness 级 + 分类器级 + 人工审批

S2 引用 Simon Willison 的 **"lethal trifecta"（致命三要素）**：① 访问你的私人数据 ② 接触不可信内容 ③ 对外通信/外泄能力。四层防御：来源：S2

1. **模型级训练**：Muse 模型被训练来识别和抵抗 prompt injection；有严格 evals 持续追踪该指标；"Muse Spark 1.3 is close to SOTA on this capability"。来源：S2。
2. **Harness 级**：任何外部来源的数据进入模型上下文时，**被标注为 untrusted input**；配合模型更强遵循 developer instructions 的能力，放大"该听谁的"的判断力。来源：S2。
3. **多分类器集成**：多个训练于真实 prompt injection 数据的检测分类器，配合自有的**规模化 agentic red-teaming**，对所有经文件与工具调用进入模型上下文的外部数据**并行**运行，发现操纵企图可采取果断动作；分类器与被保护模型**独立训练**以提高整体准确率。来源：S2。
4. **HITL 审批**：对把数据移出 VM 的动作走人在回路审批。来源：S2。

底层还有不依赖模型"听话"的确定性边界：runtime cell 限制系统访问、privsep 限定哪些代码能看哪些凭证、authd 施加 ACL、Sentinel 评估每个动作与所有出站——"**even if Muse is persuaded to behave badly**"。来源：S2。

### 6.3 浏览器隔离与浏览器安全（非常细）

- Muse 拥有一个运行在**虚拟化层之后**的、实时更新的真 Chromium 浏览器；用户**可以看到 Muse 在浏览器里做什么并随时接管**。来源：S2。
- 网页文本/图片中的 prompt injection / steering 是重要攻击面，另有额外防护：来源：S2
  - **登录凭证**：客户端自定义 UI 捕获用户名密码 → 直接路由到 `authd` → 存进 runtime cell 之外的 Secure Credentials Store；主 agent 看不到，只在需要时被注入浏览器窗口。来源：S2。
  - **专用 browser sub-agent**：读页面、遍历站点、填表等；对哪些网页内容可能具对抗性有专门的 web instructions。来源：S2。
  - **CDP broker 隔离**：browser sub-agent 只看到页面的 **accessibility tree snapshot**，看不到原始 DOM（因此读不到凭证存储填入的凭证，也不能从 DOM 反向逃出）；**不能在页面上下文执行 JavaScript**，无 script verbs，不能在浏览器进程 exec，**Chrome DevTools disabled**。来源：S2。
  - **用户在浏览器接管期间、或安全凭证存储正在填表时，agent 被暂停，完全不能行动**。来源：S2。
  - **浏览器分类器族**：检测到威胁时阻断动作或提示用户复核，覆盖：
    - 通过浏览器外泄与当前任务无关的个人数据；
    - 网页 DOM 中的 prompt injection 企图；
    - 网页图片/媒体中的 prompt injection 企图；
    - 通过浏览器下载文件中携带的 prompt injection 企图；
    - 提交高风险表单的企图。来源：S2。
  - **恶意网站名单**：复用 Meta 既有系统对跨 Meta 应用/广告中恶意网站检测拦截名单，在用户 VM 内匹配，阻止浏览器导航到已知有害站点。来源：S2。

### 6.4 购买与支付安全（Purchases）

- 已存支付凭证的网站：浏览器内置"检测到结算页"逻辑，**每次**都弹出 HITL 审批，附精确购买详情。来源：S2。
- 未去过的网站：Muse 内置 **wallet** 合规存支付凭证。发布时合作 **Stripe Link**，**Shop Pay 即将到来**。付款时发放**一次性卡号（single-use card number）**给商户，而非真实信用卡；每次发放都需 HITL 审批；凭证绑定**特定商户、特定金额、有限有效期**——即便被盗"not particularly useful to the attacker"。来源：S2。
- 条款侧对应第 7.8 条 "Financial Actions"：用户须是所用支付凭证的合法授权用户；自担财务损失风险；负责设交易限额与类别限制、监控账户并及时向金融机构争议；Muse 不是持牌财务顾问/经纪/受托人/汇款人/金融机构；某些交易不可逆。来源：S5 §7.8。

### 6.5 邮件与一次性验证码/密码重置链接防护

- 理由：收件箱里有大量 OTP 验证码，且邮箱常可通过"forgot password"重置你在其它网站的密码；连接邮箱不应让 agent（或被胁迫的 agent）冒充你接管其它站点。来源：S2
- 做法：Muse 的 **email connector 通过确定性过滤器 + 分类器模型**，过滤掉 **一次性验证码（one-time tokens）、密码重置链接、登录 magic links**。来源：S2。

### 6.6 最小权限的具体体现（Least Privilege）

- "Never showing API keys to the model" → 模型看不见 API key 就不会经其它途径误泄露。来源：S2
- 读写分离：服务支持时，Muse 把读权限与写权限分开（用户更愿意先给读、再观察后给写）。来源：S2
- 比 OAuth scope 更细的粒度：例：在 Gmail 侧授予读 scope 后，可移除随该 scope 附带的对 Gmail 设置（settings）的访问能力；系统在 connector、进程、凭证与请求层叠加更细粒度控制。来源：S2

### 6.7 红队、安全测试与漏洞赏金

- 安全加固依据：大规模 dogfooding、**agentic red teaming**、私募漏洞赏金计划中安全研究人员发现的真实对抗问题。来源：S2
- 持续 agentic red teaming 还沉淀出一套很难的 evals 供离线评估。来源：S2
- 赏金计划**已对外开放**（通过 `https://bugbounty.meta.com`）：有效报告最高 **$300,000**，其中**针对单个用户影响的成功 prompt injection 攻击最高 $130,000**。来源：S2、S3。
- S3（Bug Bounty 博客）数字与方法：2026 年 4 月起私募、9 月 8 日公开发布以来：**收到 630+ 份提交、确认 64 个有效发现、累计支付约 $1.2M USD**；最高单笔 **$300,000**，比"其它主要 AI 实验室公开发布的上限高出数倍"；并按影响分级滑动奖金。来源：S3。
- S3 公开的典型漏洞类型（**都是历史已修复问题，非当前弱点**）：
  - 最高赏金案：发布前 4 个月，某 bug 可访问员工/工程师测试用预发布 VM 中的对话与 token——原因：认证检查把本地 HTTPS 代理添加的 header 当成可信来源证明，系统迁移期间多了一层代理，使外部请求也能携带该可信 header。整改："removing all trust in the local machine"。来源：S3。
  - 伪装成 Muse 自身工具的 prompt injection（赏金 **$90,000**）：网页模仿 Muse 浏览工具的状态消息，骗 agent 执行本应被拦截的动作；促成新增检测信号与改变可疑工具输出的处理方式，声称现在能标记原攻击与 100 个变体。来源：S3。
  - 一次性验证码检测漏过某些格式（另一条端到端攻击的一环，赏金 **$90,000**），改进了 redaction 逻辑。来源：S3。
  - 恶意 Android App 可获取凭证（赏金 **$50,000**）：恶意 app 把链接送进 Android 版 Muse 的 privileged web view，link handler 对 shared-page 路径只认路径不校验 host，攻击者页面可拿到该 web view 的凭证；修正了校验逻辑与凭证作用域。来源：S3。
  - Mac App 提权（赏金 **$1,000**）：有机器本地访问权的攻击者可滥用自动更新以 app 权限执行代码；更新组件已修。来源：S3。
  - 计划：**将赏金捐给认可慈善机构可获 Meta 配捐（double）**。来源：S3。

### 6.8 Confidential VM（已从"coming"转为可选项）

> S2 发布时写的是 "Coming Soon: Muse Confidential VM"；官方帮助中心 H3 现在描述它已作为可选项提供。此为时间线差异，按各自来源如实记录。

- S2（发布时）：目标是用**密码学和可验证方式**阻止 Meta 访问 VM 数据；已在小群 trusted testers 使用；设计与源码向外部审计者开放、征询反馈；正式上线后将有**持续、对任何人可见可查的审计**，专家可确认 Meta 不具备访问 Confidential VM 内数据的能力。同时说明现状："Today's Muse architecture isolates each user's data from each other and keeps it secure. It restricts access to your data by Meta personnel through operational policies. **It does not prevent Meta from accessing data when necessary to support, secure or operate the service**." 来源：S2。
- H3（当前帮助中心）：用户可选在 **Confidential VM** 上运行，它跑在**专用硬件**上，"包括 Meta 在内任何人都看不见 Muse 在做什么"；Meta 看不到对话、Muse 的记忆、文件与产物、或 Muse 代做的操作，也**因此不能将其用于 AI 训练**。来源：H3。
- H3 明确列出的 Meta 仍可见范围：
  - VM 运行元数据（软件版本、uptime、错误、时序、用量含 token，关联账号用于运维和计费）；
  - Muse 通过 Meta 网络访问外部服务时的**目的地、时间、数据交换量（非内容）**；
  - 用户选择连接到其它 Meta Products（Facebook、Instagram、Messenger、Threads）时交换的信息（受 Meta 隐私政策管辖）；
  - 用户主动发送的反馈（赞/踩、bug 报告）；
  - **无法保密的 Connector**（必须经 Meta 才能工作，会清晰标注为非机密）。来源：H3。
- VM 切换：Secure→Confidential 可选「迁移数据」（部分 connector 与设备需重连，script/code 不迁移，迁移最长约 1 小时）或「删除重来」；Confidential→Secure 同理；若因订阅欠费等自动从 Confidential 切回 Secure，Confidential 数据保留 **30 天**后可下载或续订，_**30 天后自动删除**_。来源：H3。
- Confidential VM **暂不支持**的功能：语音模式、图像与视频生成、用 Muse 打电话、Meta glasses 集成、与个人共享 spaces、Muse Mail。来源：H3。

---

## 7. 页面 S3 的说明

- 请求的 URL `https://muse.ai/blog/securing-muse` 直接返回 HTTP 200，`<title>` 为 **"Muse's Bug Bounty Program Has Paid Over $1 Million"**（并非名为 "Securing Muse" 的独立文章；已用 `curl -sIL` 与标题抓取核实）。其内容见 §6.7。来源：https://muse.ai/blog/securing-muse

---

## 8. 隐私政策（S4）关键要点

来源：https://muse.ai/privacy （Effective November 16, 2026）

### 8.1 适用范围与效力

- Meta Privacy Policy 适用于包括 Muse 的全部 Meta Products；本 Muse Privacy Policy **补充** Muse 特有细节，并说明何时数据使用比 Meta 隐私政策更受限；**两者冲突时以本政策为准**。来源：S4。

### 8.2 数据存放位置与隔离

- Muse 运行在云端环境的 **virtual machine** 中，是存放你分享的信息与共同创造内容的核心环境；**每名用户的 VM 彼此隔离**，别人的 agent 不能访问。来源：S4。
- 可把 Muse 加到与 Facebook、Instagram、Threads 或 WhatsApp 相同的账号；若加到**不同**账号，Muse **不会**把你的 Muse 交互或 VM 数据分享给这些 Products。来源：S4。
- 未来可选 Muse Confidential VM（"在设计中，连 Meta 也看不到"）。来源：S4（与 H3 的「已可选」存在更新时差）。

### 8.3 广告

- 明确承诺：**"Muse doesn't share your conversations or the data in your virtual machine with Meta ad systems. This applies even if your Accounts Center includes other Meta Products."** 来源：S4。
- S2 补充了「间接影响」的现实情形：Muse 浏览网页时会以你的身份出现（若让它去买某设计师的衬衫，该设计师可能借此在 Instagram 给你展示广告）；订餐厅、在 Facebook Marketplace 找商品也可能间接影响你看到的广告。来源：S2。

### 8.4 模型训练（关键：默认开启 + 可关闭 + 追溯既往）

- 用户自行决定是否允许用 Muse 交互训练和改进 AI 模型：**该设置「首次使用 Muse 时默认开启」**；可在 Settings → **Data controls** 的开关随时更改；**关闭后你的 Muse 交互将不再用于未来 AI at Meta 的开发与改进；对此设置的更改同样适用于既往交互**。来源：S4、H2、H5。
- 即便允许，训练前仍会**移除特定类别 PII**（姓名、邮箱地址、电话号码、社会安全号码 SSN），并**将交互与你的账号解除关联（disassociate）**。来源：S4、H2。
- 训练数据的范围可含：通过 Connectors / Devices 为完成任务获取的信息，以及 Muse 代你与他人进行的通信；**同一个开关**控制这些信息能否用于改进 AI at Meta。来源：S4。
- **Confidential VM 下**：交互**不会**用于 AI at Meta 的开发与改进（H5 明确；S2 亦说明 Confidential VM 是"Meta 不能看"的模式）。来源：H5、H3。

### 8.5 收集的信息类别（S4 原文四项）

1. **Interactions with Muse**：你的消息与指令、Muse 的回复、完成任务所用的 Connectors/Devices 信息，以及 Muse 代你与他人的通信；可含文本、语音、照片、共创内容及关于你或他人的信息。
2. **Files and stored information**：你上传、要求 Muse 存储或与 Muse 创建的文件，含 Artifacts 与 `MEMORY.md` 等系统文件；以及保存的偏好、目标、记忆、计划任务。
3. **Information from Connectors and Devices**：从你连接的 apps/services/devices 检索或接收的信息（如邮件与日历事件），用于任务的信息即构成交互的一部分。
4. **Activity and metadata**：使用方式（用到的功能、访问的网站、动作与交易、时间与频率及关联元数据）。来源：S4。

### 8.6 Connectors 与 Devices 数据权限

- Connectors：设置后 Muse 获得新能力（看日历、写邮件等）；**默认不会**未经批准做很多重要动作（如发邮件）；许多 Connector 可设为**只读不写**；可在 Settings 改「何时需要批准」。来源：S4。
- 数据最小化：Muse 与 Connector **只交换完成任务所需的数据**；部分 Connector 会主动向 Muse 推送更新（如日历变更）；连接邮箱可能让 Muse 主动查看新邮件，但**除非你明确要求，不会下载你的整个收件箱**；连接前会标识哪些 Connector 会主动推送。来源：S4、H2、H4。
- 断开 Connector：随时可断，停止后续交换；**但之前用于完成任务的数据可能仍留在 Muse 的记忆与对话历史中**，可用 forget 技能请求忘记。来源：S4、H4。
- Connectors 有自己的条款与隐私政策管辖其收到的信息。来源：S4。
- **Custom Connector（H4）**：可让 Muse 自己创建未上架的自定义连接器（可能需从服务方获取 API 信息，存进 Secure Credentials Store）；**Meta 不审核自定义连接器及其如何使用你的信息，需谨慎授权并查看服务商隐私政策**。来源：H4。
- **Meta Connectors 自动连接（H4）**：Facebook、Instagram、Threads 若处于同一 Accounts Center **会自动连接**，无需操作；可在 Accounts Center 管理。来源：H4。
- Google Workspace API 数据遵守 Google User Data Policy 及 Limited Use 要求。来源：H4。
- Devices：可连接笔记本（Muse for Mac）或 AI Glasses 等；同样仅交换完成任务所需数据；可随时断开（**某些依赖 Muse 才能工作的 Meta 设备如 Charm 除外**）；使用 Meta Wearable Products 时另有 Supplemental MPT Privacy Policy 同时适用，冲突时 Muse Privacy Policy 优先。来源：S4。

### 8.7 用户控制权：删除、忘记、重置、查看 Memory

- 可删除：发给 Muse 的任何消息、Side Chats、VM 里的文件；**Reset Muse** 可删除全部 Muse 数据。来源：S4、H5。
- 重要限制：**"After you delete something, Muse may still 'remember' information it learned from what you deleted."** 来源：S4。
- **Forget 技能**：要求 Muse 忘记某主题或某人/某组交互，Muse 会"to the best of its ability"尽力忘记；可随时问 Muse 它记得什么，或直接查看 `MEMORY.md` 等文件；H5 说明 Forget 是在 memories 与 support files 中查找并尽力移除。来源：S4、H2、H5。
- H5 列出可管理/编辑/删除的具体对象与入口：Chats（主聊天、side chats、消息删除）、Goals、Artifacts（Library）、System Files、Reminders/scheduled tasks（Upcoming）、Memories（Identity → Memory → `Memory.md` 可直接编辑）、Soul（`Soul.md`，含 core truths/boundaries/personality）、Identity（`Identity.md`）；也可在 Accounts Center 删除 Meta 账号以删除包括 Muse 在内的全部信息。来源：H5。
- 导出：Settings → Data controls → Download your Muse data；或 Accounts Center → Your information and permissions → Export your information。来源：H5。

### 8.8 Accounts Center 数据合并

- 除本政策明确说明「不会如此使用」的情形外，若把 Muse 加入与其他 Products 相同的 Accounts Center，**Meta 可能跨 profile 与设备合并并使用你的信息**。来源：S4。

---

## 9. 服务条款（S5）关键要点

来源：https://muse.ai/terms （Effective November 17, 2026，标题 *Muse Supplemental Terms of Service*）

### 9.1 协议关系

- Muse 由 **Meta Platforms Inc.** 提供；使用 Muse 即同意受本条款、Meta Terms of Service、Meta AI Terms of Service 及其它适用条款约束；**冲突时本 Muse 条款仅就 Muse 的访问与使用范围优先**。来源：S5。
- 提示：**仲裁声明**（美/加居民须个别仲裁、放弃集体诉讼/集体仲裁；第 19 条含 30 天 opt-out 方式与 Batch Arbitration）。来源：S5。

### 9.2 年龄与地区限制（§1 Eligibility）

- **未满 18 岁（或所在国家/地区要求的更高年龄）不能使用 Muse**；受适用法律禁止获取我们服务或软件的人也不能使用。来源：S5 §1。
- 执法手段：结合技术措施估算年龄，必要时可能使用**信用卡验证**；一旦判定未满 18 岁将限制或停用访问。来源：S5 §1。
- 仲裁特权/管辖：美加居民适用第 19 条；**美国与加拿大以外居民不适用第 19 条，争议按 Meta Terms of Service 处理**；未仲裁的诉讼原则上是加州北区联邦法院或圣马特奥县州法院，适用加州法。来源：S5 §19。

### 9.3 内容所有权与许可（§2）

- 用户保留其在 Muse 中创建或分享内容（"Your Content"）的全部知识产权；Meta 不拿走这些权利。来源：S5 §2.1。
- **Meta ToS / Meta AI ToS 中的内容许可不适用于 Muse 中的 Your Content**，改由下述许可约束。来源：S5 §2.2。
- 授予 Meta 的非独占、可转让、可再许可、免版税、全球许可：为**提供、维护、保障与改进 Muse**（符合你的隐私与应用设置）而托管、使用、分发、修改、运行、复制、公开表演/展示、翻译、创作衍生作品；**若你的交互包含 Your Content，还授予使用它改进 AI at Meta 的许可，但可在 Settings → Data Controls 随时 opt out**（与隐私政策「默认开、可关」对应）。来源：S5 §2.3。
- Muse 本身的所有权利归 Meta；条款不授予用户对 Muse 本身的任何权利。来源：S5 §2.3。

### 9.4 使用限制（§4，33 项）中与安全/隐私特别相关者

来源：S5 §4

- 不得违反法律；不得协助伤害自己或他人（自残、歧视、霸凌、饮食失调等）；不得生成/推广武器、爆炸物、非法药物、受控物质、危险材料；不得非法歧视受保护特征；不得危害未成年人（CSAM、性剥削、引导接触等）。
- **第 6 项**：不得违反、绕过第三方的条款、安全、访问控制、技术保护，**包括绕过付费墙或 CAPTCHA**，或未经适当授权使用第三方凭证。
- **第 30 项**：不得在内容/网站/artifacts 中嵌入**旨在操纵或夺取 AI agent 控制权（含其他用户的 Muse）的指令**——直接把 prompt injection 列为禁止行为。
- **第 22 项**：不得鼓励/协助/使 Muse **绕过或无视其安全、安保或隐私训练、系统或功能**，也不得危险地控制物理系统。
- **第 17 项**：不得**蒸馏（distill）**Muse 或任何功能；**第 20 项**：不得逆向工程、反编译、反汇编（法律明确禁止的除外）。
- **第 28/29 项**：不得批量/规模化抓取爬取网站或服务数据或建数据集；不得无合法依据收集或整合他人信息以追踪、监控、画像、识别或定位。
- **第 12/16/13 项**：不得以人工伪装 AI 回复、不得在要求披露非人工身份时隐瞒、不得跨系统串联自动化行动以掩盖自动化性质；不得冒充、欺诈、钓鱼、撒播虚假信息、假评。
- **第 7 项**：不得**在没有有意义的人类复核下**，让 Muse 决定或作为实质性因素决定他人的就业、信贷/金融服务、住房、保险、教育、医疗或法律权利与利益——条款侧对"自主决策出口"的红线。
- **第 8 项**：不得从事未授权/无执照的受监管活动（医疗、心理、金融、法律、政治竞选或游说等）。
- **第 9/10/11 项**：不得反竞争行为；不得在未获必要权力、同意、许可下批量发起电话、消息或营销信息；不得违法违规收集/存储/处理人体特征数据、生物特征标识符或生物特征信息，或未经本人明确同意实施生物特征操作。
- **第 15/25 项**：不得生成非自愿私密图像（含 AI 生成或数字篡改）、CSAM、极端暴力或残忍内容或其它非法内容；不得移除/禁用/篡改 Meta 嵌入的机器可读标记、水印或元数据。
- **第 18/21 项**：不得访问未授权数据/账号/系统；不得开发部署恶意代码、恶意软件、病毒、勒索软件等。
- **第 31/32 项**：不得批量或自动化创建 Muse 账号；不得挖矿（包括让 Muse 访问网站或运行代码来挖矿）。
- **第 23/24/33 项**：不得让未成年人接触年龄限制商品/服务/内容（酒、烟、枪、赌博、成人内容）；不得涉及恐怖主义/暴力极端主义材料；不得违反美国、欧盟、英国或联合国制裁与出口管制（Trade Controls，含用户陈述与保证）。
- 其它还涵盖：未经有意义人类复核的高影响决策（见上）、异常自动化、侵权内容等。来源：S5 §4。

### 9.5 Connected Services（§6）

- 可把 Muse 与第三方集成/工具/服务（Third-Party Services）或其它 Meta Company Products 连接，合称 **Connected Services**；数据可能在 Muse 与它们间共享；向 Connected Service 传输数据是**你指示的行为**。来源：S5 §6.1。
- 第三方服务不受 Meta 控制，其可用性、安全性、可靠性与数据处理实践各异；**你自行负责**：(i) 决定是否从 Muse 向 Connected Service 传输数据；(ii) 配置管理集成与权限；(iii) 理解并遵守其条款政策；(iv) 理解连接/共享数据的风险。Meta 对第三方服务不承担责任。来源：S5 §6.1。
- 访问与批准：Muse 按你授予的权限与设置访问 Connected Service；视服务而定可限制为仅检索信息或需你批准才能动作；可随时改设置或断开。来源：S5 §6.2。

### 9.6 用户陈述、保证与责任（§7）——「用户责任」是条款的核心

- **授权（§7.1）**：你有全权法律授权去指示/授权 Muse 采取的每个行动，包括你连接的任何账号、你提供的信息、你联系的收件人。来源：S5 §7.1。
- **许可与同意（§7.2）**：已获得所需全部权利、许可、同意、授权与合法依据，包括第三方的同意（其个人信息被处理、或你代其订立合同时），以及每位收件人接收 Muse 代发营销消息的**法律上充分的同意/opt-in**。来源：S5 §7.2。
- **合规（§7.3）**：使用与指示须遵守所有适用法律（数据保护与数据安全法、反垃圾信息法、证券法、营销法、国家安全法、反黑客法、监管限制、Trade Controls）。来源：S5 §7.3。
- **用户责任（§7.4）**：Muse 使用 AI 与你选择的 Connected Services 作为你的 AI agent 行事；**你独自对**你提供的指令、目标与指导负责，也**独自对** Muse 为推进这些指令所为的行为负责——含由此产生的合同、承诺、通信、内容、交易（无论是精确指令、既定目标还是笼统指导）。来源：S5 §7.4。
- **Artifacts 责任（§7.5）**：你**独自对** Muse 按你指示创建/生成/发布/托管的全部 artifacts（文档、图像、代码、web apps/websites）及其上内容、数据、材料、活动负责，**程度等同于你本人创建、发布与托管**；**不论你是否审阅/知晓其内容**；并在托管期间持续监控与审核，及时移除/禁用违规内容。来源：S5 §7.5。
- **监督、审查与纠错（§7.6，重点）**：使用 Muse 时**你会维持对所有行为的"有意义的人类监督（meaningful human oversight）"**；包括及时审查其动作，并在性质与后果需要时维持适当的审批流程与批准工作流；不得指示 Muse 在缺少适当监督与批准下高度自主运作。**特别地：不应在没有适当人工审查与批准（或事先授权）前实施状态变更型动作（state-changing actions）**——如发送通信、执行金融交易、删除数据、修改系统配置；此类动作会改持久数据、系统或外部世界，可能难以或无法回复；你接受与本人亲自所为同等的全部法律责任（含准确性、真实性、合法性），并独自负责立即向受影响方纠正不准确或错误。来源：S5 §7.6。
- **放弃索赔（§7.7）**：明确放弃因 AI 生成内容或 AI agent 在 Muse 中的行为而对 Meta 提出的任何索赔（法律不可排除的责任除外）。来源：S5 §7.7。
- **财务动作（§7.8）**：见 §6.4。来源：S5 §7.8。

### 9.7 费用、免费与订阅（§8）

- Meta 可限时免费、可提供免费试用、也可开始收费；**保留随时以自主裁量修改或停止免费提供（含试用）且无需事先通知的权利**（法律另有要求除外）。来源：S5 §8。
- 有 Muse Subscription（受 Meta Subscription ToS 约束，冲突本条款优先）、**Additional AI Usage**（加购的 AI 用量 credits：不是法定货币、无法定等值、受 Muse ToS 与 Community Payment Terms 约束；不影响法定取消/撤回/退款权利）、**Promotional Credits**（不可兑换、不可退、不可交换现金、期满可作废且不可恢复）。来源：S5 §8.1–8.3。

### 9.8 监控、干预、准确性与责任限制

- **§9 Meta 拒绝权**：你的指示与陈述不授权 Meta/Muse 进行本质上违法的行为；Meta 保留基于自主裁量拒绝执行任何被其判定违反法律或 Meta 政策的动作。来源：S5 §9。
- **§10 监控与干预**：见 §5 日志条目。来源：S5 §10。
- **§11 准确性警告**：动作与输出可能不准确、不完整、含实质性错误——即使因细节丰富显得可信；动作可能不符预期；输出不一定反映 Meta 观点；建议不要未经独立确认而依赖任何动作或结果，并**同意审查 Muse 的一切动作**确保与你的意图一致。来源：S5 §11。
- **§12 无专业建议**：不提供法律、金融、投资、医疗、税务等专业建议；不构成专业建议；金融信息不是个性化建议。来源：S5 §12。
- **§13 无受托/代理关系**：Muse 不对你负受托义务（no fiduciary duty）；不构成法律代理、合伙、合资或雇佣关系。来源：S5 §13。
- **§14 免责**：**"AS IS" 与 "AS AVAILABLE"**，最大程度不提供任何明示或默示保证；不保证 Muse 准确、完整、按指示执行，也不保证达到预期结果。来源：S5 §14。
- **§15 责任上限**：不承担间接/特殊/附带等损害赔偿（含利润、收入、信息或数据损失）——即便已被告知可能性；明确适用于"**Muse 采取任何非预期、错误或未授权行为**"相关索赔（含发出非预期通信、执行非预期交易、修改或删除数据）。除重大过失、故意不当行为或欺诈外，**总责任上限为 250 美元**或你在索赔前 12 个月已付金额中的较高者。来源：S5 §15。
- **§16 不保证执行**：不保证完成动作、及时、可撤销、无中断、无错误或与所有第三方服务兼容；Meta 可基于合理判断以法律、安全、欺诈、滥用或运营理由拒绝执行、暂停或终止任何动作，可行时合理事先通知。来源：S5 §16。

### 9.9 执法、终止与争议（§17–§20）

- **§17 执行/终止/暂停**：Meta 设专职团队、外部服务商与其它 Meta 公司合作、技术系统检测潜在滥用、对他人有害行为及违法/违规内容（含响应举报）；若判定内容或行为违规或对 Meta/他人/第三方构成风险，可采取：通知、警告或记过、删除或限制特定功能、暂停或停用你访问 Muse 及/或关联 Meta Company Products、或**移交执法机构**。可因防止安全/伤害/责任风险、法律要求、违反条款而暂停/终止或删除/限制内容或 artifact，可行时合理事先通知；因违规被停用后不得另开账号或借他人账号使用。终止时：进行中动作可被取消不完成；使用权立即终止；Meta 不对未完成动作的后果负责；若干条款存续。若因违法或违规删除/限制/停用，会告知做了什么、为什么，并说明可请求复核的途径——除非严重/重复违规、法律责任、技术限制或法律禁止。来源：S5 §17。
- **§20 条款变更**：可更新条款以准确反映服务与实践、促进安全与保障体验或合规；实质性变更将合理通知；生效后继续使用即受约束；不同意可在生效前关闭账号并停止使用。来源：S5 §20。

---

## 10. 安全标准的「边界」与待核实事项

1. **Meta 员工访问**：S2 明说 Secure VM 目前"restricts access to your data by Meta personnel through operational policies"（靠运营政策限制 Meta 人员访问），**并不阻止 Meta 在支持、维护或运营服务必要时访问数据**；Confidential VM 才是密码学/可验证的阻断（H3 描述其已可选，且明确 Meta 仍可见的元数据范围）。来源：S2、H3。
2. **期限与日志**：一手页面未给出 Activity log / 系统日志的保存期限、导出能力说明（除 H5 的通用数据下载）；S5 §10 保留 Meta 访问并保留动作日志用于安全监控与合规。
3. **页面措辞差异（如实记录）**：S4（11-16 生效）仍称 Confidential VM 是 "in the future / we're designing"；H3（帮助中心，近期更新）已把它列为可选。S2 发布日（2026-09-08）也以 "Coming Soon" 描述之。这属于文档更新时差，不是矛盾。
4. **「Securing Muse」URL**：`/blog/securing-muse` 现标题为漏洞赏金文章（已核实），未检到同名的独立"Securing Muse"文章。
5. **未纳入的第三方说法**：搜索中出现的若干第三方解读（例如关于 Muse 同步 Mac Messages 数据库的争议、企业缺乏集中可见性、第三方打分网站）**非一手来源**，本笔记未采纳为事实；如需，可另立章节标注为外部报道待核实。
