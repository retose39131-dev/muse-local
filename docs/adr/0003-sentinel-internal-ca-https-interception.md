# Sentinel 通过沙箱内部信任的自签 CA 执行 HTTPS 边界解密与凭证注入

为了在全 HTTPS 的现代 Web 环境中真正落地「浏览器 `GET` 浏览默认放行、`POST` 表单与脚本出站默认触发 **Approval**」以及「**Sandbox** 仅持 **Stand-in Token**、由 **Sentinel** 在沙箱边界外动态替换为真实凭证」的安全模型，我们决定由 **Sentinel** 生成并维护专属自签根 CA。CA 私钥严格留在 **Control Plane** 中绝不进入 **Sandbox**，仅将根证书公钥注入 **Sandbox** 的操作系统与 Chromium 信任库，同时为少数启用证书固定（Certificate Pinning）的站点提供域名直通（Passthrough）例外配置。

## Considered Options

- **仅域名级 `CONNECT` 隧道代理**：实现最简单且无需维护内部 CA，但无法看见 HTTPS 请求的方法、路径与请求头，既无法区分公开网页只读浏览与表单外发提交，也无法对沙箱内脚本发出的 **Stand-in Token** 请求做边界外 Header 凭证替换。

## Consequences

- **细粒度出站审计与凭证屏蔽**：所有经由 **Sandbox** 浏览器或脚本发出的 HTTPS 请求均可在方法、路径与域名维度命中 **Policy**，并留下完整审计记录；真实第三方 API Key 与 OAuth Token 无需进入沙箱即可支持脚本与工具出站。
- **证书与例外维护**：容器构建与启动流程需自动挂载并刷新 **Sandbox** 信任库；对于个别使用 Certificate Pinning 或不希望解密的域名，**Owner** 可在 **Sentinel** 配置中将其加入直通列表（直通域名退化为域名级 Allow/Deny/Ask 策略）。
