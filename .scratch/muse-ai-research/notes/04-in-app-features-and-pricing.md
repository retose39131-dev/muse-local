# Muse (Meta 个人 AI Agent) 产品内功能、多端形态与定价调研

> 调研日期：2026-12-18。访问受限说明：muse.ai 应用内部需要 Meta 账号登录，本文所有「产品内」描述来自 Meta Help Center 官方帮助文章（标注 `[官方]`）、Meta/muse.ai 官方页面（`[官方-站]`）、以及社区/媒体整理（`[社区]` / `[媒体]`，需与官方交叉核实）。
> 核验原则：官方帮助文章的 URL 全部实际抓取过正文；社区资料只在其指向的官方链接可对应时采信，并单独标注。

---

## 1. 一句话结论

Muse 是 Meta 在 2026 年 9 月 8 日推出的消费级个人 AI Agent（运行在每人一台的云端 Linux 虚拟机 **Muse Secure VM** 上，模型为 Muse Spark）。登录后的产品不是单纯聊天框，而是 **Chat/侧边聊天 + Assistant 面板（Identity/Memory/Soul/Activity log/Upcoming）+ Goals + Library/System Files + Ideas** 的多标签结构；核心卖点是后台持续工作、自主浏览器操作（可接管）、内置 Skills（文档/图像/播客/研究/网页）、Connectors（Meta 系自动接 + 第三方 + 自定义）、电话代打、审批与审计日志。客户端覆盖 iOS/Android App、muse.ai Web、macOS/Windows 桌面端、WhatsApp、Chrome 扩展（侧边栏）、Muse Charm 硬件、Ray-Ban Meta 等 AI 眼镜（Beta）。定价为 Free（带周用量上限）+ Power $20/月（500M tokens/周、10 通电话/天）+ Maximum $100/月（3B tokens/周、20 通电话/天），可另购不过期的附加 token 包。

---

## 2. 客户端形态与入口

### 2.1 官方确认

| 形态 | 证据 | 关键细节 |
|---|---|---|
| **iOS / iPadOS App** | App Store 列表 `Muse from Meta`（id6760173601，开发者 Meta Platforms, Inc.，免费 + 内购，18+，iPhone/iPad/Apple Watch，iOS 18.0+，版本 13.1 于 2026-10 更新） | bundle id `com.facebook.hatch`；架构上 iOS/Android/Web 客户端直连用户 VM（社区根据官方设计文章整理） |
| **Android App** | Google Play `Muse from Meta`（包名 `com.facebook.aura`，10M+ 下载，含内购） | — |
| **Web (muse.ai)** | `[官方]` 多篇文章：「Muse mobile app or at muse.ai」「Click Menu in the bottom left, then Settings」 | 网页版左下角菜单；与 App 功能对齐 |
| **macOS / Windows 桌面端** | `[官方-站]` ai.meta.com/muse/download：「Download the Muse desktop app — Muse for macOS or Windows」；macOS 安装包示例 `Muse-17.2.dmg` | 桌面端有系统级 Computer Use（见 §4.9） |
| **WhatsApp** | `[官方-站]` muse.ai 首页：「Chat with your agent using the Muse app on mobile, desktop or directly in WhatsApp, by message or with voice mode.」 | 官方帮助中心目前未抓到独立的「WhatsApp 使用」文章（见 §7 空白项） |
| **Chrome 扩展** | `[官方]` How your Muse agent browses the web；Chrome Web Store「Muse from Meta」（发布者 Meta Platforms, Inc.，2026-12-06 版本 2.1.42，43 语言） | 让 Muse 在 Chrome 侧边栏用用户本人已登录的 Chrome 浏览；Alt+Shift+C 打开侧栏（媒体/社区）；只操作 Muse 自己的标签组 |
| **Muse Charm（专用 AI 硬件）** | `[官方]` 独立帮助中心分区 `/help/muse-charm/` | 圆形按键长按唤起、设备配对走 Meta AI App + Muse App、可选 eSIM/蜂窝数据、Wi-Fi/蓝牙回退；支持免费层，付费升级可选；可通过连接的 messaging app 起草/总结消息；不可用 USB-C 线（需自备） |
| **AI 眼镜（Beta）** | `[官方]` How to use Muse on your AI glasses (Beta) | 仅美国（排除 Illinois、Texas）、18+、英语；需同时装 Meta AI App 与 Muse App；可与 Meta AI 切换「哪个助手激活」；音乐/通话/实时 AI 等部分能力暂不支持；自定义唤醒词非所有型号可用 |

