# Meta Muse（muse.ai）线上产品实时审计与公用组件蓝图

> **审计日期**：2026-12-18
> **对象**：已登录的真实 `https://muse.ai/`（桌面视口 `1440 × 710`，DPR=2，macOS Chrome 159）
> **方式**：通过 CDP（`127.0.0.1:9333`）驱动已登录浏览器，全程**只读**：未发送聊天消息、未点赞/评论、未批准/拒绝、未连接/断开连接器、未保存任何设置或文档、未退出登录、未调整窗口尺寸。
> **产物**：`screenshots/` 61 张实拍 PNG（编号 `01`–`60`，见 §0.1）；`data/` 16 份 computed-style / DOM / token JSON 转储（见 §0.2）。
> **交叉参考**：`.scratch/muse-local-v1/ui-reference/v13-feedback/`（真实 System Files 表格、HEARTBEAT.md 编辑器、Drawer 开合 reflow、批准记录等对照图）、`.scratch/muse-local-v1/ui-reference/muse-webui-complete/`、`.scratch/muse-local-v1/ui-reference/v13-feedback/`、仓库 `packages/web/src/components/`。

---

## 0. 审计边界与产物索引

### 0.1 限制说明（诚实标注）

1. 本次会话期间 Muse 云端 VM 被轮换，重载页面后经历 `正在预热 → 正在连接… → 空闲中`。重载后 **右侧抽屉内容区（Activity/Approvals/Identity/Email）与任务详情弹窗会卡在 loading**（控制台错误 `[HatchQuerySubscriptions] Failed to subscribe to filesystem updates`）。因此：
   - 抽屉四 Tab、批准记录展开、身份渐变卡、邮箱骨架屏、预定任务弹窗、`IDENTITY.md` 编辑器、系统文件表格与 `HEARTBEAT.md` 编辑器均在**首次连接正常时**完成实拍与 DOM 测量（`01`–`18`、`39`–`52`）。
   - 任务详情弹窗（双栏）在两次尝试中仅捕获到真实 loading 外壳（`19`、`21`，960×646 弹窗 + spinner + "正在加载活动"）；其双栏内容结构以官方参考图 `muse-webui-complete/03-desktop-task-detail-subagent-modal-zh.jpg`、v13 `02-task-detail-subagent-modal.jpg` 以及仓库现有 `task-detail-modal.tsx` 对照。
   - 重载后的空白/预热状态截图（`22`、`54`–`58`）仅作过程记录，不是设计参考。
2. Muse 邮箱 Tab 在首次实拍时处于骨架屏加载态（`04`），只记录到 Tab 标题「收件箱」、右上角齿轮按钮与骨架行；未观察到真实邮件列表布局。
3. 所有像素尺寸除特别注明「目测」外，均为 `getComputedStyle` / `getBoundingClientRect` 实测值；CSS 变量来自 `document.styleSheets` + `:root` computed（共 1475 个自定义属性）。

### 0.2 截图索引（`screenshots/`）

| 编号 | 文件 | 内容 |
| --- | --- | --- |
| 01 | `01-main-chat-drawer-open-activity.png` | 主聊天 + 右侧抽屉「动态」Tab（打开态） |
| 02 | `02-right-drawer-approvals.png` | 右侧抽屉「批准」Tab（批准记录列表） |
| 03 | `03-right-drawer-identity.png` | 右侧抽屉「身份」Tab（SOUL/MEMORY 渐变双卡） |
| 04 | `04-right-drawer-email.png` | 右侧抽屉 4th Tab「邮箱」→ 收件箱（骨架屏） |
| 05 | `05-right-drawer-approvals-expanded.png` | 批准记录项展开（含代码块参数） |
| 06 | `06-right-drawer-identity-editor.png` | 「身份 → 编辑」打开全屏 `IDENTITY.md` 编辑器 |
| 07 | `07-editor-more-menu.png` | 文档编辑器右上「…」菜单（查看源代码/复制/下载/下载为 PDF/打印/删除） |
| 08 | `08-after-editor-close.png` | 编辑器关闭后主聊天（抽屉收起态） |
| 09 | `09-main-chat-message-hover-actions.png` | 消息气泡 hover 操作轨（心情/回复/更多） |
| 10 | `10-left-rail-hover-feed.png` | 左侧 Icon Rail 悬停「动态」及 Tooltip |
| 11 | `11-bottom-more-menu.png` | 左下 `≡` 菜单弹层 |
| 12 | `12-shortcuts-modal.png` | 键盘快捷键弹窗（⌘/） |
| 13 | `13-chat-list-panel.png` | 左二级栏（主聊天/旁聊列表 + 搜索） |
| 14 | `14-sidechat-hover.png` | 旁聊行 hover（时间 + `…`） |
| 15 | `15-sidechat-context-menu.png` | 旁聊右键菜单（置顶/重命名/归档/删除） |
| 16 | `16-sidechat-options-menu.png` | 旁聊面板「…」选项菜单 |
| 17 | `17-drawer-open-activity.png` | 抽屉「动态」Tab（另一时刻） |
| 18 | `18-scheduled-tasks-modal.png` | 「查看所有预定任务」弹窗（512×233） |
| 19 | `19-task-detail-modal.png` | 活动详情弹窗（960×646 loading 外壳） |
| 20 | `20-drawer-scrolled.png` | 抽屉活动列表向下滚动 |
| 21 | `21-task-detail-modal-2.png` | 活动详情弹窗第二次 loading 捕获 |
| 22 | `22-after-reload.png` / `22-warmup-warming.png` | 重载后「正在预热」状态（过程记录） |
| 23 | `23-global-search-modal.png` | 全局搜索 ⌘K（最近访问） |
| 24 | `24-global-search-results.png` | 全局搜索输入「微信」后的结果 |
| 25 | `25-feed-view.png` | 动态（Feed）页 |
| 26 | `26-feed-filter-popover.png` | 动态版块说明弹窗（非 popover，实际是 512×442 dialog） |
| 27 | `27-feed-post-menu.png` | Feed 帖子 `…` 菜单（我为何创建此内容/删除） |
| 28 | `28-feed-discussion.png` | 点击「讨论」后左侧停靠回复栏 + 引用条（未发送） |
| 29 | `29-feed-full.png` | 关闭停靠栏后的 Feed 全宽 |
| 30 | `30-ideas-view.png` | 点子（Ideas）页 |
| 31 | `31-ideas-item-menu.png` | 点子项 `…` 菜单（立即开始/更多类似内容/不感兴趣） |
| 32 | `32-goals-view.png` | 目标（Goals）页 |
| 33 | `33-goals-create-view.png` | 创建健康目标弹窗（420×210） |
| 34 | `34-library-spaces.png` | 资源库 → 空间 空态 |
| 35 | `35-library-documents.png` | 资源库 → 文档 空态 |
| 36 | `36-library-images.png` | 资源库 → 图片（加载骨架态） |
| 37 | `37-library-video.png` | 资源库 → 视频 |
| 38 | `38-library-podcasts.png` | 资源库 → 播客 空态 |
| 39 | `39-library-system-files.png` | 系统文件表格（顶部） |
| 40 | `40-library-system-files-scrolled.png` | 系统文件表格（文件行） |
| 41 | `41-heartbeat-file-view.png` | 系统文件 → `HEARTBEAT.md` 全屏编辑器 |
| 42–52 | `42-settings-modal-general.png` … `52-settings-legal.png` | Settings 全部 11 个分组（通用/浏览器/连接器/钱包/安全存储/权限/消息渠道/设备/数据控制/帮助与支持/法律信息） |
| 53–58 | `53-chat-view.png` … `58-reload-root-blank.png` | 重载/连接过程记录（非设计参考） |
| 59–60 | `59-final-main-chat.png` / `60-final-clean-main-chat.png` | 审计结束前恢复的干净主聊天 |

### 0.3 数据转储索引（`data/`）

| 文件 | 内容 |
| --- | --- |
| `tokens.json` | 全站 1475 个 CSS 变量（root + body）与 1595 条样式表变量 |
| `left-rail.json` | 左侧 Rail 结构、aria-label、rect |
| `chat-list-panel.json` | 左二级栏面板/搜索/列表项 computed |
| `main-chat-styles.json` | 主聊天头部、气泡、输入栏、选项按钮等 computed |
| `drawer-activity-dom.json` / `drawer-activity-styles.json` | 抽屉 Activity 完整 DOM/computed（头像、Tab、预定任务、活动卡） |
| `file-editor-styles.json` | 文档编辑器 header/toolbar/正文（blockquote、h1、p）computed |
| `global-search-styles.json` | ⌘K 弹窗、输入框、结果行 computed |
| `feed-styles.json` / `feed-detail.json` / `feed-guidance-dialog.json` | Feed 页面、帖子、动态版块说明弹窗 |
| `ideas-styles.json` | Ideas 页面 |
| `goals-styles.json` / `goal-create-dialog.json` | Goals 页面与创建目标弹窗 |
| `library-spaces.json` | 资源库侧栏、头部按钮、空态 |
| `settings-general.json` | Settings 弹窗与通用面板导航/卡片 |

---

## 1. 全局设计系统（实测 Token 与计算值）

### 1.1 色彩体系（computed / 设计 Token）

| 角色 | Token（live） | 值 | 实测用途 |
| --- | --- | --- | --- |
| 页面底色 | `--bg-primary` / `--color-bg-primary` | `#fcfcfc` | body、抽屉、弹窗、编辑器 header |
| 次级底色 | `--bg-secondary` / `--fill-secondary` | `#f3f4f5` | 分段条底、图标方块底、骨架、卡片底 |
| 纸白表面 | `--fill-primary` / `--fill-primary-elevated` | `#fff` | 分段条选中滑块、图标按钮圆底 |
| 半透明次级填充 | `--fill-secondary-elevated` | `#0000000d` | 浅灰圆角分组卡（Settings 卡片、按钮 `选择`、`创建空间` 以外的灰 pill） |
| 次级填充 hover / pressed | `--fill-secondary-elevated-hover` / `-pressed` | `#00000013` / `#0000001a` | 行/按钮悬停、按压 |
| 侧栏底色 | `--fill-secondary-elevated-sidebar` | `#f2f2f2` | 侧栏辅助底 |
| 玻璃厚/常规/薄 | `--fill-blur-thick` / `-regular` / `-thin` | `#ffffffc2` / `#ffffffa3` / `#ffffff8a` | 聊天 pill、输入栏、菜单、弹窗关闭钮（配 `backdrop-filter`） |
| 分隔线 | `--fill-divider` | `#0000001a` | 抽屉左边线、编辑器 header 底边、卡片分割线 |
| 对话框遮罩 | `--fill-dialog-overlay` | `#0000001a` | modal 背景（截图实测背景仅轻微变暗） |
| 代码块底 | `--fill-code-block` | `#f3f4f5` | 行内代码 / 批准详情代码块 |
| 反色填充 | `--fill-inverted` | `#111112` | 深色元素 |
| 危险文本 | `--text-destructive` / `--icon-destructive` | `#c01f37` | 删除菜单项、重置 Muse |
| 主文本 | `--text-primary` / `--icon-primary` | `#111112` | 标题、正文、按钮 |
| 次文本 | `--text-secondary` / `--icon-secondary` | `#00040996` | 说明、时间、分组标签 |
| 三/四级文本 | `--text-tertiary` / `--text-quaternary` | `#0007115e` / `#0008144a` | 图标弱化、占位符 |
| 链接 / 强调色 | `--hatch-accent` / `--text-primary-link` | `#0064d4` | 链接、主按钮（见下方主按钮实值） |
| 强调 hover | `--hatch-accent-hover` | `#004eab` | 链接/蓝色按钮 hover |
| 强调浅底 | `--hatch-accent-bg` / `-btn-bg` / `-btn-bg-hover` / `-btn-border` | `#0064d40f` / `#0064d41a` / `#0064d429` / `#0064d44d` | 蓝色浅底 pill / 边框 |
| 主按钮实色 | `--hatch-primary-action-background` | `color-mix(in srgb, #0064d4 90%, #000)`（computed `#005abf`） | 「创建空间 / 创建图片 / 创建健康目标 · 立即开始 / 保存」等主按钮 |
| 成功色/底 | `--text-success` / `--icon-success` / `--status-success-tint` | `#008200` / `#e6fbe5` | 「追踪」绿标题与绿点 |
| 警告 / 错误 | `--text-warning` `#c65323`；`--status-error` `#fa4758` | — | 提示与错误 |
| 聊天气泡 | `--hatch-agent-bubble-bg` | `#e9eaeb` | 助手气泡（注意不是 `#f3f4f5`） |
| 用户气泡 | `--chat-user-bubble` | `#B8DBFE` | 用户气泡 |
| 聊天文本 | `--chat-agent-text` / `--chat-user-text` | `#111112` | 两侧气泡文字都是主文本色 |
| 轨迹图标后景色 | `--fill-task-banner` | `#eeeff0` | 任务横幅 |
| 滚动条滑块 | `--scroll-thumb` | `#0000006e` | 4px 悬浮滚动条 |
| 骨架 | `--skeleton-fill-elevated` | `#f3f4f5` | 骨架块 |

