# Muse 平台、Poppy 协议与开发者生态调研

> 调研角色：并行调研子代理 3（平台、协议与生态调研员）
> 调研日期：2026-12-18
> 说明：本文只记录从一手页面（platform.muse.ai、muse.ai、personalagentprotocol.org、sierra.ai、dev.meta.ai、research.meta.ai、meta.com Help Center 等）读到的内容，并为每项核心事实标注来源 URL。第三方媒体（TNW、Reuters、AP 等）仅用于辅助时间线/交叉印证，不单独作为架构事实依据。凡页面标注为预览、草案或"coming soon"的，均按原文注明。

---

## 1. Muse Platform（platform.muse.ai）

### 1.1 定位

- 面向企业/开发者的 Connector 平台，核心信息：让业务通过 Connector 进入 Muse 的日常任务场景——"Reach new customers and give existing ones more ways to use your product. A connector brings what you've built into the everyday tasks people ask Muse to help with." 来源：https://platform.muse.ai/
- 平台首页明确提到已与 Stripe 合作，通过 Link 简化收款："we've partnered with Stripe to make accepting payments easy with Link." 来源：https://platform.muse.ai/
- 平台同时承载 Connector 的提交、审核、目录发现与政策治理。条款与政策生效日期均为 2026-12-01。来源：https://platform.muse.ai/terms 、https://platform.muse.ai/policies
- 平台首页末尾的 "Try it" 指向消费者产品 https://muse.ai 。来源：https://platform.muse.ai/

### 1.2 页面结构与接入流程

平台首页的 "How it works" 是三步：

1. **Describe your product** — "Tell us what your connector does and how users will use it."
2. **Submit for review** — "We'll review your connector for functional, security, and legal requirements, and complete end to end testing."
3. **Appear in the directory** — "Once approved, users will be able to find your connector in Muse. Editors will review connectors for featured placement."

（注意：首页写的是 "Appear in the directory"，不是 "Publish" 按钮；审核通过后进入目录，编辑团队另行决定是否 featured。来源：https://platform.muse.ai/）

平台首页还包含：
- Hero 与 Connector 界面示意图（Gmail 与可用 Connector 列表、对话）；
- "How it works" 三步；
- "See Muse in action"（"The personal AI agent that gets things done."）；
- 跳转 muse.ai 的 "Try it"。
来源：https://platform.muse.ai/

### 1.3 提交材料清单（官方 Connector Guidelines 第 5 节）

官方指南要求通过平台提交表单提交以下信息（来源：https://platform.muse.ai/docs ）：

- **5.1 Connector overview**：目标用户、支持任务、相比浏览器使用的改进点、账号/套餐/地区限制。
- **5.2 Business verification and terms**：企业信息与证明、品牌素材、隐私与产品条款、支持与安全联系人、维护开发者，并接受 Muse 开发者条款。
- **5.3 Data processing questionnaire**：访问哪些数据、为何访问、如何保护、共享给谁、保存多久、如何删除，且需与隐私政策一致。
- **5.4 Integration credentials and tool documentation**：端点、认证方式、请求 scopes、OAuth 客户端凭据或 API key；API/MCP 文档需包含 setup、输入输出、读写分类、敏感标记、权限、副作用、状态处理、错误、限流。
- **5.5 Test user credentials and demo**：提供专用测试账号，覆盖所有提交工具与用例；不得依赖短信/邮件验证码、magic link、交互式 MFA 或开发者介入；需说明如何测试结账而不产生真实扣款；审核期间及 Connector 在线期间需持续可用。
- **5.6 Tool annotation（coming soon）**：门户中即将支持把每个工具标注为 Read / Write 以及 Sensitive write；目前先在工具文档中标注。
- **5.7 Submission status**：在门户查看状态；因提交量大，官方不回复个别状态询问。

### 1.4 审核与上线后机制

- 审核分三阶段（来源：https://platform.muse.ai/docs 第 6 节）：
  1. **Risk assessment**：安全、隐私与诚信风险；
  2. **Tool review**：逐个审阅工具及 Read/Write/Sensitive 分类，只批准符合政策的工具（"Connector approval does not cover unapproved tools."）；
  3. **End-to-end QA**：测试完整工作流、权限、结果与失败处理，人工复核，并验证敏感写入每次都需要用户批准。
- **工具分类与权限**（来源：https://platform.muse.ai/docs 第 3 节）：
  - Read / Write / Sensitive write 三类；混合读写必须算 Write；禁止把发送、分享、发布、支付伪装成读取或常规编辑。
  - 权限提示即 HITL（human-in-the-loop）检查；平台 Connector 的 Read 与普通 Write 默认 **Ask on first use**（Allow once / Always allow / Deny）；**Sensitive write** 每次都用（Allow once / Deny），且不可通过设置设为 Always allow。
  - 用户可选择对 OAuth 账号权限限制为 **Read Only**。
- **发现与推广**（来源：https://platform.muse.ai/docs 第 7 节）：
  - 审核通过的 Connector 可被 Muse agent 发现，也可在 **Settings > Connectors** 中找到。
  - **Featuring** 是独立的编辑决策，考虑 Usefulness（相比浏览器有明显改进）、Completion（核心任务能完整完成）、Reliability、Maintenance；不保证排名或流量。
- **核心准入门槛**（来源：https://platform.muse.ai/docs 第 1–2 节）：
  - 1.1 必须能在用户视角下完成任务；若支持预订/购买/排期，应覆盖搜索、可用性、价格与条款、授权、结账、确认，以及状态查询、变更、取消、退货、退款；支持访客结账；保留进度让 Muse 恢复；"Sending the user to finish the entire checkout does not meet the completion requirement."
  - 1.2 必须比浏览器体验更有价值（更好的信息、账号访问、更可靠的动作或更少步骤）；只读 Connector 在信息本身就是结果时可合格；仅包装公开页面或链接列表不合格。官方明确 "Muse can already browse websites."
  - 示例用例 Cedar Stays（虚构）演示搜索、价格、预订、失败、后续操作的正确/错误做法。
- **条款要点**（来源：https://platform.muse.ai/terms ）：
  - 提交后 Meta 可自行决定审核、测试、批准、拒绝或要求修改；批准不豁免持续合规；可随时重新审核。
  - **No Exclusivity**：不授予排他权，Meta 可集成竞争服务，并可随时拒绝/暂停/禁用/移除 Connector。
  - 地理可用性受法律与 Trade Controls 限制。
  - 功能变更、目的/范围/数据处理材料的重大变化需重新提交审核。
  - 开发者需监控平台/邮件通信并保持联系信息准确；需提供用户支持渠道。
  - 数据处理：目的限制、最小化、安全措施、事件通知、隐私政策、数据保留与删除；Meta 与开发者就相关 User Data 各自作为独立控制者。
