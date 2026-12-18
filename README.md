# Muse Local

自部署的单 **Owner** 个人 AI 代理系统：**Control Plane** 运行在沙箱之外，持有编排循环、SQLite 状态、**Vault** 与 **Sentinel**；**Sandbox** 是无信任执行环境；**Sentinel** 在沙箱边界外统一审查出站流量、**Connector** 动作与模型请求。领域术语与架构边界见 [`GLOSSARY.md`](GLOSSARY.md) 与 [`docs/adr/`](docs/adr/)。

## 能力概览

- **单 Owner 认证与安全设置**：首次初始化口令、scrypt 口令哈希、HttpOnly 会话 Cookie、可选的 **Passkey（WebAuthn）** 注册/重命名/删除与无密码登录（始终保留口令回退）。
- **Main Chat 与 Side Chat**：全局连续主对话、按主题拆分的 Side Chat、流式响应、运行中途插话纠偏（Steering）、附件上传、富交互卡片与结构化 **Artifact** 卡片。
- **云端模型路由与预算熔断**：Anthropic / OpenAI / Gemini / OpenRouter 密钥加密存入 **Vault**，按推理 / 视觉 / 记忆角色路由模型，记录 Token 用量与费用并强制执行单次 **Run**、日度与月度预算上限。
- **Sentinel 安全闸门**：内部自签 CA 的 HTTPS 边界审计、Passthrough 例外、**Stand-in Token** 边界外替换、分层 **Policy** 引擎（Allow / Deny / Ask）、聊天内联三态 **Approval** 卡片、24 小时超时与完整审计日志。
- **Live Browser 与 Takeover**：Sandbox 内 Playwright Headed Chromium 经 **Sentinel** 出站，noVNC 实时画面可停靠或全屏展开；**Takeover** 期间硬锁代理浏览器工具，交还后同步最新页面继续执行。
- **Memory、Artifact 与 Routine**：SQLite FTS5（可选云端 Embedding 混合检索）的全局 **Memory**、后台异步提炼与 Markdown 导入导出；Library 多格式预览与下载；Cron **Routine** 自动创建后台 **Run**，并在连续失败或预算耗尽时自动暂停。
- **Connector 与通知**：BYO OAuth 接入 Gmail 与 Google Calendar（读写分权），通用 MCP 远程 HTTP/SSE 与本地 stdio 连接器（工具级策略矩阵）；Web Push 与通用 Webhook 通知。
- **PWA 工作台**：桌面与移动端响应式布局、浅/深色主题、可安装 PWA 与离线应用外壳、侧边栏待审批角标与活跃 **Run** 实时指示。

## 本地开发

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test          # 真实 SQLite / Vault / HTTP / WebAuthn 行为测试
pnpm test:e2e      # Playwright Chromium 全链路 E2E（含 Passkey、PWA 离线外壳与移动端视口）
```

本地启动 **Control Plane**（Web 静态产物由 Control Plane 直接托管）：

```bash
export MUSE_MASTER_KEY="$(openssl rand -base64 32)"   # 或使用 MUSE_MASTER_KEY_FILE
export MUSE_DATA_DIR="./.cache/dev-data"
pnpm build
node packages/control-plane/dist/index.js
```

打开 `http://localhost:8787`。开发模式可运行 `pnpm dev`（Vite 5173 代理 `/api` 到 8787）。**Passkey**、Web Push 与 PWA 安装需要安全上下文：生产环境请通过 HTTPS 反向代理访问，本地仅 `localhost` 可用（浏览器不接受 IP 地址作为 WebAuthn Relying Party）。完整环境变量与反代说明见 [`docs/operations/apple-container-deployment.md`](docs/operations/apple-container-deployment.md)。

## 双容器部署（macOS Apple `container` CLI）

要求 macOS 26+ 与 Apple 原生 `container` CLI：

```bash
container system start                     # 首次启动容器服务，并允许本地网络访问
scripts/container/generate-master-key.sh   # 生成宿主机 Vault 主密钥（权限 600，请离线备份）
scripts/container/up.sh                    # 构建镜像 + 启动 muse-control / muse-sandbox
scripts/container/verify-all.sh            # 状态 + 网络隔离 + RPC + Live Browser/Takeover 冒烟
scripts/container/status.sh                # 查看容器、内部 IP 与健康状态
scripts/container/down.sh                  # 停止并删除容器（保留持久卷）
```

拓扑固定为两个容器：

| 容器 | 网络 | 持久卷 | 说明 |
| --- | --- | --- | --- |
| `muse-control` | `default`（出网）+ `muse-internal`（`--internal`） | `muse-control-data:/data` | 托管 Web、API、SQLite、Vault、Sentinel 内部 CA；主密钥目录只读挂载到 `/run/secrets` |
| `muse-sandbox` | 仅 `muse-internal` | `muse-sandbox-data:/sandbox` | 物理无直连外网路由；仅信任公开 Sentinel CA 证书，经内部 IP 与 Control Plane 互联 |

Apple 自定义网络不支持容器名 DNS：`up.sh` 先启动 `muse-control`，读取其内部 IP 注入 `muse-sandbox`，再把 Sandbox 内部地址写入 Control Plane 数据卷的 `/data/sandbox.url`（`MUSE_SANDBOX_URL_FILE`）。详细运维、主密钥备份、HTTPS 反向代理与本地网络权限说明见 [`docs/operations/apple-container-deployment.md`](docs/operations/apple-container-deployment.md)。

## 目录结构

```text
packages/shared/         共享领域契约、请求 Schema、实时事件与健康检查协议
packages/control-plane/  Hono 服务、SQLite + Drizzle 迁移、Vault、Auth/Passkey、Agent 编排、Sentinel、Connectors、WebSocket、静态托管
packages/sandbox/        无信任执行器（工作区、Shell、Playwright Chromium、Xvfb/TigerVNC）
packages/web/            React 19 + Vite + Tailwind CSS v4 + shadcn 风格组件、PWA 离线外壳
docker/                  Dockerfile.control / Dockerfile.sandbox（OCI）
scripts/container/       Apple 原生 container CLI 编排、主密钥生成与隔离/冒烟验证脚本
scripts/e2e/             Playwright 全链路 E2E 验收脚本
docs/                    架构决策、工程约定与运维导航
.scratch/                规格说明与分阶段 Ticket
```