### 2.2 社区/媒体观察（未在官方帮助中直接确认）

- `[媒体]` iPhone/iPad 需 iOS 18+；Windows 版 2026-12-15 上架 Microsoft Store（All About Muse, 2026-11-30；官方仅确认有 macOS/Windows 下载）。
- `[社区]` 应用商店评分 4.8（App Store 约 58 万–110 万条评分，Google Play 约 19 万–59 万条），数据随抓取日波动。
- `[社区]` App Store 内购收入估算（AppGazers，2026-12-17）：月度 $1.5M–$9M（模型估算，非官方）。

---

## 3. 登录后产品内结构（导航与标签）

以下全部来自 `[官方]` 帮助文章（Get started、Manage your Muse data、Guidance and approval、Skills、Manage reminders）：

### 3.1 底部/主标签

1. **Chat / Chats 标签**：默认落地页。主对话线程（main chat）+ **Side chats**（侧边聊天：左上菜单 → 铅笔+便签图标创建，可删除；Muse 在主聊与侧聊间保持上下文感知）。
2. **Library 标签**：Artifacts（文档、图片、视频、播客等产物）与 **System Files**（VM 内所有上传/生成文件）。可单个删除或打开编辑。
3. **Goals 标签**：个人长期目标，Muse 帮跟踪进度并发送 check-ins（check-ins 在 Goals 页三点菜单删除）。
4. **Ideas 标签**（官方 Skills 文章提及）：个性化任务建议。

### 3.2 Assistant 图标（顶部头像）展开的「助手中心」

- **Activity log 活动日志**：Muse 已执行动作 + 你给过的权限的时间线记录；电话转录全文也存放于此（官方 Phone calls 文章）。可按时间线回看，也可直接问「show all URLs you visited this week」。
- **Upcoming**：所有提醒与定时/循环任务。
- **Identity 身份面板**：包含
  - **Identity.md**：Muse 的名字、creature、vibe、tagline（可编辑/删除）
  - **Memory / MEMORY.md**：记忆文件，可直接编辑/删除（`Tap Assistant icon → Identity → Memory`）
  - **Soul / Soul.md**：核心信条、边界、人格（可编辑/清空）
- 顶部 **assistant avatar** 实时状态文案（官方列举："Is working" / "Making something" / "Is updating memory"）。

### 3.3 Settings（设置）内的分区

- **Connectors**：连接器列表与开关。
- **Permissions**：连接器权限、Web access defaults、按连接器/产物与定时任务/已允许网站分类管理。
- **Data controls**：`Help improve our AI models` 训练开关（默认开，可关且追溯既往交互）、`Import memory`（导入其他 AI 助手导出 zip）、`Reset Muse`（彻底删除）、`Download your Muse data`（导出聊天/文件/agent 信息）。
- **Usage**：用量展示，下面有 `Upgrade`（未订阅）/ `Manage subscription`（已订阅）→ `Buy additional tokens`。
- **Account Center / Report an issue**（Web 左下 Settings；App 摇一摇也可报 bug）。
- **Voice and Avatar**（App）：语音模式与后台监听权限。
- **Computer use / Full disk access**（macOS 桌面端专属）：屏蔽 App、管理本地数据 App 的 Off / Read only / Read and interact 级别。

---

## 4. 核心功能模块（官方确认）

### 4.1 对话：非回合制主聊 + 侧边聊天

- 官方原文：**Muse is not turn-by-turn**。不必等回复就能继续追问，无需重复上下文。
- Side chat 是独立上下文的并行话题，但又与主聊共享认知（"stays aware across the main chat and side chats"）。
- 支持多任务并行推进；可随时打断/停止/让 Muse undo 部分动作（读网站、比价等；发邮件等不可逆）。

