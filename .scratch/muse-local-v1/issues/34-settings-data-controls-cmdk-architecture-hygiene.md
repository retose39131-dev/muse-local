# 34: 设置中心 1:1 完整对齐、⌘K 全局搜索与旧组件架构治理收尾

**What to build:** 收尾设置中心所有剩余占位面板（统一连接器目录、数据控制一键全量导出与重置 Muse、可交互的帮助/法律/设备行），补齐 ⌘K 全局快搜的最近会话/系统文件检索/键盘导航与真实快捷键对齐，并将剩余旧视图全面迁入 Muse 语义 Token 与共用 `ui/` 原语。

**Blocked by:** 26: 全局视觉基线修复、术语统一与零漏译收口, 27: Sentinel 5 级审批、安全凭证存储空间（网址/账号/密码）与浏览器/权限设置后端真正落地, 28: 文档编辑器无损 Markdown、全屏体验与右抽屉身份/邮箱真实化, 31: 资源库真实多选/搜索/排序、音视频预览与多模态视觉输入链路

**Status:** ready-for-agent

- [ ] 设置中心 1:1 完整对齐：合并「连接器」为单一数据驱动目录（去除新旧双层叠放，使「查看全部」与自定义 MCP 创建真实可用）；「数据控制」按四卡结构落地隐私说明、导入记忆、**一键导出全部数据（ZIP/JSON）** 与 **二次确认重置 Muse**；将帮助/法律/设备等静态行改造为真实可交互项（设备会话管理、版本与诊断信息复制、文档链接），清零所有不可点死行
- [ ] ⌘K 全局搜索与快捷键对齐：空查询时展示真实最近访问会话（含时间与摘要）；搜索范围扩展覆盖对话、资源库、目标、**系统文件、记忆与预定任务**；支持 `↑`/`↓`/`Home`/`End`/`Enter` 键盘导航并直达对应文件/目标详情；实现 `⌘B` 侧栏折叠并让快捷键弹窗 100% 仅列出真实已实现快捷键
- [ ] 前端架构卫生收尾：将剩余旧视图（`settings-view`、`sentinel-view`、`usage-view`、`memory-view`、`routines-view`、`notification-settings-panel`、`artifact-preview`、`rich-cards` 等）全面迁移至 Muse 语义 Token 与 `components/ui/` 原语（清零散落 hex 与旧色阶类）；将 `lib/use-*.ts` 统一迁至 `hooks/`；删除无引用的 `module-view.tsx` 死代码；为 `ModalDialog` 补充焦点陷阱与焦点归还
- [ ] 遵循 `AGENTS.md`（TDD、shadcn 原语、UI/Hook 隔离、双轴 Code Review）并通过全量单测与 `@vitest/browser-playwright` 浏览器测试
