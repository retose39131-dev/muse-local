# Meta Muse（muse.ai）产品与页面架构调研

> 调研日期：2026-12-18。以下内容均以 muse.ai 官方页面与可核实的一手/第三方来源为准；抓取时 muse.ai 页面构建时间为 2026-12-17（页面元数据 commitTime=2026-12-17），因此反映的是该时点的公开版本。未能抓取到的内容（如需要 JavaScript 渲染的法律条款正文）只记录路由存在，不臆测条款内容。

---

## 1. 域名背景与 muse.ai 的历史变迁

### 1.1 当前 muse.ai 是什么

`muse.ai` 现在是 **Meta 的个人 AI Agent 产品「Muse」的官网**：首页标题为 “Muse — Your Personal AI Agent from Meta”，页面版权署名为 “© Meta 2026”。
- 来源：<https://muse.ai/>（`<title>` 与页脚）

Meta 官方对产品的定位：Muse 是一个可以替用户「真正去做事」的个人 AI Agent，用户给出目标或任务后，它负责完成；可通过移动端、桌面端或直接在 WhatsApp 中聊天（文字或语音模式）。
- 来源：<https://muse.ai/>；Meta AI 官方产品页 <https://ai.meta.com/muse/>

### 1.2 原 muse.ai 视频托管平台 → Skiv

`muse.ai` 域名此前属于一个独立视频托管/搜索平台（2018 年起持续建设）。2026 年 3 月，该平台正式更名为 **Skiv**，站点迁至 `skiv.com`：
- 更名公告（2026-03-03，作者 Tomás Thor Palmeirim）：原文称 “We have been building muse.ai since 2018. The product has grown beyond the old name, so the site and product now share the Skiv name.”，用户视频、合集、嵌入、API key 和账号保持不变，仅需把嵌入 URL 从 `muse.ai` 改为 `skiv.com`，迁移截止期为 2026-03-10。
  - 来源：<https://skiv.com/blog/muse-ai-is-now-skiv>
- 迁移指南（2026-03-05）：将 URL 中的 `muse.ai` 全局替换为 `skiv.com`；原有 class 名、JS 对象、ID、配置项、`data-` 属性、查询参数、API 响应、域名限制与 CSS 定制保持兼容（示例代码中的播放器对象已写作 `SkivPlayer`；WordPress 旧插件需升级到 0.6.0 以上，旧插件已 EOL）。
  - 来源：<https://skiv.com/blog/migration-guide>
- 旧站历史定位可侧证：2022 年站点信息抓取显示其关键词为 “Next-gen Video Hosting / Embed Player / Search Inside / AI / Monetize / Subscriptions / Marketplace”。
  - 来源（第三方归档抓取）：<https://gethpinfo.com/showdomain/muse.ai.html>
- Dealroom 公司条目显示该视频公司为 “Muse.ai”，官网已指向 `skiv.com`，2018 年成立。
  - 来源（第三方）：<https://app.dealroom.co/companies/muse_ai>

### 1.3 Meta Muse 接手 vacated 域名的时间线

- Meta 官方博客最早两篇 Muse 发布文章均标注 **2026-09-08**（《How We Designed Muse》与《How We Built Safety Into Muse》），并新增长文于 2026-11-02、2026-11-13。
  - 来源：<https://muse.ai/blog>
- 第三方报道（2026-09-16）称：muse.ai 原属独立视频公司，该公司于 2026-03-03 改名 Skiv 后空出域名，Meta 后来取得该域名用于其个人 AI Agent，并于 2026-09-08 上线；该报道也提醒不要与 Microsoft Muse（无关的游戏研究模型）混淆。
  - 来源（第三方，非 Meta 官方声明）：<https://www.getaiperks.com/en/ai/meta-muse-vs-muse-ai-skiv>
- 注意：Meta 官方页面本身未叙述域名获取过程；「Meta 在 Skiv 迁出后取得该域名」属于第三方报道信息，官方发布时间 2026-09-08 可作旁证。

