# 04: 聊天框斜杠命令（对齐 Muse 7 个命令）

**What to build:** 聊天输入框支持 Muse 同款斜杠命令菜单与执行：`/status`、`/compact`、`/clear`、`/usage on | off`、`/stop`、`/latest`、`/activity`。菜单在输入 `/` 时浮在输入框上方，可键盘/点击选择；会话命令（status/compact/clear）由 Control Plane 处理并落库为对话消息，`/clear` 开启新上下文，`/compact` 实际生成并持久化上下文摘要，`/status` 返回真实模型与 token 统计；`/usage` 切换消息 token 用量显示；`/stop` 停止当前 Run；`/latest` 滚回最新；`/activity` 打开右侧抽屉 Activity。

**Blocked by:** None

**Status:** ready-for-agent

- [ ] Control Plane 新增线程命令端点，处理 `/status`、`/compact`、`/clear`；命令消息实时广播并返回
- [ ] 上下文状态持久化：`/clear` 清除后续 LLM 上下文但不删除可见历史；`/compact` 生成摘要并在后续 LLM 调用中注入，替换更早消息
- [ ] 前端斜杠菜单（Muse 样式 + 键盘导航）列出 7 条命令及分类徽章；参数 `/usage on|off` 处理；非法用法提示
- [ ] `/usage` 开关持久化并渲染 assistant 消息用量行；`/stop`、`/latest`、`/activity` 接入现有行为
- [ ] 新增 Control Plane 与 Web 浏览器测试；中文 i18n 补全；类型检查通过