- **政策要点**（来源：https://platform.muse.ai/policies ）：
  - Prohibited Practices：欺骗行为、越权/超范围、数据滥用（含抓取、画像、再识别、监控、出售数据）、平台与安全滥用（含隐藏指令、prompt injection、绕过审批、逆向工程、转售接口/凭据、数据抽取等）。
  - Prohibited Content and Conduct：成人内容、群发消息、临床活动、欺诈、非法歧视、危害性活动、CSAM、非自愿私密影像、骚扰、识别他人、面向未成年人、真钱赌博、无照专业服务、学生记录、武器等。
  - **Maintaining Access**：不干扰 Muse/其他 Meta 产品/用户；响应审核、监控、审计与信息请求；不得绕过执法；"Unused access may be removed after 28 days."（未使用权限 28 天后可能被移除）。

### 1.5 Connector 在消费者侧的呈现

- 用户可通过直接对 Muse 说 "Connect my Gmail" 或进入 Settings → Connectors 连接；连接时阅读信息、Continue 授权并完成额外登录。来源：https://www.meta.com/help/superintelligence/1687253048996149/
- 有些 Connector 可以主动向 Muse 推送信息（例如日历变化、新邮件）；Muse 会标识这类 Connector；用户可以随时在 Settings 管理是否读取新邮件。来源：同上。
- 断开连接会停止数据交换，但过去用于任务的信息可能仍留在 Muse 记忆与会话历史中；用户可要求 Muse forget。来源：同上。
- 一些 Meta 产品 Connector（Facebook、Instagram、Threads）在同一 Accounts Center 下会自动连接，无需额外设置。来源：同上。

---

## 2. Poppy（Personal Agent Protocol，个人代理协议）

### 2.1 背景与归属

- Poppy 是面向"个人代理（Personal Agent）代表一个用户与公司（Company）协作"的开放协议，覆盖发现、身份、账号访问，以及通过 API、网页浏览、与公司自有 Agent 对话进行的交互。来源：https://personalagentprotocol.org/ （首页）与 https://personalagentprotocol.org/docs/1.0/spec
- 首次公告：Sierra 博客称 "an open standard **Meta and Sierra are developing** along with industry partners at Genesys, Instinct, Rocket, Shopify, Stripe, and Walmart"。来源：https://sierra.ai/blog/introducing-personal-agent-protocol
- 1.0 发布时，Meta 的 muse.ai 博客以第一人称说 "We're publishing the first version of the Personal Agent Protocol ('Poppy')... We're developing Poppy along with industry partners at Sierra, Genesys, NiCE, Decagon, Rocket, Shopify, Stripe, and Walmart, as well as additional design partners..."。来源：https://muse.ai/blog/poppy-personal-agent-protocol
- Sierra 的 1.0 发布博客标题与正文称 "Releasing Personal Agent Protocol 1.0" / "Poppy is now on for everyone who uses Muse, Meta's AI agent, which automatically looks for Poppy first on every site it visits."，并列出 Mercury、Synchrony、Turkish Airlines 等已上线伙伴。来源：https://sierra.ai/blog/releasing-poppy
- 第三方 TNW 报道称 "Sierra has released version 1.0 of Personal Agent Protocol"，并称 Sierra 与 Meta 于 10 月首次公布 Poppy、Muse 现在访问每个网站时先找 Poppy。这属于第三方交叉印证：https://thenextweb.com/news/sierra-poppy-1-0-shopify-meta-muse-personal-agents
- 版本状态：spec 1.0 页面自述 "It's 0.4 with the fixes implementers needed"；implementation kit 也说明 "The spec is a draft."（来源：https://personalagentprotocol.org/docs/1.0/spec 、https://personalagentprotocol.org/kit/company ）。TNW 也指出 1.0 仍标为 draft、未来可能有不兼容变更。站点同时存在 "Draft 1.1 specification（in progress，not yet ready to build against）"。来源：https://personalagentprotocol.org/llms.txt

### 2.2 设计目标与原则

来源：https://personalagentprotocol.org/ 与 https://personalagentprotocol.org/docs/introduction

- 解决"全有或全无"困境：今天公司要么封禁代理，要么代理作为人登录后拥有全部权限；双方都浪费精力在检测与规避上。Poppy 要在两极之间提供可选择的权限梯度（例如：封禁 → 搜索房间 → 登录后查看预订 → 用户批准后预订 → 完全访问）。
- 设计原则：
  1. **Built on existing standards**：尽量复用 OAuth、JWT、HTTPS、OpenAPI、MCP；只在没有标准处定义新内容。
  2. **Controls, not policy**：公司决定是否允许匿名代理、是否强制登录、允许哪些代理、开放哪些渠道、授予多少权限；用户决定登录方式和代理可见/可做范围。
  3. **Secure and private**：代理始终自报身份；在用户登录前，公司只知道一个不含个人信息的、跨公司不同但稳定可识别的 User ID；公司可选登录方式，访问受授权范围限制且可撤销。
  4. **Progressive adoption**：公司可只从网站、API 或自有 Agent 之一开始，逐步扩展，不必重建既有系统。
  5. **Extensible**：发现、身份、API、对话都可扩展；现有扩展已支持操作前精确条款确认、消息中的链接与披露、通过 UCP 结账。
- 目标："让协议覆盖公司与个人代理能共同做的所有事，使每一方实现一次即可与所有支持方协作。"

### 2.3 核心能力与使用场景

- 协议官方举出的三类日常任务：**购物、获取答案、管理预订**（Meta 博客表述为 "help customers shop, get answers, and manage bookings"）。来源：https://muse.ai/blog/poppy-personal-agent-protocol
- homepage 的示例任务：用个人代理 "Atlas" 向 Manzanita Supply 退回/换货（读取 poppy.json → 找到 company agent → 用户在其页面登录 → 通过 Operations v3 让公司请求用户批准换货）。来源：https://personalagentprotocol.org/
- 各渠道示例：
  - 网站浏览（同一 Session 内浏览，登录态浏览需要单独 scope，公司可要求代理不浏览）：见 2.4。
  - API / MCP / 公司 Agent 对话：公司自行选择暴露哪些渠道。
  - 支付/结账：UCP 扩展，Shopify 联合撰写。来源：https://sierra.ai/blog/releasing-poppy
