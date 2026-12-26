# 06: 自举 Loop Retro 复盘、Ratchet 锁死与验证技能进化

**What to build:** 按 `.agents/skills/retro/SKILL.md` 与 `.agents/skills/maintain-verification-skill/SKILL.md` 复盘 T01–T05 全流程日志、决策轨迹（`decisions.tsv`）与双轴审查发现，将所有机械性教训编码为确定性脚本或 Ratchet 上限，更新 `.agents/skills/verify-muse/` Feature Map 与 `.agents/skills/muse-bootstrap-loop/SKILL.md`，让自举 Loop 在下一波迭代中具备更强的自动防御与验证能力。

**Blocked by:** 02, 03, 05

**Status:** resolved

**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [ ] **Retro 报告与结构化编码**：输出 `.scratch/muse-bootstrap-v5/retro.md`，按严重度汇总本波迭代中遇到的导航、门禁、工具效率与审查盲区，并将可机械检查的教训直接编码进 `scripts/loop/check-guardrails.mjs` 或 `scripts/loop/verify-traceability.mjs`。
- [ ] **Ratchet 阈值全面锁死**：根据 T01–T05 实际重构后的文件行数重新收紧 `scripts/loop/ratchet-limits.json`，确保新基线不可回涨。
- [ ] **Verification Skill 同步**：更新 `.agents/skills/verify-muse/features/*.md` 与 `scripts/verify-muse.mjs`，覆盖本波新增的 A11y 浏览器快照、Sentinel 中文审计、停靠讨论栏等用户路径并实际跑通验证。
- [ ] **审计轨迹校验**：核对 `.scratch/muse-bootstrap-v5/decisions.tsv` 中每条记录指向真实存在的 commit / 日志 / 截图与 Skill 路径，`pnpm run check:traceability` 与 `pnpm run check:guardrails` 全通过。

## Verification Seams

- `pnpm run check:guardrails`、`pnpm run check:traceability`、`pnpm run verify:muse`。
- `.scratch/muse-bootstrap-v5/decisions.tsv` 与 `.scratch/muse-bootstrap-v5/retro.md`。

## Resolution
- [2026-12-26T21:39:47.770Z] Integrated at 4c4046e via opencode-go/deepseek-v4.1-flash (max); Brake 1 (including --browser-tests) & Brake 2 dual-axis review passed.
