# 21: Meta Muse 级前端精修（顶部居中头像与自适应推挤右边栏、活动态浏览器胶囊、批准记录历史、系统文件内联编辑器、右键菜单、产物内联归位与全站手型微交互）

**What to build:** 严格参照 `.scratch/muse-local-v1/ui-reference/v13-feedback/` 下的 **11 张实机对照与目标截图**，对接 Ticket-20 后端能力，把 `muse-local` 的日常交互细节彻底打磨到与真实 Meta Muse 一致：
1. **顶部居中悬浮 `Phoenix` 头像 + Flex 自适应推挤右边栏**（参照 `08`、`09`）；
2. **浏览器不再常驻，仅活动/Takeover 时顶部居中悬浮紧凑胶囊**（参照 `06`）；
3. **右侧抽屉盾牌 Tab 补齐 `批准记录` 历史 + 展开明细 + 一键撤销**（参照 `03`）；
4. **产物库「系统文件」改为全宽表格 + 主区内联 Markdown 富文本编辑器**（参照 `04`、`05`），且彻底修复图片/二进制预览乱码；
5. **Artifact 产物卡片按 `runId` 内联归位到产出它的助理消息下**，不再常驻堆在底部压住输入框（参照 `10`）；
6. **Side Chat 真实右键菜单（`置顶 / 重命名 / 归档 / 删除`）与全站手型光标/微动效**（参照 `11`）；
7. **任务详情弹窗展示真实思维链/决策输出，默认隐藏空白「推理」中间轮次并提供排错开关**（参照 `07`）。

**Blocked by:** 20: 沙箱中文字体、安全文件读写、System Files 持久化与心跳巡检、Side Chat 自动命名与置顶、思维链捕获及审批历史接口

**Status:** ready-for-agent

- [x] **顶部居中悬浮头像 + 右侧抽屉 Flex 自适应推挤**（严格参照 `08-muse-drawer-closed-top-center-avatar.jpg` 与 `09-muse-drawer-open-flex-reflow.jpg`）：
  - 右侧抽屉收起时，圆形 `Phoenix` 头像 + 底部微重叠白色名称胶囊固定居中在主对话舞台顶部（`left-1/2 -translate-x-1/2 top-3`），主聊天顶部带柔和白色渐隐遮罩；
  - 右侧 Status 抽屉在桌面端改为 **Flex 兄弟列**（`width: 0px ↔ 360px` 平滑 transition，不再以 `fixed/absolute` 覆盖聊天），展开/收起时中间主聊天内容区与底部 `+ 消息` 输入条随剩余宽度**平滑自适应居中重排**，绝不遮挡消息；抽屉展开时悬浮头像平滑淡出，右侧抽屉顶部大头像与实时任务状态行（如 `⌘ 核对抽奖结果`）显示
- [x] **活动态顶部居中悬浮浏览器胶囊**（严格参照 `06-muse-browser-floating-pill-target.jpg`）：
  - 移除 `main-chat-view.tsx` 中因 `browser.available` 导致的常驻浏览器面板；
  - 仅当存在运行中的浏览器步骤/活跃浏览器会话或处于 **Takeover（人工接管）** 状态时，在主对话顶部居中（若悬浮头像也在则排在其正下方，不遮挡）渲染紧凑白色圆角胶囊：`[页面微缩预览图] 浏览器 / 当前动作标题 [停止任务]`；点击胶囊打开完整 Live Browser & Takeover 模态窗；任务完成且未接管时胶囊自动消失（平时仍可随时从右侧抽屉「云电脑与浏览器」Tab 手动打开）
- [x] **Artifact 卡片按 `runId` 内联归位**（参照 `10-artifact-stuck-at-bottom-current.png` 与 `08`）：
  - 不再把整个线程的所有 Artifact 堆在聊天流最底部输入框正上方；
  - 将每个 Artifact 按 `runId` 内联渲染到产出它的那条助理消息下方（图片类直接渲染精致圆角缩略图卡，点击弹窗放大预览；文档/表格渲染紧凑卡片），随消息自然向上滚动
- [x] **右侧抽屉盾牌 Tab 补齐 `批准记录` 历史**（严格参照 `03-muse-approvals-history-target.jpg`）：
  - 有待审批项时顶部展示 `待审批` 队列；下方常驻 **`批准记录`** 列表：左侧圆角图标（网页/Gmail/日历/MCP/终端）、粗体可读标题（如 `把信息分享给 nodeseek.com`）、灰色意图说明、底部裁决状态与中文相对时间（如 `已允许一次 · 22小时前` / `始终允许网站 · 5天前` / `已拒绝`），右侧 `⌄` 展开精确参数明细；对「始终允许」类授权提供一键 `撤销` 按钮
