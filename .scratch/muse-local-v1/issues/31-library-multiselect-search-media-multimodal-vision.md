# 31: 资源库真实多选/搜索/排序、音视频预览与多模态视觉输入链路

**What to build:** 打通图片附件进入 LLM 的多模态视觉理解与音视频产物预览能力，同时修复资源库（Library）的所有假控件与默认视图错位，让「选择/批量删除」「侧栏搜索」「多维排序」与「全屏 Space 预览」全部真实可用。

**Blocked by:** 26: 全局视觉基线修复、术语统一与零漏译收口, 29: 主聊天交互收口：Quick Options 持久化、消息操作轨、结构化回复、流式停止与未读状态

**Status:** ready-for-agent

- [ ] 打通多模态视觉输入与聊天富媒体预览：扩展 `LlmConversationMessage` 与 `CloudLlmGateway`（OpenAI / Anthropic / Gemini 兼容适配器），将上传的图片附件作为真实视觉 content parts 传入支持视觉的模型；聊天消息气泡内联渲染图片缩略图（可点击放大）与 `<audio>`/`<video>` 播放器，不再仅显示纯文件名 chip
- [ ] 扩展产物类型与工具：为 `ArtifactKind` 与 MIME 映射增加一等公民 `audio` / `video`（mp3/wav/m4a/ogg/mp4/webm）及对应预览播放器；新增 `update_artifact` 内置工具支持 Agent 增量更新已有文档或 Space
- [ ] 修复资源库视图错位与全部交互控件：修正默认过滤与标题匹配（`空间` 仅显示 Space 或 `全部产物` 使用匹配标题）；将侧栏搜索框实时接入资源库过滤；为「选择」实现真正的复选框多选、已选计数与批量删除条；将「排序」升级为真实多维排序（最新/最早/名称/大小）；补齐 Space 全屏交互预览并清理冗余头部控件与硬编码 hex 样式
- [ ] 遵循 `AGENTS.md`（TDD、UI/Hook 隔离、双轴 Code Review）并通过单测与 `@vitest/browser-playwright` 浏览器测试