---

## 2. 站点导航结构与所有公开路由清单

### 2.1 从 sitemap.xml 确认的全部公开页面路由（共 11 个）

抓取 `https://muse.ai/sitemap.xml` 得到以下 `loc`：

| 分类 | 路由 | 页面标题 / 角色 |
| --- | --- | --- |
| 个人版首页 | `/` | Muse — Your Personal AI Agent from Meta；产品总览与登录/注册入口 |
| 企业/小微企业版 | `/business` | Muse for Small Business: Build Your Company with Meta AI；小微企业落地页 |
| 安全与隐私 | `/security-and-privacy` | Muse Keeps Your Data Safe: Security & Privacy By Design；信任说明页（首页与商业页均有链接） |
| 支持 | `/support` | Support；在线表单联系支持团队 |
| 博客首页 | `/blog` | Blog — Muse；文章列表 |
| 博客文章 | `/blog/how-we-designed-muse` | How We Designed Muse（2026-09-08，Mona Sarantakos with Christine Awad） |
| 博客文章 | `/blog/security-and-safety-for-ai-agents-our-approach-with-muse` | How We Built Safety Into Muse（2026-09-08，Tarek Sheasha） |
| 博客文章 | `/blog/securing-muse` | Securing Muse: More Than $1 Million in Bug Bounties Paid Out（2026-11-02，David Singleton） |
| 博客文章 | `/blog/poppy-personal-agent-protocol` | More Ways for Muse to Work With Businesses（2026-11-13，Johan Duramy） |
| 法律条款 | `/privacy` | Privacy Policy（页脚链接，Next.js 客户端页，直接抓取正文不可得，仅确认存在） |
| 法律条款 | `/terms` | Terms（页脚链接，同上） |

说明：
- sitemap 中实际有 11 个 `<url>` 条目（含首页）：`/`、`/business`、`/privacy`、`/security-and-privacy`、`/terms`、`/support`、`/blog` 及 4 篇博客文章。上表按功能分类列出。
  - 来源：<https://muse.ai/sitemap.xml>
- 站外法律链接：Cookie Policy 指向 Meta 的 Cookie 政策 <https://www.facebook.com/privacy/policies/cookies/>（个人版、商业版页脚相同）。
  - 来源：<https://muse.ai/> 页脚、<https://muse.ai/business> 页脚

### 2.2 页面级导航结构

- **首页（个人版）**：顶部仅见 Logo 与「Log in」按钮；Hero 区直接嵌入「Log in or create an account」模块（手机号或邮箱 + Continue）。页面主体为单页滚动叙事；底部 “Ready to try Muse?” 再次给出 Log in，页脚为 Meta 版权 + Privacy Policy / Cookie Policy / Terms。
  - 来源：<https://muse.ai/>
- **商业版 `/business`**：顶部有锚点导航：`Experience Muse`、`Case Studies`、`Guides`、`Tools`、`Privacy`、`FAQs`（对应页面锚点 #experience / #case-studies / #guides / #tools / #privacy / #faqs），同时有登录/注册模块；页脚同样为 Privacy Policy / Cookie Policy / Terms。
  - 来源：<https://muse.ai/business>
- **博客 `/blog`**：顶部有「Try Muse」与「Muse blog」导航，列表展示 4 篇文章（封面、标题、摘要、作者、日期）；底部有 “Try Muse — Ready to get more done with Muse? Get Started” 与页脚法律链接。
  - 来源：<https://muse.ai/blog>
- **支持 `/support`**：无全局页头/页脚导航（独立极简页面），只有联系支持表单。
  - 来源：<https://muse.ai/support>
- **安全与隐私 `/security-and-privacy`**：包含安全架构说明、FAQ，以及资源链接：Muse Privacy Policy、AI at Meta Research、Muse Help Center；并交叉链接三篇博客（设计、安全、漏洞赏金）。
  - 来源：<https://muse.ai/security-and-privacy>

