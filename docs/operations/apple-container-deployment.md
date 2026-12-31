# Apple `container` CLI 双容器部署

本手册描述在 macOS 26+ 上使用 Apple 原生 `container` CLI（不使用 Docker Desktop / `docker compose`）运行 Muse Local 的拓扑、日常操作、主密钥与反代配置。架构依据见 ADR-0001、ADR-0002 与 ADR-0003。

## 前置条件

- macOS 26 或更新版本，已安装 Apple `container` CLI。
- 先启动容器服务并确认默认出网网络存在：

```bash
container system start
container network list
```

- 首次使用或启动 `container system start` 时 macOS 可能弹出**本地网络访问权限**提示：请允许终端与容器服务访问本地网络，否则宿主端口发布或 `muse-internal` 网络内容器互联可能失败。可在「系统设置 → 隐私与安全性 → 本地网络」中确认对应应用已开启。
- 宿主机需要 `openssl`（生成主密钥）与 `curl`。编排脚本解析 `container inspect` JSON 时按顺序使用 `python3`、`jq` 或 `osascript` 之一。
- 若要通过自定义域名使用 **Passkey（WebAuthn）**、Web Push 或「安装 PWA」，请准备可解析到本机的域名与 HTTPS 反向代理（见下文「反向代理与 HTTPS」）。本地开发也可用 `http://localhost:8787`，但浏览器不接受 IP 地址（如 `http://192.168.x.x`）作为 WebAuthn Relying Party。

## 首次启动

1. 在宿主机生成 Vault 主密钥（32 字节随机值，base64 编码）：

```bash
scripts/container/generate-master-key.sh
```

默认位置为 `~/.muse-local/master.key`，可用 `MUSE_STATE_DIR` 或 `MUSE_MASTER_KEY_FILE` 覆盖。脚本会以 `600` 权限写入密钥文件（目录 `700`）。`up.sh` 不会在主密钥缺失时自动生成。

2. 构建镜像并启动双容器：

```bash
scripts/container/up.sh
```

脚本顺序执行：

- `container build -t muse-control:local -f docker/Dockerfile.control .`
- `container build -t muse-sandbox:local -f docker/Dockerfile.sandbox .`
- 幂等创建 `--internal` 私有网络 `muse-internal` 与持久卷 `muse-control-data`、`muse-sandbox-data`
- 启动 `muse-control`：接入 `default` + `muse-internal`，发布 `${MUSE_PORT:-8787}:8787`，挂载数据卷与只读主密钥目录，并设置 `MUSE_SANDBOX_URL_FILE=/data/sandbox.url`
- 从 `container inspect` 读取 `muse-control` 在 `muse-internal` 上的 IPv4
- 仅把公开 Sentinel 根 CA 证书从 Control Plane 数据卷复制到宿主机 `${MUSE_STATE_DIR}/sentinel-ca/ca.crt`，以只读方式挂载进 Sandbox 并刷新 OS / Chromium 信任库；CA 私钥始终留在 Control Plane 数据卷
- 启动 `muse-sandbox`：仅接入 `muse-internal`，不发布宿主端口，无直连外网路由，注入 `MUSE_CONTROL_INTERNAL_IP` / `MUSE_CONTROL_INTERNAL_URL` 与 `HTTP_PROXY` / `HTTPS_PROXY`（指向 Sentinel 内部代理），Apple 自定义网络不支持容器名 DNS，因此按内部 IP 互联
- 读取 `muse-sandbox` 内部 IPv4，将 `http://<sandbox-ip>:8788` 写入 `muse-control` 的 `/data/sandbox.url`（Control Plane 在每次 Sandbox RPC 时动态读取该文件，无需重启）
- 等待 `http://127.0.0.1:${MUSE_PORT}/api/health`，并从 `muse-control` 内部按 `/data/sandbox.url` 请求 Sandbox `/health`

3. 一步运行全部验证：

```bash
scripts/container/verify-all.sh
```

该脚本依次执行 `status.sh`、`verify-isolation.sh`、`verify-rpc.sh` 与 `verify-browser.sh`，验证：