> **结论**：真实 Muse 是「近白 `#fcfcfc` + 灰阶 `#f3f4f5`/`#e9eaeb` + 单一品牌蓝 `#0064d4`（主按钮 `#005abf`）+ 绿 `#008200` + 红 `#c01f37`」的克制体系；**没有紫色/violet 主色**，也没有 `zinc-*` 色阶滥用。

### 1.2 字体排印（实测）

- 实际 font-family：`optimisticAI, "optimisticAI Fallback", Optimistic, system-ui, sans-serif`（全站 body、聊天气泡、编辑器均相同）。
- 等宽：`--font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace`（代码块、批准参数）。
- 字重档：400 / 500 / 600（极少 700）。

| 语义 Token | 字号/行高/字重 | 实测用例 |
| --- | --- | --- |
| `text-title-1-emphasized` | 30/34 · 600 | 文档编辑器 H1（实测 30px/34） |
| `text-title-2-medium` | 22/28 · 500 | 抽屉头像下名称「Muse」（实测 22/28 500） |
| `text-title-3` | 18/26 · 400 | Ideas 副标题（实测 18/26 400） |
| `text-title-3-emphasized` | 18/26 · 600 | 设置面板标题、弹窗标题、Goals 分组标题、编辑器「追踪」 |
| `text-title-3-medium` | 18/26 · 500 | Feed 帖子标题、Goals 复选框标题、Ideas 标题 |
| `text-subheadline` | 14/20 · 400 | 标准 UI 标签/说明（通用列表、卡片行） |
| `text-subheadline-medium` | 14/20 · 500 | 按钮文字、导航项、选项卡、活动标题 |
| `text-footnote` | 13/18 · 400 | 时间戳、说明、表格单元格（系统文件名实测 `text-footnote` 13/18） |
| `text-footnote-medium` | 13/18 · 500 | 搜索结果分组「最近访问」、按钮 13px 标签 |
| `text-body` / `-medium` / `-emphasized` | 16/22 · 400/500/600 | 设置行、卡片标题、对话框标题 |
| `text-response` | 16/26 · 400 | 文档编辑器段落（实测 16/26） |
| `text-caption-1` | 12/16 · 400/600 | 小块 caption、编辑器工具栏 H1/H2/H3（12/16 600） |
| `text-caption-2` | 11/13 · 400/500 | 动态作者 handle `@guanguan6601`（实测 11/13） |
| 页面大标题（实测） | **34/40 · 600** | `动态` / `点子` / `目标` / `空间` / `系统文件` 的 H1（类名 `text-lg-title-3-emphasized`） |
| 正文聊天气泡（实测） | 16/24（外层）/ prose 内 15/24 | 助手气泡 16/24；内部 markdown prose 15/24 |
| 输入框（实测） | 15/24 · 400 | Composer textarea（`placeholder:text-transparent`，占位由覆盖层渲染） |
| 菜单项 | 16/24 · 400（实测 `fs 16px`） | 底部菜单、旁聊右键、编辑器更多菜单项 |

### 1.3 圆角 / 阴影 / 模糊 / 动效

| 类别 | 实测 Token / 值 | 用例 |
| --- | --- | --- |
| 圆角 | `--radius-8` 8px、`10` 10px、`12` 12px、`16` 16px、`22` 22px、`32` 32px | 工具栏钮 8；活动/选项/导航行 10–12；卡片 16；气泡 `min(22px, 60%)`；大面板 `squircle-32` 计算值 **39.8138px**（超椭圆） |
| 圆角（胶囊） | `rounded-full` = `1.67772e+07px`（9999px 级） | 顶栏 pill、输入栏 32px、按钮、分段条 |
| 阴影 | `--shadow-elevation-1` / `--shadow-blur-elevation-01` = `0 2px 8px #11111214, 0 2px 16px #1111120a` | 浮动 pill、分段条滑块、关闭钮 |
| 阴影 | 菜单/弹窗实测外阴影：`0 6px 16px rgba(17,17,18,.16), 0 8px 32px rgba(17,17,18,.12)`（`shadow-blur-elevation-03`） | 下拉菜单、弹窗面板、快捷键弹窗 |
| 模糊 | `--blur-elevation-01` 36px（`backdrop-blur-elevation-01`）；菜单 `backdrop-filter` 配白 0.76 底 | 聊天 pill、菜单、Composer |
| 缓动 | `--ease-in-out: cubic-bezier(.4,0,.2,1)`；`--ease-out: cubic-bezier(0,0,.2,1)`；`--ease-in: cubic-bezier(.4,0,1,1)` | hover 颜色过渡（实测 0.15s cubic-bezier(.4,0,.2,1)）；rail 图标 `transition-[background-color,opacity] duration-200` |
| 动效时长 | 默认 `--default-transition-duration: .15s`；菜单/对话框 `duration-150 ease-out` + `zoom-in-95/fade-in`；rail/分段切换 200ms | 观察截图动画中间态确认 |
| 骨架 | 灰块 `#f3f4f5` + 轻微闪烁 | 邮箱列表、设置「使用情况」、资源库卡片网格 |
| Lottie 图标 | Rail 图标为 320×320 viewBox 的 `data-hatch-system-lottie-poster` SVG（`SystemChat`/`SystemSearch` 等），`class="dark:invert"` | 左侧 Rail 5 个系统图标 |

### 1.4 图标体系与交互细节（实测）

- 线性/实心图标是 Muse 自有 SVG 图标集：`viewBox="0 0 24 24" fill="currentColor"`，常规渲染尺寸 **15 / 18 / 21 / 24 / 28 / 32px**；路径为圆润填充形（非 lucide 描边），常用禁用/点击态圆角 8–16px。
- 图标容器：`inline-flex shrink-0 items-center justify-center`，包裹 `m-0.5`，外层固定 `style="width:20px;height:20px"` 等。
- 光标：可点击项 `cursor-pointer`；选项按钮实测为 `default`（Muse 这一点与 AGENTS「可交互控件手型」约定不一致，**采用我们自己的 AGENTS 规则：全站可点击手型**）。
- 滚动条：悬浮式 4px 宽，圆角 4px，滑块 `rgba(0,0,0,.43)`（`--scroll-thumb #0000006e`），滚动轨道透明，滚动阴影 `0 0 0 1px #e9eaeb`。
- 焦点：搜索框聚焦显示蓝色描边（`--fill-outline #0064d4` / `--border-separator-focused` 混合色）。
- hover 高亮统一为 `#f3f4f5`（`fill-secondary`）或 `rgba(0,0,0,.05)`；行/菜单项圆角 10–12px；删除类为 `#c01f37`。
- 菜单统一规格：宽 **224px**，背景 `rgba(255,255,255,0.76)` + blur，圆角 16px，padding 6px，项高 **36px**、圆角 12px、padding 6px 8px、16px 文字、右对齐快捷键提示；项之间 0 gap，分组分割线 1px `--fill-divider`。

---

## 2. 空间架构与实测尺寸（1440×710 桌面）

```
x=0..72    rail 72px（透明底，图标 44×44 圆形热区、图标 32px）
x=72..312  context panel 240px（聊天列表/搜索；资源库时为 280px）
x=72..1440 chat stage（flex-1）→ 内容列 max-width:768px（内边距 24px → 内容 720px）
x=1080..1440 right status drawer 360px（flex 兄弟列，不是浮层覆盖；border-left 1px #0000001a）
```

| 区域 | 实测 | 说明 |
| --- | --- | --- |
| 左 Rail | `[0,0,72,710]`，透明背景，无右边框 | 顶部头像 72×56 热区；主图标热区 72×56，内部 44×44 圆 + 32px 图标；y=125/181/237/293/349/405；「创建空间」y=477（上方 divider）；下载应用 y=594；设置≡ y=650 |
| Rail 图标间 | 步进 56px；「资源库」与「+」之间 16px + 分割线 | 分割线约 y=461–477 间 |
| Rail Tooltip | 高 28px、圆角 ~10px、bg `rgba(255,255,255,0.76)`、12px、左缘 x=68（紧贴 rail），带阴影 | `10-left-rail-hover-feed.png` 实测 `[68,251,40,28]` |
| 左二级栏（聊天） | 宽 **240px**，顶栏 60px，内边距 12px；bg `#fcfcfc` + 右边框 1px（`border-separator`） | 搜索 pill `[85,12,179,36]`，白 0.76 底、1px 边框、全圆角、左 10 右 16 内边距、gap 6；列表容器 x=73..312（pad 16/12） |
| 左二级栏（资源库） | 宽 **280px**，x=72..352；内边距 16px；搜索 pill 215×36 | `library-spaces.json` |
| 聊天内容列（抽屉关） | `max-w-3xl = 768px`；外框 x=372..1140（px-6 → 内容 720px） | `main-chat-styles.json` |
| 聊天内容列（抽屉开） | 舞台 72..1080（1008px）；内容外框 x≈186..954（768，含 24px padding） | 初始 DOM 实测；含约 12px 滚动条扣除 |
| 聊天内容列（侧栏开、抽屉关） | 舞台 312..1440（1128px）；内容外框 ≈492..1260 |
| 右侧抽屉 | **360px**，`[1080,0,360,710]`；bg `#fcfcfc`，border-left 1px `rgba(0,0,0,.1)`；`pointer-events-auto relative z-10 flex shrink-0`（**flex 兄弟列**） | 与 Ticket 21 要求一致；当前仓库实现仍是 `fixed` 浮层 |
| 抽屉内边 | 内容内边距 16px → 有效宽 327px（x=1097..1424） | 顶区 0..302px；tab 栏 302..346；滚动区 346..710 |
| 输入栏（抽屉关） | 外框 `[372,636,768,58]`，bg `rgba(255,255,255,0.76)` + 36px blur，radius 32，shadow elevation-1，padding 12px；textarea 15/24；加号 32×32 @ x=385；麦克风 32×32 @ x=1095 | 底边距 16px |
| 浮动头像（抽屉关） | 外包 `[700,12,112,98]` 顶部居中；头像约 64–72 圆形 + 下方白色胶囊「Muse / 空闲中」 | `08-after-editor-close.png` |
| 内容大标题 | H1 34/40 600，位于 `x=372, y=42`（左缘与内容列对齐）；子页右上操作按钮 y=44 | Feed/Ideas/Goals/Library 一致 |
| 列表主列宽 | 768px（`max-w-3xl` / `max-w-[768px]`）；卡片行常见 `-mx-2` 扩展至 784px | Goals 行 784px、Ideas 主列 768px |
| 页面滚动 | 主舞台独立滚动，overlay 滚动条 4px | — |

**响应式推论**：侧栏（240/280）与抽屉（360）均为**弹性列**，主舞台按剩余宽度居中重排；抽屉开合不覆盖聊天内容。

---

## 3. 逐界面审计（实测尺寸 + 视觉/交互 + 状态）

### 3.1 左侧 Icon Rail

- **顺序（由上到下，DOM aria-label 实测）**：
  1. 顶部头像（`A`，72×56，y=16，链接回聊天）
  2. `聊天`（A，y=125；激活态 44×44 圆底 `#f3f4f5`，右侧蓝色未读点；无文字）
  3. `搜索`（button，y=181，打开 ⌘K）
  4. `动态`（role=button，y=237）
  5. `点子`（y=293）
  6. `目标`（y=349）
  7. `资源库`（y=405）
  8. `创建空间`（+，y=477；上方分割线）
  9. `下载Muse应用`（y=594，仅部分布局出现）
  10. `设置`（≡ 三横线，y=650）
- **图标**：32px（聊天/搜索/动态/点子/目标/资源库为 320 viewBox Lottie poster SVG；创建空间/下载/设置为 24–32px 标准填充图标）。
- **hover**：44px 圆底 `#f3f4f5`，Tooltip 在 x=68、垂直居中、28px 高、bg `#ffffffc2`、radius ~10、12px。
- **激活**：当前页面对应图标显示 44×44 柔灰圆底并保留主文本色。
- **底部 ≡ 菜单（`11-bottom-more-menu.png`）**：浮层 `[76,535.5,224,168.5]`，bg `rgba(255,255,255,0.76)` + blur，radius 16，pad 6，外阴影同 elevation-3。4 项（36px 高，212px 宽）：`键盘快捷键 ⌘/`、`下载应用`、`报告问题`、`设置 ⌘,`；快捷键提示右对齐。点击外部/Esc 关闭。
- **Shortcuts 弹窗（`12-shortcuts-modal.png`）**：面板 `[496,32,448,646]`，bg `#fcfcfc`，`squircle-32`（39.8px），shadow elevation-3；标题「键盘快捷键」（左上 18/26 600 级别），关闭按钮 28×28 圆底白 0.76 位于 `[900,48]`；内容按 4 组（窗口管理 / 通用 / 编辑框 / 影音内容）分组，组标题 14/20 600 次文本色；行 16/22 主文本，右侧快捷键 14/20 次文本色；内容可滚动超出 646 高度。
- **对照现状**：仓库 `shell.tsx` rail 仅 **52px**、`rounded-xl`、hover bg `#EEF0F3`，底部菜单是 224 宽但 `fixed bottom-4 left-[56px]` 白底实心 + `border`；快捷键弹窗是 `max-w-md` 白底卡片、无分组、使用 lucide Keyboard 图标 + `kbd` 灰块——与 live 的 448×646 大面板 + 分组 + 右侧纯文本快捷键差距明显。

