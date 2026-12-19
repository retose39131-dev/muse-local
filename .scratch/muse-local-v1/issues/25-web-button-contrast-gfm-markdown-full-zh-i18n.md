# 25: 修复主按钮文字对比度（tailwind-merge 自定义字号冲突）、升级聊天完整 GFM Markdown 渲染、全站中文零漏译与搜索配置界面

**What to build:** 修复用户实机反馈的全部前端视觉与体验缺陷，同时严格遵循新版 `AGENTS.md`、`.agents/skills/shadcn/SKILL.md`、Matt TDD 与双轴 Code Review：
1. **彻底修复主/危险按钮蓝底黑字、红底黑字问题**：在 `packages/web/src/lib/utils.ts` 用 `extendTailwindMerge` 正确注册全部 Muse 自定义字号工具类（`text-title-*`、`text-subheadline*`、`text-footnote*`、`text-body-*`、`text-caption-*`、`text-response`、`text-page-title`）到 `font-size` 组，彻底消除 `tailwind-merge` 误删 `text-white` 的根因；
2. **聊天消息完整 GFM Markdown 渲染**：升级聊天消息渲染（公用纯展示组件 `MarkdownRenderer`）支持完整 **GFM Markdown**（圆角滚动表格、H1–H6 标题、加粗/斜体/删除线、行内代码、带语言标签与一键复制按钮的围栏代码块、有序/无序/任务列表、引用块、自动安全外链），彻底解决聊天中表格与 `**加粗**` 裸露原文的问题，同时 100% 兼容既有富卡片与流式光标；
3. **全站简体中文零漏译 + 自动化防回归测试**：清零 `settings-modal.tsx`（帮助与支持/设备/法律信息描述）以及全站扫描发现的全部 20+ 处遗漏英文（`Email and tools`、`Mode`、`Theme`、`No purchases`、`Restore`、`Create space`、`New line`、`Play / pause`、`Select all`、`Skip back`、`Skip forward`、`Files`、`More actions`、`Side chat options`、`No Artifacts yet.` 等），并在 Vitest 中新增自动校验测试确保中文模式下所有 `t("...")` 键 100% 有中文译文；
4. **修复右侧抽屉「身份」双渐变卡右侧轻微裁切**：确保 `人设` / `记忆` 两张渐变卡片在 `360px` 右侧抽屉内严格等宽 `grid-cols-2 gap-3 min-w-0` 完整展示无裁切；
5. **设置面板接入「联网搜索」可选配置（对接 Ticket-24 `/api/settings/search`）** & **实时响应代理调用 `create_side_chat` / `memory_save` / `create_goal` / `publish_feed_post` 产生的实时界面更新**。

**Blocked by:** 24: 补齐 Muse 全套 Built-in Tools（旁聊/记忆/目标/系统文件/动态/产物/轻量联网搜索）与 Memory 记忆闭环修复

**Status:** ready-for-agent

- [x] **修复 `tailwind-merge` 自定义字号误删 `text-white`**：
  - 在 `packages/web/src/lib/utils.ts` 使用 `extendTailwindMerge` 将全部自定义字号类注册进 `classGroups["font-size"]`；
  - 编写 Vitest 单测直接断言 `cn("bg-[var(--accent-action)] text-white", "h-8 px-3 text-footnote-medium")` 保留 `text-white` 且渲染 `<Button variant="primary" size="sm">` / `<Button variant="danger" size="sm">` 时计算色与类名包含 `text-white`
- [x] **聊天完整 GFM Markdown 渲染公用组件**：
  - 在 `packages/web/src/components/ui/` 或 `components/common/` 抽取纯展示组件 `MarkdownContent`（零业务 API 耦合），支持 GFM 表格（圆角浅灰表头 + 横向可滚动）、标题、粗体/斜体/删除线（正确处理中文标点相邻如 `**以后都用中文回复你。**`、` **Routine (定时任务) **`）、行内代码、带一键复制的围栏代码块、嵌套列表、引用块、安全链接（`target="_blank" rel="noopener noreferrer"`，防 `javascript:` XSS）；
  - 接入 `RichMessageContent` 替换原先裸 `<p>{text}</p>`，保持富卡片（对比表/清单/进度条）与流式光标完全兼容
- [x] **全站简体中文 100% 覆盖与防回归测试**：
  - 补齐 `settings-modal.tsx` 中 `帮助与支持 / 设备 / 法律信息` 等全部英文长句的 `t(...)` 包裹与地道中文译文，以及全部遗漏词条（`Email and tools`、`Mode`、`Theme`、`No purchases`、`Restore`、`Create space`、`New line`、`Play / pause`、`Select all`、`Skip back`、`Skip forward`、`Files`、`More actions`、`Side chat options`、`No Artifacts yet.` 等）；
  - 新增 Vitest 静态检查测试扫描 `packages/web/src/**/*.{ts,tsx}` 中所有 `t("...")` 字面量键，确认全部存在于中文词典中，未来永不漏译
- [x] **右侧抽屉「身份」双渐变卡布局修复与搜索设置接入**：
  - 修复右侧抽屉 `人设` / `记忆` 双渐变卡片在 `360px` 宽度下右侧边缘裁切问题（`grid-cols-2 gap-3 w-full min-w-0`）；
  - 抽离 `useSearchSettings` Hook，在设置弹窗中接入「联网搜索」配置卡片（默认免 Key DuckDuckGo，可选配置 Tavily / Brave / SearXNG 端点与 Vault API Key 及连通性测试）；
  - 确保代理调用 `create_side_chat` / `memory_save` / `create_goal` / `publish_feed_post` 后，侧栏、记忆列表、目标页与动态页自动实时刷新
- [x] **Space 交互预览、资源库中文创建指令与 `@vitest/browser-playwright` 浏览器测试框架**：
  - 修复资源库 `+ 创建空间` / `+ 创建文档` / `+ 创建图片` / `+ 创建视频` / `+ 创建播客` 发送的中英混杂提示词（统一为地道中文指令，直接触发 `create_space` / `create_document` 等内置工具，绝不再出现 `"Create a new 空间 in my Library."`）；
  - 为 `text/html` 类型的 **Space（空间）** Artifact 在 `ArtifactPreviewModal` 与卡片中提供安全的 `<iframe sandbox="allow-scripts" srcDoc=...>` 实时交互预览；
  - 在 `packages/web` 安装并配置 **`@vitest/browser-playwright`**（新增 `vitest.browser.config.ts` 与 `test:browser` 脚本），编写基于真实 Chromium 的浏览器测试套件验证按钮计算颜色对比度（白字蓝底）、GFM 表格与中文加粗渲染、身份双卡无裁切、全中文零英文残留、右键菜单与搜索设置交互
- [x] **严格遵循 `AGENTS.md` + `shadcn` + Matt TDD + 双轴 Code Review**：
  - `components/` 下保持 0 `lib/api` / 0 `WebSocket` / 0 `space-y/x`；
  - 补充行为单测与 Playwright E2E（验证主按钮白字对比度、聊天 GFM 表格与中文加粗渲染、设置页全中文无残余英文、搜索设置保存、身份双卡无裁切、代理主动建旁聊与保存记忆后 UI 实时可见），Playwright 截图核验后全量 `pnpm build && pnpm typecheck && pnpm test && pnpm test:e2e` 绿灯并通过双轴 Code Review 后提交 `master`
