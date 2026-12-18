# 05: Sentinel 策略引擎、聊天内联三态审批与审计日志

**What to build:** 落地 **Sentinel** 的统一 **Policy** 判定引擎（显式 Deny > 最具体 Allow/Ask > 分层默认策略）、**Approval** 挂起/恢复与超时机制（不阻塞其他 **Thread**），在聊天流内交付内联三态 **Approval** 卡片（批准 / 修改参数后批准 / 拒绝并附反馈理由 + 记住规则），并在控制中心提供 **Sentinel** 策略管理与可检索审计日志页。

**Blocked by:** 02: 多云 LLM 代理路由、Main Chat 连续对话与 Run 执行闭环

**Status:** ready-for-agent

- [x] **Sentinel** 严格按优先级匹配 **Policy**（显式 Deny > 最具体 Allow/Ask > 系统默认策略），并将每一次判定写入不可篡改的审计日志
- [x] 命中 Ask **Policy** 时，当前 **Run** 挂起进入 `waiting_approval` 状态并持久化 **Approval** 记录，同时完全不阻塞 **Owner** 在其他 **Thread** 或同一 **Thread** 发起新交互
- [x] 聊天流内实时呈现内联 **Approval** 卡片（全局导航栏同步显示待审批角标），清晰列出目标服务/域名、动作类型与精确参数
- [x] **Owner** 可执行三态决策：「批准」直接放行、「修改参数后批准」经校验后按新参数执行、「拒绝并附反馈」将理由作为工具结果反馈给模型以继续调整方案；批准时可选「仅本次」或「记住规则」自动生成对应 Allow **Policy**
- [x] 借助 `Clock` 测试接缝验证超过可配置超时阈值（默认 24 小时）的待决 **Approval** 会自动失效并将挂起 **Run** 转为已取消
- [x] 控制中心的 **Sentinel** 页面支持增删改查和排序 **Policy**，并支持按时间、来源 **Run**、目标和判定结果过滤检索审计日志
