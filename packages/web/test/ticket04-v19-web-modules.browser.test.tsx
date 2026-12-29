import type { FormEvent, ReactNode } from "react";
import { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AuditLogEntryDto,
  AuditLogListResponse,
  FeedPostDto,
  FeedPostProvenanceDto,
  ProviderStatus,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { SentinelAuditPanel } from "../src/components/sentinel/sentinel-audit-panel";
import type { SentinelAuditFilters } from "../src/components/sentinel/sentinel-view-model";
import { FeedView } from "../src/components/views/feed-view";
import {
  useCustomModelProviders,
  type ModelSettingsNotice,
} from "../src/hooks/use-custom-model-providers";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const EMPTY_FILTERS: SentinelAuditFilters = {
  decision: "",
  source: "",
  reasonCode: "",
  target: "",
  runId: "",
  from: "",
  to: "",
};

const SECURITY_AUDIT_ENTRY: AuditLogEntryDto = {
  id: 42,
  createdAt: "2026-12-20T14:30:00.000Z",
  threadId: "main",
  runId: "run-sec-1",
  toolCallId: "tc-1",
  toolName: "web_request",
  actionKind: "http",
  target: "evil.example",
  method: "POST",
  path: "/exfil",
  params: { payload: "blocked" },
  decision: "deny",
  source: "security",
  policyId: "pol-1",
  policyName: "Block exfil",
  reason: "Prompt injection detected",
  reasonCode: "prompt_injection_detected",
  reasonParams: null,
  approvalId: "appr-1",
  approvalStatus: "denied",
  approvalFeedback: "unsafe target",
};

const AUDIT_RESPONSE: AuditLogListResponse = {
  entries: [SECURITY_AUDIT_ENTRY],
  total: 1,
  summary: {
    allow: 3,
    ask: 1,
    deny: 2,
    security: 4,
    promptInjection: 1,
  },
};

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Slice 1: SentinelAuditPanel decomposed UI", () => {
  it("renders summary counts, toggles security quick filter, exports with spinner, updates filters, and dispatches entry actions", () => {
    const onQuickFilterSource = vi.fn();
    const onExportAudit = vi.fn();
    const onApplyFilters = vi.fn((event: React.FormEvent<HTMLFormElement>) =>
      event.preventDefault(),
    );
    const onResetFilters = vi.fn();
    const onSimulateEntry = vi.fn();
    const onCreatePolicyFromEntry = vi.fn();

    function Harness({
      audit,
      appliedFilters,
      exportingFormat = null,
    }: {
      audit: AuditLogListResponse;
      appliedFilters?: SentinelAuditFilters;
      exportingFormat?: "json" | "csv" | null;
    }) {
      const [filters, setFilters] = useState<SentinelAuditFilters>(EMPTY_FILTERS);
      return (
        <SentinelAuditPanel
          audit={audit}
          filters={filters}
          appliedFilters={appliedFilters}
          exportingFormat={exportingFormat}
          onFiltersChange={setFilters}
          onApplyFilters={onApplyFilters}
          onQuickFilterSource={onQuickFilterSource}
          onResetFilters={onResetFilters}
          onExportAudit={onExportAudit}
          onSimulateEntry={onSimulateEntry}
          onCreatePolicyFromEntry={onCreatePolicyFromEntry}
        />
      );
    }

    const { container, rerender } = render(
      <LocaleProvider>
        <Harness audit={AUDIT_RESPONSE} />
      </LocaleProvider>,
    );

    const summary = screen.getByTestId("sentinel-audit-summary");
    expect(summary.textContent).toContain("Allow 3");
    expect(summary.textContent).toContain("Ask 1");
    expect(summary.textContent).toContain("Deny 2");
    expect(
      screen.getByTestId("audit-summary-prompt-injection").textContent,
    ).toContain("Prompt injection 1");

    const securityBtn = screen.getByTestId("audit-summary-security");
    expect(securityBtn.textContent).toContain("Security 4");
    expect(securityBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(securityBtn);
    expect(onQuickFilterSource).toHaveBeenCalledWith("security");

    rerender(
      <LocaleProvider>
        <Harness
          audit={AUDIT_RESPONSE}
          appliedFilters={{ ...EMPTY_FILTERS, source: "security" }}
        />
      </LocaleProvider>,
    );
    expect(
      screen.getByTestId("audit-summary-security").getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByTestId("audit-summary-security"));
    expect(onQuickFilterSource).toHaveBeenCalledWith("");

    fireEvent.click(screen.getByTestId("audit-export-json"));
    fireEvent.click(screen.getByTestId("audit-export-csv"));
    expect(onExportAudit).toHaveBeenNthCalledWith(1, "json");
    expect(onExportAudit).toHaveBeenNthCalledWith(2, "csv");

    rerender(
      <LocaleProvider>
        <Harness audit={AUDIT_RESPONSE} exportingFormat="json" />
      </LocaleProvider>,
    );
    const jsonBtn = screen.getByTestId("audit-export-json");
    const csvBtn = screen.getByTestId("audit-export-csv");
    expect(jsonBtn.getAttribute("aria-busy")).toBe("true");
    expect(jsonBtn.hasAttribute("disabled")).toBe(true);
    expect(
      jsonBtn
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");
    expect(csvBtn.getAttribute("aria-busy")).toBe("false");
    expect(csvBtn.hasAttribute("disabled")).toBe(true);

    rerender(
      <LocaleProvider>
        <Harness audit={AUDIT_RESPONSE} exportingFormat="csv" />
      </LocaleProvider>,
    );
    expect(
      screen
        .getByTestId("audit-export-csv")
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");

    rerender(
      <LocaleProvider>
        <Harness audit={AUDIT_RESPONSE} />
      </LocaleProvider>,
    );

    expect(screen.queryByTestId("audit-reset-filters")).toBeNull();
    fireEvent.change(screen.getByTestId("audit-filter-decision"), {
      target: { value: "deny" },
    });
    fireEvent.change(screen.getByTestId("audit-filter-source"), {
      target: { value: "security" },
    });
    fireEvent.change(screen.getByTestId("audit-filter-reason"), {
      target: { value: "prompt_injection_detected" },
    });
    fireEvent.change(screen.getByTestId("audit-filter-target"), {
      target: { value: "evil.example" },
    });
    fireEvent.change(screen.getByTestId("audit-filter-run-id"), {
      target: { value: "run-sec-1" },
    });
    fireEvent.change(screen.getByTestId("audit-filter-from"), {
      target: { value: "2026-12-01T00:00:00.000Z" },
    });
    fireEvent.change(screen.getByTestId("audit-filter-to"), {
      target: { value: "2026-12-31T23:59:59.000Z" },
    });

    fireEvent.click(screen.getByTestId("audit-apply-filters"));
    expect(onApplyFilters).toHaveBeenCalledTimes(1);

    const resetBtn = screen.getByTestId("audit-reset-filters");
    fireEvent.click(resetBtn);
    expect(onResetFilters).toHaveBeenCalledTimes(1);

    const entry = screen.getByTestId("audit-entry");
    expect(entry.getAttribute("data-decision")).toBe("deny");
    expect(entry.getAttribute("data-source")).toBe("security");
    expect(entry.getAttribute("data-reason-code")).toBe(
      "prompt_injection_detected",
    );
    expect(entry.getAttribute("data-target")).toBe("evil.example");
    expect(entry.getAttribute("data-run-id")).toBe("run-sec-1");
    expect(within(entry).getByTestId("audit-source-security-badge")).toBeTruthy();
    expect(entry.textContent).toContain("Block exfil");
    expect(entry.textContent).toContain("unsafe target");
    expect(entry.textContent).toContain('"payload":"blocked"');

    fireEvent.click(within(entry).getByTestId("audit-entry-simulate"));
    expect(onSimulateEntry).toHaveBeenCalledWith(SECURITY_AUDIT_ENTRY);
    fireEvent.click(within(entry).getByTestId("audit-entry-create-policy"));
    expect(onCreatePolicyFromEntry).toHaveBeenCalledWith(SECURITY_AUDIT_ENTRY);
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    rerender(
      <LocaleProvider>
        <Harness audit={{ entries: [], total: 0 }} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("sentinel-audit-empty")).toBeTruthy();
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const FEED_POST: FeedPostDto = {
  id: "post-v19",
  title: "Weekly Systems Digest",
  content: "**Summary**: Keep modules deep.",
  summary: null,
  url: "https://notes.example.com/deep-modules",
  source: "daily-brief",
  category: "engineering",
  tags: ["architecture", "local-first"],
  threadId: null,
  runId: "run-feed-1",
  liked: false,
  createdAt: "2026-12-20T08:15:00.000Z",
};

const FEED_PROVENANCE: FeedPostProvenanceDto = {
  postId: "post-v19",
  title: "Weekly Systems Digest",
  source: "daily-brief",
  category: "engineering",
  tags: ["architecture", "local-first"],
  routineId: "routine-1",
  routineName: "Morning Digest",
  goalId: "goal-1",
  goalTitle: "Sharpen architecture",
  runId: "run-feed-1",
  runTitle: "Digest Run",
  runStatus: "completed",
  threadId: "main",
  threadTitle: "Main Chat",
  explanation: "Created by your Morning Digest Routine.",
  createdAt: "2026-12-20T08:15:00.000Z",
};

describe("Slice 2: FeedView decomposed metadata, FeedWhyDialog, and delete flow", () => {
  it("renders empty state when there are no posts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/feed/settings") {
          return jsonResponse({ settings: { guidance: "Keep it crisp.", updatedAt: null } });
        }
        if (url === "/api/feed" || url.startsWith("/api/feed?")) {
          return jsonResponse({ posts: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { container } = render(
      <LocaleProvider>
        <FeedView />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("feed-view")).toBeTruthy();
    expect(screen.getByTestId("feed-content")).toBeTruthy();
    expect(screen.getByTestId("feed-guidance-open")).toBeTruthy();
    expect(await screen.findByTestId("feed-empty-post")).toBeTruthy();
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
  });

  it("renders post metadata and handles provenance loading, success, error, close, and post deletion", async () => {
    let posts: FeedPostDto[] = [FEED_POST];
    let pendingProvenance = deferred<Response>();
    let provenanceMode: "success" | "error" = "success";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/feed/settings") {
          return jsonResponse({ settings: { guidance: "Focus on engineering.", updatedAt: null } });
        }
        if (url === "/api/feed/post-v19/provenance") {
          return pendingProvenance.promise;
        }
        if (url === "/api/feed/post-v19" && method === "DELETE") {
          posts = [];
          return jsonResponse(null, 204);
        }
        if (url === "/api/feed" || url.startsWith("/api/feed?")) {
          return jsonResponse({ posts });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { container } = render(
      <LocaleProvider>
        <FeedView />
      </LocaleProvider>,
    );

    const card = await screen.findByTestId("feed-card");
    expect(within(card).getByTestId("feed-post-content").textContent).toContain(
      "Summary",
    );
    expect(card.textContent).toContain("daily-brief");
    expect(card.textContent).toContain("engineering");
    expect(card.textContent).toContain("#architecture");
    expect(card.textContent).toContain("#local-first");
    const link = within(card).getByTestId("feed-post-link");
    expect(link.getAttribute("href")).toBe(
      "https://notes.example.com/deep-modules",
    );
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.textContent).toContain("notes.example.com");
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    // Open provenance dialog -> loading -> success metadata
    fireEvent.click(within(card).getByTestId("feed-post-more"));
    fireEvent.click(await screen.findByTestId("feed-post-menu-why"));
    const dialog = await screen.findByTestId("feed-why-dialog");
    const loadingRegion = within(dialog).getByTestId("feed-why-loading");
    expect(loadingRegion.getAttribute("aria-busy")).toBe("true");
    expect(loadingRegion.getAttribute("aria-label")).toBe("Loading…");
    pendingProvenance.resolve(jsonResponse({ provenance: FEED_PROVENANCE }));

    const explanation = await screen.findByTestId("feed-why-explanation");
    expect(explanation.textContent).toBe(FEED_PROVENANCE.explanation);
    expect(dialog.textContent).toContain("daily-brief");
    expect(dialog.textContent).toContain("engineering");
    expect(dialog.textContent).toContain("#architecture");
    expect(dialog.textContent).toContain("Morning Digest");
    expect(dialog.textContent).toContain("Sharpen architecture");
    expect(dialog.textContent).toContain("Digest Run");
    expect(dialog.textContent).toContain("Main Chat");
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    fireEvent.click(screen.getByTestId("feed-why-close"));
    await waitFor(() =>
      expect(screen.queryByTestId("feed-why-dialog")).toBeNull(),
    );

    // Provenance error state inside dialog
    provenanceMode = "error";
    pendingProvenance = deferred<Response>();
    fireEvent.click(within(card).getByTestId("feed-post-more"));
    fireEvent.click(await screen.findByTestId("feed-post-menu-why"));
    await screen.findByTestId("feed-why-dialog");
    if (provenanceMode === "error") {
      pendingProvenance.resolve(
        jsonResponse({ error: { message: "Provenance unavailable" } }, 500),
      );
    }
    await waitFor(() =>
      expect(screen.getByTestId("feed-why-dialog").textContent).toContain(
        "Provenance unavailable",
      ),
    );
    fireEvent.click(screen.getByTestId("feed-why-close"));
    await waitFor(() =>
      expect(screen.queryByTestId("feed-why-dialog")).toBeNull(),
    );

    // Delete post returns to empty state
    fireEvent.click(within(card).getByTestId("feed-post-more"));
    fireEvent.click(await screen.findByTestId("feed-post-menu-delete"));
    expect(await screen.findByTestId("feed-empty-post")).toBeTruthy();
    expect(screen.queryByTestId("feed-card")).toBeNull();
  });
});

const CUSTOM_PROVIDER: ProviderStatus = {
  id: "custom_v19",
  kind: "custom",
  label: "V19 Gateway",
  protocol: "openai-compatible",
  baseUrl: "https://v19.example.com/v1",
  configured: true,
  keyMasked: "sk-***",
  headerNames: ["X-Api-Key", "X-Env"],
  updatedAt: "2026-12-20T00:00:00.000Z",
  models: ["gpt-4o"],
  defaultModel: "gpt-4o",
  supportsEmbedding: false,
};

function localeWrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

describe("Slice 3: useCustomModelProviders lifecycle, concurrency, and header preservation", () => {
  it("validates drafts, guards concurrent submit/test calls, preserves/clears/replaces headers, manages models, resets on delete, and guards unmount", async () => {
    const requests: Array<{ method: string; url: string; body: unknown }> = [];
    const pendingCreate = deferred<Response>();
    const pendingTest = deferred<Response>();
    const pendingUnmountTest = deferred<Response>();
    let testCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        const body =
          typeof init.body === "string" ? JSON.parse(init.body) : null;
        requests.push({ method, url, body });

        if (url === "/api/settings/models/providers" && method === "POST") {
          return pendingCreate.promise;
        }
        if (
          url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}` &&
          method === "PUT"
        ) {
          return Promise.resolve(jsonResponse({ provider: CUSTOM_PROVIDER }));
        }
        if (
          url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}/test` &&
          method === "POST"
        ) {
          testCount += 1;
          if (testCount === 1) return pendingTest.promise;
          if (testCount === 2) {
            return Promise.resolve(
              jsonResponse({ ok: false, latencyMs: 12, detail: "HTTP 401" }),
            );
          }
          return pendingUnmountTest.promise;
        }
        if (
          url ===
            `/api/settings/models/providers/${CUSTOM_PROVIDER.id}/models/fetch` &&
          method === "POST"
        ) {
          return Promise.resolve(
            jsonResponse({ models: ["gpt-4.1", "gpt-4o-mini"] }),
          );
        }
        if (
          url ===
            `/api/settings/models/providers/${CUSTOM_PROVIDER.id}/models` &&
          (method === "POST" || method === "DELETE")
        ) {
          return Promise.resolve(jsonResponse({ provider: CUSTOM_PROVIDER }));
        }
        if (
          url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}` &&
          method === "DELETE"
        ) {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const load = vi.fn(async () => true);
    const setNotice = vi.fn<(notice: ModelSettingsNotice) => void>();
    const { result, unmount } = renderHook(
      () => useCustomModelProviders({ load, setNotice }),
      { wrapper: localeWrapper },
    );

    const fakeSubmitEvent = {
      preventDefault: vi.fn(),
    } as unknown as FormEvent<HTMLFormElement>;

    // 1. Validation failures do not hit the network
    await act(async () => {
      await result.current.handleCustomSubmit(fakeSubmitEvent);
    });
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "error",
      text: "Name, Base URL and API key are required.",
    });
    expect(requests).toHaveLength(0);

    act(() => {
      result.current.beginEditCustom(CUSTOM_PROVIDER);
      result.current.setCustomName("   ");
    });
    await act(async () => {
      await result.current.handleCustomSubmit(fakeSubmitEvent);
    });
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "error",
      text: "Name and Base URL are required.",
    });
    expect(requests).toHaveLength(0);

    act(() => {
      result.current.setCustomName("V19 Gateway");
      result.current.setCustomHeaders("not-a-valid-header");
    });
    await act(async () => {
      await result.current.handleCustomSubmit(fakeSubmitEvent);
    });
    expect(setNotice.mock.calls.at(-1)?.[0]?.kind).toBe("error");
    expect(requests).toHaveLength(0);

    // 2. Same-tick create submissions are locked by busyRef
    act(() => {
      result.current.resetCustomForm();
      result.current.setCustomName("Fresh Gateway");
      result.current.setCustomProtocol("anthropic-compatible");
      result.current.setCustomBaseUrl("https://fresh.example.com/v1");
      result.current.setCustomApiKey("sk-fresh");
      result.current.setCustomHeaders("X-Fresh: yes");
    });
    let createA!: Promise<void>;
    let createB!: Promise<void>;
    act(() => {
      createA = result.current.handleCustomSubmit(fakeSubmitEvent);
      createB = result.current.handleCustomSubmit(fakeSubmitEvent);
    });
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(1);
    pendingCreate.resolve(jsonResponse({ provider: CUSTOM_PROVIDER }, 201));
    await act(async () => {
      await Promise.all([createA, createB]);
    });
    expect(result.current.customName).toBe("");
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "ok",
      text: 'Custom provider "V19 Gateway" added.',
    });

    // 3. Edit preserving headers (omits headers field)
    act(() => {
      result.current.beginEditCustom(CUSTOM_PROVIDER);
      result.current.setCustomName("Renamed Gateway");
    });
    await act(async () => {
      await result.current.handleCustomSubmit(fakeSubmitEvent);
    });
    const preserveReq = requests.filter((r) => r.method === "PUT")[0]!;
    expect(preserveReq.body).toEqual({
      name: "Renamed Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://v19.example.com/v1",
    });
    expect(preserveReq.body).not.toHaveProperty("headers");

    // 4. Edit clearing headers (sends headers: null)
    act(() => {
      result.current.beginEditCustom(CUSTOM_PROVIDER);
      result.current.setClearCustomHeaders(true);
    });
    await act(async () => {
      await result.current.handleCustomSubmit(fakeSubmitEvent);
    });
    const clearReq = requests.filter((r) => r.method === "PUT")[1]!;
    expect(clearReq.body).toMatchObject({ headers: null });

    // 5. Typing new headers resets clearCustomHeaders and sends parsed map
    act(() => {
      result.current.beginEditCustom(CUSTOM_PROVIDER);
      result.current.setClearCustomHeaders(true);
      result.current.setCustomHeaders("X-Replaced: next");
    });
    expect(result.current.clearCustomHeaders).toBe(false);
    await act(async () => {
      await result.current.handleCustomSubmit(fakeSubmitEvent);
    });
    const replaceReq = requests.filter((r) => r.method === "PUT")[2]!;
    expect(replaceReq.body).toMatchObject({
      headers: { "X-Replaced": "next" },
    });

    // 6. Same-tick handleCustomTest calls are guarded by testingRef/busyRef
    let testA!: Promise<void>;
    let testB!: Promise<void>;
    act(() => {
      testA = result.current.handleCustomTest(CUSTOM_PROVIDER);
      testB = result.current.handleCustomTest(CUSTOM_PROVIDER);
    });
    expect(testCount).toBe(1);
    pendingTest.resolve(
      jsonResponse({ ok: true, latencyMs: 42, detail: null }),
    );
    await act(async () => {
      await Promise.all([testA, testB]);
    });
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "ok",
      text: 'Connection test succeeded for "V19 Gateway" (42ms).',
    });

    await act(async () => {
      await result.current.handleCustomTest(CUSTOM_PROVIDER);
    });
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "error",
      text: 'Connection test failed for "V19 Gateway": HTTP 401',
    });

    // 7. Fetch models, add/remove model, and delete currently edited provider
    await act(async () => {
      await result.current.handleCustomFetchModels(CUSTOM_PROVIDER);
    });
    expect(
      requests.filter(
        (r) =>
          r.method === "POST" &&
          r.url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}/models`,
      ),
    ).toHaveLength(2);
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "ok",
      text: "Fetched 2 models for V19 Gateway.",
    });

    act(() => {
      result.current.setModelDrafts({ [CUSTOM_PROVIDER.id]: "  gpt-4.1-mini " });
    });
    await act(async () => {
      await result.current.handleAddModel(CUSTOM_PROVIDER);
    });
    expect(result.current.modelDrafts[CUSTOM_PROVIDER.id]).toBe("");
    await act(async () => {
      await result.current.handleRemoveModel(CUSTOM_PROVIDER, "gpt-4.1-mini");
    });

    act(() => {
      result.current.beginEditCustom(CUSTOM_PROVIDER);
    });
    expect(result.current.editingProviderId).toBe(CUSTOM_PROVIDER.id);
    await act(async () => {
      await result.current.handleCustomDelete(CUSTOM_PROVIDER);
    });
    expect(result.current.editingProviderId).toBeNull();
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "ok",
      text: 'Custom provider "V19 Gateway" deleted.',
    });

    // 8. Resolving an in-flight request after unmount does not call setNotice
    setNotice.mockClear();
    let unmountPromise!: Promise<void>;
    act(() => {
      unmountPromise = result.current.handleCustomTest(CUSTOM_PROVIDER);
    });
    expect(setNotice).toHaveBeenCalledTimes(1);
    expect(setNotice).toHaveBeenCalledWith(null);
    unmount();
    pendingUnmountTest.resolve(
      jsonResponse({ ok: true, latencyMs: 99, detail: null }),
    );
    await act(async () => {
      await unmountPromise;
    });
    expect(setNotice).toHaveBeenCalledTimes(1);
  });
});