### 3.2 左二级栏（聊天上下文面板 / 旁聊）

- **打开方式**：点击左上「聊天」pill（`86×36`，位置 `[84,12]`，bg `#ffffffc2`，radius full，shadow elevation-1，16/22 500，左侧三横线图标 + 未读蓝点）。面板打开后顶部 pill 被搜索 pill 取代。
- **面板**：`[72,0,240,710]`，bg `#fcfcfc`，右边框 `border-separator`；顶部 60px 内：搜索 pill `[85,12,179,36]`（白 0.76、1px 边框、radius full、padding 0 16 0 10、gap 6、网络/放大镜图标 + 14/20 500「搜索」placeholder）+ 右上 `…`（`旁聊选项`，24×24，位于 `[272,17]`）。
- **列表**：
  - `主聊天` 行：`[85,60,215,36]`，radius 12，padding 0 4 0 8，14/20，激活/选中底色 `oklab(0 0 0 / 0.0255)`（≈ `rgba(0,0,0,.0255)`）。
  - 分组标题 `旁聊` 行 `[85,96,215,36]` + 右侧 `+` 24px 按钮（`旁聊选项` 同一行右上）——实际 `+` 在分组头右侧。
  - 旁聊项：`[85,169+36n,215,36]`，14/20 400（悬停项显示相对时间「周三」+ 右侧 24×24 `…`，行有浅底）。未读项文字加粗 500 + 蓝点（约 6px）。
  - 初始 5 条示例：「用 wechat-ilink-muse-bridge 接入微信」未读蓝点、「Hirender S3 免费替代调研」、「视频实现与 Computer Use 对比」、「Claude 与 Gemini 网页保活」、「微信看门狗改纯脚本」。
- **hover（`14-sidechat-hover.png`）**：行底色 `oklab(0 0 0 / 0.0255)`；右侧出现相对时间（13/18 次文本色）与 `…`（24×24，图标 15px）；`…` 按钮 `[272,175,24,24]`。
- **右键菜单（`15-sidechat-context-menu.png`）**：`[182,187,224,156]`，bg 白 0.76，radius 16，pad 6，shadow elevation-3；4 项 36px 高、radius 12、pad 6 8：`置顶`（图钉图标）、`重命名`（铅笔）、`归档`（归档盒）、`删除`（红 `#c01f37` + 垃圾桶）。每项左侧 15px 图标 + 6px gap。
- **`旁聊选项` 菜单（`16-sidechat-options-menu.png`）**：文本两行 `保持显示聊天面板`、`显示已归档的聊天`（可能是 checkbox/menuitemcheckbox，带图标区）。
- **对照现状**：仓库 `sidebar.tsx` 宽 240（符合），但有自己的滚动/详情结构、行 13px 字体、`rounded-xl`、hover 操作包含置顶/重命名/归档/删除 4 个独立按钮（live 仅在 hover 显示时间+`…`，4 操作在右键菜单/`…` 里）；当前右键菜单能力需核对是否已实现（Ticket 21 提到），但样式/结构仍是自造类名，且大量 `#hex`。

### 3.3 主聊天（Main Chat）

- **顶部浮层（抽屉关，`08`/`09`）**：
  - 左：聊天 pill `[84,12,86,36]`（86×36，白 0.76，radius full，shadow elevation-1，16/22 500，图标 20px）。
  - 中：浮动头像包 `[700,12,112,98]`（顶部居中；头像圆 ~64–72；名字 pill「Muse」14/20 600 + 状态「空闲中」12/16 次文本色带闪电圆图标；药丸白 0.76 + 阴影）。
  - 右：`免费的` 淡蓝胶囊（裁切在顶边，约 78×44，浅蓝半透明底、白字）+ `邀请` 按钮 `[1350,12,78,36]`（白 0.76，radius full，14/20 500，礼物图标 20 + 文字，padding 0 14 0 10）。
  - 抽屉打开时：头像隐藏/移入抽屉；顶部保留 pill、免费徽章、邀请按钮。
- **消息流**：
  - 容器宽 768（内 720），消息垂直排列；日期分隔 `12月17日 10:59`：12/16 次文本色，居中。
  - **助手气泡**：`bg #e9eaeb`，`color #111112`，`border-radius: min(22px, 60%)`（即 22px），padding **11px 15px**，min-height 44px，字体 16/24（内部 prose 15/24），实测宽 612（抽屉开、720 列内），max-width 每个气泡独占行宽（`w-full`）；圆角分组（`hatch-chat-groupable-bubble` + `rounded-22`）——同组连续消息有「组尾圆角收窄 6px」规则（class 里出现 `min(6px,60%)`）。
  - **用户气泡**：`bg #B8DBFE`，`color #111112`，右对齐，圆角 `min(22px,60%)`，padding 11px 15px，max-width **520px**，短文本实测 `78×44`。
  - **hover 操作轨（`09`）**：仅在气泡 hover 时出现于气泡右侧外（与气泡顶部对齐附近），实测按钮 `28×28`、圆形透明底、24px 内边距（`[1010,314,28,28]`、`[1038,314,28,28]`、`[1066,314,28,28]`），顺序 `留下心情`（emoji）→ `回复`（弯箭头）→ `更多选项`（…）；用户消息 hover 操作轨 27×27（更多选项/复制回复/回复）。
  - **快捷选项按钮组（Quick Options）**：在助手气泡内底部（`[405,321,582,42]` 相对 720 列），每条：全宽 582、高 42、圆角 10、padding 8px 10px、gap 8、字号 15/24、**1px dashed `rgba(0,8,20,0.29)`** 透明底；选中态实测为 `2px solid #111112` + 右侧黑色圆形对勾（勾 18px），文字左对齐；未选三项为虚线；hover 有颜色/背景过渡 0.15s。
  - 消息内链接：`#0064d4`，hover 下划线；行内代码 `#f3f4f5` 底 + `#004eab` 字；粗体 `#111112`。
- **输入栏（Composer）**：
  - 外框 768×58，`[372,636]`；bg `rgba(255,255,255,0.76)` + backdrop blur 36px（`backdrop-blur-elevation-01`），radius **32px**，`border: 1px solid transparent`，`box-shadow: elevation-1`，pad 12px；
  - 内部行高 32，外内边距「0 80 0 40」：左侧 `+` 附加文件 32×32（x=13），输入 textarea 从 x=53 开始宽 622、15/24、placeholder「消息」（实际 placeholder 渲染为覆盖文字 16/24 次文本色）+ 右侧麦克风 32×32（`语音输入一条消息`，距右 13px）；
  - 没有发送按钮（有内容时替换麦克风，截图中未捕获到该态；需在实现时按 Muse 习惯：有文字出现上箭头发送钮或保持占位，标注为「待确认」）。
- **侧边聊天停靠态（`28-feed-discussion.png`）**：在非聊天页点击「讨论」会在左 Rail 与主区之间出现停靠聊天列（宽 378px，含 `border-e` 边框），底部 composer 卡片 378×128，上方「正在回复Muse + 引用摘要 + X（忽略引用）」；正文区内容被推挤，右侧主区重新居中（如 Feed article x 从 308 移到 514）。这是 Flex 弹性重排的又一实证。
- **对照现状**：`main-chat-view.tsx` 气泡是「用户=accent 蓝底白字 + 圆角 20 + 14px」「助手=#F3F4F6 + 圆角 2xl + 14.5px」；无 `min(22,60%)` 分组圆角；选项按钮是实线边框 + `accent` hover；有独立的 token 统计文本（live 已无）；输入栏是 `rounded-3xl` 但无 768 宽度精确约束、无玻璃模糊/elevation-1 的精确组合；缺少 live 的中心浮动头像（目前 shell 里有 `AssistantAvatar` 顶部居中但尺寸/胶囊样式不同）。

### 3.4 右侧 Status Drawer（360px，flex 兄弟列）

#### 3.4.1 头部 + Tab 栏

- 抽屉容器：`[1080,0,360,710]`，bg `#fcfcfc`，border-left 1px `rgba(0,0,0,.1)`；可选分割拖拽热区在左侧 16px（`cursor-e-resize`）。
- 关闭按钮：36×36，位于 `[1392,12]`（end-3 top-0），图标 21px，颜色 `rgba(0,4,9,0.59)`/主文本；hover 圆底。
- 头像区：高 302（含 `px-4 pb-11`），头像 `128×128` 圆，`[1197,70]`；右下角编辑铅笔按钮 32×32 `[1296,169]`（白底圆 + shadow，20px 热区、15px 图标）；名称 `Muse` 22/28 500 位于 `[1233,206]`；状态行 16/24（`已连接` 绿 `#008200` 闪电圆图标 / `空闲中` 灰 / `正在预热` / `正在连接…`）。
- **Tab 栏（关键）**：`[1097,302,327,36]`，bg `#f3f4f5`，radius full，pad 4；4 个 Tab 各 **79×28**、radius 16、pad 6：顺序与图标：
  1. **动态**（3 行列表 icon，15px）
  2. **批准**（盾牌 + 对勾 icon）
  3. **身份**（指纹 icon）
  4. **邮箱**（信封 icon）——**live 第 4 个 Tab 是「邮箱」，不是「云电脑」**
  - 选中滑块：绝对定位 79×28 白底圆（`bg-fill-primary-elevated`）radius 16、shadow `0 2px 8px rgba(17,17,18,.08), 0 2px 16px rgba(17,17,18,.04)`；未选中图标 `text-text-secondary`，选中图标/文字主文本色。tab 间距为 0（4 等分）。
- 内容区：y=346..710，内边距 16px，宽 327。

#### 3.4.2 Tab 1「动态」（`01`/`17`）

- **预定任务分组头**：`2项预定任务`，`[1097,350,327,30]`，16/22 500，右端 chevron（上下箭头）——可折叠。
- **预定任务行**：`[1089,384,343,74]`（`-mx-2` 扩展），`rounded-10`，pad 8，gap 8，hover `#f3f4f5`；左图标为 **40×40 PNG 图片**（`/images/activity-icons/clock@2x.png`，rounded-10，非 SVG）；右侧文本列 gap 0.5：标题 14/20 500（截断）、第二行 13/18（「2分钟后」，首词主文本色 + 次文本色）、第三行 12/16 次文本色 tabular-nums（「每15分钟」）。
- **查看全部**：`查看所有预定任务` 按钮 327×36，radius full，14/20 500，居中；点击打开弹窗 `18`（512×233，标题「预定任务」，2 行 40 图标 + 标题 14/20 500 + 今天14:51 13/18 + 每15分钟 12/16；右上关闭 36 圆）。
- **活动时间线**：按日分组头 `今天` / `昨天` / `Dec 16` 等：`[1097,589,327,30]`，16/22 500，右侧 chevron；分组内活动卡片 `[1089,623,343,74]`，style 同任务行；左侧 40×40 圆角方块（`bg-fill-secondary`）内 18px 对勾圆图标；文本 14/20 500 标题 + 13/18 次文本副标题（英文摘要）+ 13/18 次文本时间（7:34）。
- **点击活动卡片**：打开「活动详情」弹窗 `19`/`21`——`[240,32,960,646]`，bg `#fcfcfc`，`squircle-32`，右上 36×36 关闭钮；内容 loading 时显示小 spinner + 「正在加载活动」。真实双栏内容按参考图 `03-desktop-task-detail-subagent-modal-zh.jpg`/`02-task-detail-subagent-modal.jpg`：顶部状态胶囊（如「已完成」）+ 标题；**左栏**竖向步骤时间线（圆点/竖线/图标，分组 `子智能体 01`，步骤行 12–13px，已完成对勾）；**右栏**摘要（标题 20–22px + 段落）、输出/工具列表、实时浏览器缩略图（占据右栏约 55–60% 宽）；整体 960×646 圆角大弹窗。

#### 3.4.3 Tab 2「批准」（`02`/`05`）

- 标题 `批准记录`（section aria-label=批准记录），无额外大标题；列表从 y=384 开始。
- 每条批准：按钮 `343×116`（展开后更高），`rounded-10`，`-mx-2`，pad 8，hover `#f3f4f5`；布局：左 32×32 图标方块（`bg #f3f4f5`，rounded-8，内含 18px 地球/放大镜或 Gmail 图标）+ 右侧内容 gap 0.5：
  - 标题 14/20 500（如「把信息分享给 agenthansa.com」）；
  - 描述 14/20 次文本色（2 行截断，末尾显示「此任务来自 Muse 后台工作。」）；
  - 状态行 13/18 次文本色：`超时 · 5天前` / `已允许一次 · 22小时前` / `始终允许网站 · 5天前`（v13 参考图）；
  - 右侧 chevron 16px（展开/收起）。
