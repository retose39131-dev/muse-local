# 01: QA 遗留缺陷清零与确定性护栏启用（F1/F2/F3/F5）

**What to build:** 清零 `TODO.md` 中本机 QA v2.0 暴露的 4 项确定性缺陷（活动 AI 摘要回填与稳定生成、⌘K `Main Chat` 英文残留、Sentinel 审计日志英文默认理由、浏览器测试子像素抖动），并确保全仓确定性护栏与 Skill 溯源校验绿灯，为后续大步重构提供可信基线。

**Blocked by:** None (can start immediately)

**Status:** resolved

**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-test-behavior-not-implementation/SKILL.md, .agents/skills/domain-modeling/SKILL.md, .agents/skills/shadcn/SKILL.md

## Acceptance Criteria

- [ ] **F1 活动摘要稳定生成与历史兜底**：新完成的 Run 稳定写入简洁中文任务标题与单行 `activitySummary`；对于历史 `activitySummary` 为空或超长原始消息截断的活动记录，在展示与 API 层提供干净的精简摘要回填/归一化（不再直接暴露 100+ 字符原始用户 prompt 截断），并有行为测试覆盖。
- [ ] **F2 ⌘K 最近对话中文化**：在 ⌘K 命令面板默认最近对话与搜索结果中，主聊天（`kind === "main"` 或默认标题为 `"Main Chat"`）统一显示简体中文「主聊天」，并补回归测试。
- [ ] **F3 Sentinel 审计日志中文化**：将 Sentinel 策略评估默认理由结构化（保留向后兼容），在前端「设置 → 权限 → 审计日志」中将常见默认理由与规则匹配理由完整本地化为简体中文，不再展示 `Default: Built-in ...` 英文句，并补前后端行为测试。
- [ ] **F5 浏览器子像素断言稳态**：将 `ticket32.browser.test.tsx` 中 `420×210` 创建目标弹窗尺寸断言调整为 `±1px` 容差，消除子像素偶发抖动。
- [ ] **确定性门禁全绿**：`pnpm typecheck`、`pnpm build`、`pnpm test`、`pnpm test:browser`、`pnpm run check:guardrails`、`pnpm run check:traceability` 全部通过，且 commit 携带有效 `Skills:` trailer。

## Verification Seams

- Control Plane 活动 API / Sentinel 策略与审计 API（真实 SQLite）。
- Web 单元测试 + `@vitest/browser-playwright`（⌘K、审计日志渲染、目标创建弹窗尺寸）。
- `pnpm run check:guardrails && pnpm run check:traceability`。

## Resolution
- [2026-12-26T17:33:35.107Z] Integrated at 766c414 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
