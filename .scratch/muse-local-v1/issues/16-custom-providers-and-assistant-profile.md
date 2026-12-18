# 16: 自定义云端 Provider（任意 Base URL / 模型 ID）与助理形象档案配置

**What to build:** 扩展多云模型配置支持任意自定义云端 Provider（OpenAI-compatible 与 Anthropic-compatible，可配置自定义名称、Base URL、加密存于 **Vault** 的 API Key、手填任意模型 ID 及可选自动拉取 `/models` 列表），支持在主推理、视觉、记忆提炼与 Embedding 全部角色中选择自定义 Provider 与任意自定义模型名；同时新增 **Assistant Profile**（助理名称、头像预设/自定义上传、默认界面语言 `zh-CN` / `en`）与实时连接/预热状态接口。

**Blocked by:** 15: Meta Muse Web 视觉精修、Passkey 登录、PWA 适配与全链路 E2E 验收

**Status:** ready-for-agent

- [x] **Owner** 可新增、编辑、测试连通性与删除任意数量的自定义云端 Provider（支持 `openai-compatible` 与 `anthropic-compatible` 两种协议、自定义名称、自定义 Base URL、可选自定义请求头与加密存于 **Vault** 的 API Key，绝不返回明文且永不进入 **Sandbox**）
- [x] 支持为任意内置或自定义 Provider 手动填写/保存任意自定义模型 ID，并支持点击「拉取模型列表」尝试调用远端 `/models` 接口辅助选择
- [x] 模型角色路由（主推理 / 浏览器视觉 / 后台记忆提炼 / 可选 Embedding）无缝支持选择自定义 Provider 与任意自定义模型 ID，`CloudLlmGateway` 按协议与自定义 Base URL 正确发起流式对话、工具调用与 Embedding 请求
- [x] 新增 **Assistant Profile** 持久化配置与 API（支持修改助理名称默认 `Phoenix`、上传或选择头像、切换界面语言默认 `zh-CN`），并暴露实时助理状态（`connected` 已连接 / `warming` 正在预热 / `working` 执行中）
- [x] 集成测试通过本地真实 HTTP 测试服务端验证 OpenAI-compatible 与 Anthropic-compatible 自定义 Provider 的流式对话、工具调用、`/models` 拉取、Vault 加密存储与助理档案更新，且全部现有测试保持通过
