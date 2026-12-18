# 15: Meta Muse Web 视觉精修、Passkey 登录、PWA 适配与全链路 E2E 验收

**What to build:** 对照 Meta Muse Web 工作台完成全站视觉与交互精修（侧边栏状态与未读/审批角标、三层任务状态流平滑过渡、浅/深色细节、移动端响应式布局与 PWA 离线外壳），补齐可选 Passkey（WebAuthn）无密码登录，并交付覆盖全部核心用户旅程的 Playwright 全链路 E2E 验收测试与双容器自部署文档。

**Blocked by:** 03: Side Chat 主题拆分、附件上传与聊天富交互卡片, 07: Playwright 实时浏览器、noVNC 画面预览与 Takeover 人工接管, 08: 结构化 Memory 管理、检索装配、异步提炼与 Markdown 导入导出, 09: Artifact 产物发布、Library 多格式预览与沙箱工作区重置, 12: Routine 后台定时例程与失败/预算自动暂停, 13: Google Workspace（Gmail + Google Calendar）BYO OAuth 连接器, 14: 通用 MCP Connector（远程 HTTP/SSE + 本地 stdio）与工具级策略矩阵

**Status:** ready-for-agent

- [x] **Owner** 可在安全设置中注册与管理 Passkey（WebAuthn），支持在口令登录之外通过 Passkey 快速登录（需 HTTPS 环境，并保留口令回退）
- [x] 完成 Web 端视觉与响应式细节精修：桌面与移动端 PWA 安装可用、侧边栏全局待审批角标与活跃 **Run** 指示器实时同步、三层状态流与可停靠 Live Browser 切换流畅无闪烁
- [x] Playwright 全链路 E2E 测试套件针对真实运行的 **Control Plane**（注入 `LlmGateway` 确定性桩）稳定通过核心旅程：首次初始化登录、**Main Chat**/**Side Chat** 切换与运行中途插话、聊天内联三态 **Approval**（批准/改参批准/拒绝）、Library 预览、**Memory** 编辑与遗忘、**Sentinel** 策略与审计检索、以及 **Takeover** 交互锁定切换
- [x] 补齐基于本地 Apple `container` CLI 的自部署运维说明（`container system start`、双容器一键启停脚本、宿主机 **Vault** 主密钥权限与备份建议、反向代理 HTTPS 配置要点），新环境按文档一步拉起即可通过冒烟验收