### 2.3 官网之外的主要官方入口（从页面链接归纳）

- Meta AI 官方产品页：<https://ai.meta.com/muse/>（含 Google Play / App Store 下载徽章）
- Meta 帮助中心（Muse 入门）：<https://www.meta.com/help/superintelligence/1331373868832401/>
- Meta 帮助中心（隐私、安全与安全）：<https://www.meta.com/help/superintelligence/1047255454427887/>
- Meta 订阅方案帮助页：<https://www.meta.com/help/subscriptions/1021145227643680/>
- Meta for Business 新闻稿（Muse 小微企业更新）：<https://business.meta.com/news/more-ways-to-grow-your-small-business-with-muse/>
- Meta Blueprint 课程（Muse 商业设置指南）：<https://www.facebook.com/business/learn/lessons/muse-business-setup>
- 小微企业培训活动页：<https://trainingworkshops.facebookblueprint.com/student/page/731453-get-business-work-done-with-muse>
- Meta 商业 AI 工具：<https://www.facebook.com/business/ai-tools>

---

## 3. 首页（https://muse.ai/）完整区块拆解

按页面自上而下顺序：

### 3.1 顶部栏与 Hero（首屏）

- H1 标题：**“Muse, AI that gets it done for you”**。
- 标题配合轮播动词短语，强调 Muse 能做的事情：`sorts your email`（整理邮件）、`books reservations`（订座）、`shops for you`（帮你购物）、`saves you money`（省钱）、`manages calendars`（管理日历）、`builds fitness plans`（制定健身计划），并以「gets it done for you」收束。
- 首屏即提供「**Log in or create an account**」表单：字段为 Mobile number or email（必填），提示可能收到 Meta 的短信通知（Learn more 链接到 Meta 帮助），按钮 Continue。页面无独立的 App Store / Google Play 徽章（下载入口主要在 ai.meta.com/muse/）。
  - 来源：<https://muse.ai/>

### 3.2 价值主张总述：「Built around your whole life」

- 文案直译：给 Muse 一个目标或任务，它会处理剩下的事——从省钱、改善健康，到聪明购物和帮助你加深人际关系。
- 覆盖人生全场景，而非单一办公场景。
  - 来源：<https://muse.ai/>

### 3.3 Muse Secure VM：「Every user receives their own cloud computer for collaboration with their Muse.」

- 每位用户拥有自己的云端虚拟机 **Muse Secure VM**：持久化、隔离的 Linux 计算机，带完整浏览器，用户与 Agent 可共同使用它完成任务，且用户可在任意时点介入。
- 强调「这是你的电脑和你的浏览器」，具备处理真实工作所需的存储、CPU 与内存。
  - 来源：<https://muse.ai/>

### 3.4 多端入口与交互方式：「Personal, capable and effortless」

- 文案：Muse 承担真实任务，并且因为了解你而做得更好。可通过 **Muse app（手机、桌面）** 或**直接在 WhatsApp** 与 Agent 对话，支持**消息与语音模式**。
- 配图为手机聊天（Agent 已填好学校表格）与语音通话界面。
  - 来源：<https://muse.ai/>；AI at Meta 产品页亦写 “Chat with your agent using the Muse app on mobile, desktop or directly in WhatsApp, by message or with voice mode.” <https://ai.meta.com/muse/>

### 3.5 审批与控制：「Stay in control of what your agent does」

- 在 Agent 代表你采取行动**之前**要求批准，例如发邮件、购物付款。
- 提供完整审计轨迹（audit trail）：能看到 Agent 已经做了什么，以及它计划做什么。
  - 来源：<https://muse.ai/>

### 3.6 信任与安全：「An agent you can trust, with options you control」