### 4.2 语音模式

- 仅部分国家可用。点麦克风图标进入，可说 "Goodbye"/"Hang up" 结束；需授权麦克风。
- App 退后台仍可语音（系统会显示麦克风占用）；`Settings > Voice and Avatar` 可控制后台监听。
- Muse Charm 上支持语音改声音/外观；AI 眼镜上支持自定义唤醒词（"Hey [name]" / "Hey Muse" / "Hey Meta"，部分型号可用）。

### 4.3 Muse Secure VM（云电脑）与浏览器接管（Takeover）

- 每个用户一台持久化、隔离的 **Linux 虚拟机**（含文件系统、终端、完整浏览器；`[官方]` Privacy 文章：VM 是 Muse 保存你分享的信息与共同创作内容的核心环境，并做备份；每个用户的 VM 相互隔离）。
- 官方术语是 **Muse Secure VM**（muse.ai 首页）；官方 Help 也直接称 virtual machine (VM)。未来将提供 **Muse Confidential VM**（设计目标：连 Meta 也无法读取，尚未上线）。`[社区/媒体]` 该 Confidential VM 截至 2026-11 初未发布。
- **浏览器在聊天内**：你和 Muse 都能控制；点 `Open browser` 打开观看窗口，`Take control of the browser` 暂停 Muse 并由你接管，`Stop the task` 终止。可问「Show me the cookies you've accepted」。
- **登录凭据**：存于 **Secure Credentials Store**，AI 模型看不到密码；Muse 仅在「连接目标服务正确 + 你已授权该服务 + 你给了该类动作权限」三重校验通过后使用。
- 浏览器活动可被追踪反问；接受必要第三方 cookies 会被记录。

### 4.4 Skills（内置能力，无需安装）

官方列举的 Skills 类别：创建播客（音频生成 + 网页浏览组合）、生成图像、编译研究、起草文档、创建仪表盘、浏览网页、早间新闻摘要、定时任务、电话。Skills 自动按请求触发；可问 "What can you help me with?" 或看 Ideas 标签。使用过哪些 skill 可在 Activity log 查看。

### 4.5 Artifacts / 文件（Library 与 System Files）

支持的输入/产物类型（官方）：
- 文档：PDF、DOCX、纯文本、Markdown
- 表格：XLSX、CSV
- 图片：PNG、JPEG、GIF、WebP
- 代码：大多数编程语言的脚本与源码
- Web 文件：可交互单页工具与可视化（浏览器里打开）

流程：上传文件读取/总结 → 让 Muse 生成（PDF、仪表盘、行程单等）→ 编辑现有文件 → 生成图片并迭代调整。产物保存在 Library / System Files；默认不外部分享，除非你打开 sharing 或逐次批准。

### 4.6 Reminders 与定时/循环任务（Proactive routines）

- 一次性提醒 + 基于地点的提醒（"when I'm next at the store"）+ 循环任务（每日/每周/自定义间隔）。
- 查看入口：Assistant icon → Upcoming；取消/修改直接用自然语言。
- 时区本地化；错过时间会提示改期；循环任务持续到取消。
- 官方另有 Goals 的 check-ins、Ideas 主动建议、后台持续工作（muse.ai 首页「Proactive…」）构成主动性能力组合。

### 4.7 电话代打（Phone calls）

- 仅美国、仅呼叫公开商业号码（不能打个人号码、不能打境外、不能打紧急服务）。
- 可用对象：Power / Maximum 订阅者 + 少量申请了 early access 的免费层用户。
- 限额：Power 10 通/天、Maximum 20 通/天；免费 early access 5 通/天且同一商家 ≤2 通/天；付费档同一商家 ≤5 通/天、每小时 ≤5 通。未接通（语音信箱/忙音/无人接/空号）的 24 小时内前 10 通不计额度。
- 通话前必须逐次批准（显示商家名、电话、目的、将披露的信息）；AI 通话助手开场表明「代第一人名致电」并说明录音转写，不冒充本人；主叫显示为 Meta 号码，商家无法回拨；结束在 Chat 给总结，完整转录在 Activity log。
- 商家可填表退出 Muse 代呼。