- 首批合作商家/生态（Meta 博客点名的 "first to put Poppy to work with Muse"）：来源：https://muse.ai/blog/poppy-personal-agent-protocol
  - **BYLT.**：之后 Muse 可直接与其基于 Meta Business Agent 构建的 agent 对话，用于找商品、答疑、查库存、加购物车。
  - **Mercury**：Muse 通过 Sierra 与 Mercury 连接，管理财务——查看商业/个人账户余额与交易、消费分类、发起付款或转账等（Mercury 非银行，银行服务由其 FDIC 保险合作银行提供）。
  - **Hertz**：Muse 将在 Hertz 与 Decagon 的 Personal Agent Gateway 试点中查询、修改、延长租车预订。
  - 此外 "many other businesses and partners" 参与协议设计与客户服务探索。
- 1.0 发布时已上线的业务（Sierra 博客）：来源：https://sierra.ai/blog/releasing-poppy
  - **Mercury**：查余额、看交易、分类消费、维护预算/收据，发起付款/转账需走账户批准策略。
  - **Synchrony**：探索在代理购物中结合可负担性与 Synchrony 优惠/融资产品，覆盖其 500,000+ 商户网点。
  - **Turkish Airlines**：代理可查票价、航班状态、中途停留、按预订号和姓氏调取预订；Miles&Smiles 会员可让代理找商务舱升舱、用户批准后支付；正在推进"不离开对话即可完成购买"。
- 设计伙伴规模：
  - 初始（公告时）：Meta、Sierra、Genesys、Instinct、NiCE、Rocket、Shopify、Stripe、Walmart（Sierra 公告列举为 Meta、Genesys、Instinct、Rocket、Shopify、Stripe、Walmart，正文另提 Instinct）。来源：https://sierra.ai/blog/introducing-personal-agent-protocol 、https://sierra.ai/blog/releasing-poppy
  - 1.0 时：新增 64 家，总数 **100+**；Sierra 博客点名包括 Acuity Scheduling、Affirm、Aflac、Agoda、Aircall、Akoya、Aviva、Banco Sabadell、Braze、Browserbase、Checkout.com、Cisco、Cover Genius、Creditas、Crunch Fitness、Cue、Delta Air Lines、Descope、EarnIn、Five9、Freshworks、Fullstory、Gen Digital、Global Payments、GoFundMe、GoodRx、Guardian、HealthEx、HelloFresh、Hyatt、Infoblox、Intuit、Kernel、Kin Insurance、Lemonade、Liberty Global、Manus、Mercury、Navy Federal Credit Union、Neptune Flood、Ora、Persona、Pindrop、Ping Identity、Profound、Prosus、Remitly、Runlayer、Salesforce（Fin、Commerce Cloud、Agentforce）、ShipStation Global、Socure、SoFi、Squarespace、Symphony by Wix、The Knot、The Zebra、Travelers、Turkish Airlines、Twilio、Vercel、Wayfair、Wix、WorkOS、Zoom 等。来源：https://sierra.ai/blog/releasing-poppy
  - 协议站点的 design partners 列表更全，页面列出：1Password、Adyen、Affirm、Aflac、Agoda、Aircall、Akoya、Atomic、Aviva、Banco Sabadell、Bank of America、BBVA、Braze、Browserbase、Checkout.com、Chime、Cigna、Cisco、Cloudflare、Comcast、Cover Genius、Creditas、Crunch Fitness、Cue、Delta Air Lines、Descope、DIRECTV、EarnIn、ElevenLabs、Five9、FOX、Freshworks、Fullstory、Gap Inc.、GEICO、Gen Digital、Genesys、Global Payments、GoFundMe、GoodRx、Guardian、HealthEx、HelloFresh、Hertz、Hyatt、Infoblox、Insurify、Intuit、Kernel、Kin Insurance、Klaviyo、Lemonade、Liberty Global、Liberty Mutual、Manus、Mastercard、Mercury、Meta、Navy Federal Credit Union、Neptune Flood、NiCE、Nordstrom、Notion、Okta、OneSignal、OpenAI、Ora、PayPal/Venmo、Persona、Pindrop、Ping Identity、Plaid、Profound、Prosus、Remitly、Rocket、Runlayer、Salesforce（Fin/Commerce Cloud/Agentforce）、Shopify、Sierra、SiriusXM、Socure、SoFi、Stripe、Symphony、Synchrony、Target、The Knot、The Zebra、Travelers、Turkish Airlines、Twilio、United Airlines、Visa、Walmart、Wayfair、Wells Fargo、Wix、WorkOS、Zapier、Zendesk、Zoom。来源：https://personalagentprotocol.org/docs/introduction
  - ⚠️ 注意：design partner 名单 ≠ 已上线集成；已上线案例应以 Sierra/Meta 博客明确点名者为准。

### 2.4 技术机制（依据 spec 1.0 与 introduction）

来源：https://personalagentprotocol.org/docs/1.0/spec 、https://personalagentprotocol.org/docs/introduction

**协议分层（spec 1.1 表格）**：
1. **Discovery**：公司发布 `poppy.json` 和至少一个 channel；账号访问使用标准 OAuth metadata。
2. **Operator recognition**：让既有 bot 防御能认证 operator；推荐使用 Web Bot Auth 签名，以便与现有防御兼容；边缘也可直接验证 delegated Session JWT。
3. **Sessions**：识别 Personal Agent 与化名 User，并在渠道间关联活动；代理在每次 API / 对话请求上发送 `Poppy-Session` JWT 头。
4. **Account access**：标准 OAuth，带 Poppy 的选项（4.8）；纯未登录交互不需要 OAuth server。
5. **Interaction channels**：API、浏览网站、与 Company Agent 对话（含转人工）。
6. **Task coverage and extensions**：沟通不支持的任务、收集反馈，并增加操作批准等能力。

