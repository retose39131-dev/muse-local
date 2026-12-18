# 12: Routine 后台定时例程与失败/预算自动暂停

**What to build:** 落地由 `Clock` 接缝驱动的 **Routine** 周期性调度引擎，支持通过自然语言对话让代理创建或在控制中心 **Routine** 页面手动增删改查、启停与「立即试运行」，每次触发生成独立可追溯的 **Run** 并将摘要、**Artifact** 或待决 **Approval** 回推至关联 **Thread**，并在连续失败或触及预算上限时自动暂停并推送告警。

**Blocked by:** 10: Token 用量统计仪表盘与单次/日度/月度硬费用熔断, 11: Web Push 与通用 Webhook 主动触达通知

**Status:** ready-for-agent

- [x] **Owner** 可在 **Routine** 页面（或通过对话调用工具）创建、编辑、启用、暂停、删除及「立即试运行」带有 Cron 表达式、指令模板与目标 **Thread** 的 **Routine**
- [x] 到达调度时间后自动创建一个独立关联该 **Routine** 的 **Run**，执行完成后将结果摘要、生成的 **Artifact** 或待审批请求自动写入目标 **Thread**，并通过主动通知提醒 **Owner**
- [x] **Control Plane** 重启后可从 SQLite 自动恢复所有已启用的 **Routine** 调度计划，不会重复补跑历史过期触发或丢失下一次触发
- [x] 当某个 **Routine** 连续执行失败达到阈值或命中日/月费用硬上限时，系统自动暂停该 **Routine**（触及全局预算上限时暂停所有启用中的 **Routine**）并向 **Owner** 发出明确告警通知
- [x] 集成测试通过 `Clock` 接缝与 `LlmGateway` 确定性桩在毫秒级验证 Cron 触发、结果回推、重启恢复、连续失败暂停与预算熔断联动