- `muse-sandbox` 内直连 `https://1.1.1.1` 与 `https://example.com` 失败（无外网路由），且仅挂载在 `muse-internal` 一个网络上
- `muse-sandbox` 已配置 Sentinel 代理环境变量并信任公开 Sentinel CA 证书
- `muse-control` 可通过 `muse-internal` 访问 `muse-sandbox` 的 `/health`
- 在真实容器内通过 `/rpc` 完成工作区写入、读取、列举，并确认 `../` 路径越权被 `PATH_ESCAPE` 拒绝
- 真实 `muse-sandbox` 内的 Chromium 经 **Sentinel** 代理访问本地测试站点、截图、**Takeover** 互斥锁定/释放与 websockify 通道可达

## 日常操作与一键启停

```bash
scripts/container/up.sh                              # 构建并启动双容器（幂等重建容器，保留持久卷，并自动清理悬空旧镜像）
MUSE_BUILD_SANDBOX=0 scripts/container/up.sh         # 仅重新构建 muse-control 镜像（仍会按序重启双容器；改了 packages/shared 需同时构建）
MUSE_BUILD_CONTROL=0 scripts/container/up.sh         # 仅重新构建 muse-sandbox 镜像（仍会按序重启双容器；改了 packages/shared 需同时构建）
MUSE_SKIP_BUILD=1 scripts/container/up.sh            # 跳过镜像构建，只按当前镜像重建并启动
scripts/container/verify-all.sh                      # 全量冒烟验收
scripts/container/status.sh                          # 容器状态、内部 IP 与健康检查
scripts/container/down.sh                            # 停止并删除容器，保留持久卷
scripts/container/down.sh --volumes                  # 同时删除 muse-control-data 与 muse-sandbox-data
scripts/container/down.sh --all                      # 同时删除持久卷与 muse-internal 网络
```

磁盘空间维护：Apple `container` 会把每个镜像解包成独立 ext4 快照，且 `buildkit` 稀疏虚拟磁盘只涨不缩。`up.sh` 默认在重建完成后执行 `container image prune` 回收悬空旧快照（可设 `MUSE_PRUNE_IMAGES=0` 关闭）。若长期反复构建后 `container system df` 显示 `Containers` 总占用（主要来自 `buildkit`）过大，可执行 `container builder delete --force` 重建干净的构建器（不影响业务持久卷，下次构建会自动拉起新 builder 并重建缓存）。

日常升级流程：执行 `scripts/container/down.sh`，拉取或修改代码后执行 `scripts/container/up.sh`，再执行 `scripts/container/verify-all.sh`。`up.sh` 会按「先 Control、再 Sandbox、写 URL 文件」顺序重建容器对，持久卷内的历史 **Thread**、**Memory**、**Vault**、**Routine** 与 **Approval** 不受影响。

## 宿主机 Vault 主密钥、权限与备份

- `generate-master-key.sh` 生成 `${MUSE_STATE_DIR}/master.key`（默认 `~/.muse-local/master.key`），文件权限 `600`、目录 `700`。请确认运行容器的宿主机用户是唯一可读主体：
  ```bash
  chmod 700 ~/.muse-local
  chmod 600 ~/.muse-local/master.key
  ls -l ~/.muse-local/master.key
  ```
- `up.sh` 只把密钥所在目录**只读**挂载到 `muse-control` 的 `/run/secrets`，通过 `MUSE_MASTER_KEY_FILE` 注入；密钥不会写入持久卷、镜像或 Sandbox。镜像内默认路径同样为 `/run/secrets/master.key`，也可用 `MUSE_MASTER_KEY` 环境变量（base64/base64url/hex）替代，但生产推荐文件方式，避免出现在 `ps` / 历史记录中。
- **必须离线备份主密钥**：把 `master.key` 复制到加密磁盘或密码管理器，并验证备份可读。丢失主密钥会导致 SQLite 中的 **Vault** 密文永久不可恢复，只能重建实例。
- 恢复时把备份文件放回原路径或 `MUSE_MASTER_KEY_FILE` 指向的位置，执行 `chmod 600`，再运行 `scripts/container/up.sh`。建议同时定期备份控制面数据卷（先 `down.sh` 停止容器保证 SQLite 一致）：
  ```bash
  mkdir -p ~/muse-backups
  container exec muse-control tar czf - -C /data . > ~/muse-backups/muse-control-data.tgz
  ```
