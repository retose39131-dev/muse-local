# 04: ChatComposer 输入框健壮自增高

**What to build:** 聊天输入框随内容行数可靠自增高（换行、粘贴、删除、IME、移动端视口变化），超过上限后内部滚动，保持底部 dock 与移动端底部导航布局正常。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 初始单行高度约 34px 且无滚动条；换行/多行粘贴增高，删除后回缩
- [ ] 高度上限钳制在 128px（或视口安全上限），超出后输入框内部滚动
- [ ] 受控值更新、Shift+Enter、粘贴与 IME 组合输入期间高度正确；组合期间 Enter 不误提交
- [ ] 窗口/方向/visualViewport 变化时重新计算高度与上限；移动端底部 dock 不被底栏遮挡
- [ ] 新增 `@vitest/browser-playwright` 浏览器测试断言上述真实高度变化，并通过 Web 单测、类型检查与构建