**关键机制细节**：
- **Discovery**：公司必须在 `https://{domain}/.well-known/poppy.json` 以 HTTPS 发布；允许 HTTPS 重定向，但最终 URL 路径必须恰为 `/.well-known/poppy.json` 且无查询串。`poppy.json` 只代表最终提供它的 host；使用前需校验 `organization.domain` 与 host 一致；若有 OAuth issuer，还需 issuer 的 `protected_resources` 列出该域名。来源：spec 第 3 节。
- **poppy.json 字段**：`protocol_version` 必填（"1.0"）；示例包含 `organization`（name、domain、logo_uri）、`auth`（scopes 等）、`apis`（如 `{type:"openapi", url, description}`、`{type:"mcp", url, description}`），以及至少一个 channel（`agent`、`apis`、`web` 之一）。字段表说明 `protocol_version` 必填，`supported_versions` 可选。来源：spec 第 3.1 节（https://personalagentprotocol.org/docs/1.0/spec ）
- **版本协商**：`supported_versions` 可让同一公司同时服务多版本；从 1.0 起 minor 版本向后兼容；请求头 `Poppy-Version` 声明版本；不兼容时返回 `version_unsupported`。来源：spec 第 3.4 节。
- **OAuth**：Personal Agent 作为 confidential OAuth client；支持 **Direct Sign-In**（用户在公司的页面上登录并批准）与 **Device Sign-In**（用户在任何设备上打开公司页面，用代理显示链接与码登录）。来源：spec 第 2、4 节。
- **两套身份分离**：
  - **User ID**：个人代理分配给"一个用户在一个公司"的稳定、不透明、按公司隔离的成对假名（pairwise subject identifier），未登录时公司也借此识别回访用户。
  - **Session**：一个用户通过一个代理在一个公司的一次活动，跨网页、API、对话；初始为 signed out，带 access token 时 signed in。
  - **Session header**：每个请求带 `Poppy-Session` JWT，内含 Session 与 User ID；由代理用短期 **delegated key** 签名，delegation 由代理 `jwks_uri` 中的密钥背书。来源：spec 第 2、5 节。
- **统一 Session 跨接口**：一次 Session 贯穿 API 调用、对话与网页浏览；登录后会加上 access token，并在授权 scopes 内持续有效，直到过期或用户/公司撤销。来源：https://personalagentprotocol.org/ （首页 building blocks）与 spec 第 5 节。
- **网页访问（Web / browser join）**：代理可在同一 Session 内浏览公司网站；浏览器从公司获取一次性 code，由代理用 Session 头授权，公司再设置自己的 cookie，从而在每页识别用户；登录态浏览需单独 scope，公司可要求代理不浏览。来源：https://personalagentprotocol.org/ 与 spec 第 6 节。
- **接口谱系**：公司可选 OpenAPI、MCP 或网页，外加可选 Company Agent；每个 API 保留自己的 schema。来源：https://personalagentprotocol.org/
- **对话**：代理可代表用户与公司对话，或让用户直接与之对话；使用文本 + 结构化数据；双方声明说话者是人还是 AI，便于对话适配；支持转人工。来源：https://personalagentprotocol.org/ 与 spec 第 8 节。
- **任务覆盖与反馈**：代理找不到协议任务路径时，协议定义任务上报/反馈机制（spec 第 9 节 Task coverage）。来源：https://personalagentprotocol.org/docs/1.0/spec
- **扩展（Extensions）**：来源：https://personalagentprotocol.org/docs/1.0/extensions.md 与 https://personalagentprotocol.org/llms.txt
  - **Operations**：公司在执行动作前请求代理确认，批准绑定精确条款、防重复执行。
  - **Links**：公司消息携带可展示的网页链接。
  - **Disclosures**：区分过敏原/监管警告等提示性内容。
  - **Browser Control**：公司标记某些步骤需用户亲自操作（如值机），代理把浏览器控制权交给用户。
  - **Mediated Sign-In**：过渡性方案，允许代理用用户给它的凭据在不支持 OAuth 登录的公司登录。
  - **UCP**：与 Universal Commerce Protocol 对接——Poppy 负责发现与登录，购物本身走 UCP；Shopify 联合撰写 commerce 扩展。来源：https://sierra.ai/blog/releasing-poppy
  - RFC 中还有 **Assertion Sign-In**（用信任 issuer 的 ID-JAG 断言免公司登录页登录）。来源：https://personalagentprotocol.org/llms.txt
- **路线图**：Signed approvals、Payments、Push notifications、Delegated sign-in、Attachments、Self-hosted personal agents、Drop Mediated Sign-In。来源：https://personalagentprotocol.org/docs/introduction

### 2.5 公司实施套件（Company implementation kit）

来源：https://personalagentprotocol.org/kit/company

- 套件包含两部分：
  1. `implement-personal-agent-protocol`：给 coding agent 的 skill（从 GitHub 仓库 `skills/implement-personal-agent-protocol` 安装，或通过 Claude plugin marketplace 安装）；
  2. **validator**：命令行工具，充当测试 Personal Agent，对部署报告满足哪些要求（Node 22.18+，无依赖；需要 HTTPS 可达环境与一个可控的 HTTPS URL 托管测试代理公开文件）。
- 五步工作流：**Survey → Design → Build → Verify → Report**，工作文件保存在仓库 `plan/`；Design 需用户批准后才开始 Build。
- 里程碑：
  - **Foundation**：poppy.json、protected resource 与 OAuth server metadata、验证 Personal Agent 与 Session 头、未登录 Session、错误（spec 3, 4.1, 5.1–5.3, 5.6）。
  - **Interfaces**：OpenAPI、MCP、对话、网页浏览（先未登录）（spec 6–9）。
  - **Sign-in**：选定登录类型、refresh/access token、登出、scope 强制、账号设置。
  - **Extensions**：可选，按设计实现。
- "A Company that offers only its website stops after publishing `poppy.json` without `auth`."——纯网站方案可只发布 poppy.json。
- 套件只覆盖公司侧，不包含构建 Personal Agent。
- 参考架构示意：CDN 追加 poppy.json 与 protected resource metadata；IdP 增加 Personal Agent 登录（验证 client assertion、普通 OAuth token）；API gateway 验证 `Poppy-Session` 头与 access token；Web 增加 browser session endpoint；Conversation endpoint 连接支持平台/公司 Agent；新增 Session 记录表。
- 反馈机制：skill 把 spec/kit 问题写入 `plan/feedback.md`，`report` 生成 implementation report（GitHub issue 模板），不会自动发送；validator 检查项输出有 "Disagree?" 链接。来源：同上。

### 2.6 Poppy 与 Muse / 企业生态的关系

