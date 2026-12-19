# 02: 审批策略平衡档、精确 remember 与紧凑待决卡

**Type:** task
**Status:** ready-for-agent

## 内容

- 从 `orchestrator.ts`、`sentinel/policy.ts`、`sentinel/policy-service.ts`、`sentinel/approval-service.ts`、`security-settings-service.ts` 与真实 `sentinel_approvals` / `sentinel_policies` 数据出发。
- 默认策略（平衡档）：
  - 工具类：只读与本地常规操作（sandbox/routine/thread/memory/goal/feed/idea/artifact 等）默认 allow，不再因 `delete` 方法名被误判为 Sensitive Write（`routine_delete`、`sandbox_delete_file` 等免打扰）；核心系统文件、凭据填充、支付/结账、外部（connector/http）破坏性删除、邮件发送等保持敏感写显式审批且不可 Always allow。
  - HTTP：浏览器后台遥测/无导航请求（`client=browser` 且 `sec-fetch-mode=no-cors`、`sec-fetch-dest=empty`，同站或 sec-fetch-site none）按低风险 allow；普通跨站/导航表单 POST 与脚本出网仍需审批；显式 Deny 优先。
- Remember 规则精确化：tool 规则必须绑定 tool target + action/method + path（新增/调整策略字段与匹配/优先级/UI/迁移），不允许跨工具 target 匹配；remember 生成幂等 allow 策略，Always allow / site 规则可撤销（`/api/approvals/:id/revoke` 与历史撤销按钮），撤销后记录审计。
- 修复/确认 `approved_task` 路径（含 edit_approve + task、历史筛选、Run 内匹配使用 editedParams）；补回归测试。
- 聊天流只展示 `status === "pending"` 的审批，已决策卡片不堆在聊天流；ApprovalCard 支持紧凑待决形态（默认摘要 + 拒绝/允许一次/展开更多，展开后提供 task/site/always/edit 与详情/高风险预览），Sentinel 页保留完整形态并新增已决策审批历史（可撤销符合条件条目）；抽屉审批历史保持可用。
- 更新受影响测试（ticket27 等）并新增策略/撤回/待决过滤/紧凑卡测试。
- 不修改 docs/ 与 GLOSSARY.md。