- Meta 表示 Muse 从底层开始按安全、保安、隐私设计；每台 Muse 运行在自己的专用 Secure VM 上，受多层防御保护；重要操作（发邮件、购买）前会征询用户。
- 提供外链按钮 “See how Muse protects you” → `/security-and-privacy`。
  - 来源：<https://muse.ai/>；安全隐私页 <https://muse.ai/security-and-privacy>

### 3.7 主动性与记忆：「Proactively helps with your goals and suggests ideas」

- Muse 帮助用户掌握全局、承接任务与项目，把长期目标转化为真实进展。
- 它从对话中学习、反思重要事项并变得更敏锐，围绕用户真实需要给出可执行的想法——并在用户指导下采取行动。
  - 来源：<https://muse.ai/>

### 3.8 连接器与自建工具：「Connects to your apps and builds its own tools」

- 可连接日常应用：邮件、日历、Instagram 等；用户决定 Agent 能看到什么、能做什么。
- 若任务需要的工具不存在，**Agent 会自己为你构建工具**。
  - 来源：<https://muse.ai/>

### 3.9 产品导览：「Get the most out of your Muse」

- 区块文案：“A guided tour of Muse, from setting a first goal to seeing it through.”（从设定第一个目标到最终完成的 Muse 引导式导览）。
- 首屏/该区块内嵌一个介绍视频（锚点 `#landing-introduction-video-title`，封面文案为 “Product designer presenting a guided tour of Muse”）。
  - 来源：<https://muse.ai/>

### 3.10 延伸阅读：「Learn more about Muse」

- 三张卡片：
  1. **How We Designed Muse** — “When Muse works, it feels like magic. These are the product choices that make the experience possible.” → `/blog/how-we-designed-muse`
  2. **How We Built Safety Into Muse** — “Muse is built for privacy, safety, and security. Learn how these principles shape every part of the product.” → `/blog/security-and-safety-for-ai-agents-our-approach-with-muse`
  3. **Muse for Business** — “Meet the AI agent that works for your small business and keeps jobs moving between your decisions.” → `/business`
- 区块顶部另有 “Read more on the Muse blog” → `/blog`。
  - 来源：<https://muse.ai/>

### 3.11 底部 CTA 与页脚

- CTA：「Ready to try Muse?」+ Log in。
- 页脚：`© Meta 2026`；Privacy Policy（`/privacy`）、Cookie Policy（Meta Cookie 政策外链）、Terms（`/terms`）。
  - 来源：<https://muse.ai/>

### 3.12 首页未出现的内容（避免误读）

- 首页没有价格表、没有 FAQ、没有直接的应用商店下载按钮；价格/订阅链接主要出现在 `/business` FAQ 与 Meta 帮助中心。
  - 来源：对 <https://muse.ai/> 全文抓取比对

---

## 4. Muse for Business（https://muse.ai/business）拆解

页面主标题为 **“Muse for Small Business: Build Your Company with Meta AI”**（首页卡片简称 “Muse for Business”），定位是面向**小微企业**的落地页。

### 4.1 定位与核心叙事

- H2：“Focus on what you love about your business while Muse gets things done.”
- 定位要点：
  - Muse 是 **free-to-start** 的个人 AI Agent，不只是回答问题，而是 **24/7 持续工作**。
  - 「Muse for Small Business」汇集新能力、连接器和资源，提供**持续监听客户、监控关键系统**的定时任务。
  - 用户连接自己选择的账号与工具，让 Muse 理解业务并运用上下文；给出一个**持续目标**后，它在后台继续工作，带回来进展/work 供用户 **review and approve**。
  - 用户保持控制，把时间还给热爱的工作。
- Hero 轮播短语：`drafts customer replies`、`launches new products`、`plans your content`、`manages cash flow`、`makes time for what you love`。
  - 来源：<https://muse.ai/business>

### 4.2 小微企业场景与案例

