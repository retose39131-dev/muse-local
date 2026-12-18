# 17: 子智能体（Sub-agent）派生、交互式快捷选项工具与消息级 Token 活动时间线

**What to build:** 在 **Control Plane** 编排器中落地真实 **Sub-agent（子智能体 `01`/`02`…）** 派生能力（主 **Run** 可通过工具派生独立子智能体执行专项调研或浏览器核对，步骤与摘要按子智能体独立分组持久化并实时推送）、新增 `present_options` 快捷选项工具（随助手消息持久化可点击选项列表，供前端渲染虚线边框选项按钮）、在每条助手消息上记录与返回精确的 `inputTokens` / `outputTokens`，并为每个 **Run** 生成活动标题、摘要与按天分组的活动时间线及完整双栏任务详情 API。

**Blocked by:** 15: Meta Muse Web 视觉精修、Passkey 登录、PWA 适配与全链路 E2E 验收

**Status:** ready-for-agent

- [x] 新增 `spawn_subagent` 工具（最多 1 层深度，避免递归失控），主 **Run** 可派生编号为 `01`、`02`… 的独立子智能体执行文件/Shell/浏览器/连接器任务，子智能体同样受 **Sentinel** 策略、**Approval** 与总预算熔断约束，其所有步骤带 `subagentIndex` 与 `subagentLabel` 持久化并实时推送
- [x] 新增 `present_options` 工具，代理可在回复末尾生成一组交互式快捷选项（标签、发送文案、可选副标题），随对应助手消息持久化并返回，支持点击选项直接作为下一条 **Owner** 消息发送
- [x] 每条助手消息持久化并暴露本轮推理累计的 `inputTokens` 与 `outputTokens`（供聊天消息底部展示如 `564.7k in / 917 out`）
- [x] 每个 **Run** 自动维护简洁的活动 `title` 与完成 `summary`（如“查找更稳便宜的 VPS · 创建了 4 个 VPS 选项”），提供按日期分组的「活动时间线」API 与「单次任务完整详情」API（返回主步骤时间轴、子智能体分组步骤、每步图标类型/详情/产物/浏览器快照及总摘要）
- [x] 集成测试通过 `LlmGateway` 确定性桩验证子智能体派生与步骤归组、子智能体受预算与 Sentinel 约束、`present_options` 持久化、消息级 Token 计数与活动详情时间线接口
