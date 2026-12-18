# 文档导航

本仓库采用单上下文布局：领域术语在根目录 [`GLOSSARY.md`](../GLOSSARY.md)，架构决策在 [`adr/`](adr/)，Agent 工程约定在 [`agents/`](agents/)，运维手册在 [`operations/`](operations/)。

| 目录 / 文件 | 说明 |
| --- | --- |
| [`adr/0001-oci-sandbox-with-sentinel-egress.md`](adr/0001-oci-sandbox-with-sentinel-egress.md) | 采用 OCI 沙箱 + 沙箱外 Sentinel 出站网关实现推理与权限分离；双容器网络隔离与凭证零入沙箱边界。 |
| [`adr/0002-control-plane-orchestrator-sandbox-executor.md`](adr/0002-control-plane-orchestrator-sandbox-executor.md) | Agent 编排器驻留 Control Plane，Sandbox 仅作只暴露受限执行原语的无信任执行器。 |
| [`adr/0003-sentinel-internal-ca-https-interception.md`](adr/0003-sentinel-internal-ca-https-interception.md) | Sentinel 通过 Sandbox 内部信任的自签根 CA 执行 HTTPS 边界解密、Stand-in Token 替换与 Passthrough 例外。 |
| [`agents/domain.md`](agents/domain.md) | 单上下文领域文档布局、术语表与 ADR 的消费规范。 |
| [`agents/issue-tracker.md`](agents/issue-tracker.md) | `.scratch/` 下规格与 Ticket 文件约定、状态与认领/解决流程。 |
| [`agents/triage-labels.md`](agents/triage-labels.md) | 本仓库使用的 5 个分诊标签映射。 |
| [`operations/apple-container-deployment.md`](operations/apple-container-deployment.md) | Apple 原生 `container` CLI 双容器部署、一键启停与冒烟验证、主密钥权限与备份、带本地网络权限提示的故障排查，以及反向代理 HTTPS / Passkey / PWA 配置手册。 |

规格说明与分阶段 Ticket 位于仓库根目录 `.scratch/muse-local-v1/`（`spec.md` 与 `issues/01..15`）。
