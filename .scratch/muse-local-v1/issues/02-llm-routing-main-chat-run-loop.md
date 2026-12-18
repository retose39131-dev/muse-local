# 02: 多云 LLM 代理路由、Main Chat 连续对话与 Run 执行闭环

**What to build:** 在设置页接入多云模型 Provider（Anthropic、OpenAI、Gemini、OpenRouter）的密钥管理（加密存于 **Vault**，绝不进入 **Sandbox**）与按角色模型路由；实现 `LlmGateway` 顶层测试接缝、全局唯一 **Main Chat** 连续流式对话、**Run** 后台异步执行状态机、实时 WebSocket 事件推送、手动暂停/取消以及运行中途插话纠偏（Steering）。

**Blocked by:** 01: 工程骨架、单 Owner 初始化登录与双容器隔离验证

**Status:** ready-for-agent

- [x] **Owner** 可在设置页配置并保存多家云端模型 Provider 的 API Key（回显脱敏、底层加密入 **Vault**），并为主推理、浏览器视觉与后台记忆提炼分别指定模型
- [x] **Owner** 在 **Main Chat** 发送消息后触发异步 **Run**，前端通过实时连接流式接收文本回复与状态变更；关闭页面重开后自动恢复完整消息历史与当前 **Run** 状态
- [x] 当 **Run** 处于运行中状态时，**Owner** 在同一 **Thread** 发送新消息会自动注入后续推理步以纠偏，不会破坏或丢失前序步骤记录
- [x] **Owner** 可随时暂停或取消正在进行的 **Run**，**Run** 立即停止进一步模型调用并进入对应终态
- [x] 集成测试通过 `LlmGateway` 确定性桩端到端验证流式响应、断线重连状态恢复、运行中途插话纠偏与取消行为
