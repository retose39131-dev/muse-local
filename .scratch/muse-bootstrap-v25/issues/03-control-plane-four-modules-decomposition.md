# Ticket #03: Control Plane Four-Module Deep Decomposition (v25 Targets)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v25/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Deeply decompose all **4 Control Plane onboarded v25 ratchet targets** to `<= 260` lines each with clean domain seams, zero breaking export removals, zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and zero guardrail regressions (`[proxy-audit-and-attachment-atomicity]`, `[usage-hook-and-budget-card-hygiene]`, `[sentinel-proxy]`, `[sentinel-per-run-proxy]`, `[content-and-feed-security]`):

1. **`packages/control-plane/src/sentinel/proxy-headers.ts` (`304 → <= 260` lines)**:
   - Extract focused deep module(s), e.g. `packages/control-plane/src/sentinel/proxy-audit-sanitize.ts` (sensitive header detection, `sanitizeHeadersForAudit`, `sanitizeUrlForAudit`, `sanitizeBodyForAudit`, `buildAuditParams`) and/or `packages/control-plane/src/sentinel/proxy-http-wire.ts` (`BodyTooLargeError`, `isPayloadTooLarge`, `parseAuthority`, `formatHostForUrl`, `readRequestBody`, `sendJsonResponse`, `sendRawSocketResponse`).
   - Re-export all public types, constants, classes, and functions from `proxy-headers.ts` so every existing caller remains 100% compatible.
2. **`packages/control-plane/src/chat/attachment-service.ts` (`296 → <= 260` lines)**:
   - Extract `packages/control-plane/src/chat/attachment-helpers.ts` (`toAttachmentDto`, `sanitizeDisplayName`, `sanitizeWorkspaceSegment`, `normalizeAttachmentMimeType`, `decodeUtf8OrNull`, `formatAttachmentManifest`).
   - Re-export `formatAttachmentManifest` and all public interfaces/classes from `attachment-service.ts`; preserve upload rollback on DB error and atomic `isNull(attachments.messageId)` linking.
3. **`packages/control-plane/src/feed/service.ts` (`294 → <= 260` lines)**:
   - Extract `packages/control-plane/src/feed/feed-helpers.ts` (`parseFeedTags`, `normalizeFeedTags`, `normalizeNullable`, `toFeedPostDto`, `buildFeedProvenance` with canonical `"常规任务"` copy).
   - Keep `FeedService` orchestration, atomic `onConflictDoUpdate` settings upsert, `normalizeSafeFeedUrl` validation, and realtime broadcasts crisp and readable.
4. **`packages/control-plane/src/chat/activity-projector.ts` (`292 → <= 260` lines)**:
   - Extract `packages/control-plane/src/chat/activity-grouping.ts` (`ActivityGroupingInput`, `groupActivitiesByDay`, `toActiveRunSummary`).
   - Re-export `ActivityGroupingInput` and `groupActivitiesByDay` from `activity-projector.ts` so every caller remains 100% compatible.
5. **Ratchet Tightening & Public-Seam Tests**:
   - Update `scripts/loop/ratchet-limits.json` tightening `maxLines` and `targetLines` for all 4 Control Plane files to their exact post-decomposition `countLines()` values (`<= 260`), and synchronize guardrail checks in `scripts/loop/check-guardrails.mjs` if any extracted helper now owns a guarded invariant (never weaken any invariant).
   - Add zero-`as` public-seam unit tests in `packages/control-plane/test/ticket03-v25-control-plane-modules.test.ts` (note: do not use the `GLOSSARY.md` avoided term `backend`) verifying all 4 decomposed modules and extracted helpers cleanly under `[control-plane-test-typecheck]`.

## Acceptance Criteria

- [x] All 4 Control Plane v25 targets are `<= 260` lines with zero breaking export removals, zero ESM cycles, and zero cross-package relative imports.
- [x] `scripts/loop/ratchet-limits.json` locks exact `maxLines` & `targetLines` for all 4 targets (`<= 260`).
- [x] `packages/control-plane/test/ticket03-v25-control-plane-modules.test.ts` passes cleanly under `[control-plane-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T07:02:12.299Z] Integrated at e846dc2 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
