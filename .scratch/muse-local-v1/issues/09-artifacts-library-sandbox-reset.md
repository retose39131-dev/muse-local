# 09: Artifact 产物发布、Library 多格式预览与沙箱工作区重置

**What to build:** 落地 **Sandbox** 持久产物区与可清理临时工作区分离、代理显式 `publish_artifact` 发布工具、聊天流内产物卡片、侧边栏 Library 产物库页面（筛选、多格式在线预览与一键下载），以及设置页的「一键重置沙箱工作区」（可选择保留或连同浏览器登录态一并清空）。

**Blocked by:** 04: Sandbox 文件与终端执行器及前两层任务状态流

**Status:** ready-for-agent

- [x] 代理可通过 `publish_artifact` 工具将 **Sandbox** 内的生成文件发布到持久产物区，持久化记录元数据（标题、MIME 类型、大小、来源 **Thread** 与 **Run**、创建时间）并在聊天流呈现可点击预览卡片
- [x] 侧边栏 Library 页面支持按文件类型和关键词筛选所有 **Artifact**，支持在浏览器内原生预览 Markdown、图片、PDF、CSV 表格与代码文件，并支持一键下载与删除
- [x] 设置页提供「一键重置沙箱工作区」功能：默认清空临时工作区文件与残留进程，完整保留已发布的 **Artifact** 与持久化浏览器登录态；勾选对应选项时可一并清空浏览器登录态
- [x] 集成测试验证 `publish_artifact` 路径校验、多格式读取响应与重置工作区前后 **Artifact** 持久性边界