- 展开态（`05`）：出现「隐藏批准详情」文字链接 + 代码块（等宽 13px，bg `#f3f4f5`，圆角 12，内边距 12，可水平/垂直滚动，显示完整 python 脚本参数）——展示待执行动作的精确参数，不只是摘要。

#### 3.4.4 Tab 3「身份」（`03`/`06`）

- 顶部卡片：`Muse` 名称（16/22 500）+ 右侧「编辑」按钮（全宽 327×?，浅灰底 `rgba(0,0,0,.05)`，胶囊圆角，14/20 500，铅笔图标）。
- 双渐变卡（两列网格，gap 16）：每卡 ~160×160（327 内两列），圆角约 **24px**，白色文字：
  - 左：`人设`（红/暗红渐变 + 纹理），副标题 `请谨慎访问`（12/16，半透明白），左下日期 `11.27.26`（12/16），右下白色心形图标；
  - 右：`记忆`（蓝/靛蓝渐变），副标题 `请谨慎访问`，日期 `12.17.26`，右下心形；
  - 卡内标题 16/22 600 白色；卡片左上内边距约 16。
- 点击「编辑」/卡片 → 进入全屏 `IDENTITY.md` 编辑器（见 3.5；注意从抽屉进入时抽屉让位为整页编辑器，左 Rail 保留）。

#### 3.4.5 Tab 4「邮箱」（`04`）

- 顶部标题 `收件箱`（16/22 500）+ 右上 28–32px 齿轮设置按钮（`aria-label` 未捕获，图标为齿轮）。
- 内容为加载骨架：每行 2–3 条浅灰圆角骨架（名称 / 主体 / 多行文本），行间距 16，总宽 327；列表无边框卡片（直接铺在 `#fcfcfc` 上）。
- 真实邮件内容在本次审计中未加载出来（见 §0.1）。

#### 3.4.6 对照现状（`assistant-drawer.tsx`）

| 对比项 | live | 当前实现 | Gap |
| --- | --- | --- | --- |
| 宽度 | 360px | `w-[min(340px,94vw)]` | 改 360 |
| 布局 | flex 兄弟列推挤主区（`relative z-10 flex shrink-0`） | `fixed inset-y-0 right-0 z-40` 浮层覆盖 | **P0**：改 shell flex 兄弟列 + width 0↔360 过渡；同步调整主区居中 |
| Tab | 4 等分，动态/批准/身份/邮箱，滑块 79×28 白底 elevation-1 | 4 列 grid（`grid-cols-4`），图标/功能与 live 有差异（现为安全盾/云电脑/身份/邮箱？以代码为准） | 对齐顺序与 icon、滑块实现；去掉绿色红点 if not live |
| 头像 | 128 圆、编辑钮 32、名称 22/28 500 | 88 圆、名称 19px | 改为 128/22px |
| 关闭钮 | 36 圆形位于 `[1392,12]`（end 12） | 32 圆形、px-3 pt-3 | 36、位置对齐 |
| 头部状态 | 已连接 #008200 / 空闲中 / 正在预热 / 正在连接… | 自造状态色点 | 统一 token/图标 |
| 预定任务图标 | PNG 40×40 clock；活动图标 40×40 圆角方块 | 圆底 32/self-made | 采纳 40×40 方块 + 内 18 icon |
| 行高 | 任务/活动行 74px 高、343 宽、radius 10 | 自造 2xl/px-1.5 py-2.5 | 统一 ActivityRow 组件 |
| 批准记录 | 展开代码块 + 「已允许一次 · 22小时前」状态行 | 现有 approval-card 独立模块 + sentinel 页 | 统一 ApprovalHistoryItem 并复用 |
| 身份卡 | 红/蓝渐变 24 圆角双卡 + 日期 + 心形 | 现 soul-editor modal 是 textarea 模态 | 新增 IdentityGradientCard 与全屏编辑器 |
| 邮箱 | 收件箱 + 齿轮 + 骨架行 | 现是否有对应 panel？（检查 `assistant-drawer` tabs） | 新增 EmailInboxPanel |

### 3.5 全屏文档编辑器（`06` `IDENTITY.md` / `41` `HEARTBEAT.md`）

- **布局**：Rail（72）保留；编辑区从 x=72 到 1440 全宽；**无左侧二级栏**（全屏替换），bg `#fcfcfc`。
- **Header（60px 高）**：`[72..1440, 0..60]`，bg `#fcfcfc`，底部 1px 分隔线（`border-fill-divider`）。
  - 左：返回/并排按钮 36×36（`[92,12]`，`aria-label="打开并排聊天"`，21px 图标，看起来像侧栏收合方框）；文件名 `IDENTITY.md` / `HEARTBEAT.md` 位于 x=140，`text-body-emphasized` 16/22 600（`max-w-72 truncate`）。
  - 中：格式化工具栏（居中块 `left:617..903`，高 36）：`B`（粗体，aria-label=粗体）、`I`（斜体）、竖直分隔线、`H1` `H2` `H3`（12px/16 600 文本按钮）、竖直分隔线、无序列表（点符清单）、有序列表（编号清单）。按钮 **36×36**，圆角 **8px**，透明底，hover `bg-fill-secondary-elevated`（`rgba(0,0,0,.05)`），图标 21px（H1/H2/H3 为 12px 600 文字）。按钮间距 2px；分隔线为 1px 宽、高约 20px、`--fill-divider` 色。
  - 右：`…` 更多操作 36×36 圆（`[1348,12]`），`关闭` 36×36 圆（`[1392,12]`，图标 21px）。
- **更多操作菜单（`07`）**：`[1160,53.5,224,253]`，menu 表面规格同 §1.4；顺序：`查看源代码`（代码图标）→ 分隔线 → `复制`、`下载`、`下载为 PDF`、`打印` → 分隔线 → `删除`（红 `#c01f37`，垃圾桶）。菜单项 212×36、radius 12、pad 6 8。
- **正文区**：内容列 x=396，宽 **720px**，起始 y=140（header 60 + 80 顶部留白）；正文可编辑（Lexical，`contenteditable=true` + `data-lexical-text`），但本次审计未键入任何字符。
  - 首段 `blockquote`：左侧 **3px** 边框 `border-fill-divider`，左内边距 16px，斜体，16/24，margin-bottom 12px；`About this file.` 加粗斜体；说明文字全部斜体。
  - `H1`：30/34 · 600，margin-top **56px**，margin-bottom 12px。
  - 段落：16/26，margin-bottom 12px。
  - 列表：`ul` list-disc，项间紧凑；列表 margin-bottom 8px（类 `[&_ul]:!mb-1 [&_ol]:!mb-1`）。
  - 字体全部 `optimisticAI`；文本 `#111112`。
  - 保存状态：编辑器右上没有可见「保存中/已保存」标签（自动保存）；对话框/read-only 概念实际是**可编辑**的；本次只读审计未触发输入。
- **对照现状**：当前 `library-view.tsx` SystemFilesBrowser 是「左列表 + 右黑色 `<pre>` 预览」双栏，与 live「全宽表格 + 全屏富文本编辑器（Lexical 风格工具栏）」完全不符；当前 `soul-editor-modal.tsx` 是居中 textarea 弹窗 + 保存按钮，而 live 是整页编辑器 + 顶部工具栏 + 自动保存 + 更多菜单。需要新增 `DocumentEditor` 公用壳层（toolbar、content styles、more menu）与可编辑正文实现（可用 contenteditable/轻度富文本或 markdown 渲染 + 编辑态）。若只用 textarea，至少对齐外壳/工具栏/文件名与 blockquote 样式。

### 3.6 全局搜索（⌘K，`23`/`24`）

- 弹窗面板：`[464,178,512,355]`（最近访问态）/ 高度可随结果内容增长；顶端 y=178；宽 **512px**；bg `#fcfcfc`，`rounded-32` 实测 computed 24px（动画后可能为 32px；类名 `rounded-32` 对应 token 2rem=32px），shadow/blur elevation-3，z-50；无边框。
- 输入区：高 **64px**（`h-16`），padding `24px 18px 18px`（`px-4.5 pt-6 pb-4.5`），gap 4px；左侧 36×36 透明圆内 16px 放大镜；输入框 **17/22** 主文本，placeholder「搜索」；输入内容后右侧出现圆形清除 `×` 按钮；无发送按钮/无 ESC 提示文字。
- 列表：行 `[476,277,488,48]`，gap 1px，radius 12，pad 6，hover/选中 bg `#f3f4f5`；每行：左 36–40 圆图标（36 圆内 18 icon）+ 主标题 14/20 500 + 描述 13/18 次文本（单行截断）+ 右侧时间 `· 7小时前` 13/18 次文本。
- 分组头：`最近访问` 13/18 500 次文本（pad 1 8 4）。
- 空态/最近访问：显示 6 条最近会话（含主聊天、旁聊），首条高亮（bg #f3f4f5）。
- 输入后：结果即时按相关度重排，首条可能是「空间/文件夹」匹配（显示方形 checkbox 图标而非圆聊天气泡），随后是聊天结果；没有显式 tab 切换（单一列表）。
- 键盘：↑↓ 导航、Enter 打开、Esc 关闭（常规 cmdk 行为；代码中为 `cmdk-root`/`cmdk-item`/`cmdk-input-wrapper`）。
- **对照现状**：仓库 `command-palette.tsx` 有发送到聊天的特殊项、跳转视图与设置项，live 的 ⌘K 首屏是「最近访问 + 搜索聊天/文件」的极简搜索；样式上需对齐 512 宽、64 高输入区、48 行高、图标圆、分组标题 13px 次文本；功能上保留我们的命令能力可放在「无查询时」或新增 section，但视觉壳层必须统一。

### 3.7 动态（Feed，`25` `26` `27` `28` `29`）

- 页面头部：H1 `动态` 34/40 600 @ `(372,42)`；右上「编辑动态版块指示」36×36 圆形按钮 bg `rgba(0,0,0,.05)`（滑杆/筛选 icon）；无副标题。
- 主列：`article` 宽 896、padding `16px 64px 8px`（内容 768 对齐）；无卡片底/边框，帖子间用空白分隔。
- 帖子（`feed-detail.json`/`feed-styles.json`）：
  - 左侧 40×40 圆形头像占位（`bg #f3f4f5`，x=320 在 64 padding 内）——真实内容有头像图时填充；
  - 标题 18/26 500（`text-title-3-medium`）`[372,124,679,26]`；右上时间 13/18 次文本（「10小时前」）+ `…` 按钮 36×36（右缘 x=1148）；
  - 正文 16/24（`text-body`，链接 `#0064d4`，换行保留）；
  - 媒体占位：圆角 12，宽度视内容（如竖版 112×199 或横版 340×170），浅灰底；真实媒体图铺满；下方作者 handle `@guanguan6601` 11/13 次文本 pad 0 4；
  - 操作行：心形点赞按钮 40×40（24 icon 居中，aria-label「大爱」）；「讨论」按钮 78×40（padding 8 12 8 8，icon 18 + 13/20 500 文字，透明底圆角 full）；hover 微亮。
  - 帖子 `…` 菜单（`27`）：`我为何创建此内容`、`删除`（红），以及顶部时间戳（12月18日星期五4:34）在菜单中显示为 header 文本。
- 动态版块说明弹窗（`26`，点击筛选按钮触发）：`[464,134,512,442]`，bg `#fcfcfc`，`squircle-32`，shadow elevation-3；标题 `动态版块说明` 18/26 600 @ (488,150)；说明 16/22 次文本（两行）；textarea 464×260，bg `#f3f4f5`，radius **16**，pad `10px 12px`，14/20，聚焦蓝色描边；底部双按钮 226×36（gap 12）：`取消`（bg rgba(0,0,0,.05)，14/20 500）、`保存`（bg `#005abf`，白，14/20 500，radius full）；关闭 28×28 右上。
- 点击「讨论」：打开左侧停靠聊天栏（378px），内含会话摘要与底部回复区「正在回复Muse / 引用文本 + 忽略引用 X」——**未发送任何消息**，随后通过 X 取消并"最大化"关闭停靠栏。
- **对照现状**：`feed-view.tsx` 是白卡片 + 真 lucide 图标、文章间用 border-b、无 64px 侧边 padding、无浮动头像、无左侧停靠聊天、正文 13px；且 Feed 帖子写成固定 `1200+` 文字宽等。需按 live 重构为「无卡片"文章流" + 40 头像 + 18/26 标题 + 16/24 正文 + 40 操作钮 + 64px 内缩」。

### 3.8 点子（Ideas，`30` `31`）