- **Muse 是首个支持 Poppy 的个人代理**："Muse is the first personal agent to support Poppy"。来源：https://muse.ai/blog/poppy-personal-agent-protocol
- **Muse 在每个站点先找 Poppy**："Poppy is now on for everyone who uses Muse, Meta's AI agent, which automatically looks for Poppy first on every site it visits." 来源：https://sierra.ai/blog/releasing-poppy
- **Meta verified connectors**：Meta 博客称 "Meta verified connectors will be reviewed for functional, security, and legal requirements, and complete end to end testing: apply at platform.muse.ai if you have an agent-ready surface like APIs/MCPs."——即 Poppy 协议实现本身开放自助，但若要做成 Meta 审核的 Connector 并进入 Muse 目录，需要走 platform.muse.ai 审核。来源：https://muse.ai/blog/poppy-personal-agent-protocol
- **Shopify**：对平台所有商户默认开启 Poppy；每个 Shopify 商店默认支持 UCP；Shopify 商店无需额外实现——代理到来时 Poppy 处理身份与许可，UCP 处理购物车与结账。来源：https://sierra.ai/blog/releasing-poppy
- **开放实现面**：任何企业可按自身网站、现有 API 或自有 Agent 实现 Poppy；技术说明开放获取，kit 提供规划、构建、测试支持。来源：https://muse.ai/blog/poppy-personal-agent-protocol

---

## 3. Muse 与底层模型及开发者工具链的关系

### 3.1 模型家族（Meta Model API 上的产品线）

dev.meta.ai 的模型总览列出九条模型线（来源：https://dev.meta.ai/docs/models 、https://dev.meta.ai/docs/overview）：

| 模型 | 定位 |
|---|---|
| **Muse Wonder** (`muse-wonder-1.0`) | Meta 最强模型，面向复杂软件工程与长时程 agentic 工作；跨仓库多文件修改并验证，可规划、委派子代理、并行工具调用、从错误恢复；1M context；**in preview**；另有 **Muse Wonder Full** 仅 Muse Code 订阅提供。 |
| **Muse Spark** (`muse-spark-1.3/1.2/1.1`) | 面向大规模 agentic 与 coding 工作：多步工具循环、软件工程助手、长上下文推理；多模态输入（文本、图像、视频、音频、PDF），输出文本；1M context；1.3 为推荐版本。 |
| **Muse Ember** (`muse-ember-1.1/1.0`) | 高效执行模型，适合高频重复工作：子代理任务、工具调用、路由、批处理图像/文件/记录；与 Muse Spark 相同请求体、更低单价；1M context。 |
| **Muse Image** (`muse-image-2.0/1.0`) | 图像生成与编辑；1.0 具备 agentic 能力（可搜索网页参考、运行代码布局）。 |
| **Muse Video** (`muse-video-2.0`) | 生成带音频的视频、续写、编辑。 |
| **Muse Voice Transcribe** (`muse-voice-transcribe-1.0`) | 语音转文本；流式/文件；说话人分离、端点检测、关键词偏置、25 种语言；不支持词级时间戳与语音合成。 |
| **Muse Realtime Voice** (`muse-realtime-voice-1.0`) | 语音到语音；WebSocket；11 种语言；可把推理/工具调用委派给自有 agent 或 Muse 模型。 |
| **SAM 3.1** (`sam-3.1`) | 开放权重分割模型（Meta），通过 Model API 提供。 |
| **Muse Spark Open** | Muse Spark 的开放权重版本：816B 参数 MoE、42B 激活，多模态输入文本输出；可下载 BF16/NVFP4 权重，用 SGLang/vLLM/TensorRT-LLM/llama.cpp 自托管或托管推理商；不在 Model API 上。 |
| **Muse Glimmer** | 开放权重多模态模型，从 Muse Spark 蒸馏，面向本地/边缘；Apache 2.0；vLLM/SGLang/llama.cpp/ExecuTorch。 |

- 说明：官方概览标题把模型线概括为 Muse Wonder、Muse Spark、Muse Ember、Muse Image、Muse Voice Transcribe、Muse Realtime Voice、SAM、Muse Spark Open、Muse Glimmer（Muse Video 在模型总览页单列，概览页也提到 "Muse Video 2" 用于 Muse Code 视频生成）。来源：https://dev.meta.ai/docs/overview 、https://dev.meta.ai/docs/models

### 3.2 Muse（个人代理）与模型的关系

- **Muse 个人代理**是消费者产品，运行在用户专属的 **Muse Secure VM**（隔离 Linux 云电脑，带完整浏览器）里；客户端（iOS、Android、Web）通过安全传输层直接连接 VM。来源：https://muse.ai/ 、https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
- 安全博客明确："We trained our model with a specific focus on ... zero-shot tool calling using CLIs and skills, long context, long-trajectory instruction following with inherent awareness of prompt injection, and multi-agent coordination."；"Muse Spark 1.3 is close to SOTA" 在 prompt injection 抵抗方面。来源：https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
- **Muse Spark 1.3 驱动 Muse**：官方 Muse Spark 1.3 Evaluation Report 称 "Variants of Muse Spark 1.3 power Meta services including Meta API and Muse."；AI at Meta 发布 "Introducing Muse, your personal AI agent" 视频描述为 "powered by Muse Spark 1.3"（LinkedIn 帖 https://www.linkedin.com/posts/aiatmeta_introducing-muse-your-personal-ai-agent-activity-7503167300959793153-jHdk ）。来源：https://research.meta.ai/static/muse-spark-1-3-evaluation-report
- **Muse Wonder**：研究博客称 "Muse Wonder will soon power experiences in Muse, and will roll out first to subscribers. Muse Wonder will also power artifact generation and processes that require more intelligence. And in the future, we'll be using Muse Wonder to develop specialized models that we can bring to everyone using Muse."（发布日期 2026-10-12；属于预告，不是 Muse 当前默认模型）。来源：https://research.meta.ai/blog/muse-wonder
- 总结关系：
  - Muse 个人代理当前由 **Muse Spark 1.3** 驱动（官方 eval report）；
  - **Muse Wonder** 是更强的 frontier 模型（先从 Model API / Muse Code 提供，未来将进入 Muse 并向订阅用户优先推出，用于 artifact 生成等高智能需求）；
  - **Muse Ember** 定位高效执行/子代理与工具调用，与 Spark/Wonder 搭配；
  - **Muse Code** 是面向终端与 CI 的编码 Agent，基于 Muse Spark（及 Muse Wonder），走同一认证/模型；
  - **Meta Model API** 是推理 API，把这些底层模型卖给开发者构建自己的应用/agent。

### 3.3 Meta Model API

