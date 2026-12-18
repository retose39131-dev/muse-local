# Meta Muse（muse.ai）页面架构、功能全景与生态深度调研报告

> **调研日期**：2026-12-18  
> **调研方式**：4 个并行调研子代理（产品与公开页面 / 安全隐私与架构 / 平台与 Poppy 生态 / 登录后产品内功能与定价）+ Chrome DevTools 实地页面抓拍（桌面 1440×900 & 移动 390×844）+ 官方博客高清 UI/架构原图采集。  
> **访问边界说明**：本机未登录 Meta 账号，所有公开页面均为实时直访并截图；**登录后产品内功能、导航结构与定价**全部来自 Meta Help Center 一手官方文档、官方设计/安全博客及官方原图，并辅以独立社区项目 `everything-muse` 交叉核实（社区/第三方来源均显式标注，未确认项归入第 8 节，不做臆造）。

---

## 目录

1. [执行摘要与域名历史背景](#1-执行摘要与域名历史背景)
2. [公开站点页面架构与实拍拆解](#2-公开站点页面架构与实拍拆解)
3. [登录后产品内页面结构与核心功能全景](#3-登录后产品内页面结构与核心功能全景)
4. [Muse Secure VM、Sentinel 与纵深安全架构](#4-muse-secure-vmsentinel-与纵深安全架构)
5. [开发者平台（platform.muse.ai）、Poppy 协议与模型生态](#5-开发者平台platformmuseaipoppy-协议与模型生态)
6. [定价体系、额度与准入条件](#6-定价体系额度与准入条件)
7. [与本仓库 muse-local 的能力对照参考](#7-与本仓库-muse-local-的能力对照参考)
8. [未登录无法核实的信息边界](#8-未登录无法核实的信息边界)
9. [截图清单与子代理分报告索引](#9-截图清单与子代理分报告索引)

---

## 1. 执行摘要与域名历史背景

### 1.1 产品一句话定位

**Muse（`https://muse.ai/`）是 Meta 于 2026 年 9 月 8 日正式推出的消费级个人 AI Agent**（代码内部代号 **Hatch**，默认底层模型为 **Muse Spark 1.3**）。与传统问答式聊天机器人不同，Muse 为每位用户分配一台独立的云端 Linux 虚拟机（**Muse Secure VM**，含文件系统、终端与完整 Chromium 浏览器），支持 24/7 后台自主推进目标、主动发消息、操作网页并支持用户随时接管（Takeover）、调用连接器（Connectors）或自建工具、生成富交互产物（Artifacts）、以及在美国地区代打真实商业电话，同时通过独立权限代理 **Sentinel** 实现不可绕过的人在回路（HITL）审批与凭据隔离。

### 1.2 `muse.ai` 域名的历史变迁（避免与旧视频平台混淆）

调研中发现搜索引擎中仍保留大量旧站缓存，需明确区分：

| 时期 | `muse.ai` 对应实体 | 说明 |
| --- | --- | --- |
| 2018 – 2026-03 | 原视频托管与视频内搜索平台（Musai, Inc.） | 提供无广告视频托管、嵌入式播放器与多模态视频内搜索。2026-03-03 宣布更名为 **Skiv** 并迁至 `skiv.com`（迁移截止 2026-03-10，[Skiv 官方公告](https://skiv.com/blog/muse-ai-is-now-skiv)）。 |
| 2026-09-08 起 | **Meta Muse**（`© Meta 2026`） | Meta 启用 `muse.ai` 发布个人 AI Agent，当日同步发布《How We Designed Muse》与《How We Built Safety Into Muse》两篇基石博客；11 月陆续发布 Bug Bounty 突破百万美元（11-02）与 **Poppy 个人代理协议 1.0**（11-13）。 |

---

## 2. 公开站点页面架构与实拍拆解

### 2.1 全站公开路由清单（源自 `https://muse.ai/sitemap.xml` + `platform.muse.ai`）

| 类别 | URL | 页面角色 | 实拍截图 |
| --- | --- | --- | --- |
| 个人版首页 | `https://muse.ai/` | 核心定位、登录/注册入口、能力叙事与产品导览 | [Hero](screenshots/01-home-hero.png) / [Full](screenshots/01-home-full.png) / [Mobile](screenshots/11-home-mobile-hero.png) |
| 小微企业版 | `https://muse.ai/business` | Muse for Small Business 落地页、商业工具连接器、Spaces/图像/语音新特性、FAQ | [Hero](screenshots/02-business-hero.png) / [Full](screenshots/02-business-full.png) |
| 安全与隐私 | `https://muse.ai/security-and-privacy` | Secure VM、纵深防御、Sentinel 与用户权限控制说明 | [Hero](screenshots/03-security-and-privacy-hero.png) / [Full](screenshots/03-security-and-privacy-full.png) |
| 支持中心 | `https://muse.ai/support` | 极简邮件工单表单（5 类故障主题），无站内文档导航 | [Hero](screenshots/04-support-hero.png) / [Full](screenshots/04-support-full.png) |
| 开发者门户 | `https://platform.muse.ai/` | Muse Connector Platform：三步提交、审核与目录分发 | [Hero](screenshots/05-platform-hero.png) / [Full](screenshots/05-platform-full.png) |
| 博客首页 | `https://muse.ai/blog` | 官方 4 篇核心技术/设计/生态长文列表 | [Hero](screenshots/06-blog-index-hero.png) / [Full](screenshots/06-blog-index-full.png) |
| 博客：设计 | `https://muse.ai/blog/how-we-designed-muse` | 产品交互范式、Avatar、Goals、Artifacts、审批卡片与主动性设计（2026-09-08） | [Hero](screenshots/07-blog-design-hero.png) / [Full](screenshots/07-blog-design-full.png) |
| 博客：安全 | `https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse` | Secure VM / Runtime Cell / Sentinel / Tainted Egress / 浏览器隔离深度架构（2026-09-08） | [Hero](screenshots/08-blog-safety-hero.png) / [Full](screenshots/08-blog-safety-full.png) |
| 博客：赏金 | `https://muse.ai/blog/securing-muse` | 漏洞赏金计划累计支付超 120 万美元与典型已修复案例披露（2026-11-02） | [Hero](screenshots/09-blog-securing-hero.png) / [Full](screenshots/09-blog-securing-full.png) |
| 博客：Poppy | `https://muse.ai/blog/poppy-personal-agent-protocol` | 发布个人代理协议 Poppy 1.0 与首批合作商家案例（2026-11-13） | [Hero](screenshots/10-blog-poppy-hero.png) / [Full](screenshots/10-blog-poppy-full.png) |
| 法律条款 | `https://muse.ai/privacy` · `/terms` | Muse 隐私政策（2026-11-16 生效）与补充服务条款（2026-11-17 生效） | 详见分报告 `02` |

### 2.2 个人版首页（`https://muse.ai/`）视觉与区块拆解

![Muse 首页首屏](screenshots/01-home-hero.png)

- **视觉风格**：纯深色背景（暗黑极简）、电光蓝手写体 `m` 品牌标识、内嵌奶油色毛茸茸角色头像的居中大标题，首屏直接把「手机号或邮箱登录/注册」放在第一视觉重心，减少跳失；顶部仅左侧 `Meta` 与右上角蓝色 `登录` 胶囊按钮；页面采用了内部独立滚动容器（`group/scroller`，全页展开高度约 7,119px）。
- **单页叙事链路（自上而下 10 个核心区块）**：
  1. **Hero + 登录注册**：标题 “Muse, AI that gets it done for you” 搭配动态轮播动词（整理邮件、订座、购物、省钱、管理日历、制定健身计划）。
  2. **Built around your whole life**：覆盖财务、健康、购物、人际关系的全生活定位。
  3. **Muse Secure VM**：强调每位用户独享一台持久化隔离 Linux 云电脑 + 完整浏览器，随时可介入。
  4. **多端沟通方式**：移动 App、桌面 App 或直接在 **WhatsApp** 对话，支持文字与语音。
  5. **审批与审计轨迹**：发送邮件、付款前必须批准，完整展示已做和计划做的事。
  6. **信任与安全卡片**：直连 `/security-and-privacy`。
  7. **主动性与长期目标**：从对话学习、反思并主动给出点子。
  8. **连接器与自建工具**：连接邮箱、日历、Instagram，缺失工具时 Agent 自己编写。
  9. **产品导览视频**（`Get the most out of your Muse`）与**延伸阅读三联卡片**（设计博客 / 安全博客 / Muse for Business）。
  10. **底部登录 CTA 与页脚**（`© Meta 2026`，隐私 / Cookie / 条款）。首页**不展示价格表、FAQ 或应用商店徽章**（下载入口位于 `ai.meta.com/muse/download`）。

### 2.3 小微企业版（`https://muse.ai/business`）与个人版对比

![Muse for Small Business 首屏](screenshots/02-business-hero.png)

商业版首屏增加了 6 项锚点导航（体验 Muse / 案例分析 / 指南 / 工具 / 隐私 / 常见问题），并突出以下差异化能力：

| 维度 | 个人版（`/`） | 小微企业版（`/business`） |
| --- | --- | --- |
| 核心场景 | 邮件、订座、购物、省钱、日历、健身 | 客户回复、上新、内容营销、广告复盘、现金流、项目管理 |
| 强调的连接器 | Gmail、日历、Instagram 等日常应用 | Meta 商业/广告账户 + **Adobe、HubSpot、Hootsuite、Xero、Asana、Box、Canva、Dropbox、Figma、Granola、HighLevel、Intuit QuickBooks、Klaviyo、Lovable、Notion、Shopify、Slack、Stripe、Zoom** |
| 特色新功能 | Secure VM、多端、审批、主动建议、自建工具 | 重点突出 **Image generation**（单图生成最多 4 个风格化商品背景 + **Virtual try-on** 虚拟试穿）、**Voice**（实时语音头脑风暴）、**Spaces**（一句话生成订单追踪/客户中心等交互式空间） |
| 商业案例与培训 | 无 | 展示 Bennett Orchards / Phoenix Coqui / Reactions 案例；接入 Meta Blueprint 免费课程与小微企业线上活动 |
| 定价与地区披露 | 页面未写 | FAQ 明确 `free-to-start + 订阅`；18+；点名开放美国、加拿大及新增的新加坡、日本、墨西哥、英国 |

### 2.4 支持页（`/support`）与移动端首屏

- **`/support`** 为无导航极简表单页，仅支持邮件回联，内置 5 类高频故障下拉项（Meta/FB/IG 无法登录、已登录但受 waitlist/地区/年龄限制、Agent 显示断开/不可用、疑似账号被盗、其他）。
- **移动端首屏**（[11-home-mobile-hero.png](screenshots/11-home-mobile-hero.png)）保持完整单栏居中登录流，底部悬浮 `详细了解 ↓` 引导下滚。

---

## 3. 登录后产品内页面结构与核心功能全景

> 本节事实均源自 Meta Help Center（20+ 篇实抓一手帮助文档）及官方设计博客《How We Designed Muse》配图，并在社区仓库 `everything-muse` 上完成交叉核对。

### 3.1 客户端形态矩阵（共 8 类入口）

| 形态 | 官方确认状态 | 核心特点 |
| --- | --- | --- |
| **iOS / iPadOS App** | 官方（App Store `id6760173601`，`com.facebook.hatch`） | 免费+内购，18+，iOS 18.0+，支持 iPhone/iPad/Apple Watch；直连用户 VM |
| **Android App** | 官方（Google Play `com.facebook.aura`，10M+ 下载） | 与 iOS 对齐 |
| **Web（`muse.ai`）** | 官方 | 左下角菜单进 Settings，全功能对齐 |
| **macOS / Windows 桌面端** | 官方（`ai.meta.com/muse/download`） | macOS 支持原生 **Computer Use**（操作本机 App、读屏、整理本地文件） |
| **WhatsApp** | 官方首页确认 | 直接在 WhatsApp 中文字或语音与 Muse 沟通 |
| **Chrome 扩展** | 官方（Chrome Web Store `v2.1.42`） | 在浏览器侧边栏使用用户已登录的 Chrome 会话浏览；仅操作 Muse 自己的标签组 |
| **Muse Charm（专用 AI 硬件）** | 官方独立帮助分区 `/help/muse-charm/` | 圆形长按物理键唤起，支持 eSIM/Wi-Fi/蓝牙，配对 Meta AI + Muse App |
| **Meta AI 眼镜（Beta）** | 官方（美国，排除 IL/TX，18+ 英语） | 可在 Meta AI 与 Muse 间切换激活助手，支持自定义唤醒词（部分型号） |

### 3.2 登录后产品内导航与界面布局

综合 Meta Help Center 与官方 UI 图，Muse 登录后采用「**对话为主、透明抽屉/多标签为辅**」的布局：

1. **主导航 4 大标签**：
   - **Chat / Chats**：默认落地页。核心为一条持续不断的 **Main Chat（非回合制主聊）**，支持随时打断与并行下发多任务；左上角菜单可开 **Side Chats（侧边聊天）** 处理独立主题，且与主聊共享记忆上下文。
   - **Library**：集中管理 **Artifacts**（文档、图表、网页工具、音视频产物）与 **System Files**（VM 内所有文件，可单删/编辑）。
   - **Goals**：长期目标与持续追踪面板（见下方官方 UI 图：分为绿色 `Tracking` 进行中追踪项与蓝色 `Goals` 长期目标，带 Check-in 计划与三点菜单）。
   - **Ideas**：根据用户对话与目标主动生成的可执行点子卡片（见下方官方 UI 图）。
2. **顶部 Assistant Avatar 展开的「助手中心」**（见下方官方 UI 图）：
   - 顶部展示可自定义的 **Avatar 形象与名字**（如官方示例 `Veda`）+ 实时状态短语（如 `Checking price`、`Is working`、`Making something`、`Is updating memory`）。
   - 内置 4 个分段 Tab：**Activity log（活动日志，含实时任务的停止按钮与电话完整转录）** / **Permissions（已授予权限）** / **Upcoming（提醒与定时循环任务）** / **Identity（可直接阅读与编辑 `Identity.md`、`MEMORY.md`、`Soul.md`）**。
3. **Settings（设置）7 大分区**：`Connectors`、`Permissions`、`Data controls`（训练开关 / 导入外部 AI 记忆 zip / 下载数据 / Reset Muse）、`Usage`（用量 / 升级 / 买附加 Token）、`Account Center / Report an issue`、`Voice and Avatar`（App 后台语音监听）、`Computer use`（macOS 桌面端 App 屏蔽与权限分级）。

#### 官方应用内 UI 截图集（采自官方设计博客原图）

| 助手中心：状态与 Activity Log | Goals 目标与追踪面板 | Checkout 结账审批卡片 |
| :---: | :---: | :---: |
| ![状态与动态视图](screenshots/official-ui/03-status-activity.png) | ![目标与进度视图](screenshots/official-ui/04-goals-progress.png) | ![结账审批卡片](screenshots/official-ui/05-checkout-approval.png) |

| Artifacts 富交互产物示例 | Ideas 主动建议视图 |
| :---: | :---: |
| ![Artifacts 示例](screenshots/official-ui/01-artifacts.png) | ![主动建议视图](screenshots/official-ui/06-proactive-ideas.png) |

> **附**：本仓库 `.scratch/muse-local-v1/ui-reference/` 中亦存有 3 张 Web 端实机参考图（主聊天与右侧抽屉、任务详情/子代理弹窗、右下角悬浮头像按钮），可与以上官方单模块图互为印证。

### 3.3 十一大核心功能模块一览

1. **非回合制对话 + Side Chats**：消息采用聊天气泡区分不同思绪，允许在 Agent 未回复完时连续追问或打断，支持异步推送进展。
2. **Avatar 与文件式人格/记忆系统**：用户可自定义虚拟形象与姓名，并直接编辑 `Identity.md`（人设/风格）、`Soul.md`（原则/边界）、`MEMORY.md`（持久记忆），支持 `Import memory` 从其他 AI 助手迁移记忆，以及 `forget` 技能按话题清理记忆。
3. **Muse Secure VM 与 Live Browser Takeover**：聊天内点 `Open browser` 观看云端 Chromium 实时操作；点 `Take control of the browser` 暂停 Agent 由用户接管输入/登录；随时 `Stop the task`。
4. **内置 Skills（零安装自动触发）**：涵盖播客制作（音频+网页检索）、图像生成/编辑、深度研究汇编、文档起草、交互式仪表盘、网页浏览、早间新闻摘要、定时任务、电话代打。
5. **Artifacts & Spaces**：突破纯文本，生成可交互单页 Web 工具/仪表盘、行程单、PDF/DOCX/XLSX/CSV/图片/代码，默认私密不外泄。
6. **Proactive Routines & Reminders**：支持一次性提醒、**基于地点的提醒**（如“下次到超市提醒我”）、周期性 Cron 循环任务及目标 Check-in，并带有防打扰阈值判断（只在有实质进展或需决策时主动通知）。
7. **电话代打（Phone calls，仅美国）**：可呼叫公开商业号码订座/咨询/办事（禁打个人号、境外号、紧急服务）；每次拨号前须展示商家、号码、目的与拟披露信息并获人工批准；开场明确披露“AI 助手代呼且录音转写”；主叫为 Meta 号码，结束后在 Chat 给摘要、完整转录存 Activity log。
8. **Connectors（四层体系）**：
   - 同 Accounts Center 下 **Facebook / Instagram / Threads 自动连接**；
   - 官方/第三方审核连接器（Gmail、Google Calendar、Apple Health、Android SMS、Stripe Link 及商业套件等），部分支持主动推送（新邮件/日历变更）；
   - **Custom Connector**：用户可用自然语言让 Muse 为未上架服务自建 API 连接器（Meta 不审核，凭证仍入 Secure Credentials Store）。
9. **桌面端 Computer Use（macOS）**：依托 macOS Accessibility / 录屏 / Full Disk Access / Automation 权限操作本地文件与 Apple Messages/Notes/Mail/Calendar 等本机 App；支持按 App 设置 `Off / Read only / Read and interact` 或加入黑名单；删文件进废纸篓可恢复；仅截取当前操作窗口。
10. **实时语音模式**：支持移动/桌面/WhatsApp/Charm/眼镜语音交互，支持 App 退后台持续监听（可关闭）。
11. **确定性权限与审批体系**：独立于对话流的结构化审批弹层，区分读/写/敏感写（详见第 4 节）。

---

## 4. Muse Secure VM、Sentinel 与纵深安全架构

> 本节主来源：`https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse`（Tarek Sheasha, 2026-09-08）、`https://muse.ai/security-and-privacy`、`https://muse.ai/blog/securing-muse`（2026-11-02）、Meta Help Center（含 Confidential VM 专项文档）及隐私政策/服务条款。

![Muse 官方系统安全架构图](screenshots/official-ui/07-system-architecture.png)

### 4.1 核心心智模型：「一台机器上的两个隔离安全域」

官方明确反模式是“给 LLM Agent root 权限”，而是采用 **Two isolated security domains on one box**（见上方架构图）：

- **传输入口**：客户端通过 **`Ingress - TLS + Noise`** 直连用户专属 VM，审批 UI（`Approvals`）与凭据录入（`Credential Capture UI`）经加密通道**绕过 Runtime Cell 直达宿主机侧的 Sentinel 与 `hatch-authd`**。
- **域一：不可信运行时单元（`Runtime Cell`）**：
  - 运行在 **`systemd-nspawn`** 容器内，包含 `hatch daemon`（Agentic harness）、`execd sandbox`（`seccomp` 系统调用过滤，禁用 `io_uring` 等）、`rootful guest`（容器内 root 映射为宿主机非特权用户，无 `CAP_SYS_PTRACE`/`CAP_NET_ADMIN`、无宿主机密钥、无 Sentinel 状态）；
  - 用户工作区与记忆文件系统挂载在 **`LUKS Encryption`** 加密持久卷上；
  - 网络仅能通过 **`veth proxy + eBPF`** 出口到达宿主机侧。
- **域二：宿主机侧可信安全服务（各自独立 systemd unit）**：
  - **`hatch-safety`**：独立于主模型的风控与 Prompt Injection 分类器集群，位于 Runtime Cell 之外以防被攻击者关闭。
  - **`hatch-authd`（Secure Credential Storage）**：在用户个人 VM 内（而非 Meta 中心库）保存 OAuth Token 与密码，仅向 Runtime Cell 发放**替代令牌（Surrogate Token）**。
  - **`privsep + broker`**：每个内置 Connector 与浏览器代理运行在独立 cgroup worker 中，配显式凭证白名单（日历 worker 无法向 `authd` 索要邮件凭据）。
  - **`Sentinel`**：连接器动作与全部网络出站的**唯一权限权威**。
  - **`Postgres`**：应用持久状态独立于 Runtime Cell 与凭据库。
  - **`Inference proxy` / `telemetry proxy`**：严格受限的模型推理与遥测出口。
- **跨域 IPC**：全部走 **Unix domain sockets + `SO_PEERCRED` + `PeerACL`**，内核级身份认证，“没有可窃取的密钥”。

### 4.2 Sentinel、即时凭证替换与 Tainted Egress（污点出站）

1. **三态裁决**：所有 Connector 调用与网络请求由 Sentinel 裁决为 `Allow / Deny / Ask`；网络层同时执行 **L4/L7 检查、TLS 解密审计、SSRF 防护**（拦截公网域名解析到内网 IP）。
2. **Just-in-time Credential Insertion（边界即时凭证注入）**：Runtime Cell 内代码只能拿到 Surrogate Token；仅当 Sentinel 放行出站请求时，才向 `authd` 取真实凭证并在边界注入，**主模型永远看不到真实密码或 API Key**。
3. **Tainted Egress（内核级污点追踪降噪）**：利用 **eBPF cgroup + Linux Security Module (LSM) hooks** 追踪进程数据流——未接触用户私密数据的“干净”进程在窄白名单内可自动放行；一旦读取用户私密数据即标记为 `tainted`，自动失去免审批资格，必须回落审批流程，既防数据外泄又缓解用户审批疲劳（banner blindness）。

### 4.3 浏览器、支付与邮件专项纵深防御

- **浏览器 CDP Broker 隔离**：Browser sub-agent **只能看到 Accessibility Tree 快照，看不到原始 DOM**（因此读不到自动填入的密码）、**禁止在页面执行 JS**、禁用 Chrome DevTools；用户接管或凭据填表期间 Agent **硬暂停**；配备 5 类浏览器分类器（防私密数据外泄、DOM/图片/下载文件 Prompt Injection、高风险表单）+ Meta 全网恶意网站黑名单。
- **支付保护**：已存卡网站检测到结账页必弹 HITL 审批；新网站通过内置 Wallet（首发合作 **Stripe Link**，预告 **Shop Pay**）签发**绑定商户、金额与时效的一次性虚拟卡号（Single-use card number）**。
- **邮箱 OTP/重置链接过滤**：Email connector 通过确定性规则 + 分类器主动过滤一次性验证码、密码重置链接与 Magic Link，防止被胁迫的 Agent 接管其他账号。
- **HITL 5 档严格能力授权**：`Allow once` / `Allow for this task` / `Allow for this site` / `Always allow` / `Deny`（其中平台定义的 **Sensitive write 永远不可设为 Always allow**）。

### 4.4 Confidential VM、漏洞赏金与隐私合规

- **Confidential VM（已从预告进入可选状态）**：官方帮助中心现已提供基于专用机密计算硬件的 **Confidential VM** 选项，密码学隔离使包括 Meta 在内无法查看对话、记忆与文件，且**自动不参与模型训练**；代价是暂不支持语音模式、图文/视频生成、电话代打、Meta 眼镜、共享 Spaces 与 Muse Mail，切回普通 VM 时机密数据保留 30 天。
- **漏洞赏金（Bug Bounty）**：2026-04 私募至 2026-11-02 累计收到 630+ 提交、确认 64 个有效漏洞、**支付约 120 万美元**（单笔最高 $300,000，单用户 Prompt Injection 最高 $130,000），典型已修复案例包括：预发布代理 header 伪造（$300k）、网页伪装工具状态消息的 Prompt Injection（$90k）、OTP 过滤绕过（$90k）、Android 特权 WebView 凭证泄露（$50k）。
- **隐私与条款底线**：
  - **不用于 Meta 广告系统**（即便在同一 Accounts Center，但 Agent 浏览第三方站点本身仍可能带来间接站外广告）；
  - **AI 模型训练默认开启**，可在 `Settings → Data controls` 关闭且**追溯既往交互**，训练前剥离 PII 并解关联账号；
  - 服务条款 §10 保留 Meta 出于安全/合规监控和保留动作日志的权利，§7.8 明确财务交易风险由用户承担。

---

## 5. 开发者平台（`platform.muse.ai`）、Poppy 协议与模型生态

![Muse Connector Platform 首页](screenshots/05-platform-hero.png)

### 5.1 Muse Connector Platform（`https://platform.muse.ai/`）

面向企业与开发者的受审分发平台（条款/政策 2026-12-01 生效），三步流程：**Describe your product → Submit for review → Appear in the directory**（编辑另行决定是否 Featured）。

- **两条硬准入门槛**：① 端到端闭环完成任务（例如预订/电商不能半途把用户丢回网页结账，已与 Stripe Link 合作简化支付）；② **必须明显优于浏览器体验**（因为 Muse 本身就会浏览网页，简单套壳公开页面直接拒审）。
- **三阶段审核与工具分级**：`Risk assessment → Tool review（逐工具批复）→ End-to-end QA`（需提供无需 MFA/验证码的长期可用测试账号）。所有工具须严格标注为 `Read` / `Write` / `Sensitive write`（发送/发布/支付等不可伪装成普通操作，且 `Sensitive write` 强制每次询问用户）。
- **治理条款**：无排他权；Meta 可随时下架或重审；禁止数据画像/抓取/Prompt Injection 绕过审批；**连续 28 天未使用的访问权限可能被移除**。

### 5.2 Poppy（Personal Agent Protocol 1.0）

由 **Meta 与 Sierra 联合发起**（100+ 设计伙伴含 Shopify、Stripe、Walmart、Visa、Mastercard、Salesforce、OpenAI、1Password 等）的开放协议，2026-11-13 发布 1.0（规范仍标为 draft，站点 `personalagentprotocol.org`）。

- **解决痛点**：打破企业对自动化代理“要么全封、要么当真人给全权”的二元困境。
- **工作原理**：企业在 `https://{domain}/.well-known/poppy.json` 发布能力清单，复用 OAuth / JWT / OpenAPI / MCP / Web Bot Auth，提供 6 层能力（Discovery → Operator recognition → Sessions `Poppy-Session` JWT → OAuth 账号授权 → 多渠道交互：API / 网站浏览 / 企业 Agent 对话 → 扩展如 UCP 结账与操作确认）。
- **落地进展**：**Muse 是首个默认开启 Poppy 的个人代理**（访问任何网站优先探测 `poppy.json`）；首批上线/试点案例包括 **Mercury**（查账/分类/发起付款审批）、**BYLT.**（对话找货加购）、**Hertz**（租车查询/续租）、**Synchrony**（50 万+ 商户融资优惠）、**Turkish Airlines**（查票/里程升舱支付）。

### 5.3 Meta 模型与工具链全景（`dev.meta.ai`）

| 产品 / 模型 | 定位 | 与 Muse 个人代理的关系 |
| --- | --- | --- |
| **Muse Spark** (`1.3` / `1.2` / `1.1`) | 主力多模态长上下文 Agentic/Coding 模型（1M context，$1.25/$4.25 per Mtok） | **当前驱动 Muse 个人代理的核心模型**（`1.3` 接近 SOTA 抗 Prompt Injection） |
| **Muse Wonder** (`1.0` / `Full`) | Meta 最强前沿模型，长程复杂工程与推理（1M context，$4/$20 per Mtok） | 2026-10 预告将优先向 Muse 订阅用户推出，驱动高智能 Artifact 生成 |
| **Muse Ember** (`1.1` / `1.0`) | 高性价比执行模型（1M context），适合子代理、路由与批处理 | 搭配 Spark/Wonder 承担高频轻量执行 |
| **Muse Image / Video / Voice / SAM 3.1** | 图像 2.0、视频 2.0、语音转写/实时语音、分割模型 | 支撑 Muse 的商品图生成、语音模式、播客与多模态理解 |
| **Muse Spark Open / Glimmer** | 开放权重模型（Spark Open 为 816B MoE / 42B 激活；Glimmer Apache 2.0 边缘蒸馏） | 面向自托管与端侧，不在 Model API |
| **Meta Model API & Muse Code** | 兼容 OpenAI/Anthropic SDK 的推理 API（`api.meta.ai/v1`）与终端/CI 编码 Agent | 开发者工具链；**Muse 个人代理本身目前无公共 API** |

> **生态四层分工**：Meta 内置 Connectors & Skills（官方自带） + `platform.muse.ai`（平台审核分发） + **Poppy**（协议层开放自助接入） + **Custom Connectors & 自建工具**（用户侧即时扩展，Meta 不审核）。

---

## 6. 定价体系、额度与准入条件

### 6.1 订阅档位（官方 Help Center，美元计价）

| 档位 | 月费 | 周 Token 额度 | 美国电话代打限额 | 备注 |
| --- | --- | --- | --- | --- |
| **Free** | **$0** | 有周用量上限（官方未公开具体数值） | 仅 Early Access 抽中者可用（≤5 通/天，同商家 ≤2 通/天） | 功能与其他档位一致，仅额度不同 |
| **Power** | **$20 / 月** | **500M Muse tokens / 周** | **10 通 / 天**（同商家 ≤5 通/天、≤5 通/小时） | 自动月续订，周额度不滚存 |
| **Maximum** | **$100 / 月** | **3B Muse tokens / 周** | **20 通 / 天**（同上） | 社区常简称 Max |

- **附加 Token 包（One-time tokens）**：免费用户和订阅用户均可在 `Settings → Usage → Buy additional tokens` 按金额一次性购买；**永不过期**（取消订阅也保留）、不可退款转让；额度用尽时官方提示“可能切换至不同 AI 模型”。
- **电话计费保护**：未接通（忙音/语音信箱/空号）的 24 小时内前 10 通不计额度。

### 6.2 准入条件与地区覆盖

- **年龄与账号**：须满 **18 岁**（或当地成年年龄），使用 **Meta 账号**登录，同意 Meta 订阅条款与 Muse 补充条款。
- **地区状态**：官方 Help Center 标注产品仍处 **limited testing**（可用权益以 onboarding 展示为准）；`/business` FAQ 明确点名开放 **美国、加拿大、新加坡、日本、墨西哥、英国**；电话代打与 AI 眼镜 Beta 目前仅限美国（AI 眼镜排除伊利诺伊与德克萨斯州）。`[社区/媒体]` 2026-11 底报道已陆续扩展至约 50 个国家/地区（未在 Help Center 官方页面直接证实）。

---

## 7. 与本仓库 `muse-local` 的能力对照参考

结合本仓库 `README.md` 与 `docs/adr/`，当前 `muse-local` 在核心架构哲学上已高度对齐官方 `muse.ai`，以下对照供后续产品规划参考：

| 能力域 | 官方 Meta Muse（`muse.ai`） | 本仓库 `muse-local` 现状 | 差异 / 可借鉴方向 |
| --- | --- | --- | --- |
| 沙箱与权限分离 | 单 VM 内 `systemd-nspawn` Runtime Cell + 宿主侧 Sentinel / `hatch-authd` | 双 OCI 容器（`muse-sandbox` 无直连外网 + `muse-control` 内置 Sentinel/Vault） | 核心架构高度同源；官方额外引入了 **eBPF + LSM Tainted Egress 污点追踪** 与 **浏览器 CDP Broker（仅暴露 A11y Tree、禁 JS 执行）** |
| 凭证隔离 | `hatch-authd` Surrogate Token + Sentinel 边界即时替换 | Vault + Sentinel 内部 CA + **Stand-in Token** 边界替换 | 思路完全一致 |
| 对话与透明面板 | 非回合制 Main Chat + Side Chats + 顶部 Avatar（Activity/Permissions/Upcoming/Identity）+ Goals/Library/Ideas | Main Chat + Side Chat + Steering 插话 + Activity/Artifacts/Library + Routines | 可进一步参考官方 **Goals（Tracking/Goals 分组）**、**Ideas 主动建议 Tab**、以及可直接编辑的 **`Identity.md / Soul.md / MEMORY.md`** 三文件范式 |
| 审批卡片 | 独立 UI 通道，5 档授权 + 结账商品预览/Stripe Link 一次卡 | 聊天内联三态 Approval 卡片 + 24h 超时 + 完整审计日志 | 官方区分 `Read / Write / Sensitive write`（敏感写禁止 Always allow）并细化 `Allow for this task / site` 粒度 |
| 浏览器与接管 | 云端 Headed Chromium + `Take control` 期间硬锁 Agent | Playwright Headed Chromium + noVNC + Takeover 硬锁工具 | 交互模型一致；官方还有 Chrome 侧边栏扩展与 macOS 桌面 Computer Use |
| 开放生态 | `platform.muse.ai` + **Poppy 协议** + Custom Connector + 电话代打 | BYO OAuth（Gmail/Calendar）+ 通用 MCP 连接器（HTTP/SSE/stdio） | `muse-local` 的通用 MCP 接入灵活度高；未来如做网站交互可关注 Poppy `/.well-known/poppy.json` 标准 |

---

## 8. 未登录无法核实的信息边界

1. **Free 档具体每周 Token 数值**与**附加 Token 包的具体售价档位**（Help Center 未公开，仅在 App 内设置页可见）。
2. **登录后的实时 Connectors 完整目录**（随账号与地区动态变化；社区列出之 30+ 合作方未逐一在 Help Center 证实）。
3. **WhatsApp 入口的具体交互细节与权限限制**（首页确认支持，但 Help Center 未抓取到独立说明文章）。
4. **Windows 桌面端 Computer Use 的能力边界**（macOS 有详尽官方文档，Windows 仅确认提供安装包）。
5. **Activity Log 的留存周期与导出格式**（官方未说明留存天数，仅提供全量 `Download your Muse data`）。
6. **`platform.muse.ai` 登录后提交表单的实际字段与门户界面**、以及 Poppy 接入与平台 Connector 目录的后台互通关系。
7. **Muse Charm 硬件定价与开售国家**，以及官方确切的全球开放国家白名单。

---

## 9. 截图清单与子代理分报告索引

### 9.1 四份并行子代理深度调研原稿

1. **[01-product-and-pages.md](notes/01-product-and-pages.md)**（29.9 KB）— 域名变迁、11 个公开路由、首页与 `/business` 逐块拆解、设计博客与 `/support` 详解。
2. **[02-security-and-architecture.md](notes/02-security-and-architecture.md)**（50.0 KB）— Secure VM、Runtime Cell、Sentinel、Tainted Egress、浏览器/支付/邮件防御、Confidential VM、Bug Bounty、隐私政策与服务条款全文级拆解。
3. **[03-platform-poppy-ecosystem.md](notes/03-platform-poppy-ecosystem.md)**（49.5 KB）— `platform.muse.ai` 提交与审核规范、Poppy 1.0 协议六层技术细节与首批上线企业、Meta Model API / Muse Code / 模型家族全景。
4. **[04-in-app-features-and-pricing.md](notes/04-in-app-features-and-pricing.md)**（26.8 KB）— 8 类客户端形态、登录后导航/标签与设置结构、11 大产品内功能、订阅/Token 定价与 36 条一手官方链接索引。

### 9.2 截图目录汇总（共 28 张高清 PNG）

**一、Chrome DevTools 实拍公开站点截图（21 张，桌面 1440×900 2x Retina & 移动 390×844）**：
- 个人首页：[01-home-hero.png](screenshots/01-home-hero.png) · [01-home-full.png](screenshots/01-home-full.png) · [11-home-mobile-hero.png](screenshots/11-home-mobile-hero.png)
- 商业专版：[02-business-hero.png](screenshots/02-business-hero.png) · [02-business-full.png](screenshots/02-business-full.png)
- 安全隐私：[03-security-and-privacy-hero.png](screenshots/03-security-and-privacy-hero.png) · [03-security-and-privacy-full.png](screenshots/03-security-and-privacy-full.png)
- 支持中心：[04-support-hero.png](screenshots/04-support-hero.png) · [04-support-full.png](screenshots/04-support-full.png)
- 开发者平台：[05-platform-hero.png](screenshots/05-platform-hero.png) · [05-platform-full.png](screenshots/05-platform-full.png)
- 博客列表：[06-blog-index-hero.png](screenshots/06-blog-index-hero.png) · [06-blog-index-full.png](screenshots/06-blog-index-full.png)
- 四篇核心博客：
  - 设计理念：[07-blog-design-hero.png](screenshots/07-blog-design-hero.png) · [07-blog-design-full.png](screenshots/07-blog-design-full.png)
  - 安全架构：[08-blog-safety-hero.png](screenshots/08-blog-safety-hero.png) · [08-blog-safety-full.png](screenshots/08-blog-safety-full.png)
  - 漏洞赏金：[09-blog-securing-hero.png](screenshots/09-blog-securing-hero.png) · [09-blog-securing-full.png](screenshots/09-blog-securing-full.png)
  - Poppy 协议：[10-blog-poppy-hero.png](screenshots/10-blog-poppy-hero.png) · [10-blog-poppy-full.png](screenshots/10-blog-poppy-full.png)

**二、官方应用内 UI 与系统架构原图（7 张，源自 `muse.ai` 官方博客）**：
- [01-artifacts.png](screenshots/official-ui/01-artifacts.png)（1536×418）— 富交互 Artifacts 示例
- [02-veda-avatar.png](screenshots/official-ui/02-veda-avatar.png)（1600×1600）— 自定义 Avatar 虚拟形象示例（Veda）
- [03-status-activity.png](screenshots/official-ui/03-status-activity.png)（786×1254）— 助手中心实时状态与 Activity Log
- [04-goals-progress.png](screenshots/official-ui/04-goals-progress.png)（786×1130）— Goals 与 Tracking 进度视图
- [05-checkout-approval.png](screenshots/official-ui/05-checkout-approval.png)（786×1050）— 电商 Checkout 结账审批卡片（含 Stripe Link）
- [06-proactive-ideas.png](screenshots/official-ui/06-proactive-ideas.png)（1536×960）— Ideas 主动建议界面
- [07-system-architecture.png](screenshots/official-ui/07-system-architecture.png)（2842×1359）— Muse Secure VM / Runtime Cell / Sentinel 官方系统架构图
