# 采用 OCI 沙箱 + 外部 Sentinel 出站网关实现推理与权限分离

为了在 macOS 本地自部署环境（Apple 原生 `container` CLI）上复刻 Meta Muse「推理与权限分离」的安全模型，我们决定将 Agent 运行时、文件系统与浏览器隔离在**禁止直连外网的 OCI 容器（Sandbox）**中，将控制面、**Vault** 与 **Sentinel** 放在沙箱之外。所有外部网络流量、**Connector** 调用与云端 LLM API 请求都必须经过 **Sentinel** 审计、审批并在沙箱边界外注入真实凭证（**Sandbox** 内仅持有无害的 **Stand-in Token**）。容器使用标准 OCI 镜像与 `Dockerfile`，本地通过 Apple `container` CLI 编排脚本（`container build`、`container network create --internal`、`container run`、`container inspect` 按 IP 互联）管理生命周期，不依赖 Docker Desktop 或 `docker compose`。

## Considered Options

- **硬件级 MicroVM（Cloud Hypervisor / Firecracker）**：最接近 Meta 云端 Muse Secure VM 的硬件虚拟化边界，但强依赖 Linux KVM 环境，极大抬高 macOS 本地开发和普通自部署主机的门槛；未来若需更强内核隔离，可在保持 Sentinel 协议不变的前提下替换底层 Sandbox 驱动。
- **本机无容器进程隔离**：部署最轻，但无法阻断 Prompt Injection 后对宿主机文件系统、环境变量与外网的直接越权访问，破坏核心安全假设。

## Consequences

- **密钥零入沙箱**：即便 **Sandbox** 内的 Agent 被 Prompt Injection 完全劫持，攻击者也无法读取第三方 OAuth Token、API Key 或云端 LLM API Key，也无法绕过 **Sentinel** 外发数据。
- **双轨浏览器边界**：第三方 API 与连接器严格执行 **Stand-in Token** 替身注入；但普通网站的浏览器登录态通过 **Takeover** 人工登录后以持久浏览器 Profile 留在 **Sandbox** 内，仅密码本身不进入模型上下文，所有网页出站流量仍受 **Sentinel** 代理审计与策略拦截。
- **单向信任与预算硬熔断**：由于 LLM API 请求也经沙箱外代理转发，控制面天然具备精准 Token 计费统计与硬性消费上限熔断能力。
