# 06: Sentinel 内部自签 CA HTTPS 拦截代理与 Stand-in Token 替换

**What to build:** 实现 **Sentinel** 独立监听端口的 HTTP/HTTPS 正向拦截代理（自动签发仅在 **Sandbox** 内部受信任的自签根 CA、动态站点证书缓存与 Passthrough 直通例外表），落地浏览器 `GET` 放行与非白名单 `POST/PUT/DELETE` 或脚本外网请求触发 **Approval**，以及 **Stand-in Token** 在沙箱边界外动态替换为 **Vault** 真实凭证并在跨绑定域名外发时硬拒绝审计。

**Blocked by:** 04: Sandbox 文件与终端执行器及前两层任务状态流, 05: Sentinel 策略引擎、聊天内联三态审批与审计日志

**Status:** ready-for-agent

- [x] **Control Plane** 自动生成并持久化内部自签根 CA（私钥绝不暴露给 **Sandbox**），`muse-sandbox` 启动时自动信任挂载的根 CA 公钥且全部出站流量强制经由 **Sentinel** 代理
- [x] 经 **Sentinel** 的 HTTPS 请求可被边界解密审计：浏览器公开网页 `GET` 默认 Allow 并记录审计日志，非白名单域名的 `POST/PUT/DELETE` 以及沙箱终端/脚本发起的非白名单外网请求默认触发 **Approval**
- [x] 列入 Passthrough 直通例外表的域名跳过 TLS 解密，退化为域名级 Allow/Deny/Ask 策略判定
- [x] **Sandbox** 内使用 **Stand-in Token** 发起出站请求时，经 **Sentinel** 放行后在边界外动态替换为 **Vault** 真实凭证；若检测到 **Stand-in Token** 被发往未绑定域名，立即硬拒绝并记录高危安全审计事件
- [x] 通过本地真实 HTTP/HTTPS 目标测试服务端完成端到端 Socket 测试，覆盖自签 CA 解密、`GET` vs `POST` 差异判定、Passthrough、替身凭证替换与跨域名渗漏拦截