- 案例区标题：“Small business. Bigger possibilities. — See what small businesses accomplish with Muse.” 展示三个案例名称：**Bennett Orchards**、**Phoenix Coqui**、**Reactions**（页面中以图片/卡片呈现，抓取时仅取得名称与骨架占位）。
- 引导区 “How to get help from Muse” 说明无需复杂提示词，提供 5 个可直接套用的实用示例：
  1. **Understand what's working** — “Summarize my recent ad performance. What's working, what needs attention, and what changes should I review?”
  2. **Plan your next content campaign** — “Help me plan next week's content around our holiday products. Suggest ideas and draft captions for me to review.”
  3. **Prepare product imagery** — “Use this product photo to create three background options for my listing.”
  4. **Keep your projects in view** — “Create a client project space with deadlines, next steps and a calendar view.”
  5. **Get ready for customer questions** — “Help me organize answers to common customer questions using the business information I provide.”
  - 指南外链：<https://www.facebook.com/business/learn/lessons/muse-business-setup>
  - 来源：<https://muse.ai/business>

### 4.3 上手路径（四条）

- **Get started with Muse**：给 Muse 一个项目或任务 → Try Muse。
- **Learn with free training**：Meta Blueprint 免费课程，学习使用 Muse 与设置连接器 → Start learning（链接同上 Blueprint 课程页）。
- **Join an event**： upcoming 小微企业培训与活动 → See events（链接到 trainingworkshops.facebookblueprint.com）。
- **Grow with tools from Meta**：Muse、Instagram、Facebook、Ads Manager 等 → Explore tools（<https://www.facebook.com/business/ai-tools>）。
  - 来源：<https://muse.ai/business>

### 4.4 连接器与已有工具集成

- 除 **Instagram、Facebook、Meta 广告账户**外，可添加业务连接器，页面点名 **Adobe、HubSpot、Hootsuite、Xero** 以及 “many more”。
- 用途：基于业务上下文的推荐、结合客户历史的跟进、符合品牌口吻的内容；用户决定分享什么、连接哪些账号。
- 注意事项：可用操作取决于连接器、账号权限与所在市场；完整连接器列表在 Muse app settings 中查看。
- FAQ 中给出更完整的一批连接器：**Asana、Box、Canva、Dropbox、Figma、Granola、HighLevel、Intuit QuickBooks、Klaviyo、Lovable、Notion、Shopify、Slack、Stripe、Zoom**，以及 Adobe、HubSpot、Hootsuite、Xero 和 Facebook/Instagram 商业账号；接入后 Muse 一开始就能理解业务。
  - 来源：<https://muse.ai/business>（正文与 FAQ）

### 4.5 商业版重点新功能

- **Image generation（图像生成）**：用自己的产品图生成最多 **4 个风格化版本**（product shots），探索适合 Marketplace listing 或官网的背景与场景；**Virtual try-on（虚拟试穿）**让顾客看到衣服上身效果。
- **Voice（语音）**：实时讨论商业想法——头脑风暴营销活动、梳理思路、排练客户提案，不必打字。
- **Spaces（空间）**：描述需求即可得到一个**自定义交互工具**：订单追踪器、 upcoming 工作日历、或包含项目/截止日期/发票的客户中心。
  - 来源：<https://muse.ai/business>

### 4.6 信任与管控

- 复用个人版叙事：专属 Secure VM、多层防御、重要操作前确认；商业版表述更具体：“You choose what Muse can access, review what it prepares and approve before it publishes, sends or spends.”（你选择 Muse 能访问什么、审阅它准备的内容，并在它发布、发送或花钱之前批准）。
- 外链 `/security-and-privacy`。
  - 来源：<https://muse.ai/business>

### 4.7 FAQ 要点（与个人版差异）

