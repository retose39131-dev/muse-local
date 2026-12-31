import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MAX_ASSISTANT_AVATAR_BYTES } from "@muse/shared";
import { describe, expect, it } from "vitest";
import {
  applyTransactionalAvatarUpdate,
  buildAssistantAvatarDto,
  decodeAvatarDataUrl,
  isAssistantAvatarPreset,
  isAssistantLocale,
  normalizeAssistantLocale,
  normalizeAssistantName,
  prepareAssistantAvatarUpdate,
  readStoredAssistantAvatar,
  removeAvatarFile,
  toAssistantProfileDto,
  type AssistantProfileRow,
} from "../src/assistant/assistant-avatar.js";
import { StdioTransport } from "../src/connectors/mcp/stdio-transport.js";
import { McpTransportError } from "../src/connectors/mcp/protocol.js";
import { AppError } from "../src/errors.js";
import { createTempDir } from "./helpers.js";
import {
  buildSearchRequest,
  executeSearchRequest,
  normalizeSearxngSearchUrl,
  parseDuckDuckGoHtml,
  SEARCH_USER_AGENT,
  SearchProviderError,
} from "../src/web/providers.js";
import {
  buildBrowserPermissionItems,
  buildDirectNetworkOverviewItems,
  buildPermissionPresetItems,
  buildPolicyOverviewSections,
  buildRoutineOverviewItems,
  buildSpaceOverviewItems,
  isConnectorPolicy,
  isToolPolicy,
  isWebsitePolicy,
  permissionEffect,
  policyMatchDetail,
  type ArtifactOverviewRow,
  type PassthroughDomainOverviewRow,
  type PolicyOverviewRow,
  type RoutineOverviewRow,
} from "../src/sentinel/security-overview-helpers.js";

