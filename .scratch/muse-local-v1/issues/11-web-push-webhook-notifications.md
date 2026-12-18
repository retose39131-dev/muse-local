# 11: Web Push 与通用 Webhook 主动触达通知

**What to build:** 落地 PWA Web Push（VAPID 密钥自动生成、订阅管理与桌面/手机系统推送）以及通用 Webhook 派发（兼容 Bark、ntfy、Pushover 或自定义地址），在产生 **Approval**、请求 **Takeover**、触发费用熔断或后台任务完成时主动推送通知，支持点击通知直达对应审批卡片或 **Thread**。

**Blocked by:** 05: Sentinel 策略引擎、聊天内联三态审批与审计日志

**Status:** ready-for-agent

- [x] **Control Plane** 自动生成并持久化 VAPID 密钥对，**Owner** 可在设置页一键开启/关闭当前浏览器的 Web Push 订阅并发送测试推送
- [x] **Owner** 可在设置页配置一个或多个通用 Webhook 地址（支持自定义模板/鉴权头加密存 **Vault**）并点击「发送测试通知」立即验证连通性
- [x] 当任意 **Run** 产生新的 **Approval**、进入 `waiting_takeover`、触发 `budget_exceeded` 或在后台完成时，系统按通知偏好自动派发 Web Push 与 Webhook 推送，并携带深链（Deep Link）点击直达对应 **Thread** 或待审批卡片
- [x] 通知派发失败不会阻塞或拖垮主 **Run** 状态机，并记录可查错误日志
- [x] 通过本地真实 Webhook 接收测试服务端验证通知载荷格式、深链与失败容错行为
