# 01: Live Browser 任务态入口与不可用原因（对齐 Muse 截图）

**Type:** task
**Status:** ready-for-agent

## 内容

- 调研并复用现有 `/api/browser/*`、`browser/service.ts`、`live-browser-panel.tsx`、`shell.tsx`、`main-chat-view.tsx`、`use-thread-chat.ts`、`browser-activity.ts`。
- 后端 `BrowserStateDto` 增加结构化可用性状态（ready / sandbox_not_configured / sandbox_unreachable / browser_unsupported / error）与可读 detail，`BrowserSessionService.getState()` 在未配置沙盒、RPC 连接失败或能力缺失时返回对应原因，不抛错；保留现有字段兼容。
- **聊天流内浏览器任务卡片（对齐 Muse）**：当当前 Thread 存在浏览器任务（活跃 Run 使用浏览器 / Takeover / 当前 Thread 的 Browser Tab 会话）时，在聊天流消息下方显示卡片：左侧圆角图标（Globe/Monitor）、标题「浏览器」、状态副标题（如「正在工作 · host」或当前浏览器动作/Run 标题）、实时页面缩略图（复用 `/api/browser/thumbnail`，失败时显示占位）、底部主按钮「打开浏览器」。替代当前顶部浮动 pill 作为任务态主入口（保留必要兼容或同步更新受影响测试/E2E）。
- **右侧停靠面板（对齐 Muse）**：同一浏览器任务态下，桌面（xl+）自动在聊天右侧停靠 `LiveBrowserPanel`：头部显示任务标题/状态/当前站点、停止 Run、接管/交还（控制浏览器）与关闭；面板可关闭，点击聊天卡片「打开浏览器」可重新打开；切换 Thread/任务结束按状态收起；移动端点击卡片打开全屏/模态面板。
- **不可用原因**：面板与卡片在不可用时明确展示原因（沙盒未配置、沙盒未启动/不可达、浏览器不支持、错误详情）与重试，不发起无效 noVNC 连接；设置页 `Open Live Browser` 入口保留并同样展示可用性。
- 写 Control Plane 单测（available/unavailable 状态）与 Web 组件/浏览器测试（有任务显示聊天卡片 + 右侧面板、无任务不常驻、卡片打开面板、不可用原因展示、移动端模态）。
- 不修改 docs/ 与 GLOSSARY.md。