- 页面头部：H1 `点子` 34/40 600 @ (372,42)；副标题 18/26 400 主文本 @ (372,92) 宽 768：`我一直在思考各种新奇的方式来帮你。我会把我觉着超棒的都点放在这里。`（以页面实际文案为准）。
- 主列：`[372,142,768,2654]`，`flex flex-col gap-8 pb-2`（gap 32px）。
- 列表项：
  - 每项 `flex` 行：左 40×40 圆头像占位（`bg #f3f4f5`，无边框）+ 中间文本列（`gap` 小）；标题 18/26 500 主文本（截图中显示粗体）；描述 14/20 次文本 `line-clamp-4 text-pretty`；右侧 `…` 按钮 24×24（`aria-label="<标题>的更多选项"`，位于 `[1116,162]`，即内容右缘 1140）。
  - 行间距约 28–32px（从 title y=146? 到下一项 270? 约 100–120px 每项含描述）。
  - 分组头：`财务管理` 等，16/24 500 主文本，位于 `y=574`，与列表间隔 ~32px，`pb-8px`。
- 项 `…` 菜单（`31`）：`[916,192,224,133]`：`立即开始`、`更多类似内容`、`不感兴趣`（红 `#c01f37`）；无图标？(需在实现时加对应图标或保持纯文字，live 截图这里未显示图标)。
- **对照现状**：`ideas-view.tsx` 有顶部面包屑（`Lightbulb + Ideas` 12px）与 30px H1、`space-y-9`、每项是 36? 的渐变圆角图标（不是 40 灰色圆）、`rounded-2xl hover bg`、标题 14px、描述 12px、右侧 `MoreHorizontal` 7×7 圆按钮直接触发发送而非菜单。与 live 差异大：**live 是 34px H1 + 18/26 副标题 + 40 灰圆 + 18px 标题 + 14px 描述 + `…` 菜单**。

### 3.9 目标（Goals，`32` `33`）

- 头部：H1 `目标` 34/40 600 @ (372,42)；右上 `…` 36×36 圆形按钮 `bg rgba(0,0,0,.05)`。无副标题。
- **追踪分组**：标题 `追踪` 18/26 600 绿色 `#008200`（`text-title-3-emphasized`），左侧绿色圆点（约 24px 圆外圈/8px 绿点）@ `[408,110,36,26]`；下方追踪项：
  - 行宽 784（`-mx-2` 从 364 到 1148），高 68，radius **12**，padding `10px 8px`，gap 12px，hover/当前 bg `#f3f4f5`（实测第一行处于 hover 底色）；
  - 左 checkbox 20×20（方形圆角，灰色描边，未勾选态）；右侧文本列：标题 16/22 500（`text-body-medium`）、描述 14/20 次文本 `line-clamp-2`；行右端 `…` 24×24；
  - 2 条示例：「微信 iLink 通道」「Hermes Agent 新版报告」。
- **创建目标分组**：标题 `创建目标` 18/26 600 @ (372,344)；7 个分类行（y 从 ~380 起，每行约 52px）：图标 24px（心形/双人/美元/公文包/调色盘/笔记本/方框对勾）+ 标签 16/22 500 + 右侧 chevron 16px（无底色，hover 高亮行）；依次：健康、人际关系、金融、职业、兴趣、效率提升、其他。
- **创建目标弹窗（`33`）**：点击分类后弹出：`[510,250,420,210]`，bg `#fcfcfc`，`squircle-32`，shadow elevation-3；标题 `创建健康目标` H2 18/26 600 @ (534,267)；描述 P 16/22?（实测 16px 字、矩形 372×66，行高约 22）次文本；主按钮 `立即开始` 372×44，bg `#005abf`，radius full，白字 14/20 600，带魔法棒图标；右上关闭 28×28（白 0.76 圆 + shadow elevation-1）。
- **对照现状**：`goals-view.tsx` 目前是自造卡片 + `CATEGORY_META` lucide 图标 + 内联创建表单?（文件 606 行）。需对齐：34px H1、追踪 18/26 绿色 #008200、行 784×68 radius 12、标题 16/22 500、描述 14/20、分类行 + 420×210 创建提示弹窗（而非内联表单/大卡片），主按钮 #005abf 44 高。

### 3.10 资源库（Library，`34`–`41`）

- **左侧二级栏**：`[72,0,280,710]`，bg `#fcfcfc`，内边距 16px（右边界在 352）；顶搜索 pill `[84,12,215,36]`（同聊天侧栏样式，输入「搜索」14/20 500）；分组：
  - 标题 `文件` 14/20 500 次文本 @ (84,60)（行高 36）；
    - `空间`（地球 icon）`[84,96,215,36]` 激活：bg `rgba(0,0,0,.0255)`，radius 12，pad 0 8，图标 20px，文字 16/24；
    - `文档`（文档 icon）`[84,133,215,36]`；
  - 标题 `影音内容` @ (84,212)；
    - `图片`（y=248）、`视频`（285）、`播客`（322）各 215×36；
  - 底部（bottom-pinned）`系统文件` `[84,656,215,36]`（文件夹 icon）。
- **主区**：内容从 x=352 开始；H1 `空间` 34/40 600 @ (376,42)（= 352+24）；右上动作按钮 @ y=44：`选择` 56×36（bg rgba(0,0,0,.05)，radius full，14/20 500）、排序 icon 36×36（同底色圆）、`+ 创建空间` 104×36（bg `#005abf`，白 14/20 500，radius full，pad 0 14 0 8，加号 icon 20）。
- **子视图**：
  1. `空间`（`/library/artifacts?view=web`）：空态居中地球 24 icon + `还没有空间` 15/20 500（`[839,407]`）；加载时显示 3 列卡骨架（首屏 3×2 圆角 20 卡，上半灰底、下半白底带 border）。
  2. `文档`（`?view=documents`）：标题 `文档`，按钮 `选择`/排序/`+ 创建文档`；空态 `还没有文档`。
  3. `图片`（`/library/media?view=images`）：标题 `图片`，右侧只有 `+ 创建图片` 蓝按钮（无选择/排序）；加载时 4 列方形骨架网格（圆角 20，gap ~16）。
  4. `视频`（`?view=video`）：标题 `视频` + `+ 创建视频`；空态。
  5. `播客`（`/library/podcasts`）：标题 `播客` + `+ 创建播客`；空态：波形 icon 24 + `还没有播客` 15/20 500 居中。
  6. `系统文件`（`/library/files`）：H1 `系统文件` 34/40 600；表格（无外框、无表头底）：
     - 表头：`名称`（x≈520）、`类型`（≈1010）、`上次修改`（≈1136）、`大小`（≈1275），14/20 500 次文本；行底线 1px；
     - 行：`[366,324,1020,48]`，radius 16，hover `bg-fill-secondary-elevated`（`rgba(0,0,0,.05)`）；
     - 名称列：左侧 32–36 方块图标（文件夹为淡蓝色底圆角 10；文件为浅灰底圆角 10 内文档图标）+ 名称 13/18 主文本（`text-footnote`）；`类型` 列（文件夹/Text）13/18 次文本；`上次修改`、`大小` 13/18 次文本右对齐。
     - 顶部文件夹（agents/assets/config/data/docs/dreams/hooks/memory/subscriptions/user/workspace）按字母序；文件：AGENTS.md / HEARTBEAT.md / IDENTITY.md / MEMORY.md / PROACTIVE_PREFERENCES.md / SOUL.md / TOOLS.md / USER.md。
- **点击文本文件**：通过 `?file=%2FHEARTBEAT.md` 打开全屏编辑器（与 §3.5 完全一致的 header/工具栏/正文/更多菜单），URL 保持 library/files 加上 file 查询参数。
- **对照现状**：当前 `library-view.tsx` 是 `max-w-5xl px-5 pt-10` 的单栏页面 + 自造顶部 `LibraryFilter` 标签（可能来自 sidebar）；**没有 280px 资源库专属侧栏**（当前 sidebar 是聊天线程列表，LibraryView 自己渲染过滤器 tab？需检查 shell 中 library 路由如何呈现 sidebar）；没有全宽系统文件表格（当前是双栏文件列表 + 黑色 `<pre>` 预览）；没有全屏文档编辑器；无骨架网格；无「选择/排序/创建空间」蓝按钮组。

### 3.11 设置弹窗（⌘,，`42`–`52`）

- **外壳**：`[320,55,800,600]`（居中，1440×710 下左右各 320、上下 55），bg `#fcfcfc`，`squircle-32`（39.8px），shadow elevation-3（无边框）。
- **两栏**：左侧导航宽 ~217（分隔线在 x≈537）；右侧内容 x=569，宽 527。
  - 左上标题 `设置` 18/26 600 @ (344,72)；
  - 导航项：`[336,115+36n,192,32]`（32px 高、间距 4px、radius 12、pad 6 8、14/20），图标 20px + 文字；选中 bg `rgba(0,0,0,.05)`（`fill-secondary-elevated`）且 fw 500；未选中 fw 400。**11 个主分组 + 退出**：
    1. 通用（齿轮）
    2. 浏览器（地球）
    3. 连接器（插头）
    4. 钱包（钱包）
    5. 安全存储（锁/盾）
    6. 权限（手掌）
    7. 消息渠道（气泡）
    8. 设备（显示器/手机）
    9. 数据控制（数据库/锁）
    10. 帮助与支持（问号圆圈）
    11. 法律信息（盾勾）
    - 底部 `退出`（登出图标，位于 `[336,607,192,32]`，文字 14/20 400，非红色）。
  - 右上关闭钮：28×28 @ `[1076,71]`，bg 白 0.76，圆，shadow elevation-1。
- **右侧内容标题**：H2 18/26 600 @ (569,72)（如「通用」等）。
- **内容通用样式**：
  - 分组标签：14/20 600 次文本（`rgba(0,4,9,.59)`），如「使用情况」「外观」；
  - 卡片：`[569,*,527,*]`，bg `rgba(0,0,0,.05)`，radius 16，padding 6px；
  - 行：高 56（单行）或 66（带副标题），左右内边距 12?；文本主 16/22；副标题 14/20 次文本，左；右侧状态/值/箭头 14/20 500、chevron 16px。
  - 开启态开关（数据控制）：灰色 track 约 44×26，圆滑块 22。
  - 选中单选（权限）：右侧黑色对勾 `✓` 20px；每行 66px 高，含标题 16/22 600? + 说明 14/20 次文本。
- **各分组实拍摘要**：
  - **通用**（`42`）：`Meta 账户` 卡片（左 Meta 无限符号图标 + 标题 16/22 600「Meta 账户」+ 副标题「密码、安全、个人详情」14/20 次文本 + 右上斜向箭头 `↗`；卡片 527×66）；`使用情况` 分组卡片（骨架：2 条进度条骨架 + 分隔线 + 1 条），高 ~? 200；`语言` 行 527×56（右侧 `>`）；`外观` 卡片 527×117：`模式` 行（左标签 16/22 + 右三段图标控件：太阳/月亮/显示器，选中项白圆滑块，高 36）与 `主题颜色` 行（8 个 24px 色点：奶油(带勾)/浅蓝/淡紫/粉/橙/绿/米/黑，右对齐）。
  - **浏览器**（`43`）：分组：`其他设备上的浏览器`（卡片行「在你的其他设备上使用你的浏览器」+ 右侧 `请求 ⌄`）；`读取权限`（`访问网站 请求 ⌄`）；`写入和删除权限`（卡内 3 行：`填写预存凭证`、`下载文件`、`上传文件`，均 `请求 ⌄`）；`后台操作`（`后台同步 允许 ⌄`）；下方可滚动区域另有 `重置为默认` 与 `Cookie / 清除云浏览器 Cookie`（危险操作需确认）。
  - **连接器**（`44`）：顶部搜索框 527×40（bg rgba(0,0,0,.05)，radius 16，左放大镜 16，14/20 placeholder「搜索」）；分段条 2 项「可用 | 已连接」527×36（bg rgba(0,0,0,.05)，滑块白 262×28，14/20 500）；`精选` 分组 3 列卡片（每卡 154×164? bg rgba(0,0,0,.05)，radius 16，应用图标 44 圆角 12，名称 16/22 600，描述 14/20 次文本，最多 2 行）；之后分类（`效率提升` 等标题 14/20 600 次文本 + 右「查看全部 >」14/20 500）：列表卡（内 3 行，每行 app icon 28 + 名称 15/20? 500 + 右侧蓝色 `连接` 14/20 500）；首屏可见 Gmail / Instagram / Google 日历；效率提升：Google 云端硬盘 / 表格 / 文档 / Outlook 邮件（连接）；社交与娱乐：Facebook / Messenger / Threads / Instagram 消息 / Spotify；健康：Eight Sleep / Withings；商业：Meta 商务管理平台 / GitHub / Canva / Dropbox / Zoom；旅行：Radisson / 土耳其航空 / Car Rental Brain / TheTravelClub.ai / StayThere；美食：Rappi / OpenTable（查看）/ Deglaze。
  - **钱包**（`45`）：说明文字；`支付方式`（Link 添加 / Shop Pay 添加）；`购买记录`；`预先批准的购买`。
  - **安全存储**（`46`）：标题「安全凭证存储空间」+ 说明 + 右上/右下「添加」。
  - **权限**（`47`）：`连接器默认设置` 卡片两行单选（执行某些操作前询问〔说明：在执行可能分享你的信息或做出重要更改的操作之前〕✓ / 始终询问〔执行任何操作之前〕）；`网页访问默认设置` 卡片两行单选（执行某些操作前询问〔说明〕✓ / 始终询问〔访问任何网站前先询问〕）；`管理权限` 卡片列表：连接器 3 ›、网站 2 ›、空间 0 ›、定时任务 2 ›、直接网络协议 8 ›；底部 `将批准授权重置为默认设置`（灰/危险按钮或文本）。
  - **消息渠道**（`48`）：说明 + `可用` 标签 + WhatsApp 卡片/按钮。
  - **设备**（`49`）：`手机和电脑` 卡片行 `SM-G996U1` / 副标题 `11月27日 · Android`。
  - **数据控制**（`50`）：`我们重视你的隐私` 卡片（图标 + 标题 + 描述 + 蓝色链接「详细了解」）；`帮助改进我们的 AI 模型` 卡片行 + 关闭态开关；其下说明文字；`导入记忆` / `导出你的信息` 两行卡片（带 `>`）；`重置Muse` 卡片（红色文字 `#c01f37`）+ 说明「永久删除你的Muse数据，包括聊天记录、文件和正在进行的任务。」。
  - **帮助与支持**（`51`）：`Muse帮助中心`、`提交反馈`、`报告问题`。
  - **法律信息**（`52`）：顶部说明「回复由 AI 生成，部分内容可能不准确或不恰当。详细了解（蓝链）」；链接卡片：Muse隐私政策、Muse补充条款、Meta 服务条款、Meta 隐私政策、Meta AI 服务条款，每行带右上 `↗`。