function makePolicyRow(
  id: string,
  name: string,
  overrides: Partial<PolicyOverviewRow> = {},
): PolicyOverviewRow {
  return {
    id,
    name,
    effect: "allow",
    target: null,
    connector: null,
    action: null,
    host: null,
    method: null,
    path: null,
    description: null,
    enabled: true,
    priority: 100,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

function makeArtifactRow(
  id: string,
  mimeType: string,
  overrides: Partial<ArtifactOverviewRow> = {},
): ArtifactOverviewRow {
  return {
    id,
    title: `Artifact ${id}`,
    fileName: `${id}.bin`,
    sourcePath: null,
    storagePath: `/artifacts/${id}`,
    kind: "document",
    mimeType,
    size: 12,
    threadId: null,
    runId: null,
    createdAt: 1,
    ...overrides,
  };
}

function makeRoutineRow(
  id: string,
  overrides: Partial<RoutineOverviewRow> = {},
): RoutineOverviewRow {
  return {
    id,
    name: `Routine ${id}`,
    scheduleType: "cron",
    cronExpression: "0 8 * * *",
    runAt: null,
    timezone: "UTC",
    instruction: "Run",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: null,
    completedAt: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeDomainRow(
  id: string,
  domain: string,
  overrides: Partial<PassthroughDomainOverviewRow> = {},
): PassthroughDomainOverviewRow {
  return {
    id,
    domain,
    description: null,
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

interface ExitInfo {
  code: number | null;
  signal: string | null;
  detail: string;
}

function transportErrorCode(error: unknown): string | null {
  if (error instanceof McpTransportError) return error.code;
  return null;
}

function makeAssistantRow(
  overrides: Partial<AssistantProfileRow> = {},
): AssistantProfileRow {
  return {
    id: 1,
    name: "Muse",
    locale: "zh-CN",
    avatarKind: "preset",
    avatarPreset: "phoenix",
    avatarFile: null,
    avatarMimeType: null,
    soulMarkdown: "",
    updatedAt: 1_767_052_800_000,
    ...overrides,
  };
}

function stubFetch(
  handler: (
    url: string,
    init: RequestInit | undefined,
  ) => Promise<Response>,
): typeof fetch {
  return async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    return handler(url, init);
  };
}

async function captureError(
  action: () => unknown | Promise<unknown>,
): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error("Expected action to throw");
}

describe("Ticket 01 v26 security-overview-helpers seam", () => {
  it("classifies policies and normalizes unknown permission effects to ask", () => {
    const website = makePolicyRow("p-site", "Docs", {
      host: "docs.example.com",
      method: "GET",
      path: "/docs",
      effect: "deny",
    });
    const connector = makePolicyRow("p-conn", "Mail", {
      connector: "gmail",
      action: "send",
      effect: "allow",
    });
    const tool = makePolicyRow("p-tool", "Shell", {
      target: "sandbox_run_command",
      action: "exec",
      effect: "unexpected-effect",
    });
    const bare = makePolicyRow("p-bare", "Fallback Name");

    expect(isWebsitePolicy(website)).toBe(true);
    expect(isConnectorPolicy(website)).toBe(false);
    expect(isToolPolicy(website)).toBe(false);

    expect(isWebsitePolicy(connector)).toBe(false);
    expect(isConnectorPolicy(connector)).toBe(true);
    expect(isToolPolicy(connector)).toBe(false);

    expect(isWebsitePolicy(tool)).toBe(false);
    expect(isConnectorPolicy(tool)).toBe(false);
    expect(isToolPolicy(tool)).toBe(true);

    expect(isWebsitePolicy(bare)).toBe(false);
    expect(isConnectorPolicy(bare)).toBe(false);
    expect(isToolPolicy(bare)).toBe(false);

    expect(permissionEffect(undefined)).toBe("ask");
    expect(permissionEffect("allow")).toBe("allow");
    expect(permissionEffect("deny")).toBe("deny");
    expect(permissionEffect("ask")).toBe("ask");
    expect(permissionEffect("unexpected")).toBe("ask");

    expect(policyMatchDetail(website)).toBe(
      "host=docs.example.com · method=GET · path=/docs",
    );
    expect(policyMatchDetail(tool)).toBe(
      "target=sandbox_run_command · action=exec",
    );
    expect(policyMatchDetail(bare)).toBe("Fallback Name");
  });

  it("builds browser permission items, preset items, and policy overview sections", () => {
    const browserItems = buildBrowserPermissionItems({
      visit: "allow",
      form: "ask",
      download: "allow",
      upload: "deny",
      credentials: "ask",
    });
    expect(browserItems.map((item) => item.id)).toEqual([
      "browser:visit",
      "browser:form",
      "browser:download",
      "browser:upload",
      "browser:credentials",
    ]);
    expect(browserItems.find((item) => item.id === "browser:upload")).toEqual({
      id: "browser:upload",
      name: "Upload files",
      detail: "Upload workspace files to a website.",
      effect: "deny",
      kind: "browser",
      referenceId: "upload",
      navigateTab: "browser",
      editable: true,
    });

    expect(
      buildPermissionPresetItems({
        connectorDefault: "always",
        networkDefault: "partial",
      }),
    ).toEqual([
      {
        id: "preset:connectorDefault",
        name: "Connector presets",
        detail: "Always ask",
        effect: null,
        kind: "preset",
        referenceId: "connectorDefault",
        navigateTab: "permissions",
        presetValue: "always",
      },
      {
        id: "preset:networkDefault",
        name: "Network access presets",
        detail: "Ask before some actions",
        effect: null,
        kind: "preset",
        referenceId: "networkDefault",
        navigateTab: "permissions",
        presetValue: "partial",
      },
    ]);

    const sections = buildPolicyOverviewSections([
      makePolicyRow("p-site", "Docs Allow", {
        host: "docs.example.com",
        effect: "allow",
      }),
      makePolicyRow("p-tool", "Shell", {
        target: "sandbox_run_command",
        effect: "deny",
      }),
      makePolicyRow("p-conn", "Drive", {
        connector: "drive",
        action: "write",
      }),
    ]);
    expect(sections.toolPolicyItems).toEqual([
      {
        id: "p-tool",
        name: "Shell",
        detail: "target=sandbox_run_command",
        effect: "deny",
        kind: "tool_policy",
        referenceId: "p-tool",
        editable: true,
      },
    ]);
    expect(sections.websiteItems).toEqual([
      {
        id: "p-site",
        name: "docs.example.com",
        detail: "Docs Allow",
        effect: "allow",
        kind: "website_policy",
        referenceId: "p-site",
        editable: true,
      },
    ]);
  });

  it("builds space, routine, and direct network overview items with filtering and status details", () => {
    const artifacts = [
      makeArtifactRow("art-html", "text/html", {
        title: "Dashboard",
        fileName: "dashboard.html",
      }),
      makeArtifactRow("art-md", "text/markdown"),
    ];
    expect(buildSpaceOverviewItems(artifacts)).toEqual([
      {
        id: "art-html",
        name: "Dashboard",
        detail: "dashboard.html",
        effect: null,
        kind: "space",
        referenceId: "art-html",
        navigateTab: "library",
      },
    ]);

    const runAtMs = Date.UTC(2026, 11, 30, 8, 0, 0);
    const routines = [
      makeRoutineRow("r-cron", { name: "Daily" }),
      makeRoutineRow("r-once", {
        name: "Once",
        scheduleType: "once",
        cronExpression: null,
        runAt: runAtMs,
      }),
      makeRoutineRow("r-bare", {
        name: "Bare",
        scheduleType: "once",
        cronExpression: null,
      }),
      makeRoutineRow("r-paused", { name: "Paused", enabled: false }),
    ];
    expect(buildRoutineOverviewItems(routines)).toEqual([
      {
        id: "r-cron",
        name: "Daily",
        detail: "0 8 * * *",
        effect: null,
        kind: "routine",
        referenceId: "r-cron",
        navigateTab: "notifications",
      },
      {
        id: "r-once",
        name: "Once",
        detail: new Date(runAtMs).toISOString(),
        effect: null,
        kind: "routine",
        referenceId: "r-once",
        navigateTab: "notifications",
      },
      {
        id: "r-bare",
        name: "Bare",
        detail: "one-shot",
        effect: null,
        kind: "routine",
        referenceId: "r-bare",
        navigateTab: "notifications",
      },
      {
        id: "r-paused",
        name: "Paused",
        detail: "paused",
        effect: null,
        kind: "routine",
        referenceId: "r-paused",
        navigateTab: "notifications",
      },
    ]);

    const domains = [
      makeDomainRow("dom-1", "api.openai.com", {
        description: "OpenAI",
        enabled: true,
      }),
      makeDomainRow("dom-2", "blocked.example", { enabled: false }),
    ];
    expect(buildDirectNetworkOverviewItems(domains)).toEqual([
      {
        id: "dom-1",
        name: "api.openai.com",
        detail: "OpenAI",
        effect: "allow",
        kind: "direct_network",
        referenceId: "dom-1",
      },
      {
        id: "dom-2",
        name: "blocked.example",
        detail: null,
        effect: "deny",
        kind: "direct_network",
        referenceId: "dom-2",
      },
    ]);
  });
});

describe("Ticket 01 v26 web providers seam", () => {
  it("normalizes SearXNG URLs and builds provider requests with clamped result counts", () => {
    expect(normalizeSearxngSearchUrl(" https://searx.example.com/ ")).toBe(
      "https://searx.example.com/search",
    );
    expect(normalizeSearxngSearchUrl("https://searx.example.com/search/")).toBe(
      "https://searx.example.com/search",
    );

    const duck = buildSearchRequest({
      provider: "duckduckgo",
      query: "  muse local  ",
      maxResults: 0,
      searxngUrl: null,
      apiKey: null,
    });
    expect(duck).toEqual({
      url: "https://html.duckduckgo.com/html/?q=muse%20local",
      method: "GET",
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": SEARCH_USER_AGENT,
      },
      body: null,
    });

    const tavily = buildSearchRequest({
      provider: "tavily",
      query: "rate limits",
      maxResults: 50,
      searxngUrl: null,
      apiKey: "tv-key",
    });
    expect(tavily.method).toBe("POST");
    expect(tavily.url).toBe("https://api.tavily.com/search");
    expect(tavily.headers.authorization).toBe("Bearer tv-key");
    expect(tavily.body).not.toBeNull();
    expect(JSON.parse(tavily.body ?? "null")).toEqual({
      api_key: "tv-key",
      query: "rate limits",
      max_results: 10,
      search_depth: "basic",
      include_answer: false,
    });

    const brave = buildSearchRequest({
      provider: "brave",
      query: "a&b",
      maxResults: 3,
      searxngUrl: null,
      apiKey: "brave-key",
    });
    expect(brave).toEqual({
      url: "https://api.search.brave.com/res/v1/web/search?q=a%26b&count=3",
      method: "GET",
      headers: {
        accept: "application/json",
        "x-subscription-token": "brave-key",
      },
      body: null,
    });

    const searx = buildSearchRequest({
      provider: "searxng",
      query: "local ai",
      maxResults: 7,
      searxngUrl: "https://searx.example.com/",
      apiKey: null,
    });
    expect(searx).toEqual({
      url: "https://searx.example.com/search?q=local+ai&format=json",
      method: "GET",
      headers: {
        accept: "application/json",
        "user-agent": SEARCH_USER_AGENT,
      },
      body: null,
    });

    expect(() =>
      buildSearchRequest({
        provider: "searxng",
        query: "x",
        maxResults: 5,
        searxngUrl: "  ",
        apiKey: null,
      }),
    ).toThrowError(SearchProviderError);
  });

  it("parses DuckDuckGo result links, decoded redirects, snippets, and malformed hrefs", () => {
    const html = [
      '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs%3Fa%3D1&amp;rut=abc">Example &amp; <b>Docs</b></a>',
      '<div class="result__snippet">First <em>snippet</em> here</div>',
      '<a class="result__a" href="https://plain.example.org/path">Plain Site</a>',
      '<div class="result__snippet">Second snippet</div>',
      '<a class="result__a" href="">Empty Link</a>',
      '<a class="result__a" href="//duckduckgo.com/l/?uddg=not%ZZencoded">Bad Decode</a>',
      '<div class="result__snippet"></div>',
    ].join("");

    expect(parseDuckDuckGoHtml(html, 2)).toEqual([
      {
        title: "Example & Docs",
        url: "https://example.com/docs?a=1",
        snippet: "First snippet here",
      },
      {
        title: "Plain Site",
        url: "https://plain.example.org/path",
        snippet: "Second snippet",
      },
    ]);

    expect(parseDuckDuckGoHtml(html, 5)).toEqual([
      {
        title: "Example & Docs",
        url: "https://example.com/docs?a=1",
        snippet: "First snippet here",
      },
      {
        title: "Plain Site",
        url: "https://plain.example.org/path",
        snippet: "Second snippet",
      },
      {
        title: "Bad Decode",
        url: "not%ZZencoded",
        snippet: "",
      },
    ]);
  });

  it("executes provider requests, normalizes JSON results, and surfaces provider errors", async () => {
    const captured: Array<{
      url: string;
      method: string | undefined;
      subscriptionToken: string | null;
    }> = [];
    const braveFetch = stubFetch(async (url, init) => {
      captured.push({
        url,
        method: init?.method,
        subscriptionToken: new Headers(init?.headers).get(
          "x-subscription-token",
        ),
      });
      return new Response(
        JSON.stringify({
          web: {
            results: [
              {
                title: "  Alpha  ",
                url: " https://a.example/docs ",
                description: " Desc A ",
              },
              { title: "", url: "https://missing-title.example" },
              {
                title: "Beta",
                url: "https://b.example",
                content: " Content B ",
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const results = await executeSearchRequest({
      provider: "brave",
      query: "muse",
      maxResults: 2,
      searxngUrl: null,
      apiKey: "brave-key",
      fetchImpl: braveFetch,
    });
    expect(results).toEqual([
      {
        title: "Alpha",
        url: "https://a.example/docs",
        snippet: "Desc A",
      },
      { title: "Beta", url: "https://b.example", snippet: "Content B" },
    ]);
    expect(captured).toEqual([
      {
        url: "https://api.search.brave.com/res/v1/web/search?q=muse&count=2",
        method: "GET",
        subscriptionToken: "brave-key",
      },
    ]);

    const duckFetch = stubFetch(async () =>
      new Response(
        '<a class="result__a" href="https://duck.example/page">Duck Page</a><div class="result__snippet">Duck snippet</div>',
        { status: 200 },
      ),
    );
    expect(
      await executeSearchRequest({
        provider: "duckduckgo",
        query: "duck",
        maxResults: 1,
        searxngUrl: null,
        apiKey: null,
        fetchImpl: duckFetch,
      }),
    ).toEqual([
      {
        title: "Duck Page",
        url: "https://duck.example/page",
        snippet: "Duck snippet",
      },
    ]);

    const httpError = await captureError(() =>
      executeSearchRequest({
        provider: "brave",
        query: "q",
        maxResults: 3,
        searxngUrl: null,
        apiKey: "k",
        fetchImpl: stubFetch(async () => new Response("no", { status: 503 })),
      }),
    );
    expect(httpError).toBeInstanceOf(SearchProviderError);
    if (httpError instanceof SearchProviderError) {
      expect(httpError.code).toBe("SEARCH_REQUEST_FAILED");
      expect(httpError.message).toContain("503");
    }

    const networkError = await captureError(() =>
      executeSearchRequest({
        provider: "brave",
        query: "q",
        maxResults: 3,
        searxngUrl: null,
        apiKey: "k",
        fetchImpl: stubFetch(async () => {
          throw new Error("network down");
        }),
      }),
    );
    expect(networkError).toBeInstanceOf(SearchProviderError);
    if (networkError instanceof SearchProviderError) {
      expect(networkError.code).toBe("SEARCH_REQUEST_FAILED");
      expect(networkError.message).toContain("network down");
    }

    const nonJson = await captureError(() =>
      executeSearchRequest({
        provider: "tavily",
        query: "q",
        maxResults: 3,
        searxngUrl: null,
        apiKey: "k",
        fetchImpl: stubFetch(async () => new Response("not-json", { status: 200 })),
      }),
    );
    expect(nonJson).toBeInstanceOf(SearchProviderError);
    if (nonJson instanceof SearchProviderError) {
      expect(nonJson.code).toBe("SEARCH_INVALID_RESPONSE");
    }

    const nullPayload = await captureError(() =>
      executeSearchRequest({
        provider: "tavily",
        query: "q",
        maxResults: 3,
        searxngUrl: null,
        apiKey: "k",
        fetchImpl: stubFetch(async () => new Response("null", { status: 200 })),
      }),
    );
    expect(nullPayload).toBeInstanceOf(SearchProviderError);
    if (nullPayload instanceof SearchProviderError) {
      expect(nullPayload.code).toBe("SEARCH_INVALID_RESPONSE");
    }
  });
});

describe("Ticket 01 v26 assistant-avatar seam", () => {
  it("validates and decodes avatar data URLs, DTO fallbacks, and profile normalization", async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    expect(
      decodeAvatarDataUrl(
        `data:image/png;base64, ${pngBytes.toString("base64")}\n`,
      ),
    ).toEqual({ bytes: pngBytes, mimeType: "image/png" });
    expect(
      decodeAvatarDataUrl(
        `data:IMAGE/JPG;base64,${pngBytes.toString("base64")}`,
      ).mimeType,
    ).toBe("image/jpeg");

    for (const invalid of [
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "data:text/html;base64,PHNjcmlwdD4=",
      "not-a-data-url",
      "data:image/png;base64,   ",
    ]) {
      const error = await captureError(() => decodeAvatarDataUrl(invalid));
      expect(error).toBeInstanceOf(AppError);
      if (error instanceof AppError) {
        expect(error.status).toBe(400);
        expect(error.code).toBe("VALIDATION_ERROR");
      }
    }
    const oversized = Buffer.alloc(MAX_ASSISTANT_AVATAR_BYTES + 1, 1);
    const sizeError = await captureError(() =>
      decodeAvatarDataUrl(
        `data:image/png;base64,${oversized.toString("base64")}`,
      ),
    );
    expect(sizeError).toBeInstanceOf(AppError);
    if (sizeError instanceof AppError) {
      expect(sizeError.message).toContain("exceeds");
    }

    expect(isAssistantLocale("en")).toBe(true);
    expect(isAssistantLocale("fr")).toBe(false);
    expect(isAssistantAvatarPreset("aurora")).toBe(true);
    expect(isAssistantAvatarPreset("unknown")).toBe(false);

    expect(normalizeAssistantName("  Muse Local  ", "Current")).toBe(
      "Muse Local",
    );
    expect(normalizeAssistantName(undefined, "Current")).toBe("Current");
    const nameError = await captureError(() =>
      normalizeAssistantName("   ", "Current"),
    );
    expect(nameError).toBeInstanceOf(AppError);
    if (nameError instanceof AppError) {
      expect(nameError.message).toContain("Assistant name is required");
    }

    expect(normalizeAssistantLocale("en", "zh-CN")).toBe("en");
    expect(normalizeAssistantLocale("fr", "zh-CN")).toBe("zh-CN");
    expect(normalizeAssistantLocale(undefined, "zh-CN")).toBe("zh-CN");

    expect(
      buildAssistantAvatarDto(
        makeAssistantRow({
          avatarKind: "custom",
          avatarFile: "avatar-1.png",
          updatedAt: 1234,
        }),
      ),
    ).toEqual({
      kind: "custom",
      preset: null,
      url: "/api/assistant/avatar?v=1234",
    });
    expect(
      buildAssistantAvatarDto(
        makeAssistantRow({ avatarKind: "preset", avatarPreset: "orbit" }),
      ),
    ).toEqual({ kind: "preset", preset: "orbit", url: null });
    expect(
      buildAssistantAvatarDto(
        makeAssistantRow({ avatarKind: "preset", avatarPreset: "bogus" }),
      ),
    ).toEqual({ kind: "preset", preset: "phoenix", url: null });

    expect(
      toAssistantProfileDto(
        makeAssistantRow({
          name: "Muse",
          locale: "en",
          avatarKind: "preset",
          avatarPreset: "ember",
          updatedAt: 1234,
        }),
      ),
    ).toEqual({
      name: "Muse",
      locale: "en",
      avatar: { kind: "preset", preset: "ember", url: null },
      updatedAt: new Date(1234).toISOString(),
    });
    expect(
      toAssistantProfileDto(
        makeAssistantRow({ locale: "unsupported", updatedAt: 42 }),
      ).locale,
    ).toBe("zh-CN");
  });

  it("prepares replacements without deleting the old file, commits atomically, rolls back, and reads stored avatars", async () => {
    const temp = await createTempDir("ticket01-v26-avatar");
    const avatarDir = path.join(temp.dir, "assistant");
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01]);
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x02]);
    const pngUrl = `data:image/png;base64,${pngBytes.toString("base64")}`;
    const jpegUrl = `data:image/jpeg;base64,${jpegBytes.toString("base64")}`;
    try {
      mkdirSync(avatarDir, { recursive: true });
      const oldFile = "avatar-old.png";
      writeFileSync(path.join(avatarDir, oldFile), pngBytes);
      const current = makeAssistantRow({
        avatarKind: "custom",
        avatarPreset: "orbit",
        avatarFile: oldFile,
        avatarMimeType: "image/png",
      });

      const prepared = prepareAssistantAvatarUpdate(
        temp.dir,
        current,
        { avatarDataUrl: pngUrl },
        1000,
      );
      expect(prepared.fields).toEqual({
        avatarKind: "custom",
        avatarPreset: "orbit",
        avatarFile: prepared.createdFile,
        avatarMimeType: "image/png",
      });
      expect(prepared.createdFile).toMatch(/^avatar-1000-.+\.png$/);
      expect(prepared.obsoleteFile).toBe(oldFile);
      expect(existsSync(path.join(avatarDir, oldFile))).toBe(true);
      expect(
        existsSync(path.join(avatarDir, prepared.createdFile ?? "")),
      ).toBe(true);

      const presetPrepared = prepareAssistantAvatarUpdate(
        temp.dir,
        current,
        { avatarPreset: "aurora" },
        1001,
      );
      expect(presetPrepared).toEqual({
        fields: {
          avatarKind: "preset",
          avatarPreset: "aurora",
          avatarFile: null,
          avatarMimeType: null,
        },
        createdFile: null,
        obsoleteFile: oldFile,
      });

      const noopPrepared = prepareAssistantAvatarUpdate(
        temp.dir,
        current,
        {},
        1002,
      );
      expect(noopPrepared).toEqual({
        fields: {
          avatarKind: "custom",
          avatarPreset: "orbit",
          avatarFile: oldFile,
          avatarMimeType: "image/png",
        },
        createdFile: null,
        obsoleteFile: null,
      });

      let committedFile: string | null = null;
      const result = applyTransactionalAvatarUpdate(
        temp.dir,
        current,
        { avatarDataUrl: jpegUrl },
        2000,
        (fields) => {
          committedFile = fields.avatarFile;
          expect(
            existsSync(path.join(avatarDir, fields.avatarFile ?? "")),
          ).toBe(true);
          expect(existsSync(path.join(avatarDir, oldFile))).toBe(true);
          return fields.avatarFile ?? "";
        },
      );
      expect(result).toBe(committedFile);
      expect(committedFile).not.toBeNull();
      expect(existsSync(path.join(avatarDir, oldFile))).toBe(false);
      expect(
        existsSync(path.join(avatarDir, committedFile ?? "")),
      ).toBe(true);

      expect(
        readStoredAssistantAvatar(temp.dir, {
          ...current,
          avatarFile: committedFile,
          avatarMimeType: "image/jpeg",
        }),
      ).toEqual({ bytes: jpegBytes, mimeType: "image/jpeg" });
      expect(
        readStoredAssistantAvatar(temp.dir, {
          ...current,
          avatarFile: committedFile,
          avatarMimeType: "image/bmp",
        }),
      ).toEqual({ bytes: jpegBytes, mimeType: "image/png" });
      expect(
        readStoredAssistantAvatar(temp.dir, {
          ...current,
          avatarKind: "preset",
          avatarFile: null,
        }),
      ).toBeNull();
      expect(
        readStoredAssistantAvatar(temp.dir, {
          ...current,
          avatarFile: "missing.png",
        }),
      ).toBeNull();

      const filesBeforeRollback = readdirSync(avatarDir).sort();
      let attemptedFile: string | null = null;
      const commitError = await captureError(() =>
        applyTransactionalAvatarUpdate(
          temp.dir,
          {
            ...current,
            avatarFile: committedFile,
            avatarMimeType: "image/jpeg",
          },
          { avatarDataUrl: pngUrl },
          3000,
          (fields): string => {
            attemptedFile = fields.avatarFile;
            throw new Error("simulated commit failure");
          },
        ),
      );
      expect(commitError).toBeInstanceOf(Error);
      if (commitError instanceof Error) {
        expect(commitError.message).toContain("simulated commit failure");
      }
      expect(attemptedFile).not.toBeNull();
      expect(existsSync(path.join(avatarDir, attemptedFile ?? ""))).toBe(
        false,
      );
      expect(existsSync(path.join(avatarDir, committedFile ?? ""))).toBe(true);
      expect(readdirSync(avatarDir).sort()).toEqual(filesBeforeRollback);

      removeAvatarFile(temp.dir, committedFile);
      expect(existsSync(path.join(avatarDir, committedFile ?? ""))).toBe(
        false,
      );
      removeAvatarFile(temp.dir, null);
      removeAvatarFile(temp.dir, "missing.png");
    } finally {
      await temp.cleanup();
    }
  });
});

describe("Ticket 01 v26 stdio-transport seam", () => {
  it("spawns with merged env, frames chunked stdout lines, ignores malformed lines, answers server requests, and closes cleanly", async () => {
    const script = [
      "const readline = require('node:readline');",
      "const rl = readline.createInterface({ input: process.stdin });",
      "let waitingId = null;",
      "rl.on('line', (line) => {",
      "  const msg = JSON.parse(line);",
      "  if (msg.method === 'initialize') {",
      "    const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { envFlag: process.env.MUSE_STDIO_TEST_FLAG || '', hasPath: Boolean(process.env.PATH), pid: process.pid } });",
      "    const cut = Math.floor(payload.length / 2);",
      "    process.stdout.write(payload.slice(0, cut));",
      "    setTimeout(() => process.stdout.write(payload.slice(cut) + '\\nnot-json\\n\\n'), 10);",
      "    return;",
      "  }",
      "  if (msg.method === 'await-server-ack') {",
      "    waitingId = msg.id;",
      "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 77, method: 'ping', params: {} }) + '\\n');",
      "    return;",
      "  }",
      "  if (msg.id === 77 && msg.result) {",
      "    if (waitingId !== null) {",
      "      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: waitingId, result: { acked: true } }) + '\\n');",
      "      waitingId = null;",
      "    }",
      "  }",
      "  if (msg.method === 'notifications/note') return;",
      "});",
      "rl.on('close', () => process.exit(0));",
      "process.on('SIGTERM', () => process.exit(0));",
    ].join("\n");
    const transport = new StdioTransport({
      command: process.execPath,
      args: ["-e", script],
      env: { MUSE_STDIO_TEST_FLAG: "enabled" },
      timeoutMs: 5_000,
    });
    try {
      await transport.open();
      expect(transport.pid).not.toBeNull();

      const init = await transport.request("initialize", {});
      expect(init).toMatchObject({
        envFlag: "enabled",
        hasPath: true,
        pid: transport.pid,
      });

      await transport.notify("notifications/note", { value: 1 });
      expect(await transport.request("await-server-ack", {}, { timeoutMs: 5_000 })).toEqual({
        acked: true,
      });

      const closed = await transport.request("await-server-ack", {}, { timeoutMs: 5_000 });
      expect(closed).toEqual({ acked: true });

      const pidBeforeClose = transport.pid;
      expect(pidBeforeClose).not.toBeNull();
      await transport.close();
      expect(transport.pid).toBeNull();
      await transport.close();

      const requestAfterClose = await captureError(() =>
        transport.request("initialize"),
      );
      expect(transportErrorCode(requestAfterClose)).toBe("MCP_TRANSPORT_CLOSED");
      const notifyAfterClose = await captureError(() =>
        transport.notify("notifications/note"),
      );
      expect(transportErrorCode(notifyAfterClose)).toBe("MCP_TRANSPORT_CLOSED");
    } finally {
      await transport.close();
    }
  });

  it("surfaces exit details, spawn failures, request timeouts, and post-exit errors", async () => {
    const exitScript = [
      "process.stderr.write('stderr-kaboom');",
      "process.stdin.once('data', () => process.exit(7));",
    ].join("\n");
    const exiting = new StdioTransport({
      command: process.execPath,
      args: ["-e", exitScript],
      timeoutMs: 5_000,
    });
    let exitResolve: (info: ExitInfo) => void = () => undefined;
    const exitPromise = new Promise<ExitInfo>((resolve) => {
      exitResolve = resolve;
    });
    exiting.onExit = (info) => {
      exitResolve(info);
    };
    try {
      await exiting.open();
      const pendingError = await captureError(() => exiting.request("slow", {}));
      expect(transportErrorCode(pendingError)).toBe("MCP_STDIO_EXITED");
      if (pendingError instanceof Error) {
        expect(pendingError.message).toContain("code 7");
        expect(pendingError.message).toContain("stderr-kaboom");
      }
      const exitInfo = await exitPromise;
      expect(exitInfo.code).toBe(7);
      expect(exitInfo.signal).toBeNull();
      expect(exitInfo.detail).toContain("code 7");
      expect(exitInfo.detail).toContain("stderr-kaboom");

      const exitedError = await captureError(() => exiting.request("after-exit"));
      expect(transportErrorCode(exitedError)).toBe("MCP_STDIO_EXITED");
      expect(transportErrorCode(exitedError)).not.toBe("MCP_TRANSPORT_CLOSED");
      await exiting.close();
    } finally {
      await exiting.close();
    }

    const missing = new StdioTransport({
      command: path.join(".cache", "missing-mcp-binary"),
      args: [],
      timeoutMs: 5_000,
    });
    try {
      const spawnError = await captureError(() => missing.open());
      expect(transportErrorCode(spawnError)).toBe("MCP_STDIO_SPAWN_FAILED");
      if (spawnError instanceof Error) {
        expect(spawnError.message).toContain("Unable to start MCP stdio command");
      }
      await missing.close();
    } finally {
      await missing.close();
    }

    const silent = new StdioTransport({
      command: process.execPath,
      args: ["-e", "process.stdin.resume();"],
      timeoutMs: 5_000,
    });
    try {
      await silent.open();
      const timeoutError = await captureError(() =>
        silent.request("never", {}, { timeoutMs: 80 }),
      );
      expect(transportErrorCode(timeoutError)).toBe("MCP_REQUEST_TIMEOUT");
      await silent.close();
    } finally {
      await silent.close();
    }
  });
});
