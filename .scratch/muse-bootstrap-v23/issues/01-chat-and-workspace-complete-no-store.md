# Ticket #01: Complete Authenticated API `Cache-Control: no-store` Coverage Across Chat & Workspace Routes

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v23/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Cover All Chat, Thread, Run & Activity Routes (`packages/control-plane/src/http/routes/chat-routes.ts`)**:
   - Expand `registerNoStorePaths()` at the top of `registerChatRoutes()` (before any `app.get`/`post`/`patch`/`delete` route, keeping `chat-routes.ts <= 421` lines) from `["/api/attachments/*"]` to `["/api/threads", "/api/threads/*", "/api/attachments/*", "/api/runs/*", "/api/activities"]`.
   - Ensure both `2xx` responses and `400`/`404` error responses across threads, messages, reactions, commands, runs, activities, and attachments emit `Cache-Control: no-store`.
2. **Cover All Workspace Routes (`packages/control-plane/src/http/routes/workspace-routes.ts`)**:
   - Expand `registerNoStorePaths()` at the top of `registerWorkspaceRoutes()` (before any route handler, keeping `workspace-routes.ts <= 433` lines) from `["/api/memories", "/api/memories/*"]` to `["/api/goals", "/api/goals/*", "/api/feed", "/api/feed/*", "/api/ideas", "/api/ideas/*", "/api/artifacts", "/api/artifacts/*", "/api/memories", "/api/memories/*", "/api/settings/memory", "/api/routines", "/api/routines/*"]`.
   - Preserve the existing explicit `Cache-Control: no-store` on `GET /api/memories/export` so `[data-export-security]` stays 100% satisfied.
3. **Structural Guardrail & TDD Tests**:
   - Encode `[chat-workspace-no-store]` in `scripts/loop/check-guardrails.mjs` using AST `checkSharedNoStoreRegistration()` verifying `chat-routes.ts` and `workspace-routes.ts` register all required path patterns before their matching routes.
   - Document `[chat-workspace-no-store]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[guard-doc-sync]` passes.
   - Write TDD HTTP integration tests in `packages/control-plane/test/ticket01-v23-chat-workspace-no-store.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) verifying `Cache-Control: no-store` across `GET /api/threads`, `GET /api/activities`, `GET /api/goals`, `GET /api/feed`, `GET /api/ideas`, `GET /api/artifacts`, `GET /api/routines`, `GET /api/settings/memory`, plus `400`/`404` error responses (`GET /api/threads?archived=bogus`, `GET /api/runs/missing-run`, `GET /api/artifacts/missing-artifact`, `GET /api/routines/missing-routine`, `PATCH /api/goals/missing-goal`).

## Acceptance Criteria

- [x] `chat-routes.ts` (`<= 421` lines) registers `registerNoStorePaths()` for `["/api/threads", "/api/threads/*", "/api/attachments/*", "/api/runs/*", "/api/activities"]` before all matching routes.
- [x] `workspace-routes.ts` (`<= 433` lines) registers `registerNoStorePaths()` for `["/api/goals", "/api/goals/*", "/api/feed", "/api/feed/*", "/api/ideas", "/api/ideas/*", "/api/artifacts", "/api/artifacts/*", "/api/memories", "/api/memories/*", "/api/settings/memory", "/api/routines", "/api/routines/*"]` before all matching routes.
- [x] `[chat-workspace-no-store]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `packages/control-plane/test/ticket01-v23-chat-workspace-no-store.test.ts` passes cleanly under `[control-plane-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-29T22:31:50.351Z] Integrated at 159acbc via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