- **对照现状**：`settings-modal.tsx` 是 `fixed inset-0` + `bg-black/25 backdrop-blur-[2px]` + 白色 `max-w-2xl` 卡片，左侧只有 8 个自造 Tab（Models & providers / Secure Store / Notifications & routines 等），**缺少 钱包、消息渠道、设备、帮助与支持、法律信息，且缺少「退出」**；`squircle`、间距、字号（设置 nav 15? vs 14/20）、主题色点、分段条、连接器精选卡等均未对齐。需按 live 重建 Settings 导航与全部 11 个 section 的职责映射（我们的 Models 可并入通用/连接器或新增；但视觉/命名需以 Muse 方式呈现，可在「通用」内放模型提供商，或单独 section，需产品决策）。

---

## 4. 与当前仓库（`packages/web/src/components/`）的差距总览

### 4.1 量化现状（审计时快照）

| 指标 | 当前值 | 目标 |
| --- | --- | --- |
| `components/ui/` 内容 | 仅 `button.tsx`（54 行）+ `input.tsx`（19 行） | 完整 shadcn 风格 primitives + `components/common/` |
| `components/common/` | **不存在** | 共享 Muse 业务视图组合层 |
| `space-y-*` / `space-x-*` | **59 处** | 0（一律 `flex gap-*`） |
| `w-N h-N` 成对写法 | **462 处** | 统一 `size-*` |
| 硬编码 `#rrggbb` | **661 处** | 全部语义 token |
| `zinc/violet/slate/gray/blue/red/...` 色阶类 | **1841 处** | 全部语义 token（`bg-fill-*`、`text-text-*`、`border-fill-divider` 等） |
| 组件直接 import `lib/api` | **24 个文件** | 0：全部下沉到 `hooks/use-*.ts` |
| `fixed inset-0` 弹窗外壳 | **12 处** | 统一 `ModalDialog` 原语 |
| `components.json`（shadcn） | 缺失 | 若走 shadcn CLI 需补齐；否则自建 token/原语须遵循 shadcn 规则 |
| 设计色 | 自选 `--accent: #0081fb`、zinc 灰、violet 焦点 | live：`#0064d4`/`#005abf`、`#fcfcfc/#f3f4f5/#e9eaeb`、`#b8dbfe` |
| 主字体 | Inter / SF Pro / PingFang SC | `optimisticAI` 优先（本地无字体时回退系统） |
| 左 Rail 宽 | 52px | **72px** |
| 右抽屉 | 340px、`fixed` 浮层覆盖 | **360px flex 兄弟列**，不遮挡、主区重排 |
| 资源库侧栏 | 无 280px 专属二级栏 | 280px（`空间/文档/图片/视频/播客/系统文件`） |
| 系统文件 | 双栏列表 + 黑色 `<pre>` | 全宽表格 + 全屏 Lexical 风格编辑器 |
| 设置 | 8 个自定义 Tab | 11 个 live section + 退出，800×600 大圆角 |

### 4.2 逐项 Gap 矩阵（按键面）

| # | 界面/元素 | Live 实测 | 当前实现（文件） | 差距 / 建议优先级 |
| --- | --- | --- | --- | --- |
| G01 | 全局 token | §1 全套（1475 变量），色 `#fcfcfc/#f3f4f5/#e9eaeb/#0064d4/#005abf`，字 `optimisticAI` | `styles.css` 只有 3 个 accent 变量，`Inter`，`#ffffff` 底；组件里 661 个 hex、1841 个色阶类 | **P0**：重写 `styles.css` 语义 token 层 + 迁移类名 |
| G02 | 左 Rail | 72px；44 圆热区/32 图标；顶部头像；底部分割+设置≡；tooltip 28 高 | `shell.tsx` 52px、`h-9 w-9 rounded-xl`、`bg-[#F9FAFB]` + border-r、lucide 描边图标、hover `#EEF0F3` | **P0**：`AppRail` 公用组件；宽度/图标/tooltip/底部菜单 |
| G03 | 左二级栏（聊天） | 240px，搜索 pill 179×36，主聊天/旁聊分组，行 215×36 radius12，hover 时间+`…`，右键菜单 4 项 | `sidebar.tsx` 240px 但自造 264px 移动抽屉、13px 字、行内 4 个操作按钮、`rounded-xl`；无 live 式 `…`/右键统一 | **P0**：`ContextPanel` + `ChatListItem` + `ContextMenu`；抽 `useThreads` 逻辑 |
| G04 | 主聊天气泡 | 助手 `#e9eaeb` 22 圆 11×15 内边距 16/24；用户 `#B8DBFE` 黑字 22 圆 max 520；分组圆角收紧 | `main-chat-view.tsx` 用户蓝底白字 `accent` + rounded20 + 14px；助手 `#F3F4F6` rounded-2xl 14.5px；token 统计 | **P0**：`ChatBubble`/`MessageRow` + 精确 token；去掉/隐藏 token 统计（与 live 不同可放详情） |
| G05 | 消息 hover 操作轨 | 气泡右侧外 3 个 28×28（心情/回复/更多）；用户 27×27（更多/复制/回复） | 暂无对应（`main-chat-view` 无 hover 操作轨） | **P1**：`MessageActions`（hover 显隐 + 定位） |
| G06 | Quick Options | 582×42、圆角10、padding 8×10、1px dashed `rgba(0,8,20,.29)`、15/24；选中 2px 实线黑 + 右侧对勾 | 实线边框 rounded-xl、muse accent hover、13px 文字、无选中态 | **P1**：`QuickOptionButton`/`QuickOptionList` |
| G07 | Composer | 768×58、白 0.76 + 36 blur、radius 32、elev-1；+ 32、mic 32；textarea 15/24 | `rounded-3xl`、无玻璃/elev 精确组合，尺寸未对齐 | **P1**：`ChatComposer` 公用组件（props 驱动） |
| G08 | 浮动头像（顶部居中） | 112×98 包；64–72 圆 + 白 0.76 胶囊「Muse / 空闲中」；抽屉开时隐藏 | `shell.tsx` 有参数但样式自造（`h-11/14`、`shadow`、无 live 胶囊） | **P1**：`FloatingAssistantAvatar` |
| G09 | 右侧抽屉 | 360px flex 兄弟列；头像 128 圆、名称 22/28 500、关闭 36 @12；4 等分 Tab（动态/批准/身份/邮箱）| `assistant-drawer.tsx` 340px `fixed` 浮层、头像 88、名称 19、tab `grid-cols-4` 自造 | **P0**：`StatusDrawer` shell + flex reflow（Ticket 21 未落地）；Tab 顺序/标签对齐 |
| G10 | 抽屉「动态」 | 预定任务 40 PNG 图标、行 343×74 radius10；活动卡 40 方块 + 18 对勾；日期分组 16/22 500；「查看所有预定任务」→ 512×233 弹窗 | 现有自造 `h-8 w-8` 圆底、`rounded-2xl`、Chevron 等；无精确 74 行高/40 图标 | **P1**：`ActivityItem` / `ScheduledTaskRow` / `ScheduleGroup` + `ScheduledTasksDialog` |
| G11 | 抽屉「批准」 | 标题 14/20 500；项 343×116 + 展开代码块 `#f3f4f5` 圆12；状态行 `已允许一次 · 22小时前` | 有独立 `approval-card.tsx`（审批处理卡片）与 sentinel view；无 live 风格「批准记录」历史列表（Ticket 21 提到未完成）| **P1**：`ApprovalHistoryItem` + 展开详情代码块；与 approval-card 分离 |
| G12 | 抽屉「身份」 | 渐变卡 `人设`(红)/`记忆`(蓝) 圆 24、白色标题 16/22 600、`请谨慎访问`、日期、心形；编辑进入全屏编辑器 | `assistant-drawer.tsx` 内有 soul/memory 入口/按钮，`soul-editor-modal.tsx` 是 textarea 模态 | **P1**：`IdentityGradientCard` + 全屏 `DocumentEditor`；移除 textarea 模态 |
| G13 | 抽屉「邮箱」 | 收件箱 + 齿轮 + 骨架行 | 未实现对应 Tab/面板（核对现有 tabs） | **P1**：`EmailInboxPanel`（含骨架/空态） |
| G14 | 文档编辑器 | 60px header；标题 16/22 600；工具栏 B/I | H1/H2/H3/列表 36×36 radius 8 居中；更多菜单 224 宽；正文 720 列、H1 30/34 margin-top 56、P 16/26、blockquote 3px+斜体；Lexical contenteditable | `library-view.tsx` 无编辑器（黑色 `<pre>` 预览）；`soul-editor-modal.tsx` textarea | **P0**：`DocumentEditor`（shell + toolbar + content styles + menu）作为公用组件；业务侧提供 save hook |
| G15 | 任务详情弹窗 | 960×646 squircle-32，两栏（左时间线/子智能体，右摘要+浏览器）；loading 态 spinner+文案 | `task-detail-modal.tsx` 已有 763 行实现（自造样式、使用 api 直连） | **P1**：对齐 960×646/细节；数据层下沉 hook；两栏比例对齐参考图 |
| G16 | 预定任务弹窗 | 512×233 居中圆 39.8；行 40 时钟 + 标题/时间/周期 | 现有是否有独立弹窗？ | **P1**：`ScheduledTasksDialog`（ModalDialog 尺寸 md） |
| G17 | 全局搜索 ⌘K | 512 宽、面板顶 178、64 输入区、17px 输入、48 行、36 圆图标、13/18 次文本、分组「最近访问」 | `command-palette.tsx` 有视图命令/发送项、max-w 自造、无 cmdk 语义 | **P1**：`CommandPaletteDialog` 视觉对齐；功能保留在空查询时分组 |
| G18 | Feed | 34 H1 + 无卡片文章流 + 64 padding + 40 灰头像 + 18/26 标题 + 16/24 正文 + 40 操作钮 + 指南弹窗 512×442 + 帖菜单 + 停靠讨论栏 | `feed-view.tsx` 320 行自造：白卡片、border-b、14.5 标题、隐藏的 Like 状态、无媒体骨架、无停靠栏 | **P0**：`FeedPost`/`FeedGuidanceDialog`/`FeedPostActions`；对齐视觉；讨论走停靠对话 |
| G19 | Ideas | 34 H1 + 18 副标题 + 40 灰圆 + 18 标题 + 14 描述 + `…` 菜单 3 项 | `ideas-view.tsx` 168 行：面包屑+30 H1、渐变图标、14 标题、12 描述、hover 圆按钮直接发送、`space-y-9` | **P0**：`IdeaRow` + 菜单；对齐字号与色圆 |
| G20 | Goals | 34 H1 + 绿追踪 18/26 600 + 行 784×68 radius 12 + 16/22 500 标题 + 14/20 描述 + 分类行 + 420×210 创建弹窗 | `goals-view.tsx` 606 行自造（表单内联/卡片式） | **P0**：`GoalTrackingRow`/`GoalCategoryList`/`GoalCreateDialog`；对齐 |
| G21 | Library 侧栏 | 280px 专属二级栏（空间/文档/图片/视频/播客/系统文件）+ 搜索 pill 215×36 + 底部系统文件 | `library-view.tsx` 无专属侧栏（用顶过滤器/或由 shell sidebar 处理）；主区 `max-w-5xl` 自造 | **P0**：`LibrarySidebar`（或复用 `ContextPanel variant="library"`） |
| G22 | Library 子视图 | 标题 34/40、右上按钮（选择 56×36 灰 / 排序 36 圆 / 创建 104×36 蓝 `#005abf`）；空态 icon+15/20 500；骨架网格 | 自造 tab + 网格 + 空态；无 104×36 主按钮与精确空态 | **P0**：`WorkspaceHeader` / `EmptyState` / `SkeletonCard` |
| G23 | 系统文件表格 | 全宽表格 1020 行/48 高/圆16 hover；列（名称/类型/上次修改/大小）；13/18；文件夹淡蓝方块图标；点击开全屏编辑器 `?file=` | `SystemFilesBrowser` 双栏 + 黑色 `<pre>`；有 refresh/up 按钮（live 无） | **P0**：`SystemFileTable` + `SystemFileRow`；open → DocumentEditor |
| G24 | Settings | 800×600 squircle-32；左 217 导航（11 项 + 退出）；右 527 卡片；头像/开关/色点/连接器/权限等全部实拍 | `settings-modal.tsx` 8 Tab 自造 + `settings-panels.tsx` 975 行 + `general-settings-panel.tsx` 516 行；固定白卡片 | **P0**：`SettingsModal` 重构（`ModalDialog size=settings` + `SettingsNav` + `SettingsSection/Card/Row`）；补齐分组/退出；数据 hooks 化 |
| G25 | 底部菜单/快捷键 | 224 宽菜单 4 项；快捷键 448×646 分组；rail tooltip | `shell.tsx` 菜单 224×? 实白底；`shortcuts-modal.tsx` 57 行 max-w-md 卡片无分组 | **P1**：`PopoverMenu`、`ShortcutsDialog` 对齐 |
| G26 | 弹窗/菜单原语 | 所有弹窗 `squircle-32` + `#fcfcfc` + elevation-3；菜单 224/radius16/pad6/白0.76 blur；关闭圆 28/36 白0.76/elev-1 | 12 处 `fixed inset-0` 各自为政（`modal-card` 动画 + white + border + rounded-2xl + shadow-2xl） | **P0**：统一 `ModalDialog`、`MenuSurface`、`CloseButton` |
| G27 | 交互/焦点 | hover `#f3f4f5`、200ms、focus 蓝描边、光标/滚动条 | 部分 hover 是 zinc/violet、缺 focus token、无 overlay 滚动条 | **P1**：全局交互层（tokens + utility） |
| G28 | 图标体系 | 自有填充图标 15/18/21/24/32；rail Lottie poster | lucide 描边 1.8（`h-[17px] w-[17px]` 等 462 处尺寸手写） | **P2**：统一 `Icon` 包装（size tokens），可暂留 lucide 但固定尺寸/不手写类 |