- **What is Muse?** AI Agent 帮你实现个人或小微企业目标；即使关闭应用也持续工作；没有你的批准不会发布、发送或花费。
- **What does it cost?** **免费起步（free to get started）**，愿景是让尽可能多的人用上 superintelligence；需要更多的用户可选择**订阅方案**（外链 Meta 帮助中心订阅页）。
- **What do I have to set up?** 几次点击连接现成工具（见 4.4 列表）及 Facebook/Instagram 商业账号，Muse 初始即理解业务。
- **What other tools does it work with?** 完整列表在 settings 中，持续增加。
- **Where is it available?** 面向 **18 岁及以上**用户，开放地区：**美国、加拿大**，以及新增的**新加坡、日本、墨西哥、英国**；不同市场的连接器与功能可能不同。
- **Where can I learn more?** 指向 Meta for Business 新闻稿：<https://business.meta.com/news/more-ways-to-grow-your-small-business-with-muse/>
  - 来源：<https://muse.ai/business>

### 4.8 商业版 vs 个人版的主要差异

| 维度 | 个人版 `/` | 商业版 `/business` |
| --- | --- | --- |
| 页面目标 | 个人生活全场景（财务、健康、购物、人际关系） | 小微企业主经营场景（客户、内容、广告、现金流、项目） |
| 场景示例 | 整理邮件、订座、购物、省钱、日历、健身计划 | 客户回复、上新、内容规划、现金流、产品图生成、客户中心 |
| 连接器强调 | 邮件、日历、Instagram 等日常应用；Agent 可自建工具 | Instagram/Facebook/Meta 广告账户 + Adobe、HubSpot、Hootsuite、Xero、QuickBooks、Shopify、Slack、Stripe 等业务工具 |
| 特色功能 | Secure VM、多端（mobile/desktop/WhatsApp）、审批与审计轨迹、主动性/记忆、自建工具 | 在上述基础上突出 Image generation、Voice、Spaces、业务定时监听任务、Meta Blueprint 培训/活动资源 |
| 价格与地区 | 页面未列价格/地区；登录表单为手机号或邮箱 | FAQ 明确 free-to-start + 订阅方案；18+，US/Canada/Singapore/Japan/Mexico/UK |
| 导航 | 顶部仅 Log in，单页滚动 | 顶部锚点导航（Experience/Case Studies/Guides/Tools/Privacy/FAQs） |

---

## 5. 设计博客《How We Designed Muse》要点

来源：<https://muse.ai/blog/how-we-designed-muse>（作者 Mona Sarantakos with Christine Awad，2026-09-08；页面来自 muse.ai 官方博客）

### 5.1 初心与设计背景

- 两位作者（Christine 与 Mona）合作十年，关心两件事：所爱与所造之物；Muse 的出发点是把最稀缺的资源——**与所爱之人共度的时间**——还给人。
- 他们称 Muse 是 “designing for a new era”：模型**主动（proactive）**、掌握**远更多上下文**、能力足以**生成自己的体验**，因此需要重新设计沟通、创造以及数据/行动安全的方式。
- 开篇把系统提示词第一行作为产品北极星：**“Your purpose is to make your user's life better.”**
  - 来源同上。

### 5.2 核心能力观：Agent 要能「真的做完事」

- Muse 拥有自己的计算机（文件系统 + 终端），可以自己写代码、构建任务所需的工具；有完整浏览器，可搜索、浏览、填表、完成下单/预订等交易；可产出文档、PDF、网页等。
- 文中举例：管理孩子返校事务（盯学校邮件与学区网站、把关键日期加入家庭日历、装满购物车、找折扣卫衣、预订庆祝晚餐）；并在邮件里发现 12 小时后截止的体育选拔，登机前发消息提醒，最终提前 4 小时提交表格。
- Muse「一直在工作」：设定目标/任务后，按**时间表**并响应**相关事件**持续处理下一步与跟进；完成后台工作后会评估结果是否值得打扰用户，只在**有实质新进展或需要用户输入**时通知。
- 来源同上。

### 5.3 从 Assistant 到 Agent：交互范式