- 修改主密钥后旧密文无法解密；如确需轮换，请先导出/重新录入模型密钥、OAuth 凭据和 Stand-in Token 配置。

## 持久化边界

- 控制面数据卷 `muse-control-data`：挂载到 `/data`，保存 SQLite 数据库（`muse.sqlite3`、WAL 文件与迁移状态）、Sentinel 内部 CA（`/data/sentinel-ca` 下的密钥与证书）及 Vault 密文、通知订阅等状态。
- 沙箱数据卷 `muse-sandbox-data`：挂载到 `/sandbox`，区分为持久产物区、可清理临时工作区与持久化浏览器 Profile（`/sandbox/browser-profile`）。
- 宿主机 `${MUSE_STATE_DIR}/sentinel-ca/ca.crt` 只保存公开 CA 证书（供 Sandbox 信任库挂载），不包含私钥。

## 反向代理与 HTTPS

在宿主机的 Caddy / Tailscale / Cloudflare Tunnel 等反代上终止 HTTPS，转发到 `127.0.0.1:${MUSE_PORT:-8787}`。Control Plane 通过 `X-Forwarded-Proto` 自动为会话 Cookie 加 `Secure`（`MUSE_COOKIE_SECURE=auto` 默认行为），并同时转发 WebSocket（`/api/ws` 与 `/api/browser/vnc`）。

Caddy 示例（自动证书、自动透传 WebSocket）：

```caddyfile
muse.example.com {
  encode zstd gzip
  reverse_proxy 127.0.0.1:8787 {
    header_up X-Forwarded-Proto {scheme}
    header_up X-Forwarded-Host {host}
  }
}
```

Cloudflare Tunnel 示例（需将公开主机名路由到本机端口）：

```bash
cloudflared tunnel --url http://127.0.0.1:8787
```

Tailscale Serve 示例：

```bash
tailscale serve --bg 8787
```

要点：

