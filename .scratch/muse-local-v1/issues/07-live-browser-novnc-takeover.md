# 07: Playwright 实时浏览器、noVNC 画面预览与 Takeover 人工接管

**What to build:** 在 **Sandbox** 内跑通强制走 **Sentinel** 代理的 Headed Chromium（Playwright 控制 + 持久化浏览器 Profile + 多 **Run** 标签页与排他锁）和 Xvfb/TigerVNC 图形会话；在 **Control Plane** 提供经 **Owner** 鉴权的 noVNC WebSocket 代理与 **Takeover** 互斥控制；在 Web 端补齐三层任务状态视图的第三层——可停靠/全屏展开的实时浏览器与「Takeover / 交还给 Muse」完整闭环。

**Blocked by:** 06: Sentinel 内部自签 CA HTTPS 拦截代理与 Stand-in Token 替换

**Status:** ready-for-agent

- [x] 代理可通过工具控制 **Sandbox** 中的 Headed Chromium 执行导航、读取页面、点击、填表与截图，且浏览器所有出站流量均经过 **Sentinel** 代理审计与策略拦截
- [x] 当代理使用浏览器或 **Owner** 主动打开浏览器视图时，Web 界面以可停靠侧栏或全屏模态流畅展示实时浏览器画面，并显示当前页面标题与 URL
- [x] **Owner** 点击 **Takeover** 后，系统立即锁定并暂停所有代理对浏览器的工具调用（关联 **Run** 切入 `waiting_takeover`），前端激活完整键鼠、滚轮与中文输入法交互；点击「交还给 Muse」后释放锁、向模型同步页面最新状态并继续执行
- [x] **Owner** 通过 **Takeover** 完成的第三方网站登录会话态持久化保存在 **Sandbox** 专属浏览器 Profile 中，重启容器或后续任务无需重复登录，且登录密码绝不进入模型上下文
- [x] 多 **Run** 同时请求浏览器资源时通过独立标签页与主 Profile 排他锁安全串行化，不互相覆盖页面状态
- [x] 容器 E2E 测试验证真实 `muse-sandbox` 内的浏览器经 **Sentinel** 访问本地测试站点、画面流转发与 **Takeover** 互斥锁定
