# 04: Sandbox 文件与终端执行器及前两层任务状态流

**What to build:** 打通 **Control Plane** 与 **Sandbox** 之间的受限文件读写和 Shell 命令执行 RPC（落实 `SandboxClient` 顶层测试接缝、工作区路径越权保护、超时与输出截断），并在 Web 聊天流交付 Meta Muse 三层任务状态视图的前两层——高层目标进度与可展开的实时工具动作日志。

**Blocked by:** 02: 多云 LLM 代理路由、Main Chat 连续对话与 Run 执行闭环

**Status:** ready-for-agent

- [x] **Control Plane** 的 Agent 编排器可通过统一 RPC 契约调用 **Sandbox** 执行工作区文件读写、目录列举与受限 Shell 命令
- [x] **Sandbox** 严格校验路径边界，拒绝任何逃逸工作区根目录的读写请求，并对超长命令输出与超时进程强制截断和终止
- [x] 每次工具调用的入参摘要、执行状态、耗时与结果实时持久化为步骤日志并推送到对应 **Thread**
- [x] Web 聊天界面在 **Run** 运行及结束后清晰展示两层进度：顶层目标步骤进度条 + 可折叠展开的实时动作与工具日志流
- [x] 快速集成测试通过基于临时目录的 `SandboxClient` 桩覆盖正常执行、路径越权拒绝、命令超时截断与步骤回放；另含容器级测试验证 `muse-control` 与 `muse-sandbox` 真实 RPC 互通