### 4.8 Connectors（连接器）

- 连接方式：直接对 Muse 说 "Connect my Gmail"，或 `Settings → Connectors → Connect → Continue` 授权。
- **Meta 系自动连接**：在同一 Accounts Center 下的 **Facebook、Instagram、Threads** 自动接入，无需操作。
- 其他官方点名/示例：
  - Email、Calendar（示例用 Gmail、Google Calendar；Google Workspace API 数据受 Google Limited Use 约束）
  - 设备数据：**Apple Health、Android SMS**（连接后在系统设备设置管理）
  - 支付：**Stripe Link**（一次性卡号；官方推荐）；`[社区]` Shop Pay、1Password 曾宣布将支持
  - 小商家（`[社区]` 引用 muse.ai/business，官方站页面）：Asana、Box、Canva、Dropbox、Figma、Granola、HighLevel、Intuit QuickBooks、Klaviyo、Lovable、Notion、Shopify、Slack、Stripe、Zoom，以及 Facebook/Instagram/Meta ads
- **主动推送型连接器**：日历变更、新邮件可主动同步给 Muse（连接前会标明哪些连接器会主动推）；Muse 不会未经要求下载整个收件箱；可在 Settings 关掉邮件自动读取。
- **Custom Connector（自定义连接器）**：对 Muse 说「Create a custom connector for …」即可引导创建（可能要提取 API 信息/密钥），密钥存入 Secure Credentials Store。⚠️ Meta 不审核自定义连接器及其数据使用。
- 断开连接器会停止数据交换，但此前信息可能仍在记忆/历史中，可用 forget 清除。
- 官方未给出完整连接器清单；完整列表以登录后 `Settings → Connectors` 为准，并随地区/时间变化。

> 社区/媒体整理的「后来加入的连接器」（`[媒体/社区]`，需在 App 内核实）：Parallel 指南称 Notion、Granola、GitHub、Box（9/24）、Slack/Asana/Dropbox/Canva/Figma/Stripe 等（小商家 9/29），以及 Google Workspace、Todoist、Zapier、Ticketmaster、OpenTable、Walmart、Best Buy、Sephora、Wayfair、Instacart、Spotify、Peloton、Function Health、Plaid；Plaid/Spotify 有合作方口径。everything-muse 另称 Google Drive/Dropbox/Box 文件类来源为第三方报道。这些均**不是**官方帮助文章直接确认。

### 4.9 桌面端 Computer Use（macOS / Windows）

`[官方]` How Muse works with your Mac：
- 能力：查找/整理/管理文件、读取本机 App 信息（Apple Messages、Notes、Reminders、Mail、Calendar）、打开并使用已安装 App、代点击代输入、看屏幕内容回答提问。
- 需要系统权限（由 macOS 控制，非 Meta）：Accessibility、Screen & System Audio Recording、Full Disk Access、Automation、Notifications。
- 控制：显式动作可见、可随时停止接管；删除文件进废纸篓可恢复；可在 `Settings → Computer use` 屏蔽 App；本地数据 App 三档权限 Off / Read only / Read and interact。
- 优先走 Connector，其次走本机 App；本机需开机且 Muse App 打开；看屏幕比 Connector 慢且更不可靠。
- 截图只截正在工作的 App/窗口，不截背景；连接器动作不截图。

### 4.10 权限与审批（Human-in-the-loop）

- 概念区分 **read** vs **write** 动作；写动作和重要读动作默认需批准。
- 设置档位：Connectors 权限 `Ask for some actions` / `Always ask`；Web access 默认 `Ask for some actions`（可能共享信息或访问陌生网站时问）/ `Always ask`；可按 Connector、Artifacts 与 scheduled tasks、Allowed websites 细分。
- 审批选项（官方原文）：**Allow once / Allow for this task / Allow for this site / Always allow / Deny**，并可 `See task details`。
- 审批在 App UI 弹层而非聊天流内，网页文本无法伪造；权限检查（官方称很多在模型之外强制）不依赖模型自觉。
- 审计：Activity log、Upcoming、System Files 三条入口；可让 Muse 给出来源引用。
- 危险动作：付款必须批准；Stripe Link 一次性卡绑定商家/金额/时间窗；若网站已存卡，Muse 检测到 checkout 会带精确明细请求批准。
- 🔒 官方明确推荐参考安全性文章 `[官方-站]` muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse；`[社区整理]` everything-muse 将其整理为 Sentinel（网络出口唯一裁决者）、hatch-authd（凭证代理令牌）、hatch-safety、tainted egress 等架构名词——**这些内部代号来自社区对官方设计博客的摘要，非 Help Center 术语**。

