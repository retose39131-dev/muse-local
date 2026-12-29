import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ProviderStatus } from "@muse/shared";
import { translateText, type Translate } from "../src/lib/i18n";
import {
  EMPTY_CUSTOM_PROVIDER_FORM,
  applyCustomHeadersInput,
  customProviderToFormState,
  formatProviderTestNotice,
} from "../src/lib/model-providers-draft";
import type { SentinelAuditFilters } from "../src/components/sentinel/sentinel-view-model";
import { hasActiveAuditFilters } from "../src/components/sentinel/sentinel-audit-filters";
import {
  feedPostUrlHost,
  formatFeedPostTime,
  safeFeedHttpUrl,
} from "../src/components/common/feed-post-meta";

const en: Translate = (key, vars) => translateText("en", key, vars);
const zh: Translate = (key, vars) => translateText("zh-CN", key, vars);

const SAMPLE_PROVIDER: ProviderStatus = {
  id: "custom_1",
  kind: "custom",
  label: "My Gateway",
  protocol: "anthropic-compatible",
  baseUrl: "https://gateway.example.com/v1",
  configured: true,
  keyMasked: "sk-***",
  headerNames: ["X-Api-Key", "X-Trace"],
  updatedAt: "2026-12-20T00:00:00.000Z",
  models: ["claude-sonnet-4"],
  defaultModel: "claude-sonnet-4",
  supportsEmbedding: false,
};

const EMPTY_FILTERS: SentinelAuditFilters = {
  decision: "",
  source: "",
  reasonCode: "",
  target: "",
  runId: "",
  from: "",
  to: "",
};

describe("Slice 1: sentinel-audit-filters helpers", () => {
  it("reports inactive when every filter field is empty and active when any single field is set", () => {
    expect(hasActiveAuditFilters(EMPTY_FILTERS)).toBe(false);
    const fields: Array<[keyof SentinelAuditFilters, string]> = [
      ["decision", "deny"],
      ["source", "security"],
      ["reasonCode", "prompt_injection_detected"],
      ["target", "example.com"],
      ["runId", "run-123"],
      ["from", "2026-12-01T00:00:00.000Z"],
      ["to", "2026-12-31T23:59:59.000Z"],
    ];
    for (const [key, value] of fields) {
      expect(
        hasActiveAuditFilters({ ...EMPTY_FILTERS, [key]: value }),
        `filter field ${key}`,
      ).toBe(true);
    }
  });
});

describe("Slice 2: feed-post-meta helpers", () => {
  it("formats valid ISO timestamps bilingually and returns empty string for invalid dates", () => {
    expect(formatFeedPostTime("not-a-date", "en")).toBe("");
    const enTime = formatFeedPostTime("2026-12-20T08:15:00.000Z", "en");
    const zhTime = formatFeedPostTime("2026-12-20T08:15:00.000Z", "zh-CN");
    expect(enTime).toMatch(/Dec \d{1,2}/);
    expect(enTime).not.toMatch(/[\u3400-\u9fff]/);
    expect(zhTime).toMatch(/12月\d{1,2}日/);
    expect(zhTime).not.toBe(enTime);
  });

  it("extracts hostnames from valid URLs and rejects unsafe non-http(s) URL schemes", () => {
    expect(feedPostUrlHost("https://docs.example.com/posts/1?ref=feed")).toBe(
      "docs.example.com",
    );
    expect(feedPostUrlHost("http://localhost:3000/items")).toBe("localhost");
    expect(feedPostUrlHost("not a url")).toBe("not a url");

    expect(safeFeedHttpUrl("https://docs.example.com/a")).toBe(
      "https://docs.example.com/a",
    );
    expect(safeFeedHttpUrl("http://localhost:3000/items")).toBe(
      "http://localhost:3000/items",
    );
    expect(safeFeedHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeFeedHttpUrl("  JaVaScRiPt:alert(1)  ")).toBeNull();
    expect(safeFeedHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeFeedHttpUrl("vbscript:msgbox(1)")).toBeNull();
    expect(safeFeedHttpUrl("file:///etc/passwd")).toBeNull();
    expect(safeFeedHttpUrl("   ")).toBeNull();
    expect(safeFeedHttpUrl("not a url")).toBeNull();
  });
});