- [x] **「系统文件」全宽表格 + 主区内联 Markdown 编辑器 + 零乱码预览**（严格参照 `04-muse-system-files-table-target.jpg` 与 `05-muse-system-file-editor-target.jpg`）：
  - 产物库点击「系统文件」后在主区展示清爽全宽列表（列：`名称` 带蓝色文件夹/文档图标、`类型` 如 文件夹/Text、`修改时间`、`大小`），顶层显示文件夹与 `AGENTS.md / HEARTBEAT.md / IDENTITY.md / MEMORY.md / PROACTIVE_PREFERENCES.md / SOUL.md / TOOLS.md / USER.md`；
  - 点击任意 `.md`/文本文件直接在主区打开 **内联文档编辑器**：顶部文件名 + 居中格式化工具栏（`B`、`I`、`H1`、`H2`、`H3`、无序列表、有序列表）+ 右侧保存状态与 `...` 菜单（保存/还原/下载/删除）；核心系统文件顶部显示浅灰左竖线「关于此文件」说明块；支持实时编辑与 `⌘S` / 自动保存；
  - 点击图片文件（如 `baidu_home.png`）直接以 `/api/sandbox/files/raw` 渲染高清 `<img>`；点击其他二进制文件展示清晰元信息与下载按钮，彻底杜绝乱码
- [x] **Side Chat 右键菜单（`置顶 / 重命名 / 归档 / 删除`）与全站手型光标/微动效**（严格参照 `11-muse-sidechat-context-menu-target.png`）：
  - 侧栏每条 **Side Chat** 同时支持**鼠标右键（`onContextMenu`）**与悬停 `...` 按钮弹出干净白色圆角浮层菜单：`📌 置顶/取消置顶`、`✏️ 重命名`、`📦 归档/取消归档`、红色 `🗑️ 删除`，点击外部或 `Esc` 关闭；置顶对话排在最前并带小图钉图标；同时展示自动生成的简洁标题与相对活跃时间（如 `1m`）；
  - 系统文件行与产物卡片亦支持右键菜单（编辑/预览、下载、删除）；
  - 修复 Tailwind v4 默认按钮无手型光标的问题：在 `packages/web/src/index.css` 全局为所有可点击按钮、链接、选项、卡片加上 `cursor: pointer`（禁用态 `cursor: not-allowed`），并为所有按钮、导航项、气泡操作、抽屉切换与菜单项补齐丝滑的悬停高亮与按压微缩放反馈（`transition-all duration-150` / `active:scale-[0.98]`）
- [x] **任务详情「推理」步骤展示真实思维链与隐藏空轮次开关**（参照 `07-reasoning-empty-output-current.png`）：
  - 展开任意模型步骤可清晰看到 `思考过程（Reasoning）`（如有）与 `决策/输出摘要`（工具调用列表或回复文本），不再出现莫名其妙的「此步骤暂无输出」；
  - 默认隐藏既无思维链也无文本输出的纯内部调度模型轮次，时间轴底部提供轻量开关「显示底层模型轮次」可随时展开排错
- [x] **工程规范与组件/业务解耦（强制遵循 `AGENTS.md`）**：
  - 动手前必须先完整阅读 `.agents/skills/shadcn/SKILL.md`、`.agents/skills/poteto-tdd/SKILL.md` 与 `.agents/skills/code-review/SKILL.md`；
  - **抽取公用组件并与业务代码逻辑严格隔离**：将右键菜单（`ContextMenu` / `PopoverMenu`）、浮动状态胶囊（`FloatingPill`）、内联 Markdown 编辑工具栏与文档壳层（`DocumentEditor`）、审批历史卡片（`ApprovalHistoryItem`）、系统文件表格行（`SystemFileRow`）等通用展示元素沉淀为无业务副作用的纯粹公用组件（`packages/web/src/components/ui/` 或 `packages/web/src/components/common/`），仅通过 `props` 接收数据与回调；业务接口调用（`api.*`）、WebSocket 同步、心跳/审批/系统文件状态编排统一抽离到独立自定义 Hooks（`packages/web/src/hooks/` 或 `lib/`）与容器层；
  - 遵循 Matt 的 **TDD** 流程（先补失败测试/行为断言再最小实现与重构），提交前按 **Code Review** 双轴（Standards + Spec）完成严格自检并修正所有问题
- [x] **全量测试与 Playwright 视觉逐项核对**：
  - `pnpm build && pnpm typecheck && pnpm test && pnpm test:e2e` 全部通过（补充覆盖顶部居中悬浮头像与 Flex 自适应抽屉、活动态浏览器胶囊、Artifact 内联位置、批准记录历史与撤销、系统文件全宽表格与内联编辑保存、Side Chat 自动命名与右键置顶/删除、思维链展示与空步隐藏、以及 `getComputedStyle(btn).cursor === 'pointer'`）；
  - Playwright 截图输出至 `/tmp/muse-v13-verify/` 并逐张用 `Read` 对照 `v13-feedback/` 目标图核验无瑕后提交 `master`