### 4.11 隐私、记忆与数据控制

- **记忆体系**：对话中直接分享的信息 + 观察到的偏好模式 + Connectors 上下文 + **文件式记忆系统**（MEMORY.md / Soul.md / Identity.md，可直接编辑删除）。
- **训练开关**：`Settings → Data controls → Help improve our AI models`，首次使用默认开启，可关且对既往交互生效；关闭后不再用于 AI at Meta 训练；即便开启也去除姓名/邮箱/电话/SSN 等 PII 并与账号解关联。Confidential VM 下交互不参与训练。
- **不被用于广告**：Muse 对话与 VM 数据不分享给 Meta 广告系统（即便同一 Accounts Center）；但浏览器行为以你本人名义发生，可能间接影响站外广告推荐。
- **遗忘**：删除单条消息、删除侧聊、删文件；`forget` skill（按人/话题/交互清理 memories 及相关文件，尽力而为）；删除后 Muse 可能仍记得从被删内容学到的信息。
- **导出/重置**：Download your Muse data（聊天/文件/agent 信息）；Reset Muse（不可逆清空所有信息、聊天、文件、活动任务）；删 Meta 账号会连带删 Muse。
- **Prompt injection 防护**：训练 + 自动检测 + 任务信息/服务访问限制 + 模型之外的安全检查；官方承认自动化系统非完美，用户需监督。

---

## 5. 定价、额度与准入（官方为主）

### 5.1 订阅档位（`[官方]` About Muse subscriptions；帮助页显示 US 美元）

| 档位 | 价格 | 周用量 | 电话代打/天 | 备注 |
|---|---|---|---|---|
| **Free** | $0 | 有周用量上限（官方未公布具体 token 数），到限后等刷新 / 升级 / 买附加 token | 仅 early access 抽中者可用，≤5 通/天、同一商家 ≤2 通/天 | 聊天、任务、提醒、文件、目标等在额度内可用 |
| **Power** | **$20 / 月** | **500M Muse tokens / 周** | **10 通/天** | 自动按月续订 |
| **Maximum** | **$100 / 月** | **3B Muse tokens / 周** | **20 通/天** | 帮助页用词为 "Maximum"，社区常简称 "Max" |

- 唯一差别是额度（周 token 数、电话次数），功能相同。
- 计费：购买日起每月同日自动扣款，除非取消；必须在**原购买平台/设备类型/账号**管理订阅；取消入口：App/网页 `Settings → Upgrade/Manage subscription`。
- 订阅渠道：Muse 移动 App 内购 或 网页 muse.ai（网页端可能走 Meta 自身支付/Stripe 等，帮助页未细述）。
- 电话代打仅**美国**可用；Power/Maximum 订阅者 + 免费 early access 部分用户。

### 5.2 附加 token（One-time tokens）与促销 token

`[官方]` How to buy additional Muse tokens：
- 触达免费上限后：订阅计划 / 一次性买附加 token / 等下周刷新；**订阅者也可在周额度之上加买**。
- 入口：App/Web `Settings → Upgrade`（或 `Manage subscription`）→ `Buy additional tokens` → 选金额 → 支付。
- 购买方式是选金额（具体档位价官方帮助页未列，App 内为准）；token 是账户绑定、计量用、**无现金价值、不可转让、不可赎回、原则不退款**（法律要求除外，iOS/Android 内购按平台政策）。
- **附加 token 永不过期**（无论是否订阅、是否取消订阅）；**订阅周额度不滚存**；促销 token 也不过期。
- 额度耗尽时官方称「Muse may use a different AI model」（`[官方]` Muse Charm 帮助文章）；不同任务/模型/上下文/输出消耗不同。

