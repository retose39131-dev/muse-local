# Ticket #01: MCP Vault Secret Preservation, Strict Draft Validation & shadcn/ui Alignment

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

In `packages/web/src/hooks/use-mcp-connectors.ts`, `parseHeadersInput()` and `parseEnvInput()` silently skip malformed lines (missing `:` or `=`) and return `{}`. When an Owner edits an existing MCP server and enters a typo or `{}` in the Auth headers or Environment secrets box, `handleUpdate` sends `{ headers: {} }` or `{ env: {} }` to `McpConnectorService.updateServer()`, silently wiping saved Vault secrets. Meanwhile, `McpServerForm` neither shows which Vault secret names (`headerNames` / `envNames`) are stored nor provides an explicit `<Checkbox>` to clear them, and still renders a hand-rolled glass `<form>` container instead of `<Card variant="glass" asChild>`.

## Implementation Scope

1. **Tri-State MCP Secret Update Contract (`packages/shared/src/mcp.ts`, `packages/control-plane/src/connectors/mcp/service.ts`)**
   - Update `mcpServerUpdateRequestSchema` so `headers` and `env` accept `secretRecordSchema.nullable().optional()`.
   - Update `McpConnectorService.updateServer()` so:
     - When `config.transport === "stdio"`, `headers` are cleared as today; when `input.env === null`, Vault `env` secrets are explicitly cleared (`writeMcpSecretRecord(this.vault, id, "env", {})`, `envNames = []`); when `input.env !== undefined && input.env !== null`, Vault `env` secrets are replaced; when `input.env === undefined`, existing Vault `env` secrets and `envNames` are preserved untouched.
     - When `config.transport !== "stdio"`, `env` is cleared as today; when `input.headers === null`, Vault `headers` secrets are explicitly cleared (`headerNames = []`); when `input.headers !== undefined && input.headers !== null`, Vault `headers` are replaced; when `input.headers === undefined`, existing Vault `headers` and `headerNames` are preserved untouched.
2. **Pure Strict MCP Draft Validation Module (`packages/web/src/lib/mcp-connector-draft.ts`)**
   - Extract and export:
     - `parseMcpHeadersInput(raw: string, t?: Translate): Record<string, string>` — rejects non-empty lines missing `:` or with empty header key (`t("Each header line must use Name: Value format")`), rejects non-object JSON and non-string values.
     - `parseMcpEnvInput(raw: string, t?: Translate): Record<string, string>` — rejects non-empty lines missing `=` or with empty variable name (`t("Each environment line must use KEY=VALUE format")`), rejects non-object JSON and non-string values.
     - `parseMcpArgsInput(raw: string, t?: Translate): string[]` — supports newline-delimited args or JSON string arrays.
     - `validateMcpServerDraft(input: McpServerDraftInput, t: Translate): McpServerDraftValidation` — requires non-empty `name`, requires non-empty `url` for `http`/`sse` and non-empty `command` for `stdio`, rejects non-empty `headersText` / `envText` that parses to `{}` (e.g., `"{}"`) with explicit error (`t("Enter at least one header or use Clear saved auth headers.")` / `t("Enter at least one environment variable or use Clear saved environment secrets.")`), and returns `hasHeaders = Object.keys(headers).length > 0`, `hasEnv = Object.keys(env).length > 0`, `clearHeaders`, `clearEnv`.
     - `buildMcpServerCreateRequest(validated)` and `buildMcpServerUpdateRequest(validated)` — on update, omit `headers` / `env` when blank and `clear*` is false (preserving Vault), send `headers: null` / `env: null` only when `clear*` is true and no replacement was typed, and send the parsed map when new secrets were entered.
