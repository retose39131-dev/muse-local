# 03: 管理权限页面真实聚合与可操作分组

**Type:** task
**Status:** ready-for-agent

## 内容

- 扩展 `SecuritySettingsService.getOverview()` 与 shared 类型/API：
  - 聚合浏览器权限矩阵 5 项、权限预设（connectorDefault/networkDefault）、连接器默认/覆写与 MCP、工具策略（含 tool target）、网站策略、空间、定时任务、直连网络。
  - Overview 条目带稳定 id、name、detail、effect，以及可操作元数据（例如 kind / referenceId / navigateTab / presetValue / editable），保持后端只读计算、不重复落库。
- Settings → 权限页“管理权限”改为可操作分组卡片 + 深链/预填：
  - 浏览器权限组显示 5 项真实生效值，组操作跳转 Settings 的浏览器分区；权限预设组显示当前值并可定位到上方预设/或跳转对应分区。
  - 工具策略/网站策略条目提供编辑入口，点击后预填并滚动到下方 Sentinel 策略表单（使用现有 Policy 表单编辑/删除）；空态提供新建策略/新建网站策略 CTA 并聚焦表单。
  - 连接器组条目跳转连接器设置；定时任务空态/条目跳转消息渠道（定时任务）；直连网络 CTA 展开并定位高级网络面板；空间组可跳转资源库或展示条目。
  - 兼容现有 `/api/settings/permissions-overview` 调用方并更新测试。
- 新增 Control Plane API 测试、Web 单元测试与 @vitest/browser-playwright 测试验证分组计数非零/空态 CTA/跳转与预填编辑。
- 不修改 docs/ 与 GLOSSARY.md。
