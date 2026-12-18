# 10: Token 用量统计仪表盘与单次/日度/月度硬费用熔断

**What to build:** 在 **Control Plane** 的云端模型网关中实时核算每次调用的 Token 消耗与估算费用（按模型、角色、**Thread** 与 **Routine** 维度聚合），强制执行单次 **Run** 步数上限、单次费用上限以及日度/月度总消费硬熔断，并在 Web 端交付自部署 Token 用量与预算配置面板。

**Blocked by:** 02: 多云 LLM 代理路由、Main Chat 连续对话与 Run 执行闭环

**Status:** ready-for-agent

- [x] 每一次云端 LLM 调用（对话推理、浏览器视觉、后台记忆提炼、可选 Embedding）均准确记录输入/输出 Token 数、模型、角色、归属与估算费用
- [x] **Control Plane** 在每步推理前严格校验硬上限：触及单次 **Run** 最大步数、单次费用上限或日/月总消费上限时立即中止下一步模型调用，将 **Run** 转入 `budget_exceeded` 状态并提示 **Owner** 是否临时放宽后继续
- [x] 预算控制完全位于 **Control Plane**，**Sandbox** 内任何执行行为均无法绕过或修改消费上限
- [x] Web 端用量与预算仪表盘清晰展示按天、按模型、按 **Thread** 与按 **Routine** 的消费统计以及当前日/月预算进度条，并支持随时调整各项阈值
- [x] 集成测试通过 `LlmGateway` 模拟 Token 消耗与 `Clock` 跨日/跨月推进，验证用量聚合准确性与各项硬熔断触发及放宽续跑行为
