# Ticket #01: Sentinel Policy Dry-Run Simulator (API, Hook, Presentational Panel & Guard)

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Owners can author, reorder, and toggle Sentinel policies and inspect the append-only audit stream, but cannot safely test how a candidate outbound HTTP request, Connector action, or tool call would be evaluated (including under sensitive-data or indirect prompt-injection taint) without triggering a real side effect or polluting the audit log.

## Implementation Scope

1. **Shared Sentinel Simulation Contract (`packages/shared/src/sentinel.ts`)**
   - Export `SENTINEL_SIMULATE_TAINT_MODES = ["none", "sensitive_data", "prompt_injection"] as const;` and `export type SentinelSimulateTaintMode = (typeof SENTINEL_SIMULATE_TAINT_MODES)[number];`.
   - Export `sentinelSimulateRequestSchema` validating:
     - `actionKind`: `z.enum(SENTINEL_ACTION_KINDS)`
     - `target`: `z.string().trim().min(1, "Target is required").max(255)`
     - `method`: `z.string().trim().min(1, "Method is required").max(64)`
     - `path`: `nullableTrimmed(500)`
     - `params`: `z.record(z.string(), z.unknown()).optional()`
     - `taintMode`: `z.enum(SENTINEL_SIMULATE_TAINT_MODES).optional()`
     - `runId`: `nullableTrimmed(120)`
   - Export `SentinelSimulateRequest` and `SentinelSimulateResponse`:
     ```ts
     export interface SentinelSimulateResponse {
       decision: {
         effect: PolicyEffect;
         source: AuditSource;
         policyId: string | null;
         policyName: string | null;
         reason: string;
         reasonCode: SentinelReasonCode | null;
         reasonParams: SentinelReasonParams | null;
       };
       normalizedAction: {
         kind: SentinelActionKind;
         target: string;
         method: string;
         path: string | null;
         host: string | null;
       };
       taintContext: {
         runTainted: boolean;
         taintMode: SentinelSimulateTaintMode;
         sources: string[];
       };
     }
     ```
2. **Pure Read-Only Simulation Engine & Route (`packages/control-plane/src/sentinel/service.ts`, `packages/control-plane/src/http/routes/sentinel-routes.ts`)**
   - Extend `SentinelService.evaluate()` options with optional `runTaintSources?: readonly RunTaintSource[]` so simulated taint sources merge cleanly (deduplicated) with any persisted `taintRecord?.sources` and set `runTainted` when either `options.runTainted`, `taintRecord !== null`, or `runTaintSources.length > 0`.
   - Add `SentinelService.simulate(request: SentinelSimulateRequest): SentinelSimulateResponse`:
     - Map `taintMode` (`"none"` -> `[]`, `"sensitive_data"` -> `["private_memory"]`, `"prompt_injection"` -> `["prompt_injection_detected"]`).
     - Normalize the candidate `SentinelAction` via `normalizeAction()` and evaluate via `this.evaluate(action, { runId: request.runId ?? undefined, runTainted, runTaintSources })`.
     - **Strict zero-side-effect invariant**: NEVER call `this.audit.append()`, NEVER create approvals, and NEVER mutate `this.taint` or SQLite tables.
   - Register `POST /api/sentinel/simulate` in `sentinel-routes.ts` using `readValidatedBody(c, sentinelSimulateRequestSchema)` and returning HTTP 200 `SentinelSimulateResponse` (invalid payloads return HTTP 400 `VALIDATION_ERROR`).
