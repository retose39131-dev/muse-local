# 27: Sentinel 5 级审批、安全凭证存储空间（网址/账号/密码）与浏览器/权限设置后端真正落地

**What to build:** 对齐 Meta Muse 的「安全凭证存储空间」（按网址/名称/账号/密码加密保存网站凭证，由 Sentinel 按域名校验并安全填充到浏览器而不向模型/沙箱暴露明文密码）；修复 Sentinel 5 级审批与受保护系统文件安全绕过漏洞；把设置中的浏览器 5 项权限矩阵与权限默认预设从纯前端 `localStorage` 升级为真正的后端持久化与运行时强制执行，同时补齐高频 Browser/Sandbox 内置工具与浏览器实时缩略图。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 实现 1:1「安全凭证存储空间（Secure Credential Storage）」：支持按「网址 / 名称 / 账号 / 密码（含显隐切换）」新增、查看列表、编辑与删除网站登录凭证，密码通过 Vault AES-256-GCM 加密落库；提供受 Sentinel 域名白名单校验的浏览器凭证填充工具（如 `browser_fill_credential` / Stand-in Token 注入），登录网站时向主人请求审批且明文密码永不进入 LLM 上下文或 Sandbox 磁盘
- [ ] 修复 Sentinel 5 级审批与安全漏洞：真正生效 `Allow for this task`（绑定当前 `runId`）、新增 `Allow for this site`（绑定目标 Host）、新增禁止永久放行的 `Sensitive Write` 级别并渲染结构化高风险审批预览卡；修复勾选 Remember 批准受保护系统文件（`SOUL.md`/`IDENTITY.md`/`AGENTS.md`）时必须绑定精确路径、严禁生成全局工具放行规则的漏洞
- [ ] 将「设置 → 浏览器 5 项权限」与「设置 → 权限默认预设（执行某些操作前询问 / 始终询问）」持久化到 Control Plane SQLite 并提供 REST API，Sentinel 与 Browser 工具在每次调用时实时读取执行；权限页落地真实分组的「管理权限」列表（连接器/网站/空间/定时任务/直接网络）与一键恢复默认
- [ ] 新增独立的「清除浏览器 Cookie」操作（不重置整个 Sandbox 工作区）；悬浮浏览器胶囊展示真实页面缩略图快照而非占位渐变
- [ ] 补齐高频内置工具：Browser 增补 `browser_scroll`、`browser_back`、`browser_tabs`、`browser_wait`、`browser_keyboard`；Sandbox 暴露 `sandbox_delete_file`、`sandbox_move_file`、`sandbox_glob`
- [ ] 遵循 `AGENTS.md`（TDD、组件与 Hook 隔离、双轴 Code Review）并通过 Control Plane 单测、Web 单测与 `@vitest/browser-playwright` 浏览器测试