3. **Hook & Form Wiring + `shadcn/ui` Alignment (`packages/web/src/hooks/use-mcp-connectors.ts`, `packages/web/src/components/connectors/mcp-server-form.tsx`, `packages/web/src/components/connectors/mcp-connector-panel.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`)**
   - Update `useMcpConnectors()` to delegate parsing/validation/payload building to `lib/mcp-connector-draft.ts` (keep `parseHeadersInput`, `parseEnvInput`, `parseArgsInput`, `mcpEffectLabel` re-exported if imported by tests), track `editingHeaderNames`, `editingEnvNames`, `clearHeaders`, `setClearHeaders`, `clearEnv`, `setClearEnv`, reset `clearHeaders`/`clearEnv` when editing begins/ends or when replacement text is entered, and keep `packages/web/src/hooks/use-mcp-connectors.ts <= 444` lines!
   - Keep `packages/web/src/components/connectors/mcp-connector-panel.tsx <= 151` lines (pass a single `form` object or minimal props if needed so line count never exceeds 151!).
   - Update `McpServerForm`:
     - Wrap the form in `<Card variant="glass" asChild>` (replacing hand-rolled glass `border border-fill-divider bg-fill-primary shadow-sm backdrop-blur` classes on `<form>`).
     - When `editingId && transport !== "stdio" && editingHeaderNames.length > 0`, render the saved-headers note (`t("Saved Vault headers: {headers} — leave blank to keep them.", { headers: editingHeaderNames.join(", ") })`) and `<Field orientation="horizontal" disabled={clearHeadersDisabled}>` with `<Checkbox id="mcp-clear-headers" testId="mcp-clear-headers" ... />` + `<FieldLabel>` (`cursor-not-allowed opacity-60` when disabled, `cursor-pointer` when enabled).
     - When `editingId && transport === "stdio" && editingEnvNames.length > 0`, render the saved-env note (`t("Saved Vault environment secrets: {names} — leave blank to keep them.", { names: editingEnvNames.join(", ") })`) and `<Field orientation="horizontal" disabled={clearEnvDisabled}>` with `<Checkbox id="mcp-clear-env" testId="mcp-clear-env" ... />` + `<FieldLabel>`.
     - Add `aria-busy={busy === "create" || busy === "update"}` and `<Spinner data-icon="inline-start" />` when submitting.
   - Add Simplified Chinese translations for all new canonical English keys to `packages/web/src/lib/i18n-zh-extra.ts`.
4. **Structural Guardrail & Loop Skill Sync (`scripts/loop/check-guardrails.mjs`, `.agents/skills/muse-bootstrap-loop/SKILL.md`)**
   - Encode `[mcp-secret-preservation]` checking:
     - `mcp-connector-draft.ts` exports `validateMcpServerDraft` and `buildMcpServerUpdateRequest` omitting secrets when blank and sending `null` only when `clearHeaders` / `clearEnv` is true;
     - `McpConnectorService.updateServer()` branches on `input.headers !== undefined` / `input.env !== undefined` and supports `null` clearing;
     - `mcp-server-form.tsx` renders `<Card`, `mcp-clear-headers`, `mcp-clear-env`, `<Checkbox`, and `editingHeaderNames.join`.
   - Document `[mcp-secret-preservation]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` Hard Guards.
5. **Tests (TDD Red -> Green)**
   - Add `packages/control-plane/test/ticket01-v14-mcp-secret-preservation.test.ts` testing `updateServer()` tri-state preservation (`undefined`), explicit clear (`null`), replacement (`Record`), and `PUT /api/connectors/mcp/:serverId` with `headers: null` / `env: null`.
   - Add `packages/web/test/ticket01-v14-mcp-secret-preservation.test.ts` testing `parseMcpHeadersInput`, `parseMcpEnvInput`, `validateMcpServerDraft`, `buildMcpServerUpdateRequest` (malformed lines, empty keys, `{}`, blank preserve, explicit clear, replacement).
   - Add `packages/web/test/ticket01-v14-mcp-secret-preservation.browser.test.tsx` (`@vitest/browser-playwright`) testing `McpServerForm` saved-header/env notices, disabled state on `mcp-clear-headers` / `mcp-clear-env` when replacement text is typed, `<Card>` glass wrapper, submit `<Spinner>` + `aria-busy`, and bilingual rendering in `en` and `zh-CN`.

## Acceptance Criteria

- [x] `mcpServerUpdateRequestSchema` and `McpConnectorService.updateServer()` support tri-state `headers`/`env` (`undefined` preserves, `null` clears, map replaces).
- [x] `mcp-connector-draft.ts` rejects malformed header/env lines, empty keys, and `{}` so editing can never silently wipe Vault secrets.
- [x] `McpServerForm` uses `<Card variant="glass" asChild>`, displays saved `headerNames`/`envNames`, exposes `mcp-clear-headers` and `mcp-clear-env` `<Checkbox>` controls, and keeps `mcp-connector-panel.tsx <= 151` and `use-mcp-connectors.ts <= 444` lines.
- [x] `[mcp-secret-preservation]` guard is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] All new unit/browser tests and Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T14:23:03.979Z] Integrated at d04ec94 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
