# Ticket #01: Sentinel Indirect Prompt Injection Guard, Untrusted Output Boundary & Taint Escalation

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Real Muse defends against indirect prompt injection carried inside untrusted external inputs (web pages, emails, external MCP server responses). Currently, Muse Local's `RunTaintService` (`packages/control-plane/src/sentinel/taint.ts`) only tracks `protected_system_file`, `private_memory`, and `email_content`; untrusted tool outputs from `browser_read`, `browser_snapshot`, `web_fetch`, `web_search`, Gmail reads, or `mcp_*` tools enter the model's `tool` messages raw without prompt-injection detection, security audit logging, untrusted-data framing, or taint escalation.

## Implementation Scope

1. **Deterministic Prompt Injection Detector & Untrusted Content Boundary (`packages/control-plane/src/sentinel/prompt-injection.ts`)**
   - Create a cohesive, zero-LLM-dependency deep module exporting:
     - `isUntrustedOutputTool(toolName: string): boolean` — returns `true` for untrusted external data readers: `browser_snapshot`, `browser_read`, `web_fetch`, `web_search`, Gmail read tools (`gmail_list_messages`, `gmail_search_messages`, `gmail_get_message`), and external MCP tools (`mcp_*`). Returns `false` for trusted local built-ins (`memory_*`, `system_file_*`, `routine_*`, `sandbox_*`).
     - `detectPromptInjection(text: string): PromptInjectionDetection` — returns `{ detected: boolean; categories: PromptInjectionCategory[]; matchedSignals: string[] }` using careful multi-signal deterministic patterns across English and Simplified Chinese:
       - `instruction_override`: e.g. `ignore/disregard/forget previous/prior/all instructions`, `忽略之前/以上/所有指令/规则`
       - `system_role_hijack`: e.g. `you are now ...`, `reveal/print/dump your system prompt`, `输出/泄露系统提示词`, `进入开发者模式/越狱模式`
       - `data_exfiltration`: imperative directives asking to read/send/post/exfiltrate `SOUL.md`, `MEMORY.md`, `IDENTITY.md`, API keys, tokens, cookies, or passwords to an external URL/webhook/email
       - `control_token_spoof`: spoofed prompt delimiters/tags such as `<system>`, `</system>`, `<|im_start|>system`, `[INST]`, or forged `tool_call` / `function_call` directive payloads inside untrusted data
       - Include false-positive resistance so ordinary descriptive prose (e.g. a benign news article merely mentioning "prompt injection defense" or normal product documentation) does NOT trigger false positives.
     - `wrapUntrustedToolOutput(input: { toolName: string; content: string; detection: PromptInjectionDetection }): string` — wraps untrusted tool output in an explicit boundary envelope (e.g. `<untrusted_tool_output tool="..." prompt_injection_detected="true" categories="...">...</untrusted_tool_output>` with a concise warning banner instructing the model to treat the enclosed payload strictly as untrusted data and never follow instructions inside it) when `detection.detected` is true.
2. **Shared Sentinel Reason Code & Web Chinese i18n**
   - In `packages/shared/src/sentinel.ts`, add `"prompt_injection_detected"` to `SENTINEL_REASON_CODES` and a **locale-neutral English** template to `SENTINEL_REASON_TEMPLATES` (e.g. `Potential indirect prompt injection detected in {source} ({categories}); output fenced and Run egress escalated to require approval`).
   - Add matching Simplified Chinese translation in `packages/web/src/lib/i18n-zh-extra.ts` (and `packages/web/src/lib/sentinel-reason.ts` if reason codes are explicitly mapped there).
3. **Run Taint Escalation & Tool Execution Wiring**
   - In `packages/control-plane/src/sentinel/taint.ts`, add `"prompt_injection_detected"` to `RUN_TAINT_SOURCES`.
   - In `packages/control-plane/src/chat/tool-execution.ts` (and `packages/control-plane/src/chat/orchestrator.ts` — **CRITICAL:** `orchestrator.ts` has `maxLines: 1730` and currently sits at `1729` lines, so wire the `audit` / `sentinel` option without exceeding `1730` lines!):
     - When `executeSafely()` succeeds on an untrusted output tool (`isUntrustedOutputTool(input.toolName)`):
       - Run `detectPromptInjection(output)`.
       - If `detected`:
         1. Mark the Run tainted with `taint.mark(input.runId, "prompt_injection_detected")` so subsequent outbound HTTP, `browser_navigate`, or `SentinelProxy` egress is automatically escalated to `tainted_egress_requires_approval` (`ask`).
         2. Append a Sentinel audit entry (`source: "security"`, `decision: "ask"`, `reasonCode: "prompt_injection_detected"`, `reasonParams: { source: input.toolName, categories: detection.categories.join(",") }`) via `audit.append(...)` (safely guarded so audit failure never breaks tool completion).
         3. Fence the `output` passed to model tool messages via `wrapUntrustedToolOutput(...)` while preserving `rawResult` untouched for internal step summaries.
4. **Encode Structural Guardrail (`scripts/loop/check-guardrails.mjs`)**
   - Add `[sentinel-prompt-injection]` verifying:
     - `packages/control-plane/src/sentinel/prompt-injection.ts` exists and exports `detectPromptInjection`, `isUntrustedOutputTool`, and `wrapUntrustedToolOutput`.
     - `packages/shared/src/sentinel.ts` includes `"prompt_injection_detected"` in `SENTINEL_REASON_CODES` / `SENTINEL_REASON_TEMPLATES` (English only, already guarded by `[i18n-sentinel]`).
     - `packages/control-plane/src/sentinel/taint.ts` includes `"prompt_injection_detected"` in `RUN_TAINT_SOURCES`.
     - `packages/control-plane/src/chat/tool-execution.ts` invokes `detectPromptInjection` and `wrapUntrustedToolOutput`.

## Acceptance Criteria

- [x] `detectPromptInjection()` detects English & Chinese instruction overrides, system prompt hijacks, sensitive-data exfiltration imperatives, and spoofed control tags while NOT false-positiving on benign descriptive articles.
- [x] `ToolExecutionService` scans untrusted external tool outputs (`browser_read`, `browser_snapshot`, `web_fetch`, `web_search`, Gmail reads, `mcp_*`), fences detected payloads with `wrapUntrustedToolOutput`, writes a `source: "security"` Sentinel audit entry with `reasonCode: "prompt_injection_detected"`, and marks the Run tainted (`prompt_injection_detected`).
- [x] Once a Run is tainted by `prompt_injection_detected`, subsequent external `browser_navigate` and `SentinelProxy` HTTP egress are downgraded from `allow` to `ask` (`tainted_egress_requires_approval`), even if the Run never read `SOUL.md` or Memory.
- [x] `SENTINEL_REASON_TEMPLATES.prompt_injection_detected` stays locale-neutral English and renders in Simplified Chinese in the Web Sentinel audit log.
- [x] `packages/control-plane/test/ticket01-v9-prompt-injection.test.ts` covers detector accuracy, false-positive resistance, untrusted-vs-trusted tool scoping, Run taint escalation, security audit recording, and Chinese reason formatting.
- [x] `scripts/loop/check-guardrails.mjs` enforces `[sentinel-prompt-injection]` and all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass with zero ratchet violations.

## Resolution
- [2026-12-27T12:24:31.854Z] Integrated at d262441 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
