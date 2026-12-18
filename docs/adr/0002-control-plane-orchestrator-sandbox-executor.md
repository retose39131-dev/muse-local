# Agent 编排器驻留沙箱外控制面，Sandbox 仅作无信任执行器

我们将 Agent 主循环（LLM 推理决策、**Memory** 装配、**Run** 状态机、**Routine** 调度与 **Approval** 挂起恢复）放在沙箱外的 **Control Plane** 中，而将 **Sandbox** 收敛为只暴露受限执行原语（文件系统、终端、浏览器）的无信任执行容器。即便 **Sandbox** 内发生严重的 Prompt Injection 或恶意代码执行，攻击者也无法篡改 **Memory**、伪造 **Run**/**Approval** 状态或突破消费预算上限。

## Considered Options

- **将完整 Agent Loop 放入 Sandbox 内（贴近 Meta 云端整机 VM）**：虽然更像“一台独立电脑跑着完整的助理”，但在单机自部署场景下，需要额外解决状态回传防伪、容器重建时的任务恢复以及沙箱内进程篡改自身上下文与记忆的问题，复杂度显著升高。

## Consequences

- **Sandbox 可随时重置**：重建或升级 `muse-sandbox` 容器不会丢失历史 **Thread**、**Memory**、**Vault** 凭证或进行中的 **Approval** 队列（仅持久工作区文件与浏览器 Profile 随挂载卷保留）。
- **天然支持插话纠偏与硬熔断**：**Owner** 在 **Run** 运行中途发出的新消息可直接由 **Control Plane** 注入下一推理步；步骤上限与 Token 费用上限在沙箱外强制执行，无法被沙箱内代码绕过。
- **需要明确的 RPC 契约**：**Control Plane** 与 **Sandbox** 之间通过最小化内部 RPC 通信（文件、Shell、浏览器控制），必须严格校验工作区路径边界并控制输出截断。