---

## 5. 公用组件蓝图（`components/ui/` 与 `components/common/`）

> 原则：严格遵守 `AGENTS.md` 与 `.agents/skills/shadcn/SKILL.md`：
> 1. `components/ui/` 只放**纯展示原语**，props 驱动、零业务 API/WebSocket/store 依赖；
> 2. `components/common/` 放**跨视图复用的 Muse 组合件**，同样纯 props，由容器/视图（或 `hooks/`）注入数据与回调；
> 3. 所有业务数据请求、轮询、WebSocket、乐观更新落到 `packages/web/src/hooks/use-*.ts`；视图只消费 hooks；
> 4. 全部使用 §1 语义 token（`bg-bg-primary`、`bg-fill-secondary`、`text-text-primary`、`text-text-secondary`、`border-fill-divider`、`bg-fill-blur-thick`、`shadow-blur-elevation-01/03`、`rounded-10/12/16/22/32`、`squircle-32`），禁止新写 hex/色阶；
> 5. 遵循 shadcn 规则：`gap-*` 替代 space-*、`size-*`、`truncate`、`cn()`、语义 token、`data-icon` 图标槽位、Dialog 必须含 Title（sr-only 亦可）、Items 必须在 Groups 内（Select/Command/Menu）。

### 5.1 基础层：`packages/web/src/styles.css` 迁移

- 增加与 live 对齐的语义变量（可用 `@theme` / `:root`）：
  - 色：`--bg-primary #fcfcfc`、`--bg-secondary #f3f4f5`、`--fill-primary #fff`、`--fill-secondary #f3f4f5`、`--fill-secondary-elevated rgba(0,0,0,.05)`、`-hover rgba(0,0,0,.075)`、`-pressed rgba(0,0,0,.1)`、`--fill-blur-thick rgba(255,255,255,.76)`、`--fill-blur-regular rgba(255,255,255,.64)`、`--fill-divider rgba(0,0,0,.1)`、`--fill-dialog-overlay rgba(0,0,0,.1)`、`--fill-code-block #f3f4f5`、`--text-primary #111112`、`--text-secondary rgba(0,4,9,.59)`、`--text-tertiary rgba(0,7,17,.37)`、`--text-destructive #c01f37`、`--text-success #008200`、`--accent #0064d4`、`--accent-hover #004eab`、`--accent-action #005abf`、`--chat-user-bubble #B8DBFE`、`--chat-agent-bubble #e9eaeb`、`--scroll-thumb rgba(0,0,0,.43)`。
  - 圆角：`--radius-8/10/12/16/22/32`（现有 `radius-xl/2xl` 保留兼容）；`squircle-32`（用 CSS `clip-path` 或足够大的 `border-radius: 40px` 近似）。
  - 阴影：`--shadow-elevation-1`、`--shadow-elevation-2`、`--shadow-elevation-3`、`--shadow-blur-elevation-01/03`；`--blur-elevation-01: 36px`。
  - 字体：`--font-sans: "optimisticAI", "optimisticAI Fallback", Optimistic, ui-sans-serif, system-ui, "PingFang SC", "Noto Sans SC", sans-serif;`（本地没有 optimisticAI 时回退；如要完全还原，可评估是否打包字体或选 Inter 作为近似并在文档说明）。
  - 字号语义 utilities：`.text-body`, `.text-body-medium`, `.text-body-emphasized`, `.text-response`, `.text-title-1/2/3[-medium|-emphasized]`, `.text-subheadline[-medium]`, `.text-footnote[-medium]`, `.text-caption-1/2`。
  - 全局交互：`button, a, [role=button] { cursor: pointer }`（禁用态 `not-allowed`）；focus-visible 统一 `outline: 2px solid color-mix(in srgb, var(--accent) 60%, transparent); outline-offset: 2px;`；overlay scrollbar（WebKit 4px + thumb `--scroll-thumb`）。
  - 动效变量：`--ease-in-out cubic-bezier(.4,0,.2,1)`、`--ease-out cubic-bezier(0,0,.2,1)`、默认 150ms；`@media (prefers-reduced-motion)` 保留现有保护。
- 移除：`--accent: #0081fb`（换 `#0064d4`）；`--accent-soft` 换 `--hatch-accent-bg`；统一 dark 版的对应语义变量（当前 no dark tokens；可先保持浅色，dark 用反转 token 映射，但本次审计仅亮色）。

### 5.2 `packages/web/src/components/ui/`（原语清单）

| 组件 | 关键 API / 变体（纯 props） | 对齐 live 规格 |
| --- | --- | --- |
| `button.tsx`（重构） | `variant: primary | secondary | ghost | outline | danger | link`；`size: sm(32h) | md(36h) | lg(44h) | icon(36) | icon-sm(28)`；`pill?: boolean`；`data-icon` 槽位；`loading?: boolean`（内部渲染 Spinner 而非新增 isPending） | 主按钮 `#005abf` 白字 14/20 500 radius pill pad 0 14；次按钮 `rgba(0,0,0,.05)` 主文本；危险文字 `#c01f37`；图标钮圆形 hover `bg-fill-secondary` |
| `icon-button.tsx` | `icon`, `label`, `size: 24|28|32|36`, `variant: plain | filled | elevated` | 关闭钮 28 白 .76 + elevation-1；顶栏 36 圆 bg rgba(0,0,0,.05)；hover 圆底 |
| `input.tsx`（重构） | `variant: default | pill | search`；`size` | 默认高度 36/40，圆角 12；搜索 pill 高 36 白 0.76 + 1px divider + pad 0 16 0 10 + 左图标 16px |
| `textarea.tsx` | 高度自适应、`invalid`、`maxRows` | 动态版块说明框 464×260，bg fill-secondary，radius 16，pad 10 12，14/20 |
| `card.tsx` | `Card`（`variant: grouped | outlined | elevated`, `radius`），可选 subparts | grouped = bg rgba(0,0,0,.05) radius 16 pad 6（Settings/Library 通用分组） |
| `section.tsx` / `field.tsx` | `SectionLabel`（14/20 600 次文本）、`FieldGroup`（shadcn Field 模式） | 设置/权限/浏览器分组标题 |
| `separator.tsx` | `orientation`, `className` | 1px `fill-divider`（替代 `<hr>`/border-t） |
| `badge.tsx` | `variant: neutral | accent | success | warning | destructive | outline`；`size: sm|md` | 「已连接」状态、`可用`、文件夹/类型文本、`免费的` 浅蓝 pill |
| `avatar.tsx` | `src?`, `fallback`, `size: 24|32|40|64|88|128`, `status?: 'online'|'idle'|'warming'|'offline'`, `editable?`, `onEdit` | 头像圆 + 状态点；抽屉 128 + 编辑铅笔 32；行 40 灰底圆 |
| `segmented-control.tsx` | `items: {value,label,icon?}[]`, `value`, `onValueChange`, `size: sm|md|lg`, `equal` | 抽屉 4 等分（327×36，滑块 79×28，白底 + elev-1）；连接器 2 项；外观模式 3 图标；通用 `TabsList` 语义（role=tablist） |
| `modal-dialog.tsx` | `open`, `onOpenChange`, `size: sm(420) | md(512) | lg(800) | xl(960) | shortcuts(448)`, `title`（可 sr-only）, `description?`, `footer?`, `showClose`, `className`；基于 Radix Dialog 或自实现焦点陷阱 + portal | 遮罩 `fill-dialog-overlay`；面板 `bg-bg-primary squircle-32 shadow-blur-elevation-03` + `dialog` 150ms zoom/fade；关闭 28/36 圆 elevated；必须含 DialogTitle（shadcn 规则） |
| `menu.tsx`（Popover/ContextMenu 公用表面） | `MenuContent`, `MenuItem`（`tone: default|danger`, `icon`, `shortcut`, `onSelect`）, `MenuSeparator`, `MenuLabel` | 宽 224、bg `rgba(255,255,255,.76)` + 36px blur、radius 16、pad 6、item 36/radius12/pad 6 8/16px；支持 context 模式（旁聊右键、文件行右键） |
| `tooltip.tsx` | `content`, `side` | 28px 高、radius 10、12px、白 .76/elev-1；延迟短 |
| `empty-state.tsx` | `icon`, `title`, `description?`, `action?` | 居中 icon 24 + 15/20 500（`还没有空间/播客/文档`） |
| `skeleton.tsx` | `width/height/rounded` + `SkeletonText lines` | `#f3f4f5` 圆角块（卡片网格/邮件行/设置用量） |
| `switch.tsx` | `checked`, `onCheckedChange`, `disabled` | 数据控制「帮助改进 AI 模型」开关（灰 track + 白滑块） |
| `checkbox.tsx` | `checked`, `indeterminate`, `onCheckedChange` | Goals 追踪复选框（20 方框）；approvals 空间图标 |
| `radio-card-group.tsx` | `options: {value,title,description}[]`, `value`, `onValueChange` | 权限设置两行单选卡（右侧 ✓） |
| `progress.tsx` | `value`, `label?` | 设置「使用情况」进度条/骨架、用量视图 |
| `kbd.tsx` | `children`, `variant` | 快捷键提示（右侧 14/20 次文本色纯文本；用于 ⌘K 等） |
| `color-swatch-picker.tsx` | `colors: {value,label,color}[]`, `value`, `onValueChange` | 主题颜色 8 圆点（24px，选中带 ✓） |
| `spinner.tsx` | `size` | 加载小圆圈（活动详情/用量/附件上传） |
| `alert.tsx` | `variant: info|success|warning|destructive`, `title?` | 页面提示条（替换各视图自造 notice 条） |
| `scroll-area.tsx`（可选） | 覆盖滚动条封装 | 4px overlay thumb / scroll-shadow |
| `icon.tsx` / `group.tsx` | `IconSlot` + `ToolbarGroup` 等布局原语 | 图标固定尺寸体系 + 工具栏分隔 |

### 5.3 `packages/web/src/components/common/`（Muse 组合件）

> 每个组件只接收数据 + 回调 props；不带 `api.*`、不带 WebSocket、不读写全局 store（可读 i18n 文案 hook 属展示辅助，或改为 props 传文案）。

