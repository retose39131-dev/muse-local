# 13: Google Workspace（Gmail + Google Calendar）BYO OAuth 连接器

**What to build:** 在控制中心的 **Connector** 页面提供清晰的 BYO Google Cloud OAuth 2.0 分步引导与授权回调流程（Client Secret 与 Refresh Token 加密存于 **Vault** 且自动静默刷新），内置 Gmail 与 Google Calendar 读写能力并全面纳入 **Sentinel** 分权策略与三态审批闭环。

**Blocked by:** 05: Sentinel 策略引擎、聊天内联三态审批与审计日志

**Status:** ready-for-agent

- [x] **Connector** 页面提供图文清晰的 BYO Google Cloud OAuth 配置引导（含测试模式 Refresh Token 7 天过期提醒），支持 **Owner** 填入 Client ID/Secret、一键跳转授权并在回调后将令牌加密写入 **Vault**，以及一键撤销断开连接
- [x] Access Token 过期前自动通过 Refresh Token 刷新；刷新失败或授权失效时将连接器标为需重新授权并清晰提示 **Owner**
- [x] 内置 Gmail 工具（列表、搜索、读详情、创建草稿、发送邮件、归档/标星）与 Google Calendar 工具（查询空闲与日程、创建/修改/取消日程），全部经过 **Sentinel** 审计
- [x] 默认采用读写分权 **Policy**：读/搜索类操作默认 Allow，发送邮件、删除/归档与创建/修改/取消日程默认 Ask；**Owner** 可在聊天内联 **Approval** 卡片中直接修改待发邮件正文或日程时间后再批准执行，且支持在 **Connector** 页微调读/写开关
- [x] 通过本地真实测试 OAuth / Gmail / Calendar HTTP 服务端完成端到端 Socket 测试，验证授权换票、自动刷新、读写分权拦截、修改参数后批准执行与审计日志落盘
