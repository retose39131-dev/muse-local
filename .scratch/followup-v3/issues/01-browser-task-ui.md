# 01: Live Browser 任务态入口与不可用原因

**Type:** task
**Status:** ready-for-agent

## 内容

- 调研并复用现有 `/api/browser/*`、`browser/service.ts`、`live-browser-panel.tsx`、`shell.tsx`、`main-chat-view.tsx`、`use-thread-chat.ts`、`browser-activity.ts`。
- 后端 `BrowserStateDto` 增加结构化可用性状态（ready / sandbox_not_configured / sandbox_unreachable / browser_unsupported / error）与可读 detail，`BrowserSessionService.getState()` 在未配置沙盒、RPC 连接失败或能力缺失时返回对应原因，不抛错；保留现有字段兼容。
- 前端当当前 Thread 存在浏览器任务（活跃 Run 使用浏览器 / Takeover / 当前 Thread 的 Browser Tab 会话）时：聊天流显示浮动胶囊，桌面（xl+）同时在右侧停靠 `LiveBrowserPanel`；面板可关闭（胶囊可重新打开），结束/新任务按状态恢复；移动端沿用全屏/底部面板打开方式。
- 面板在不可用时明确展示原因（沙盒未配置、沙盒未启动/不可达、浏览器不支持、错误详情）与重试，不发起无效 noVNC 连接；设置页 `Open Live Browser` 入口保留并同样展示可用性。
- 写 Control Plane 单测（available/unavailable 状态）与 Web 组件/浏览器测试（有任务显示胶囊+右侧面板、无任务不常驻、不可用原因展示）。
- 不修改 docs/ 与 GLOSSARY.md。