来源：https://dev.meta.ai/docs/overview 、https://dev.meta.ai/docs/quickstart 、https://dev.meta.ai/docs/models

- **定位**："an inference API for the latest models from Meta, including Muse Wonder and Muse Spark"；可直接调用 API 构建自有 app/agent，也可运行 Muse Code。
- **Base URL**：`https://api.meta.ai/v1`；认证为 Bearer token（`MODEL_API_KEY` / `META_API_KEY`）。
- **协议兼容**：Responses API、Chat Completions API（OpenAI 兼容）、Messages API（Anthropic 兼容）；"drop-in compatible with the OpenAI SDK, the Anthropic SDK, and OpenAI-compatible agent CLIs"——改 base URL 和 key 即可。
- **能力面**：工具调用（并行、流式工具参数、按需加载大工具集）、搜索 grounding（内联引用）、computer use（截图驱动桌面）、图像/视频/音频理解、图像与视频生成、SAM 分割、文件处理、推理强度调节、结构化输出、prompt 缓存与 token 计数。
- **Agent 指南**：Coding agents（接入 OpenCode、Codex、Claude Code）、Agent frameworks（Claude Agent SDK、OpenAI Codex app-server）。
- **价格示例**（产品页，供参考，具体以实时页面为准）：muse-wonder-1.0：1M context，$4/M input、$0.20/M cached、$20/M output；muse-spark-1.3/1.2：$1.25/M input、$0.15/M cached、$4.25/M output。来源：https://dev.meta.ai/products/meta-model-api
- **与 Muse 个人代理的边界**：Muse 个人代理本身与 Model API 是不同产品；Model API 卖的是"behind it"的底层模型，而不是 Muse 的公共 API。官方帮助/文档没有在 dev.meta.ai 中提供 Muse 个人代理 API；搜索到的第三方页面（metamuseai.site）也强调 "Muse, the personal agent, has no public API. Meta's Model API sells the models behind it"。此条建议在报告中标注为"基于官方文档范围 + 第三方整理"，避免把第三方当第一手。

### 3.4 Muse Code

来源：https://dev.meta.ai/docs/muse-code 、https://dev.meta.ai/docs/overview

- **定位**：Meta 面向终端和 CI 的 coding agent，built for Muse Spark、powered by Model API；在项目中规划、编辑、运行命令，首次运行即开启审批与 OS 沙箱。
- **与 Model API 关系**："Muse Code and the Model API are two ways to use the same model. Call the API directly when you build your own agent or app. Run Muse Code when you want a ready-made coding agent at the command line or in a pipeline."；"same models, same auth"。
- **安装**：macOS/Linux `curl -fsSL https://dev.meta.ai/install.sh | bash`；Windows PowerShell `irm https://dev.meta.ai/install.ps1 | iex`。
- **运行方式**：交互式 `muse`（TUI、斜杠命令、审批、实时状态、`/login`）或 headless `muse exec "<prompt>"`（CI，用 `META_API_KEY`）；默认模型 `muse-spark-1.2`。
- **平台**：macOS、Linux、Windows 同一代码库；Windows 用 PowerShell 替代 Bash，沙箱可能弹 UAC，语音输入与 session messaging 在 Windows 不可用。
- **能力**：Workflows（并行/分阶段 agent 协作，需构建包含 workflow engine 且 rollout 开启；非所有构建/平台可用）、Session messaging（本地 live sessions 间 handoff/评审/状态更新，macOS/Linux）、子代理、skills、hooks、MCP、headless、配置与记忆、rewind、3D 资产生成、视频生成（Muse Video 2）。
- **扩展开发**：`muse serve` 提供会话协议，`muse schema` 打印 JSON schema；TypeScript SDK `npm install @muse-code/sdk`（文档见 https://meta-models.github.io/muse-code-sdk ）。
- **订阅**：Muse Code 订阅计划可包含 Muse Wonder Full 与 Contributor mode。来源：https://dev.meta.ai/docs/overview

### 3.5 生态定位小结（按官方口径）

- **Muse 个人代理** = 面向消费者的"会做事的个人 AI 代理"，核心载体是专属 Secure VM + 浏览器 + 多端客户端 + Connectors + Skills + 自建工具。
- **Meta Model API** = 面向开发者的底层模型推理入口（Muse Spark/Wonder/Ember/Image/Video/Voice/SAM 等）。
- **Muse Code** = 面向开发者的终端/CI 编码 Agent，和 Model API 共用模型与认证。
- **Poppy** = 面向"个人代理 ↔ 企业"的开放交互协议（Sierra + Meta 共同推动，Muse 是首个支持的代理）。
- **platform.muse.ai** = 面向企业 Connector 的提交、审核、分发与政策平台（Meta 审核，目录发现与编辑推荐）。
- 四者关系：模型（Model API / Muse Code）是能力底座；Muse 个人代理是消费者入口；Poppy 让企业以开放标准接入代理；platform.muse.ai 让企业以受审核的 Connector 接入 Muse 生态。

---

## 4. 自建工具与官方/第三方 Connector 的生态边界

### 4.1 官方分层

综合官方页面，可区分四层"工具/连接"能力：

| 层级 | 定义 | 谁创建/审核 | 来源 |
|---|---|---|---|
| **Meta 内置 Connectors** | Meta 自建或与第三方服务商合作集成的 Connector，接入 Gmail、日历、Instagram、Facebook 等；每个 Connector 配有 Meta 编写和迭代的 SKILL 指令 | Meta 自建；与 provider 共同集成 | https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse 、https://www.meta.com/help/superintelligence/1687253048996149/ |
| **平台 Connectors（第三方提交）** | 开发者/企业通过 platform.muse.ai 提交、经 Meta 审核（功能、安全、法律 + 端到端测试）后进入 Muse 目录；分为 Read / Write / Sensitive write，默认 Ask on first use，敏感写每次询问 | 企业开发；Meta 审核与分类；编辑决定 featured | https://platform.muse.ai/ 、https://platform.muse.ai/docs |
| **Custom Connectors（用户让 Muse 自建）** | 用户想连的服务不在 Connector 列表时，可让 Muse 创建 Custom Connector；Muse 引导流程（可能从服务获取 API 信息），凭据存入 Secure Credentials Store；**Meta 不审核 custom connectors**，用户需自行谨慎授权 | 用户发起，Muse 生成；Meta 不审核 | https://www.meta.com/help/superintelligence/1687253048996149/ |
| **Skills（内置技能）** | Meta 开发的 Muse 内置能力（播客、图像生成、研究汇编、文档、仪表盘、浏览网页等），自动可用、无需安装；由 Meta 训练/维护 | Meta | https://www.meta.com/help/superintelligence/2797651547267109/ |