| 组件 | Props 契约（概要） | 使用页面 / 说明 |
| --- | --- | --- |
| `AppRail.tsx` | `activeView`, `onNavigate(view)`, `unreadChat`, `avatar`, `status`, `onOpenMenu`, `onOpenSettings` | 全局壳（72px、工具提示、顶部头像、底部 ≡） |
| `ContextPanel.tsx`（variant: chat / library） | `variant`, `searchValue/onSearch`, `sections` 或 slots；头部操作钮；底部 pinned 项 | 聊天上下文栏（240）/ 资源库侧栏（280） |
| `ChatListItem.tsx` | `title`, `unread`, `active`, `timeLabel?`, `onSelect`, `onContextMenu`, `onMore`, `pinned?`, `renaming?` 内联重命名 props | 聊天栏、旁聊 hover/右键/`…` 的统一行 |
| `ChatBubble.tsx` / `MessageRow.tsx` | `role: 'user'|'assistant'`, `children`（或 markdown 内容）, `groupedPosition?: 'first'|'middle'|'last'|'single'`, `status?`, `actions?: ReactNode`, `quickOptions?` | 主聊天；`ChatBubble` 纯样式（圆角分组规则、max-width、bg token） |
| `MessageActions.tsx` | `items: {icon,label,onClick,tone?}[]`, `visible`（由父控制 hover） | 气泡右侧 28px 操作轨 |
| `QuickOptionList.tsx` / `QuickOptionButton.tsx` | `options: {label,subtitle?,value}[]`, `selectedValue?`, `onSelect(value)`, `disabled?` | 聊天选项（虚线；选中实线黑 + 对勾） |
| `ChatComposer.tsx` | `value`, `onChange`, `onSubmit`, `placeholder`, `disabled`, `onAttach`, `onMic`, `leadingSlot?`, `replyQuote?: {label,onDismiss}` | 主聊天/停靠聊天输入栏（768×58、圆 32、玻璃） |
| `FloatingAssistantAvatar.tsx` | `avatar`, `name`, `status`, `statusLabel`, `onOpen`, `visible` | 主聊天顶部居中悬浮头像（drawer closed） |
| `DateSeparator.tsx` | `label` | 消息时间分隔（12/16 次文本） |
| `ChatDockPane.tsx` | `open`, `onClose`, `children`（会话内容+composer） | Feed「讨论」/并排聊天停靠列（378px） |
| `StatusDrawer.tsx` | `open`, `onClose`, `profile`, `status`, `tabs: {id,label,icon,content}[]`, `activeTab`, `onTabChange`, `children` | 右侧 360 抽屉外壳（头部 302 + 4 等分 Tab + 滚动区）；纯展示 |
| `ActivityRow.tsx` / `ActivityGroup.tsx` | `icon: ReactNode`（40×40 方块或 PNG）, `title`, `meta`, `timestamp`, `onClick`, `hoverable?` | 抽屉 动态 任务/活动行（343×74） |
| `ScheduledTaskRow.tsx` | `iconSrc?`, `title`, `relative`, `cadence` | 预定任务行（40 PNG + 14/20 500 + 13/18 + 12/16） |
| `ScheduleGroup.tsx` | `title`, `count`, `open`, `onToggle`, `children`, `onViewAll?` | 预定任务折叠分组头 |
| `ApprovalHistoryItem.tsx` | `icon`, `title`, `description`, `statusLabel`, `timeLabel`, `expanded`, `onToggle`, `detail?`（ReactNode/代码） | 批准记录项（343×116 + 展开代码块） |
| `CodeBlock.tsx` | `code`, `language?` | 批准详情代码、编辑器查看源代码 |
| `IdentityGradientCard.tsx` | `title`, `subtitle`, `dateLabel`, `variant: 'soul'|'memory'`, `onClick`, `heart` | 人设/记忆渐变卡 |
| `DocumentEditor.tsx` | `fileName`, `value`, `onChange?`, `readOnly?`, `toolbar?: {onBold,...}` 或内置受控 editor 适配器, `onClose`, `onOpenSideChat`, `menuItems` / `onMenuAction`, `headerRight?` | 全屏系统文件/身份编辑器（header 60 + toolbar + more menu + content 720）；内部可包含 `EditorToolbar` 与 `EditorContent` 样式；不直接调 API |
| `EditorToolbar.tsx` | 受控 `activeMarks`、`onCommand(command)` | B/I/H1/H2/H3/ul/ol，36×36 radius 8，分隔线 |
| `SystemFileTable.tsx` / `SystemFileRow.tsx` | `rows: {name,kind,typeLabel,modifiedLabel,sizeLabel}[]`, `onOpen(row)`, `onContextMenu?` | 系统文件全宽表格（列头 + 1020×48 行 + 图标方块） |
| `WorkspaceHeader.tsx` | `title`（34/40）, `actions?: ReactNode` | Feed/Ideas/Goals/Library 顶部（h1 左、动作右，y=42/44） |
| `FeedPost.tsx` | `avatar?`, `title`, `body`, `media?`（ReactNode）, `authorHandle?`, `timeLabel`, `onLike`, `liked`, `onDiscuss`, `onMore`, `onMenuAction?` | Feed 帖子（64px 内缩；无卡片外框） |
| `FeedGuidanceDialog.tsx` | `open`, `value`, `onChange`, `onCancel`, `onSave`, `saving?` | 动态版块说明弹窗（512×442） |
| `IdeaRow.tsx` | `title`, `description`, `avatar?`, `onStart`, `onMore` | Ideas 行（40 灰圆 + 18/26 + 14/20 + 24 `…`） |
| `GoalTrackingRow.tsx` | `checked`, `onToggle`, `title`, `description`, `onMore` | Goals 追踪行 784×68 |
| `GoalCategoryRow.tsx` | `icon`, `label`, `onClick` | 创建目标分类行 |
| `GoalCreateDialog.tsx` | `open`, `goalTitle`, `description`, `onStart`, `onClose` | 420×210 创建目标弹窗 |
| `ConnectorCatalog.tsx` | `query/onQuery`, `tab: available|connected`, `onTabChange`, `featured`, `sections`, `onConnect`, `onViewAll` | 连接器设置（搜索 + 分段 + 精选 3 卡 + 分类列表）；数据由 hook 注入 |
| `ConnectorFeaturedCard.tsx` / `ConnectorListRow.tsx` | `icon`, `name`, `description`, `onConnect` / `status` | 连接器卡片/行 |
| `SettingsNav.tsx` | `items: {id,label,icon}[]`, `activeId`, `onSelect`, `onSignOut` | 设置左栏（192×32，radius 12；底部退出） |
| `SettingRow.tsx` / `SettingsGroup.tsx` | `label`, `description?`, `control: ReactNode`（右槽） | 设置通用行（56/66 高）+ 分组卡（527 宽） |
| `SettingsModal.tsx`（改造成容器） | via props: 当前 section + 各 section slot/children；只负责外壳与导航，不直接调 api | 800×600 |
| `ScheduledTasksDialog.tsx` | `open`, `tasks`, `onClose` | 512×233 弹窗 |
| `CommandPaletteDialog.tsx` | `open`, `query`, `onQueryChange`, `groups`, `onSelect`, `onClose` | ⌘K（512 宽、64 头、cmdk 语义） |
| `ShortcutsDialog.tsx` | `groups: {label,rows:{label,keys}[]}[]`, `onClose` | 448×646 快捷键 |
| `BottomMenu.tsx` | `items` 同 MenuSurface | 左下 ≡ 菜单（也可直接用 ui/menu） |

### 5.4 Hooks 抽离清单（满足「组件与业务逻辑严格隔离」）

当前 24 个组件文件直接 import `api`。重构时应新增 `packages/web/src/hooks/`（或延续 `lib/use-*.ts`）并让**视图/容器**调用；`components/ui/` 与 `components/common/` 零 `api`/WS 导入：

- `useAssistantStatus()` / `useAssistantProfile()` — 抽屉头部状态/头像/名称/编辑（原 `assistant-drawer.tsx`）
- `useActivities()` — 活动列表 + 按日分组 + 点击打开详情（Activity/Detail modal）
- `useScheduledTasks()` — 预定任务列表与「查看全部」弹窗
- `useApprovalHistory()` — 批准记录（含展开明细、状态、撤销）
- `useEmailInbox()` — 邮箱 Tab 列表/骨架/设置
- `useChatList()` / 已有 `useThreads()` — 主聊天列表、旁聊新建/重命名/置顶/归档/删除、右键菜单状态
- `useMainChatView()` — 拆分 `use-main-chat.ts` 已存在，视图不再直接调 api；消息发送、附件、选项、流状态
- `useGoals()` — 目标列表、创建目标弹窗状态与提交（不要把 API 放 `goals-view.tsx`）
- `useIdeas()` — 点子数据/菜单动作（开始/更多类似/不感兴趣）
- `useFeed()` — 帖子、点赞、讨论停靠栏状态、版块说明保存
- `useLibraryArtifacts()` — 空间/文档/图片/视频/播客 列表、选择模式、排序、创建入口
- `useSystemFiles()` — 目录/文件表格数据、打开文件、保存/下载（接入 DocumentEditor 受控 value/onChange）
- `useDocumentEditor()` — 当前文件内容加载/自动保存/关闭；返回 `{value,onChange,status,...}` 给 `DocumentEditor`
- `useSettings()` — 当前分组、各 settings 数据（浏览器权限、连接器目录、钱包、安全存储、权限策略、消息渠道、设备、数据控制、帮助/法律）与 mutation；`SettingsModal` 仅接收渲染 props/children
- `useGlobalSearch()` — 最近访问/查询结果/键盘选择
- `useShortcuts()` — 快捷键分组数据

> 验收规则：`grep -r "lib/api\|WebSocket\|fetch(" packages/web/src/components/ui packages/web/src/components/common` 必须为空。

### 5.5 建议实施顺序（不动代码阶段之后的路线）

1. **P0-1 Token 基础层**：`styles.css` 语义 token、字体、圆角/阴影/模糊、squircle、overlay scrollbar、focus、cursor；移除 zinc/violet 视觉语言（可保留兼容变量过渡）。
2. **P0-2 UI 原语**：`button/icon-button/input/textarea/card/badge/segmented-control/modal-dialog/menu/tooltip/avatar/empty-state/skeleton/switch/checkbox/radio-card-group/separator`（均配行为单测）。
3. **P0-3 Shell 重排**：72px `AppRail`、240/280 `ContextPanel`、360px flex `StatusDrawer`、主内容居中 reflow、顶部 pill/邀请/浮动头像/底部菜单/快捷键；同步把 drawer 内容改由 hooks 供数据。
4. **P0-4 聊天 / 抽屉 / 文档编辑器 / 系统文件表格 / 设置 / Library 侧栏 / Feed / Ideas / Goals** 逐页按 §3 测量值替换自造样式为 common 组件 + ui 原语。
5. **P1-1 Task Detail Modal / 预定任务弹窗 / 全局搜索 / 邮箱 / 连接器** 对齐。
6. **P1-2 交互细节**：hover 操作轨、quick option 选中态、右键菜单、docked chat、tooltip、过渡（150–200ms ease-in-out）、focus 态。
7. **验收**：`pnpm build && pnpm typecheck && pnpm test && pnpm test:e2e`；用 Playwright 在 1440×710 对照 `screenshots/` 与 `v13-feedback/` 逐张核验；完成 Standards（无 api 导入 ui/common、无 space-*、无 hex 色阶、无 w-N h-N）与 Spec（测量值/交互）双轴 Review。

### 5.6 待确认/风险

1. **模型提供商设置**：live 设置没有「Models & providers」独立项（有通用/连接器/权限等）。我方需要保留多模型配置入口：建议放入「通用」的「模型」卡片或「连接器」下的「模型提供商」子段，需产品确认。
2. **Muse 邮箱 Tab 真实邮件内容**：本次仅拿到骨架屏，真实邮件行样式需下次连接可用时补拍（`04`）。
3. **任务详情两栏内容样式**：本次仅拿到 loading 外壳（`19`/`21`）；实现时需对照 `muse-webui-complete/03-desktop-task-detail-subagent-modal-zh.jpg` + `v13-feedback/07` 补齐时间线/子智能体/右栏摘要/浏览器区细节，并在联调时实拍复核。
4. **主按钮实色**：live 计算值为 `color(srgb 0 0.352941 0.748235)`（≈ `#005abf`），来自 `color-mix(in srgb, #0064d4 90%, #000)`；请统一使用 token，不要在组件内写死。
5. **字体授权/可用性**：live 使用 `optimisticAI`（Meta 私有字体）；本地仓库若无该字体，应使用同一 `--font-sans` 栈回退到系统中文无衬线，并保持字号/行高/字重一致，避免排版跳变。
6. **`squircle-32`**：live 计算 border-radius 为 39.8138px 的超椭圆/大圆角；若无法引入 squircle 方案，用 40px 圆角近似并在组件中统一命名，避免各弹窗各写一套圆角。
7. **状态文案/图标**：抽屉状态有 `已连接 / 空闲中 / 正在预热 / 正在连接…` 多态，当前代码仅有简化状态；应统一到 `StatusBadge` 多态并补视觉 token（绿 `#008200`、灰、加载动画）。
