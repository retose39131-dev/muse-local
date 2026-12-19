# 02: 审批策略平衡档、精确 remember 与紧凑待决卡

**What to build:** 默认审批策略切换为平衡档：只读与本地常规工具操作免打扰，外部写/敏感写显式审批，浏览器后台无导航 POST 遥测按低风险放行；remember 生成绑定工具目标与路径的精确可撤销策略；聊天流只展示待决审批并采用紧凑待决卡，已决策审批进入抽屉与 Sentinel 历史。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 本地常规工具（含 `routine_delete`、`sandbox_delete_file` 等）默认放行；核心系统文件、凭据填充、支付、邮件发送、外部删除等敏感写仍需显式审批且不可 Always allow
- [ ] 浏览器后台遥测型 POST（无导航 `no-cors` + `empty`，同站或 `sec-fetch-site: none`）默认放行；普通表单 POST、跨站写与脚本出网仍需审批；显式 Deny 始终优先
- [ ] 工具策略支持并匹配 tool target；remember 生成的工具规则绑定 target + action + path（防跨工具误放行），幂等且可撤销并写审计
- [ ] `approved_task` 在 scope=task 路径（含编辑后批准）正确产生、持久化、筛选，并能按 Run 正确匹配且不泄漏到其他 Run
- [ ] 聊天流只渲染 pending 审批；紧凑待决卡默认展示摘要与拒绝/允许一次/展开更多，展开后可用本任务/本站点/始终允许/编辑并显示详情或敏感写预览
- [ ] Sentinel 保留完整待决卡并展示已决策审批历史（含符合条件的撤销）；抽屉审批历史无回归
- [ ] 补齐策略、精确 remember、撤销、待决过滤与紧凑卡测试并通过类型检查