### 5.3 准入条件与地区

官方（About Muse subscriptions & Subscribe）：
- 所在国家/地区必须有 Muse 可用（"Be located in a country where Muse is available"）。
- **18 岁或当地成年年龄** 才可订阅。
- 需用 **Meta 账号**登录（无 Meta 账号可用 Facebook / Instagram 或邮箱/电话注册）。
- 同意 Meta Subscription Terms of Service、Muse Supplemental Terms（agent.meta.ai/terms）、Meta Community Standards。
- 官方反复强调：**Muse 及订阅处于 limited testing，并非所有地区可用，福利/可用性因地区和账号而异，订阅前 onboarding 会展示实际可享权益**。
- 电话代打仅美国；AI 眼镜 Beta 仅美国（排除 IL、TX）、18+、英语；Muse Charm 需通过 Meta AI App + Muse App 设置。
- `[社区/媒体]` 其他地区说法：launch 为美国（2026-09-08）；官网 business 页写 US & Canada；All About Muse（2026-11-30）称 18+ 覆盖 50 个国家+香港（含 US、Canada、UK、EU、Brazil、India、Japan、South Korea、Australia）；museexplained（2026-11-25）称 UK 已上线且列 15 家合作方。**这些国家清单未在抓取到的 Help Center 页面出现，归为媒体/社区观察，需以 muse.ai 实际地区检测为准。**
- `[社区]` 邀请码可领奖励 token（everything-muse 列出 XPFWDQ 等 5 个码；属于社区分享，非官方保证）。

---

## 6. 社区整理项目 everything-muse 的交叉核实

`github.com/iamaanahmad/everything-muse`（MIT，独立社区项目，声明不隶属 Meta）：
- 其 README/文档把 Muse 拆为：Consumer Muse（muse.ai）、Muse Connector Platform（platform.muse.ai）、Personal Agent Protocol / Poppy（业务方发布 `/.well-known/poppy.json`）、Meta Model API（dev.meta.ai；模型 Muse Wonder/Spark/Ember/Image/Voice Transcribe/SAM）、Muse Code（终端/CI 编码 agent）、开放权重模型（Muse Spark Open、Glimmer、SAM 3.1）。
- 与官方帮助核对一致的点：Secure VM、浏览器接管、侧聊、Goals/Ideas、Artifacts、Memory 文件、审批弹层（Allow once/task/site/always/deny）、连接器、电话代打、Chrome 侧边栏及其安全模型、Power/Max 价格、Free 有上限、Muse Charm 存在。
- 该仓库标注为官方来源的链接多数可在 Meta Help Center 找到对应；其内部架构名词（Sentinel、hatch-authd、hatch-safety、tainted egress、systemd-nspawn「runtime cell」等）来自 muse.ai 官方设计博客 `how-we-designed-muse` / 安全博客，而非 Help Center，属于「官方博客一手的二次整理」。
- 需自行核实的社区/媒体报道类内容：完整 Connectors 目录、Plaid/Spotify 等合作方、Chrome 扩展快捷键/Chrome 137+ 要求、Windows 上架时间、可用国家列表、Poppy 生态采用情况、邀请码有效性。

---

## 7. 明确的信息空白 / 待登录验证

1. **Free 档具体 token 数**：官方未公布，只写「usage limit refreshes」。
2. **附加 token 包的档位价格表**：帮助页只描述流程，未列价格，需登录 App/Settings 查看。
3. **Connectors 完整实时列表**：官方帮助未列举，需 `Settings → Connectors` 实机核对（不同账号/地区可能不同）。
4. **WhatsApp 集成的官方专项帮助文章**：muse.ai 首页与新闻稿确认支持消息和语音模式，但本次未检索到 Meta Help Center 的独立操作文章（可能有，建议二次检索 `/help/superintelligence/` 下 "WhatsApp" 关键词或看帮助中心动态列表）。
5. **Muse Charm 硬件售价与上市地区**：帮助中心未列，需看 Meta 商店/发布公告。
6. **Muse on AI glasses 完整功能边界与后续正式版**：目前明确为 Beta，音乐/部分通话与消息/实时 AI/自动拍摄/导航暂不支持。
7. **Windows 桌面端 Computer Use 是否与 macOS 完全等价**：官方 Mac 文章详细，Windows 仅下载页确认有 App；是否有同等权限/功能待核实。
8. **各地区的具体上线国家清单**：官方 Help Center 只写「not yet available everywhere」，未给名单。

