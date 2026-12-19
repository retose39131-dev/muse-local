# 26: 全局视觉基线修复、术语统一与零漏译收口

**What to build:** 修复全站字体/字重覆盖 bug、主题强调色失联、暗色模式白底回归、移动端布局碰撞，以及所有剩余英文漏译与核心中文术语错位，使 Muse Local 的基础视觉排版、主题联动、移动端可用性与全站简体中文表达全面对齐 Meta Muse 与 `GLOSSARY.md`。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 修复全局未分层 `font: inherit` 覆盖 Tailwind v4 工具类的缺陷（移入 `@layer base`），使全站按钮（14/20 500）、⌘K 输入框（17/22）、文档编辑器工具栏 H1/H2/H3（12/16 600）与导航栏计算样式恢复精确对齐，并补 `@vitest/browser-playwright` 计算样式回归测试
- [ ] 修复主题强调色（Accent）联动：`applyAccent` 同步更新 `--color-accent*` 语义变量并补齐 8 个 Muse 品牌色点，切换主题色后所有新旧按钮/高亮同步生效；修复 Task Detail 及旧视图在暗色模式下的白底回归
- [ ] 统一全站核心中文术语对齐 `GLOSSARY.md` 与 live `muse.ai`：`Feed = 动态`、`Ideas = 点子`、`Library = 资源库`、`Main Chat = 主聊天`、`Side Chat = 旁聊`、`影音内容 / 播客`、目标 5 分类（人际关系/金融/职业/效率提升/追踪）及权限选项措辞
- [ ] 清零全部页面可见英文漏译：Passkey IP/HTTPS 告警、Feed 默认提示词、`Create goal`、`Needs reauthorization`、`Master switch`、Usage 中的 `Main Chat`、侧栏相对时间 `1m/3h/2d`、消息 `in/out` 及 hooks 兜底错误；升级 i18n AST 覆盖测试以检测三元表达式、变量 key 与 `translateError`
- [ ] 修复 390×844 移动端布局问题：底部悬浮导航胶囊不再遮挡主聊天输入栏；资源库移动端头部按钮自适应换行且无横向溢出
- [ ] 遵循 `AGENTS.md`（先读 `shadcn` 技能、TDD、UI/Hook 严格隔离、双轴 Code Review）并通过单测与 `@vitest/browser-playwright` 浏览器测试