describe("Slice 3: model-providers-draft form state and test notice helpers", () => {
  it("exposes default empty form state and converts providers without aliasing headerNames", () => {
    expect(EMPTY_CUSTOM_PROVIDER_FORM).toEqual({
      editingProviderId: null,
      name: "",
      protocol: "openai-compatible",
      baseUrl: "",
      apiKey: "",
      headersInput: "",
      editingHeaderNames: [],
      clearHeaders: false,
    });

    const editState = customProviderToFormState(SAMPLE_PROVIDER);
    expect(editState).toEqual({
      editingProviderId: "custom_1",
      name: "My Gateway",
      protocol: "anthropic-compatible",
      baseUrl: "https://gateway.example.com/v1",
      apiKey: "",
      headersInput: "",
      editingHeaderNames: ["X-Api-Key", "X-Trace"],
      clearHeaders: false,
    });
    expect(editState.editingHeaderNames).not.toBe(SAMPLE_PROVIDER.headerNames);

    const openaiFallback = customProviderToFormState({
      ...SAMPLE_PROVIDER,
      protocol: "openai",
      baseUrl: null,
    });
    expect(openaiFallback.protocol).toBe("openai-compatible");
    expect(openaiFallback.baseUrl).toBe("");
  });

  it("clears clearHeaders only when non-whitespace header text is entered", () => {
    const base = { ...EMPTY_CUSTOM_PROVIDER_FORM, clearHeaders: true };
    expect(applyCustomHeadersInput(base, "   ")).toEqual({
      ...base,
      headersInput: "   ",
      clearHeaders: true,
    });
    expect(applyCustomHeadersInput(base, "X-New: 1")).toEqual({
      ...base,
      headersInput: "X-New: 1",
      clearHeaders: false,
    });
  });

  it("formats connection test notices bilingually with latency and error fallback", () => {
    expect(
      formatProviderTestNotice(
        "My Gateway",
        { ok: true, latencyMs: 128, detail: null },
        en,
      ),
    ).toEqual({
      kind: "ok",
      text: 'Connection test succeeded for "My Gateway" (128ms).',
    });

    expect(
      formatProviderTestNotice(
        "My Gateway",
        { ok: false, latencyMs: 50, detail: "HTTP 401" },
        en,
      ),
    ).toEqual({
      kind: "error",
      text: 'Connection test failed for "My Gateway": HTTP 401',
    });

    expect(
      formatProviderTestNotice(
        "My Gateway",
        { ok: false, latencyMs: 0, detail: null },
        en,
      ),
    ).toEqual({
      kind: "error",
      text: 'Connection test failed for "My Gateway": unknown error',
    });

    expect(
      formatProviderTestNotice(
        "My Gateway",
        { ok: false, latencyMs: 0, detail: null },
        zh,
      ).text,
    ).toContain("未知错误");
  });

  it("keeps all decomposed Web modules acyclic, isolated, and compliant with shadcn/ui styling", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const moduleRels = [
      "components/sentinel/sentinel-audit-panel.tsx",
      "components/sentinel/sentinel-audit-filters.tsx",
      "components/sentinel/sentinel-audit-entry-card.tsx",
      "components/views/feed-view.tsx",
      "components/common/feed-why-dialog.tsx",
      "components/common/feed-post-meta.tsx",
      "hooks/use-custom-model-providers.ts",
      "lib/model-providers-draft.ts",
    ];
    const presentationalRels = [
      "components/sentinel/sentinel-audit-panel.tsx",
      "components/sentinel/sentinel-audit-filters.tsx",
      "components/sentinel/sentinel-audit-entry-card.tsx",
      "components/common/feed-why-dialog.tsx",
      "components/common/feed-post-meta.tsx",
    ];

    const rawTagRe = /<(?:input|button|label)\b/;
    const spaceClassRe = /\bspace-[xy]-/;
    const forbiddenApiRe =
      /(?<![/\w])api\.[a-zA-Z_$]|\bfetch\s*\(|\bnew\s+WebSocket\b|from\s+["'][^"']*\/lib\/api(?:\.js|\.ts)?["']/;

    for (const rel of presentationalRels) {
      const content = readFileSync(path.join(srcDir, rel), "utf8");
      expect(content, `${rel} raw control tag`).not.toMatch(rawTagRe);
      expect(content, `${rel} space-*`).not.toMatch(spaceClassRe);
      expect(content, `${rel} api/fetch/ws`).not.toMatch(forbiddenApiRe);
    }

    const targets = moduleRels.map((rel) => path.join(srcDir, rel));
    const targetSet = new Set(targets);
    const importRe =
      /(?:^|\n)\s*(?:import|export)\s+(?!type\s+)(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
    const graph = new Map<string, string[]>();

    for (const file of targets) {
      const source = readFileSync(file, "utf8");
      const deps: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const spec = match[1];
        if (!spec || !spec.startsWith(".")) continue;
        const base = path.resolve(path.dirname(file), spec);
        const resolved = [
          base,
          `${base}.ts`,
          `${base}.tsx`,
          path.join(base, "index.ts"),
          path.join(base, "index.tsx"),
        ].find((candidate) => existsSync(candidate));
        if (resolved && targetSet.has(resolved)) deps.push(resolved);
      }
      graph.set(file, deps);
    }

    const state = new Map<string, "visiting" | "done">();
    const stack: string[] = [];
    const cycles: string[][] = [];

    function visit(node: string) {
      const current = state.get(node);
      if (current === "done") return;
      if (current === "visiting") {
        const start = stack.indexOf(node);
        cycles.push(
          [...stack.slice(start), node].map((entry) =>
            path.relative(srcDir, entry).replaceAll(path.sep, "/"),
          ),
        );
        return;
      }
      state.set(node, "visiting");
      stack.push(node);
      for (const dep of graph.get(node) ?? []) visit(dep);
      stack.pop();
      state.set(node, "done");
    }

    for (const file of targets) visit(file);
    expect(cycles).toEqual([]);
  });
});
