# 01: 工程骨架、单 Owner 初始化登录与双容器隔离验证

**What to build:** 搭建全栈 TypeScript Monorepo 基础工程、SQLite 持久化与 **Vault** 自动解锁原语、单 **Owner** 首次口令初始化与登录会话认证、基于 macOS 本地 `container` CLI（`container build -t`、`container network create --internal`、`container run`、`container inspect` 按 IP 互联，不用 `docker compose`）的双容器编排脚本与隔离验证，以及复刻 Meta Muse 可折叠侧边栏与浅/深色主题的 Web 工作台外壳。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Monorepo 构建、类型检查与测试流水线在本地与容器中均能零错误通过
- [x] **Control Plane** 启动时可自动执行 SQLite 迁移，并通过宿主机主密钥自动解锁 **Vault**（支持 AES-256-GCM 加密与解密，缺失主密钥时给出明确启动报错）
- [x] 首次访问 Web 界面自动进入单 **Owner** 初始化引导，完成口令设置后即可登录并获得安全会话；未登录请求被所有受保护 API 拒绝
- [x] 提供基于本地 Apple `container` CLI 的双容器启动/停止编排脚本与标准 OCI `Dockerfile`（支持 `container network create --internal` 隔离并按 IP 互联）：一键拉起后 `muse-control` 可通过内部私有网络与 `muse-sandbox` 连通健康检查，且在 `muse-sandbox` 内尝试直连外部互联网会被网络隔离直接阻断
- [x] 登录后呈现复刻 Meta Muse 布局的 Web 外壳（可折叠侧边栏、浅/深色主题切换、顶栏安全状态标识与各功能导航入口），且无云端付费套餐与邀请码页面
- [x] 自动化测试覆盖 **Vault** 加解密、初始化登录与鉴权拦截的对外行为
