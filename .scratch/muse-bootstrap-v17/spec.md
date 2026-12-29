# Muse Local Bootstrap v17: Data Controls Export Security & Hook Hardening, Settings Lifecycle & Global Button-Icon Hygiene, 8-Module Deep Decomposition & 43-Check Live Proof

**Status:** resolved
**Branch:** `feat/bootstrap-v17` (branched from merged `main` at `2c9e4e4`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`2c9e4e4`) to harden Data Controls export security & concurrency, close remaining lifecycle races in Settings hooks and the final two non-compliant `<Button>` icon/spinner sites repo-wide, deeply decompose all 8 onboarded v17 ratchet targets across Control Plane, Sandbox, and Web, and expand end-to-end live verification to 43 checks:

1. **Data Controls Export Security Headers, Synchronous Concurrency Guards & `shadcn/ui` Busy Hygiene (Ticket #01)**
   - Harden `GET /api/data/export` (`packages/control-plane/src/http/routes/data-controls-routes.ts`) with `Cache-Control: no-store` and `Content-Disposition: attachment; filename="muse-export.json"` so private Owner exports are never cached by browsers or proxies, backed by zero-Vault-secret export tests across providers, search keys, webhooks, MCP secrets, and website credentials.
   - Harden `useDataControls` (`packages/web/src/hooks/use-data-controls.ts`) and `useSandboxReset` (`packages/web/src/hooks/use-sandbox-reset.ts`) with `mountedRef` and synchronous `busyRef` guards preventing duplicate concurrent exports, imports, or resets and preventing post-unmount state updates.
   - Upgrade `DataControlsPanel` (`packages/web/src/components/settings/data-controls-panel.tsx`) action buttons (`data-memory-export`, `data-memory-import-submit`, `data-export-all`, `data-reset-submit`) with `aria-busy` and `<Spinner data-icon="inline-start" />` plus `<FieldGroup>`/`<Field>` structure; encode `[data-export-security]` in `scripts/loop/check-guardrails.mjs`.
2. **Heartbeat / Owner Timezone / Memory Settings Hook Hardening & Global `<Button>` Icon Hygiene (Ticket #02)**
   - Add `mountedRef`, `loadSeqRef` (preventing stale initial `GET` overwrites after `save`), and synchronous `busyRef` concurrency guards to `useHeartbeatSettings` (`packages/web/src/hooks/use-heartbeat-settings.ts`), `useOwnerSettings` (`packages/web/src/hooks/use-owner-settings.ts`), and `useMemorySettings` (`packages/web/src/hooks/use-memory-settings.ts`).
   - Align `use-owner-settings.ts` notice copy with `GLOSSARY.md` (`"Routine schedules"` instead of `"Cron schedules"`) with complete Simplified Chinese translation.
   - Clean the final two surviving `<Button>` `<Spinner size="sm" />` / manual icon-sizing sites repo-wide (`packages/web/src/components/assistant/assistant-profile-header.tsx` and `packages/web/src/components/connectors/google-oauth-card.tsx`), adding `aria-busy` + `data-icon="inline-start"`, and expand `[shadcn-button-icon]` in `scripts/loop/check-guardrails.mjs` to lock them permanently.
3. **Control Plane Memory, Ideas, Passkey & Prompt-Injection Four-Module Deep Decomposition (Ticket #03)**
   - Decompose 4 onboarded v17 Control Plane targets (`memory/memory-embedding.ts`, `ideas/service.ts`, `auth/passkey-service.ts`, `sentinel/prompt-injection.ts`) to `<= 260` lines each with zero breaking export removals, zero circular ESM imports, strictly preserved `[sentinel-prompt-injection]` invariants, behavior unit tests, and tightened `ratchet-limits.json` baselines.
4. **Chat Storage/Model, Sandbox Browser Actions & Web `useThreadChatActions` Four-Module Deep Decomposition (Ticket #04)**
   - Decompose the remaining 4 onboarded v17 targets (`control-plane/src/chat/thread-message-store.ts`, `control-plane/src/chat/run-model.ts`, `sandbox/src/browser-actions.ts`, `web/src/hooks/use-thread-actions.ts`) to `<= 260` lines each with zero breaking export removals, zero circular ESM imports, behavior unit tests across all three packages, and tightened `ratchet-limits.json` baselines.
5. **Live Verification Expansion to 43 Checks (Ticket #05)**
   - Expand `scripts/verify-muse.mjs` with `feature.data_controls_export_and_memory_import` (Settings -> Data Controls `GET /api/data/export` header + secret-free bundle check and live Markdown memory import + cleanup, screenshot `40-data-controls-export-import.png`) and `feature.heartbeat_and_owner_timezone_persistence` (Settings Owner timezone update/persist/restore + Heartbeat interval/disable/enable persistence & restore, screenshot `41-heartbeat-and-timezone-settings.png`), encode `[verify-data-controls]` and `[verify-heartbeat-timezone]`, and refresh `.agents/skills/verify-muse/` docs.
6. **v17 Retrospective, Strict Ratchet Lock-In (110 Controlled Files) & v18 Target Onboarding (Ticket #06)**
   - Audit v17 into `.scratch/muse-bootstrap-v17/retro.md`, encode recurring mechanical v17 lessons into `scripts/loop/check-guardrails.mjs`, lock exact `countLines()` ceilings across all 102 existing controlled files under `--strict-ratchet`, onboard the next 8 largest unratcheted production modules (`ownerTicket: "18"`, 110 controlled files total), refresh `.agents/skills/muse-bootstrap-loop/SKILL.md`, and record a fresh 43/43 zero-error live proof.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Data Controls Security & Hook Hardening + Settings Lifecycle & Global Button-Icon Hygiene)**: `01` -> `02`
- **Wave 2 (All 8 v17 Ratchet Targets across Control Plane, Sandbox & Web)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (43-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md` (use `Policy`/`策略` and `Routine`/`常规任务`, never `Rule`/`规则` or `Cron`), `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`antigravity-acp-cli/gemini-pro-orchestrator-neon`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
