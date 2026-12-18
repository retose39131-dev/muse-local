# 08: 结构化 Memory 管理、检索装配、异步提炼与 Markdown 导入导出

**What to build:** 落地跨所有 **Main Chat** 与 **Side Chat** 共享的结构化 **Memory** 系统：基于 SQLite FTS5 的开箱即用全文检索与可选云端 Embedding 混合排序、每次推理前自动注入置顶核心画像与相关记忆、对话静默或 **Run** 结束后由轻量模型异步提炼去重，以及控制中心的 **Memory** 管理页（查看、搜索、增改、置顶、彻底遗忘与一键 Markdown 导入/导出）。

**Blocked by:** 02: 多云 LLM 代理路由、Main Chat 连续对话与 Run 执行闭环

**Status:** ready-for-agent

- [x] **Memory** 支持完整分类（偏好 / 事实 / 联系人 / 长期目标 / 行为规则）、来源 **Thread** 追溯、置顶标记与更新时间记录，并在所有 **Thread** 间共享
- [x] 每次 **Run** 推理前自动装配「置顶核心画像 + 按当前上下文检索的相关 **Memory**」；未配置 Embedding 模型时以 FTS5 全文检索平滑工作，配置云端 Embedding 后自动启用全文 + 向量混合排序
- [x] 开启自动记忆开关时，**Run** 结束后由后台轻量云端模型异步提炼候选 **Memory** 并与既有条目去重合并；关闭开关后不触发任何后台提炼调用
- [x] 控制中心的 **Memory** 页面支持按分类与关键词检索、手动新增、内联编辑、置顶/取消置顶、彻底遗忘（硬删除后不再被检索注入）以及一键导出 Markdown 与从 Markdown 导入恢复
- [x] 集成测试通过 `LlmGateway` 确定性桩验证自动提炼去重、FTS5 检索注入、硬删除彻底生效与 Markdown 往返导入导出无损性