3. **Web API, Dedicated Hook & Presentational Simulator Panel (`packages/web/src/lib/api/sentinel.ts`, `packages/web/src/hooks/use-sentinel-simulator.ts`, `packages/web/src/components/sentinel/sentinel-simulator-panel.tsx`, `packages/web/src/components/views/sentinel-view.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`)**
   - Add `simulateSentinelPolicy(body: SentinelSimulateRequest)` to `sentinelApi`.
   - Create `packages/web/src/hooks/use-sentinel-simulator.ts` owning simulator draft state (`actionKind: "http"`, `target: "example.com"`, `method: "GET"`, `path: "/"`, `taintMode: "none"`), monotonic `requestSeqRef` race protection, `busy`, `error`, `result`, `handleSimulate`, and `resetSimulator` (do NOT bloat `use-sentinel.ts`).
   - Create purely presentational `packages/web/src/components/sentinel/sentinel-simulator-panel.tsx` (zero `api.*`/`fetch` imports; `shadcn/ui` primitives only: `<Card variant="glass">`, `<FieldGroup>`, `<FormField>`, `<Select variant="outline">`, `<Input>`, `<Button>`, `<Badge>`, `<AlertBanner>`, `<Spinner data-icon="inline-start" />`; canonical English i18n keys only):
     - Expose stable test IDs: `sentinel-simulator-panel`, `sentinel-simulate-kind`, `sentinel-simulate-target`, `sentinel-simulate-method`, `sentinel-simulate-path`, `sentinel-simulate-taint`, `sentinel-simulate-submit`, `sentinel-simulate-result`, `sentinel-simulate-effect`, `sentinel-simulate-source`, `sentinel-simulate-reason`.
     - Render simulated decision effect badge (`Allow` / `Ask` / `Deny`), source badge (`Policy rule` / `Default` / `Security`), matched policy name when present, localized reason via `sentinelReasonText()`, and a concise dry-run note indicating no audit or approval entries are created.
   - Mount `<SentinelSimulatorPanel />` inside `SentinelView` while keeping `packages/web/src/components/views/sentinel-view.tsx` at or below its **166-line** ratchet ceiling (tip: keep `const sentinel = useSentinel();` and `const simulator = useSentinelSimulator();` compact instead of multi-line destructuring).
   - Add all new canonical English keys' Simplified Chinese translations to `packages/web/src/lib/i18n-zh-extra.ts` (must pass `i18n-coverage.test.ts` and `[i18n-keys]`).
4. **Structural Guardrail & Loop Skill Sync (`scripts/loop/check-guardrails.mjs`, `.agents/skills/muse-bootstrap-loop/SKILL.md`)**
   - Encode `[sentinel-simulator]` verifying `sentinelSimulateRequestSchema` / `SENTINEL_SIMULATE_TAINT_MODES` in `packages/shared/src/sentinel.ts`, `simulate(` in `packages/control-plane/src/sentinel/service.ts` (and confirming `simulate` does not call `audit.append`), and `/api/sentinel/simulate` in `packages/control-plane/src/http/routes/sentinel-routes.ts`.
   - Document `[sentinel-simulator]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` under `## Hard Guards` (current-state prose; satisfies `[guard-doc-sync]` and `[docs-current-state]`).
5. **Tests (TDD Red -> Green)**
   - Add `packages/control-plane/test/ticket01-v12-sentinel-simulator.test.ts` covering `SentinelService.simulate()` and HTTP `POST /api/sentinel/simulate`: default HTTP GET allow, explicit Deny rule beating Allow, `sensitive_data` taint flipping HTTP GET to `ask` (`tainted_egress_requires_approval`), `prompt_injection` taint flipping HTTP GET to `ask` (`prompt_injection_egress_requires_approval`), connector write `ask`, HTTP 400 validation errors, and asserting audit/approval counts remain unchanged before and after simulation.
   - Add `packages/web/test/ticket01-v12-sentinel-simulator.browser.test.tsx` (`@vitest/browser-playwright`) testing real user interaction with `SentinelSimulatorPanel` / `SentinelView` (default allow, prompt-injection taint ask, error banner, and clean `en` / `zh-CN` rendering).

## Acceptance Criteria

- [x] `POST /api/sentinel/simulate` validates inputs via `sentinelSimulateRequestSchema`, rejects invalid payloads with HTTP 400 `VALIDATION_ERROR`, evaluates policies + presets + simulated taint contexts accurately, and creates zero audit log or approval records.
- [x] `SentinelSimulatorPanel` uses `shadcn/ui` primitives with zero direct API calls, renders inside `SentinelView` with `packages/web/src/components/views/sentinel-view.tsx <= 166` lines, and passes `[isolation]` and `[i18n-keys]`.
- [x] `[sentinel-simulator]` guard is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] New Control Plane unit tests and Web browser tests pass, along with all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`).

## Resolution
- [2026-12-28T07:19:38.483Z] Integrated at 675a278 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
