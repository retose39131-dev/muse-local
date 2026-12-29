# Muse Local Bootstrap v16: Search Vault Key Preservation & Atomic Store, Website Credentials & Passthrough Toggle Hardening, 8-Module Deep Decomposition & 41-Check Live Proof

**Status:** resolved
**Branch:** `feat/bootstrap-v16` (branched from merged `main` at `1aa9ed5`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`1aa9ed5`) to complete Vault-secret lifecycle parity across the final remaining Vault-backed configuration domain (Web Search API keys), harden Website Credentials & Sentinel Direct Network Passthrough controls with `shadcn/ui` discipline, decompose all 8 onboarded v16 ratchet targets across Control Plane and Web, and expand end-to-end live verification to 41 checks:

1. **Web Search Vault API Key Tri-State Preservation, Atomic Store & `shadcn/ui` Icon Hygiene (Ticket #01)**
   - Extend `searchSettingsUpdateRequestSchema` (`packages/shared/src/search.ts`) so `apiKey`, `tavilyApiKey`, and `braveApiKey` support tri-state semantics (`undefined` preserves existing Vault key, `null` explicitly deletes the Vault key, non-empty string sets/replaces it, empty/whitespace string is rejected).
   - Wrap Vault writes/deletes and `searchSettings` upsert in `SearchSettingsService.update()` (`packages/control-plane/src/web/search-settings.ts`) inside a synchronous `this.db.transaction(() => { ... })` so SQLite and Vault never diverge on failure.
   - Upgrade `useSearchSettings` with `clearApiKey`, `mountedRef`, and synchronous `busyRef` concurrency guard across `save()` and `testConnection()`; upgrade `SearchSettingsCard` with saved-key `<Checkbox data-testid="search-clear-api-key" />`, `aria-busy`, and `data-icon="inline-start"` on button icons/spinners (and align `OwnerTimezoneCard` button icons/spinners too), while keeping `general-settings-panel.tsx <= 417` lines; encode `[search-key-preservation]` in `scripts/loop/check-guardrails.mjs`.
2. **Website Credentials Vault Hardening, Sentinel Passthrough Toggle & `PasskeySettingsPanel` `shadcn/ui` Cleanup (Ticket #02)**
   - Enforce non-empty trimmed `name` and `username` in `WebsiteCredentialService.create()` and `update()` (`packages/control-plane/src/credentials/service.ts`), preserving encrypted passwords when `password` is omitted during edits.
   - Harden `useWebsiteCredentials` with `mountedRef`, synchronous `busyRef`, and automatic 30-second reveal expiry (`revealTimersRef`, cleared immediately on hide/edit/delete/unmount) plus one-click copy feedback; add `data-editing`, `aria-busy`, and `<Spinner data-icon="inline-start" />` to `SecureCredentialStorage`.
   - Wire `api.updatePassthroughDomain(id, patch)` (`PUT /api/sentinel/passthrough/:id`) through a cohesive helper/hook (keeping `use-settings-panels.ts <= 412` lines) so `DirectNetworkDetail` (`packages/web/src/components/settings/permissions/permissions-direct-network-detail.tsx`) exposes an accessible `<Switch data-testid="passthrough-domain-toggle" />` and optional description input to enable/disable passthrough domains live.
   - Migrate `PasskeySettingsPanel` (`packages/web/src/components/views/passkey-settings-panel.tsx`) to `<Card variant="glass">`, `aria-busy`, and `data-icon="inline-start"` without manual icon sizing classes on button children.
3. **Control Plane Four-Module Deep Decomposition (Ticket #03)**
   - Deeply decompose all 4 onboarded Control Plane v16 ratchet targets (`artifacts/artifact-tool-helpers.ts`, `sentinel/policy-defaults.ts`, `sandbox/browser-tool-handlers.ts`, `sentinel/service.ts`) with zero breaking export removals, zero circular ESM imports, preserved Sentinel invariants (`[sentinel-loopback]`, `[sentinel-simulator]`, fail-safe `taintedEgressReasonCode`), behavior-level unit tests, and tightened `ratchet-limits.json` ceilings.
4. **Web Four-Module Deep Decomposition & `GeneralSettingsPanel` `shadcn/ui` Overhaul (Ticket #04)**
   - Deeply decompose all 4 onboarded Web v16 ratchet targets (`components/settings/general-settings-panel.tsx`, `hooks/use-system-files.ts`, `hooks/use-settings-panels.ts`, `lib/markdown-editor.ts`) while migrating all raw `<label>/<input>/<button>` controls in `GeneralSettingsPanel` to `shadcn/ui` (`<Card variant="grouped">`, `<FieldGroup>`, `<FormField>`, `<Input>`, `<Button>`, `<SegmentedControl>`, `aria-busy`, `<Spinner data-icon="inline-start" />`), preserving `[isolation]`, `[i18n-keys]`, and single-source `[escape-html]` in `lib/markdown-editor.ts`, backed by unit + `@vitest/browser-playwright` tests and tightened `ratchet-limits.json` ceilings.
5. **Live Verification Expansion to 41 Checks (Ticket #05)**
   - Expand `scripts/verify-muse.mjs` with `feature.search_vault_key_preservation_and_clear` (Settings -> General -> Web Search Tavily key save -> masked Vault display with zero plaintext leak -> blank-input re-save preserves key -> `search-clear-api-key` clears Vault key -> clean restore to `duckduckgo`, screenshot `37-search-vault-key-preservation.png`) and `feature.website_credentials_and_passthrough_lifecycle` (Settings -> Vault website credential create, zero-leak listing, blank-password edit preserve, reveal/hide, UI delete, screenshot `38-website-credentials-lifecycle.png`; plus Settings -> Permissions -> Direct network passthrough add, `<Switch>` disable/enable persistence check, UI delete, screenshot `39-passthrough-domain-toggle.png`), encode `[verify-search-keys]` and `[verify-credentials-passthrough]`, and refresh `.agents/skills/verify-muse/` docs.
6. **v16 Retrospective, Strict Ratchet Lock-In (102 Controlled Files) & v17 Target Onboarding (Ticket #06)**
   - Audit v16 into `.scratch/muse-bootstrap-v16/retro.md`, encode any mechanical v16 lessons into `scripts/loop/check-guardrails.mjs`, lock exact `countLines()` ceilings across all 94 existing controlled files under `--strict-ratchet`, onboard the next 8 largest unratcheted production modules (`ownerTicket: "17"`, 102 controlled files total), refresh `.agents/skills/muse-bootstrap-loop/SKILL.md`, and record a fresh 41/41 zero-error live proof.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Search Vault Key Preservation & Atomic Store + Website Credentials, Passthrough Toggle & Passkey `shadcn/ui`)**: `01` -> `02`
- **Wave 2 (All 8 v16 Ratchet Targets across Control Plane & Web)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (41-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md` (use `Policy`/`策略`, never `Rule`/`规则`), `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`antigravity-acp-cli/gemini-pro-orchestrator-neon`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
