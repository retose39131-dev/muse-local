# Ticket #03: Sandbox & Sentinel Low-Level Engines Deep-Module Decomposition

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks 8 remaining 800–1,150 line backend monoliths. This ticket decomposes the first 4 low-level Sandbox and Sentinel policy engines into deep, cohesive, independently testable modules while preserving 100% public API compatibility and security invariants:
1. `packages/sandbox/src/workspace.ts` (`1,105` lines -> `<= 500` lines)
2. `packages/sandbox/src/browser.ts` (`893` lines -> `<= 450` lines)
3. `packages/control-plane/src/sandbox/client.ts` (`928` lines -> `<= 420` lines)
4. `packages/control-plane/src/sentinel/policy.ts` (`890` lines -> `<= 450` lines)

## Deep-Module Decomposition Plan

1. **Decompose `packages/sandbox/src/workspace.ts` (`<= 500` lines)**
   - Extract cohesive modules under `packages/sandbox/src/`:
     - `workspace-paths.ts`: `SandboxWorkspaceError`, `normalizeRelativePath`, `resolveSafeWorkspacePath`, `globToRegExp`, directory/file stat helpers (symlink & path-escape safety).
     - `workspace-shell.ts`: `embedProxyCredentials`, `buildShellEnvironment`, `scrubProxySecret`, and `executeWorkspaceShell()` (process-group tracking, timeout/abort termination, bounded stdout/stderr capture).
     - `workspace-artifacts.ts`: artifact ID validation plus publish/read/delete artifact storage helpers.
   - Keep `SandboxWorkspace` public class, constructor, options, and error exports 100% backwards-compatible.
2. **Decompose `packages/sandbox/src/browser.ts` (`<= 450` lines)**
   - Extract cohesive modules under `packages/sandbox/src/`:
     - `browser-config.ts`: `SandboxBrowserError`, `SandboxBrowserOptions`, `findChromiumExecutable`, `proxyFromEnvironment`, `defaultBrowserOptions`, `clampTimeout`, `normalizeBrowserRef`, `sanitizeScreenshotPath`.
     - `browser-actions.ts`: page interaction operations (`navigate`, `read`, `snapshot`, `click`, `fill`, `screenshot`, `scroll`, `back`, `wait`, `keyboard`, `thumbnail`) operating over a clean page/tab accessor interface.
   - Keep `SandboxBrowser` owning browser context lifecycle, idle timer, takeover lock, and tab registry with 100% compatible exports (including `findChromiumExecutable` imported by tests!).
3. **Decompose `packages/control-plane/src/sandbox/client.ts` (`<= 420` lines)**
   - Extract cohesive modules under `packages/control-plane/src/sandbox/`:
     - `sandbox-client-types.ts`: `SandboxHealthOutcome`, `SandboxRpcError`, `SandboxClientLike`, `SandboxClientOptions`, `SandboxOperationOptions`, `SandboxWriteOptions`, `SandboxShellOptions`, `SandboxResetClientOptions`.
     - `sandbox-rpc-transport.ts`: `normalizeHttpUrl`, `describeFailure`, `createAbortError`, target URL resolution (`url` / `urlFile`), and `callSandboxRpc` / `checkSandboxHealth`.
   - Re-export all types & errors from `client.ts` so zero existing imports break.
4. **Decompose `packages/control-plane/src/sentinel/policy.ts` (`<= 450` lines)**
   - Extract cohesive modules under `packages/control-plane/src/sentinel/`:
     - `policy-matching.ts`: `NormalizedAction`, `normalizeAction`, `normalizeRuleField`, `matchPath`, `matchToolPath`, `ruleMatches`, `ruleSpecificity`, `compareRules`, `toolPathFromParams`, `hostFromParams`.
     - `policy-risk.ts`: `ActionRisk`, `classifyConnectorAccess`, `systemFileNameFromParams`, `classifyNormalizedRisk`, `classifyActionRisk`, `browserPermissionKeyForTool`.
     - `policy-defaults.ts`: `isBrowserBackgroundTelemetry`, `isLoopbackIpv4Literal` (preserving `[sentinel-loopback]` invariant!), and `defaultDecision`.
   - Re-export public types/functions from `policy.ts` so all callers and tests remain 100% compatible.
5. **Tighten `scripts/loop/ratchet-limits.json`**
   - Tighten `maxLines` for all 4 decomposed files (`workspace.ts`, `browser.ts`, `client.ts`, `policy.ts`) to their exact new line counts.

## Acceptance Criteria

- [x] `packages/sandbox/src/workspace.ts` <= 500 lines; `packages/sandbox/src/browser.ts` <= 450 lines; `packages/control-plane/src/sandbox/client.ts` <= 420 lines; `packages/control-plane/src/sentinel/policy.ts` <= 450 lines.
- [x] All public exports (including `findChromiumExecutable`, `SandboxWorkspace`, `SandboxClient`, `SandboxClientLike`, `evaluatePolicy`, `classifyActionRisk`, `isLoopbackIpv4Literal`) stay 100% compatible.
- [x] `[sentinel-loopback]`, `[sentinel-proxy]`, and `[sentinel-per-run-proxy]` guardrails remain green and `scripts/loop/ratchet-limits.json` is tightened for all 4 files.
- [x] New focused behavior tests verify extracted deep modules directly: `packages/sandbox/test/ticket03-v8-workspace-browser-modules.test.ts` (path escape/symlink checks, proxy credential scrubbing, screenshot path sanitization, ref normalization) and `packages/control-plane/test/ticket03-v8-sandbox-sentinel-modules.test.ts` (rule specificity/matching, protected System File risk classification, RPC URL normalization & error translation).
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `pnpm run check:guardrails`, and `pnpm run check:traceability` pass cleanly.

## Resolution
- [2026-12-27T10:00:24.033Z] Integrated at ca20da8 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