- **单一长对话主聊天（one long conversation in a main chat）**：像与人对话，而非回合制（not turn-by-turn）。
- 用户可以在它还没回复上一条时**打断它**，或**同时发送多个任务**。
- **记忆跨对话持久化**，能管理大量上下文。
- 早期测试中有人希望不同话题有独立上下文 → 推出 **side chats（侧聊）**。
- **主动性（proactivity）设计**：
  - Muse 可不经用户提问主动发消息；因此发送门槛要高：必须「真正有帮助且值得打断」。
  - 默认强度适合多数人，用户可要求关闭（turn it off）、调低（dial it down）或调高（dial it up）。
  - 由于消息会乱序到达、用户也会连发多条，扁平无界 transcript 不可读 → 因此采用 **chat bubbles（聊天气泡）**来标识每段思绪的起止。
- **Avatar 与人格**：
  - 长期对话中，对着公司 logo 说话很奇怪；团队每个人想象的 Muse 都不同。
  - 因此「创建自己的 avatar、命名它、赋予独特风格」成为核心功能之一，也是用户最有感的亮点。
  - 作者自己的 Muse 命名为 **Veda**（梵语，寓意智慧）。
- 来源同上。

### 5.4 让后台工作可理解：透明度与确定性控制

- **Background work and transparency**：
  - 用户看不到就难以信任 → 在 UI 中持续增加透明度。
  - 在 Avatar 下方会显示它**正在处理什么的片段（snippet）**；点击 Muse avatar 可查看完整 **activity log（活动日志）**以及已批准的 **permissions（权限）**。
  - 权限 UI、Settings、**Memory files（记忆文件）**都透明化，记忆文件可**直接阅读与编辑**。
- **Goals and tracking**：
  - 支持多个长期任务；Muse 擅长拆解目标并给出可执行计划。
  - 除活动 tab 外，专门设置 **Goals tab** 集中呈现所有在追踪的任务及推进计划；用户可在该 tab 直接操作，也可在聊天中讨论这些任务。
- **Deterministic controls（确定性控制）**：
  - 有些场景不能只靠对话，必须用确定性 UI：**结构化的审批卡片（structured approval cards）**，带清晰的 accept/reject 操作；以及**凭据的安全存储**。
  - 人机协同（human-in-the-loop）在发邮件、购物等关键动作前征求确认；同时要避免 **banner blindness（横幅疲劳/习惯性点同意）**，因此聚焦监督「不可逆（irreversible）」操作。
  - 默认策略：允许标准网页浏览，在难以撤销的操作前停下；用户可以调整默认值，选择更谨慎或更宽松。
- 来源同上。

### 5.5 Artifacts：超越纯文本的输出形态

- 有些回答用一段文本不合适：规划旅行时用户要的是行程单而不是 2000 字回复；追踪支出时用户要的是实时仪表盘而不是每日消息。
- Muse 能创建**丰富的交互式产出**，通过聊天发送，也能存在于聊天之外；产品称之为 **Artifacts**。
- 作者判断用户会越来越想要丰富、定制化的界面，而不是今天聊天产品给出的纯文本。
- 来源同上。

### 5.6 「Finding the magic」：解决「不知道从哪开始」

- 早期测试发现意外问题：Muse 能做的太多，用户不知道从何入手。
- 因此让 Muse 始终基于用户目标、模式与对话所学来主动生成想法，并以多种形式呈现：
  1.  onboarding 头几天的 **tips（提示）**；
  2. **Ideas tab** 中的建议；
  3. 当 Muse 了解你的目标时，基于观察与对话**主动分享新想法或计划调整**。
- 来源同上。

### 5.7 作者对早期产品的态度

- 团队表示产品仍处早期，鼓励用户花时间熟悉 settings 与 controls；会持续学习与迭代，让产品更有帮助、更安全。
- 文章末尾链接产品设计负责人 Alex 的 YouTube 深度导览：<https://www.youtube.com/watch?v=wHn0hTjvFoo>。
- 也交叉引用 Tarek Sheasha 的安全技术博客：<https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse>。
- 来源同上。