---

## 8. 关键官方链接清单（均实际抓取）

- Muse help topics: https://www.meta.com/help/superintelligence/2188553592054114/
- How to get started with Muse: https://www.meta.com/help/superintelligence/1331373868832401/
- About Muse subscriptions: https://www.meta.com/help/subscriptions/1021145227643680/
- Muse subscriptions hub: https://www.meta.com/help/subscriptions/1625680452306909/
- Subscribe to Muse: https://www.meta.com/help/subscriptions/1627861775532967/
- Manage your Muse subscription: https://www.meta.com/help/subscriptions/28510110068583598/
- Billing and payments: https://www.meta.com/help/subscriptions/2534285893740819/
- Cancel your Muse subscription: https://www.meta.com/help/subscriptions/1348439670603568/
- How to buy additional Muse tokens: https://www.meta.com/help/subscriptions/28153473374286914/
- How Muse works with Connectors: https://www.meta.com/help/superintelligence/1687253048996149/
- How Muse works with skills: https://www.meta.com/help/superintelligence/2797651547267109/
- How Muse works with your guidance and approval: https://www.meta.com/help/superintelligence/1385290430137537/
- How your Muse agent browses the web: https://www.meta.com/help/superintelligence/2124746764949121/
- How Muse works with payments: https://www.meta.com/help/superintelligence/1436362127544482/
- How to use Muse with artifacts: https://www.meta.com/help/superintelligence/2074655449783957/
- How to make phone calls with Muse: https://www.meta.com/help/superintelligence/1355022073359111/
- How to manage reminders and scheduled tasks: https://www.meta.com/help/superintelligence/1484325780075655/
- How to customize Muse's personality and memories: https://www.meta.com/help/superintelligence/995796179982326/
- How to manage your Muse data: https://www.meta.com/help/superintelligence/2225571704857152/
- How Muse handles your privacy, safety and security: https://www.meta.com/help/superintelligence/1047255454427887/
- How Muse works with your Mac: https://www.meta.com/help/superintelligence/1126304576638594/
- Information for people who don't use Muse: https://www.meta.com/help/superintelligence/4532990443643263/
- Muse Charm hub: https://www.meta.com/help/muse-charm/1831243384729177/
- Get started with Muse Charm: https://www.meta.com/help/muse-charm/1831243384729177/
- Set up Muse Charm: https://www.meta.com/help/muse-charm/1400878372121018/
- Personalize Muse / connected apps, skills, plans (Charm): https://www.meta.com/help/muse-charm/1655936652731527/
- Messaging with Muse Charm: https://www.meta.com/help/muse-charm/1650273206471497/
- Muse on AI glasses (Beta): https://www.meta.com/help/ai-glasses/1391796469223757/
- Download (macOS/Windows/iOS/Android): https://ai.meta.com/muse/download/
- muse.ai 首页: https://muse.ai/
- Muse 安全设计博客: https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
- Muse 设计博客: https://muse.ai/blog/how-we-designed-muse
- App Store: https://apps.apple.com/us/app/muse-from-meta/id6760173601
- Google Play: https://play.google.com/store/apps/details?id=com.facebook.aura
- Chrome Web Store: https://chromewebstore.google.com/detail/muse-from-meta/jnakhhjmpmoohbjgfccbccfoifnmbdjd
- 社区整理仓库: https://github.com/iamaanahmad/everything-muse

> 注：部分帮助页面标题标注的「Updated: 3 weeks ago」等为 2026-12-18 抓取时页面展示的相对时间；产品处 limited testing，价格/额度/地区可能变化。
