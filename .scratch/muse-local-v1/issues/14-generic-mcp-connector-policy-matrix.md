# 14: 通用 MCP Connector（远程 HTTP/SSE + 本地 stdio）与工具级策略矩阵

**What to build:** 在控制中心的 **Connector** 页面支持添加、测试连通性、启停与移除标准 MCP 服务——同时支持远程 HTTP/SSE MCP（鉴权凭据加密存于 **Vault**，绝不进入 **Sandbox**）与 **Control Plane** 托管运行的本地 stdio MCP 服务；自动发现全部 MCP 工具并按只读/写入属性映射进 **Sentinel** 的 **Policy** 矩阵，支持逐工具覆写为 Allow / Ask / Deny。

**Blocked by:** 05: Sentinel 策略引擎、聊天内联三态审批与审计日志

**Status:** ready-for-agent

- [x] **Owner** 可在 **Connector** 页面新增远程 HTTP/SSE MCP 服务（敏感 Header/Token 加密存 **Vault**）或受控本地 stdio MCP 服务，支持一键测试连接并列出自动发现的工具与参数 Schema
- [x] 启用的 MCP 工具自动注册进 Agent 编排器，且每一次工具调用均须先经 **Sentinel** 判定并写入审计日志
- [x] 新发现的 MCP 工具默认按只读/写入注解映射为合理的初始策略（无明确只读标记的未知工具保守默认 Ask），**Owner** 可在工具级策略矩阵中将任意单个工具覆写为 Allow、Ask 或 Deny
- [x] 本地 stdio MCP 子进程由 **Control Plane** 统一管理生命周期（停用或服务退出时干净回收，异常崩溃支持状态上报与受控重启）
- [x] 通过真实本地测试 HTTP/SSE MCP 服务与真实本地测试 stdio MCP 子进程完成端到端测试，验证工具发现、凭证注入、工具级策略覆写与审批放行闭环
