# Muse Local TODO

> 来源：v2.0（Tickets `#26`–`#34`，`master@d352597`）本机实机验收报告 [QA_REPORT.md](.scratch/local-qa-v2/QA_REPORT.md) 与对齐审计 [PARITY_REPORT.md](.scratch/muse-parity-audit/PARITY_REPORT.md)（2026-12-19）。

## 待修复（QA v2.0 发现）

- [ ] **F1（中，#30）历史活动记录缺少 AI 摘要**
  - **现状**：`GET /api/activities` 的 11 条历史活动 `activitySummary` 均为 `null`，右抽屉「活动」Tab 回退显示原始截断标题与长摘要，未呈现「简洁中文任务标题 + 单行成果摘要」。
  - **方案**：为历史 Run 提供一次性回填脚本/启动回填或展示层精简兜底，并确认新 Run 完成后稳定写入 `title` 与 `activitySummary`。
  - **证据**：`.scratch/local-qa-v2/screenshots/30-drawer-activity-light.png`

- [ ] **F2（中，#26/#34）`⌘K` 最近对话显示原始英文 `Main Chat`**
  - **现状**：`packages/web/src/hooks/use-command-palette.ts` 中 `threadTitle()` 直接返回数据库标题 `Main Chat`，其余页面已统一显示为「主聊天」。
  - **方案**：当 `thread.kind === "main"`（或默认标题为 `Main Chat`）时统一使用 `t("Main Chat")` 输出「主聊天」，并补回归测试。
  - **证据**：`.scratch/local-qa-v2/screenshots/34-command-palette-recent.png`

- [ ] **F3（低-中，#26）Sentinel 审计日志默认理由仍为英文**
  - **现状**：「设置 → 权限 → 审计日志」中有 50 处 `Default: ...` 英文理由（如 `Default: Built-in memory tools are allowed`），由服务端 `sentinel/policy.ts` 直接生成英文字符串并原样渲染。
  - **方案**：改为结构化 reason code + 前端简体中文翻译（或按 Owner locale 在服务端生成中文理由），保留历史数据可读兼容。
  - **证据**：`.scratch/local-qa-v2/screenshots/26-settings-permissions-audit-log-english.png`

## 测试稳定性与规格确认

- [ ] **F5（低）修复 `ticket32.browser.test.tsx` 子像素断言抖动**
  - **现状**：`420×210` 创建目标弹窗宽度首轮偶发 `419`（复测通过）。
  - **方案**：将精确像素断言调整为 `±1px` 容差（或整数舍入），避免浏览器子像素偶发抖动。

- [ ] **F4（待确认）目标（Goals）分类数量**
  - **现状**：UI 实际展示 7 个中文分类（健康、人际关系、金融、职业、兴趣、效率提升、其他），无英文残留；原清单提及 5 个分类。
  - **方案**：确认保持当前 7 个分类，或按需求裁剪为 5 个。

## Out-of-Scope（已确认本期不做）

- 语音输入 / 录音 / 转写 / TTS / 播客生成
- 顶栏「免费的 / 邀请」商业裂变按钮、云端钱包账单支付
- 美国电话代打、macOS 原生桌面 Computer Use、Meta Poppy 协议、手机 GPS 地点围栏提醒
- Meta 闭源生图 / 生视频大模型
