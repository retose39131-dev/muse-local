# 06: v6 自举 Loop Retro 复盘、Strict Ratchet 锁死与演进升级

**What to build:** 对 `muse-bootstrap-v6` Tickets #01–#05 全过程执行结构化 Retro 复盘（读取 `decisions.tsv`、Brake 1/Brake 2 审查日志与 `verify-muse` 实机证据），将新暴露的机械盲区编码进护栏脚本，把全仓受控文件与下一批 800+ 行大文件纳入 `scripts/loop/ratchet-limits.json` 并通过 `--strict-ratchet` 锁死，更新项目技能文档并留存最新全绿实机验证证据。

**Blocked by:** 03, 04, 05

**Status:** resolved

**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [x] **v6 结构化 Retro 报告**：基于 `.scratch/muse-bootstrap-v6/decisions.tsv`、远端 `.cache/loop/muse-bootstrap-v6/` 审查日志与最新 `verify-muse` 报告撰写 `.scratch/muse-bootstrap-v6/retro.md`，按严重度记录每个发现的根因、证据指针与落地去向（机械教训编码进护栏 vs 判断建议）。
- [x] **Strict Ratchet 全仓锁死并扩展下一代监控**：
  - 将 `scripts/loop/ratchet-limits.json` 中现有所有受控文件的 `maxLines` 精确收紧至当前实测行数；
  - 将仓库中剩余最大的下一批架构治理目标纳入 `ratchet-limits.json`（至少覆盖 `packages/control-plane/src/sentinel/proxy.ts`、`packages/control-plane/src/notifications/service.ts`、`packages/control-plane/src/sandbox/browser-tools.ts`、`packages/web/src/components/settings/permissions-settings-panel.tsx`、`packages/web/src/hooks/use-thread-chat.ts`）；
  - 确保 `node scripts/loop/check-guardrails.mjs --strict-ratchet` 零违规通过。
- [x] **机械教训编码与技能文档同步**：如有在 T01–T05 审查/返工中暴露的新机械盲区，编码为 `scripts/loop/check-guardrails.mjs` 或 `scripts/loop/verify-traceability.mjs` 确定性规则；更新 `.agents/skills/muse-bootstrap-loop/SKILL.md` 与 `.agents/skills/verify-muse/SKILL.md` 忠实反映最新架构与护栏现状（不堆叠历史流水账）。
- [x] **实机验证与审计轨迹完整闭环**：运行 `pnpm build && pnpm run verify:muse` 取得全部绿灯（0 pageErrors、0 consoleErrors）的实机 `report.json` 并通过 `scripts/loop/log-decision.sh` 记录到 `.scratch/muse-bootstrap-v6/decisions.tsv`；全部门禁（`pnpm typecheck`、`pnpm build`、`pnpm test`、`pnpm test:browser`、`node scripts/loop/check-guardrails.mjs --strict-ratchet`、`pnpm run check:traceability -- --feature muse-bootstrap-v6`）全部通过。

## Verification Seams

- `node scripts/loop/check-guardrails.mjs --strict-ratchet`
- `pnpm run check:traceability -- --feature muse-bootstrap-v6`
- `pnpm run verify:muse` 最新隔离双进程报告

## Resolution
- [2026-12-27T02:01:43.418Z] Integrated at 8904dd7 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