- 反代必须保留原始 `Host`（或设置 `X-Forwarded-Host`）与 `X-Forwarded-Proto: https`，否则 **Passkey** 的 Relying Party ID 与回调地址会不一致。
- **Passkey 注册与登录**只接受合法域名（HTTPS 域名或 `localhost`）；在设置页通过 HTTPS 域名打开后注册，登录页会出现「Sign in with a Passkey」，口令登录始终作为回退保留。
- Web Push 系统通知与 PWA 离线外壳同样要求 HTTPS（`localhost` 除外）；通话/实时浏览器 WebSocket 需允许 Upgrade 头。
- 若反代只监听本机回环，请勿直接对公网暴露 `${MUSE_PORT}`。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MUSE_HOST` | `0.0.0.0` | Control Plane 监听地址 |
| `PORT` | `8787` | Control Plane 容器内监听端口 |
| `MUSE_DATA_DIR` | `/data`（镜像内） / `./data`（本地） | 控制面数据目录 |
| `MUSE_DB_PATH` | `${MUSE_DATA_DIR}/muse.sqlite3` | SQLite 文件路径，支持 `:memory:` |
| `MUSE_MASTER_KEY` | — | 32 字节主密钥（base64/base64url/hex）。与文件方式二选一，推荐文件 |
| `MUSE_MASTER_KEY_FILE` | `/run/secrets/master.key`（镜像内） | 宿主机主密钥文件路径 |
| `MUSE_WEB_DIST` | `packages/web/dist` | Web 构建静态目录 |
| `MUSE_SANDBOX_URL` | — | Control Plane 访问 Sandbox 的内部 HTTP 地址（静态回退；与 URL 文件二选一） |
| `MUSE_SANDBOX_URL_FILE` | —（`up.sh` 注入 `/data/sandbox.url`） | Control Plane 每次 RPC 动态读取的 Sandbox 地址文件；`up.sh` 启动 Sandbox 后写入 |
| `MUSE_SANDBOX_TIMEOUT_MS` | `3000` | Sandbox 健康检查超时 |
| `MUSE_SESSION_TTL_SECONDS` | `2592000`（30 天） | Owner 会话有效期 |
| `MUSE_COOKIE_SECURE` | `auto` | `auto` 根据 HTTPS / `X-Forwarded-Proto` 设置 Secure Cookie；可强制 `true`/`false` |
| `MUSE_APPROVAL_TIMEOUT_MS` | `86400000`（24 小时） | 待决 **Approval** 超时失效并取消挂起 **Run** 的阈值 |
| `MUSE_SENTINEL_PROXY_HOST` | `127.0.0.1`（容器内 `0.0.0.0`） | Sentinel HTTPS 拦截代理监听地址 |
| `MUSE_SENTINEL_PROXY_PORT` | `8790` | Sentinel HTTPS 拦截代理端口（内部网络） |
| `MUSE_SENTINEL_CA_DIR` | `${MUSE_DATA_DIR}/sentinel-ca` | Sentinel 内部 CA 私钥与证书目录 |
| `MUSE_SANDBOX_VNC_PORT` | `6080` | Control Plane 连接 Sandbox noVNC/websockify 的内部端口 |
| `MUSE_SANDBOX_HOST` | `0.0.0.0` | Sandbox 监听地址 |
| `MUSE_SANDBOX_PORT` | `8788` | Sandbox 监听端口 |
| `MUSE_SANDBOX_WORKSPACE_ROOT` | `/sandbox/workspace`（镜像内） | Sandbox 受限文件与 Shell 工作区根目录 |
| `MUSE_SANDBOX_BROWSER_PROFILE` | `/sandbox/browser-profile`（镜像内） | Sandbox 持久化浏览器 Profile 目录 |

编排脚本额外识别的变量：`MUSE_PORT`（宿主发布端口）、`MUSE_STATE_DIR`、`MUSE_MASTER_KEY_FILE`、`MUSE_SKIP_BUILD=1`、`MUSE_BUILD_CONTROL`（默认 `1`）、`MUSE_BUILD_SANDBOX`（默认 `1`）、`MUSE_PRUNE_IMAGES`（默认 `1`，构建完成后自动执行 `container image prune`）、`MUSE_INTERNAL_NETWORK`、`MUSE_CONTROL_CONTAINER`、`MUSE_SANDBOX_CONTAINER`、`MUSE_OUTBOUND_NETWORK`。

## 故障排查

- **`container` 命令提示网络仍不可用或宿主端口无法访问**：确认 `container system start` 已运行，并在 macOS「系统设置 → 隐私与安全性 → 本地网络」允许终端/容器服务访问本地网络；重启终端后再执行 `up.sh`。
- **启动立即退出并提示 Missing Vault master key**：确认主密钥文件存在、权限为 `600`，且挂载路径与 `MUSE_MASTER_KEY_FILE` 一致；脚本默认只读挂载密钥所在目录到 `/run/secrets`。
- **`muse-control` 访问 Sandbox 失败**：检查 `container exec muse-control cat /data/sandbox.url` 是否等于 `container inspect muse-sandbox` 在 `muse-internal` 上的 IPv4；重新执行 `scripts/container/up.sh` 会按「先 Control、再 Sandbox、写 URL 文件」顺序重建一对容器。
- **SSO / 登录 Cookie 在反代后不稳定**：确认反代设置 `X-Forwarded-Proto: https` 与 `Host`/`X-Forwarded-Host`，必要时显式设置 `MUSE_COOKIE_SECURE=true`。
- **Passkey 按钮不可用或提示 invalid domain**：确认页面通过 HTTPS 域名或 `http://localhost` 打开，而不是 IP 地址；并确认反代转发的 Host 与浏览器地址一致。
- **PWA 无法离线或无法安装**：确认通过 HTTPS（或 `localhost`）访问且 `manifest.webmanifest`、`icon-192.png`、`icon-512.png` 可访问；打开一次应用后 Service Worker 会缓存应用外壳，断网刷新应显示离线外壳而不是浏览器错误页。
- **Live Browser 画面空白**：先运行 `scripts/container/status.sh` 确认 `muse-control → sandbox health` 正常，再执行 `scripts/container/verify-browser.sh` 验证 Chromium 经 Sentinel 出站与 websockify 通道。
