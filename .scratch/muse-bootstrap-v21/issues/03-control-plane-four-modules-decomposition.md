# Ticket #03: Control Plane Four-Module Deep Decomposition (v21 Targets)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v21/spec.md`
**Skills:** .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

Deeply decompose all 4 Control Plane modules onboarded as v21 ratchet targets to `<= 260` lines each with zero breaking export removals, zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and genuinely cohesive deep helper modules (no 1-line shallow pass-throughs):

1. **`packages/control-plane/src/http/routes/auth-routes.ts` (`331 -> <= 260` lines)**:
   - Extract Passkey HTTP route registration (public availability/login options/verify + authenticated list/register/rename/delete) into a cohesive sibling module (e.g. `packages/control-plane/src/http/routes/passkey-routes.ts`), wired from `registerPublicAuthRoutes()` and `registerAuthenticatedAuthRoutes()` so external callers and `app.ts` see zero breaking changes.
   - Preserve `registerPublicAuthRoutes`, `registerAuthenticatedAuthRoutes`, `registerAuthGuard`, `PublicAuthRouteDeps`, and `AuthenticatedAuthRouteDeps`, plus full `[auth-session-security]`, `[content-and-feed-security]`, and `[attachment-avatar-and-api-no-store]` guardrail compliance (updating guardrails if any checked route moved to `passkey-routes.ts`).
2. **`packages/control-plane/src/assistant/service.ts` (`330 -> <= 260` lines)**:
   - Extract cohesive avatar validation/decoding/MIME handling and profile normalization helpers (e.g. `packages/control-plane/src/assistant/assistant-avatar.ts`) so `AssistantService` focuses cleanly on SQLite profile/SOUL persistence and status reporting.
   - Preserve all public exports, validation rules, size caps, and error codes.
3. **`packages/control-plane/src/connectors/mcp/mcp-store.ts` (`325 -> <= 260` lines)**:
   - Extract pure MCP config validation, secret sanitization, JSON/array parsers, and DTO builders into a cohesive sibling module (e.g. `packages/control-plane/src/connectors/mcp/mcp-config.ts`) and re-export all previously exported symbols from `mcp-store.ts` so `mcp-store.ts` focuses cleanly on SQLite rows, Vault secret I/O, and `McpPolicyIndex`.
4. **`packages/control-plane/src/sentinel/approval-presenter.ts` (`323 -> <= 260` lines)**:
   - Extract approval human-readable title/description formatting (`approvalHumanTitle`, `approvalHumanDescription`, and supporting site/summary helpers) into a cohesive sibling module (e.g. `packages/control-plane/src/sentinel/approval-copy.ts`), keeping `approval-presenter.ts` focused on `parseApprovalParams`, `approvalIconKind`, `actionFromRow`, `resolveDecisionScope`, `approvalDecisionKind`, and `projectApprovalDto` while re-exporting all previously exported symbols and preserving `[brand-consistency]`.
5. **Ratchet Tightening & Public-Seam Behavior Tests**:
   - Tighten `scripts/loop/ratchet-limits.json` for all 4 targets to their exact new `countLines()` values (`<= 260`, setting `targetLines` equal to `maxLines`).
   - Add public-seam TDD unit tests (importing shared types strictly via `"@muse/shared"` per `[workspace-package-boundary]`) covering auth/passkey route delegation + `no-store`, assistant avatar validation/persistence, MCP config validation + DTO projection, and approval presentation + Muse brand copy.

## Acceptance Criteria

- [x] All 4 Control Plane targets are `<= 260` lines with zero breaking export removals, zero circular ESM imports, and zero cross-package relative imports.
- [x] `scripts/loop/ratchet-limits.json` matches exact `countLines()` values for all 4 targets (`<= 260`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T16:25:48.728Z] Integrated at b13335c via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