### 4.2 "Agent builds its own tools" 的官方表述

- 消费者首页："Connects to your apps and builds its own tools — Connect the apps you use daily, like email, calendar, and Instagram... If a task needs a tool that doesn't exist, your agent builds it for you." 来源：https://muse.ai/
- 设计博客："Muse has its own computer, with a file system and a terminal, so it can write its own code and build the tools a task needs." 来源：https://muse.ai/blog/how-we-designed-muse
- 安全博客："Muse can also write its own custom connectors for other services you care about if they have their own APIs or CLIs."；同时强调 "built-in connectors" 的业务逻辑通过 `privsep` 运行在 runtime cell 之外、凭据不暴露给主代理。来源：https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
- Meta 帮助中心 "Custom connectors"："If you want to connect to a service not yet available in the Connector list, you can ask Muse to create a Custom Connector... Meta doesn't review custom connectors or how they use your information, so grant access with caution and review the provider's privacy policies." 来源：https://www.meta.com/help/superintelligence/1687253048996149/
- 总结：自建工具/自定义 Connector 是 Meta 明确承认的能力路径，定位是"官方目录之外的兜底"——降低接入摩擦，但不享有 Meta 审核、目录曝光、Featured 或平台级安全背书；官方也提示用户谨慎授权。这与平台 Connector 的审核、分类、HITL 审批、政策约束形成对照。

### 4.3 生态边界与治理张力

1. **浏览器兜底 vs Connector 增值**：Muse 已能浏览网站；平台指南明确要求 Connector 必须"improve on what's possible in the browser experience"，仅包装公开页面不算合格。所以 Web 浏览是通用兜底，Connector 必须提供更好信息/账号访问/更可靠动作/更少步骤。来源：https://platform.muse.ai/docs 1.2
2. **PoPPy（企业自助） vs Connector（Meta 审核）**：
   - Poppy 允许任何企业按自身网站、API、公司 Agent 发布 `poppy.json` 自助接入；不要求先经过 Meta 审核。来源：https://muse.ai/blog/poppy-personal-agent-protocol 、https://personalagentprotocol.org/kit/company
   - 但若要以 "Meta verified connectors" 身份被审核并进入 Muse 平台目录（尤其具备 API/MCP 等 agent-ready surface），需在 platform.muse.ai 提交审核。来源：https://muse.ai/blog/poppy-personal-agent-protocol 、https://platform.muse.ai/docs
   - 换句话说：**协议层开放、平台层审核**，两条路径并行；平台审核侧重功能/安全/法律与工具分类、HITL、目录分发，Poppy 侧重企业自身声明能力与授权。
3. **Meta 自建 vs 第三方**：
   - Meta 自建 Connectors（尤其 Meta 系产品）在安全上走特殊路径（privsep、类型化参数、凭据 surrogate、Sentinel 审批、邮件 OTP/重置链接过滤等）。来源：https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
   - 平台第三方 Connector 默认受 HITL 审批保护，工具必须经 Meta 审核与分类；敏感写每次都要用户批准，且不可 Always allow。来源：https://platform.muse.ai/docs
4. **自建工具不受 Meta 审核**：Custom Connectors 由 Muse 创建、凭据进 Secure Credentials Store，但 Meta 明确不审核；其安全边界依赖用户授权与 Sentinel/网络出口/凭据隔离等系统级保护，而非内容审核。来源：https://www.meta.com/help/superintelligence/1687253048996149/ 、https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
5. **商业化与支付边界**：Muse 浏览器购物使用 Stripe Link（Shop Pay 即将推出），单次使用虚拟卡号、与商户/金额/有效期绑定、每次 HITL 批准；平台侧与 Stripe 合作通过 Link 简化收款；PoPpy 的 commerce 扩展（Shopify 共同撰写）与 UCP 负责代理购物结账路径。来源：https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse 、https://platform.muse.ai/ 、https://sierra.ai/blog/releasing-poppy
6. **开发者工具链边界**：Model API（给自建 agent/应用）+ Muse Code（终端/CI 编码 agent）+ SDK（`@muse-code/sdk`）构成开发者侧工具链；Muse 个人代理的消费者侧工具扩展则通过 Connectors / Skills / Custom Connectors / Poppy 进入，二者目前是分开的入口（dev.meta.ai 卖模型与编码代理，platform.muse.ai 管消费者代理 Connector，personalagentprotocol.org 管企业↔代理协议）。来源：https://dev.meta.ai/docs/overview 、https://platform.muse.ai/ 、https://personalagentprotocol.org/

---

## 5. 关键时间线（仅列来源明确支持者）

- **2026-04-08**：Muse Spark 首次发布（Meta Superintelligence Labs，首款 Muse 家族模型，natively multimodal reasoning model，支持 tool-use、visual chain of thought、multi-agent orchestration；开放私有 API 预览）。来源：https://ai.meta.com/blog/introducing-muse-spark-msl/
- **2026-07-09**：Muse Spark 1.1 发布。来源：搜索结果来自 https://ai.meta.com/blog/introducing-muse-spark-meta-model-api/
- **2026-09-02**：Muse Spark 1.3 发布（含 Muse Code 与 Meta Model API 可用信息；官方 eval report 说明其变体驱动 Meta API 与 Muse）。来源：https://research.meta.ai/blog/introducing-muse-spark-1-3 、https://research.meta.ai/static/muse-spark-1-3-evaluation-report
- **2026-09-08**：Muse 个人代理在美国发布（安全博客、设计博客发布日期）。来源：https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse 、https://muse.ai/blog/how-we-designed-muse
- **2026-10 月**：Sierra 与 Meta 首次公布 Personal Agent Protocol；10/9 发布 0.1 草案及 35 家新设计伙伴（Sierra 博客 update 链接）。来源：https://sierra.ai/blog/introducing-personal-agent-protocol 、https://sierra.ai/blog/releasing-poppy
- **2026-10-12**：Muse Wonder / Muse Wonder Full 发布，通过 Meta Model API 与 Muse Code 提供；Muse Wonder Full 仅 Muse Code 订阅者；预告未来将进入 Muse。来源：https://research.meta.ai/blog/muse-wonder
- **2026-10-24 / 11-04 / 11-10**：Poppy 0.2 / 0.3 / 0.4 冻结。来源：https://personalagentprotocol.org/llms.txt
- **2026-11-13**：Poppy 1.0 发布；Shopify 对全部商户启用；Muse 全员默认先找 Poppy；Mercury、Synchrony、Turkish Airlines 上线；64 家新伙伴，总数 100+。来源：https://sierra.ai/blog/releasing-poppy 、https://thenextweb.com/news/sierra-poppy-1-0-shopify-meta-muse-personal-agents （日期）
- **2026-12-01**：Muse Connector Terms 与 Muse Connector Policies 生效。来源：https://platform.muse.ai/terms 、https://platform.muse.ai/policies
- **2026-12-07**：Muse 在欧盟上线（第三方 NeuralTrust 称；元来源未直接读取，仅记录，建议不作为核心事实）。来源：https://neuraltrust.ai/blog/meta-muse
- **2026-12-18**：本次调研日期；Meta 模型 API 页面显示最新 Muse Spark 1.3，Muse Wonder 仍为 preview。