---

## 6. 支持页面（https://muse.ai/support）的入口与渠道

- 页面标题：**Support**；主功能是 **Contact support** 在线表单。
- 说明文案：“Tell us what's going on and our team will get back to you by email.”——**唯一明示的回联渠道是邮件**。
- 表单字段：
  - **Name**（必填）
  - **Email**（必填）
  - **Topic** 下拉选择（提示语 “Where are you stuck?”），选项共 5 个：
    1. I can't log into my Meta, Facebook or Instagram account（无法登录 Meta / Facebook / Instagram 账号）
    2. I'm logged in, but I can't get into Muse (waitlist, “not available” or age check)（已登录但进不去 Muse：waitlist、不可用或年龄校验）
    3. Muse opens, but my agent shows as disconnected or unavailable（Muse 能打开但 agent 显示断开/不可用）
    4. I think someone else got into my account（怀疑账号被他人登录）
    5. Something else（其他）
  - **How can we help?** 多行描述框
  - **Submit** 提交按钮
- 页面上**未列出**电话、实时聊天、社区论坛、帮助中心跳转或工单系统查询入口；只有该表单。另有 Meta Help Center 入口位于 `/security-and-privacy` 页的资源区与 ai.meta.com 等官方页面，但 `/support` 页面自身未直接给出链接。
  - 来源：<https://muse.ai/support>
- 旁证：Meta 帮助中心有 Muse 入门/隐私说明文章（如 <https://www.meta.com/help/superintelligence/1331373868832401/> 和 <https://www.meta.com/help/superintelligence/1047255454427887/>）；但这些都是站外官方帮助入口，不在 muse.ai/support 页面上。
  - 来源：<https://www.meta.com/help/superintelligence/1331373868832401/>；<https://www.meta.com/help/superintelligence/1047255454427887/>

---

## 7. 博客列表页信息（/blog）

按页面展示顺序（最新在前）：

1. **More Ways for Muse to Work With Businesses** — 发布 Personal Agent Protocol（“Poppy”）第一版标准，规范个人 Agent 如何与商家协作；作者 Johan Duramy，2026-11-13 → `/blog/poppy-personal-agent-protocol`
2. **Securing Muse: More Than $1 Million in Bug Bounties Paid Out** — 通过 Muse 漏洞赏金计划向负责任披露的安全研究者累计支付超过 100 万美元；作者 David Singleton，2026-11-02 → `/blog/securing-muse`
3. **How We Built Safety Into Muse** — 深入介绍 Muse 底层如何工作、在多大程度上值得信任；作者 Tarek Sheasha，2026-09-08 → `/blog/security-and-safety-for-ai-agents-our-approach-with-muse`
4. **How We Designed Muse** — “For us, Muse gives us back the scarcest thing we have: time with the people we love.”；作者 Mona Sarantakos with Christine Awad，2026-09-08 → `/blog/how-we-designed-muse`

- 来源：<https://muse.ai/blog>

---

## 8. 抓取限制与未覆盖项说明

- `https://muse.ai/privacy` 与 `https://muse.ai/terms` 存在且在首页/商业页/博客页页脚链接，但页面为需要 JavaScript 渲染的动态页；常规抓取返回 “Error”，因此本笔记只确认路由与标题位置，不引用其正文。
- `https://muse.ai/support` 为客户端渲染表单，通过 Jina Reader 与原始 HTML 文本取得全部字段与选项；未发现额外支持渠道。
- `/business` 的案例研究卡片（Bennett Orchards、Phoenix Coqui、Reactions）在抓取时尚未加载完整图文内容，仅确认名称与展示结构。
- `/security-and-privacy` 已确认存在并抓取到标题与小节结构（专属 VM、多层防御、用户控制、密码不暴露、用户选择连接器、记忆可控等），完整正文不在本次 5 个重点页面范围内，可作为后续调研补充。