---

## 6. 待核实项 / 信息缺口（不编造）

1. **platform.muse.ai 的登录/门户细节**：首页只显示三步与提交入口；具体提交表单字段、后台截图、审核 SLA、是否支持 sandbox 测试环境等未在首屏读取到完整页面；指南提到门户有 submission status 与 tool annotation（coming soon），但未读到门户内部页面。
2. **PoPpy 与 platform.muse.ai 的 Connector 审核是否互通**：Meta 博客说 "Meta verified connectors will be reviewed..." 并指向 platform.muse.ai，但没有明确说明 Poppy 实现的 `poppy.json` 与平台 Connector 的注册是否为同一条数据流，或审核是否重复。
3. **Muse 个人代理是否有公共 API**：dev.meta.ai 提供的是 Model API（模型推理）与 Muse Code；未在官方文档读到 Muse 个人代理的公共 API。建议在报告中表述为"未发现官方提供的 Muse 个人代理 API；Model API 仅提供底层模型"。
4. **Muse Wonder 进入 Muse 的时间与范围**：研究博客只说 "will soon power experiences in Muse, and will roll out first to subscribers"；截至调研日未见正式上线公告/help center 说明。
5. **Poppy 的采用率/实际流量数据**：Sierra 与 Meta 博客未给出 Poppy 调用量、Connector 数量或审核通过率；仅有 design partner 数量与若干上线用例。
6. **Custom Connector 的技术细节**：帮助中心只说明由 Muse 引导、凭据存 Secure Credentials Store、Meta 不审核；未公开其底层规范（是否也用 MCP、如何声明权限等）。
7. **平台 Connector 的目录形态**：官方说审核通过后 "users will be able to find your connector in Muse"、"Settings > Connectors"，但未读到公开网页目录（directory 可能仅在 Muse 应用内）。
8. **TNW / 第三方报道的口径差异**：TNW 称 "Sierra has released Poppy 1.0"；Meta 博客以 "We" 口吻发布。建议在报告中写"由 Meta 与 Sierra 共同发起，1.0 由 Sierra 与 Meta 同步发布/宣发"，并附双方一手 URL。
9. **Poppy "Payments" 在路线图中 vs UCP commerce 扩展已存在**：路线图列 Payments，扩展已有 UCP（Shopify 联合撰写）与 Operations；需区分"核心协议内置支付"与"通过 UCP 扩展处理结账"的边界。

---

## 7. 一手来源索引

- Muse Platform 首页：https://platform.muse.ai/
- Muse Connector Guidelines：https://platform.muse.ai/docs
- Muse Connector Terms：https://platform.muse.ai/terms
- Muse Connector Policies：https://platform.muse.ai/policies
- Muse 个人代理主站：https://muse.ai/
- Muse Poppy 博客：https://muse.ai/blog/poppy-personal-agent-protocol
- Muse 安全博客：https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
- Muse 设计博客：https://muse.ai/blog/how-we-designed-muse
- Meta Help Center — How Muse works with Connectors：https://www.meta.com/help/superintelligence/1687253048996149/
- Meta Help Center — How Muse works with skills：https://www.meta.com/help/superintelligence/2797651547267109/
- Ai at Meta — Muse 产品页：https://ai.meta.com/muse/
- Poppy 官网：https://personalagentprotocol.org/
- Poppy Introduction：https://personalagentprotocol.org/docs/introduction
- Poppy Specification 1.0：https://personalagentprotocol.org/docs/1.0/spec
- Poppy Extensions：https://personalagentprotocol.org/docs/1.0/extensions.md
- Poppy Company implementation kit：https://personalagentprotocol.org/kit/company
- Poppy GitHub 仓库：https://github.com/personal-agent-protocol/personal-agent-protocol
- Poppy llms.txt（文档索引）：https://personalagentprotocol.org/llms.txt
- Sierra — Introducing Personal Agent Protocol：https://sierra.ai/blog/introducing-personal-agent-protocol
- Sierra — Releasing Personal Agent Protocol 1.0：https://sierra.ai/blog/releasing-poppy
- Meta Model API 概览（含 Muse Code）：https://dev.meta.ai/docs/overview
- Meta Model API 模型总览：https://dev.meta.ai/docs/models
- Meta Model API 快速开始：https://dev.meta.ai/docs/quickstart
- Meta Model API 产品/价格页：https://dev.meta.ai/products/meta-model-api
- Muse Code 文档：https://dev.meta.ai/docs/muse-code
- Muse Wonder 研究博客：https://research.meta.ai/blog/muse-wonder
- Muse Spark 初代博客：https://ai.meta.com/blog/introducing-muse-spark-msl/
- Muse Spark 1.3 博客：https://research.meta.ai/blog/introducing-muse-spark-1-3
- Muse Spark 1.3 评估报告：https://research.meta.ai/static/muse-spark-1-3-evaluation-report
- 第三方交叉印证：
  - TNW（Poppy 1.0 / 日期 / Shopify / 100+ 伙伴）：https://thenextweb.com/news/sierra-poppy-1-0-shopify-meta-muse-personal-agents
  - AP（Muse 发布）：https://apnews.com/article/meta-muse-ai-agent-3a4572eb4cf4e95d8a0dfdad6e6ca065
  - Reuters（Muse 发布）：https://www.reuters.com/business/meta-launches-ai-agent-that-can-access-other-apps-send-emails-make-payments-2026-09-08/
