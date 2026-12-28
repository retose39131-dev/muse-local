import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtifactDto } from "@muse/shared";
import { createControlPlane } from "../src/app.js";
import { ToolExecutionError } from "../src/agent/tools.js";
import { runs, sentinelApprovals, threads } from "../src/db/schema.js";
import { createTempDir, TEST_MASTER_KEY } from "./helpers.js";
import type { ArtifactService } from "../src/artifacts/service.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import {
  ARTIFACT_TOOL_NAMES as workspaceToolNames,
  artifactAction as workspaceArtifactAction,
  normalizeWorkspaceFileName as workspaceNormalizeFileName,
  pickFileNameParam,
  publishWorkspaceArtifact as workspacePublishArtifact,
} from "../src/artifacts/artifact-workspace-publish.js";
import {
  createCreateDocumentTool as writeCreateDocumentTool,
  createCreateSpaceTool as writeCreateSpaceTool,
  createDeleteArtifactTool as writeDeleteArtifactTool,
  createUpdateArtifactTool as writeUpdateArtifactTool,
} from "../src/artifacts/artifact-write-tools.js";
import {
  ARTIFACT_TOOL_NAMES,
  artifactAction,
  createCreateDocumentTool,
  createCreateSpaceTool,
  createDeleteArtifactTool,
  createListArtifactsTool,
  createReadArtifactTool,
  createUpdateArtifactTool,
  normalizeWorkspaceFileName,
  publishWorkspaceArtifact,
} from "../src/artifacts/artifact-tool-helpers.js";
import { normalizeAction } from "../src/sentinel/policy-matching.js";
import {
  createDefaultDecision,
  isBrowserBackgroundTelemetry as helperIsBrowserBackgroundTelemetry,
  isLoopbackIpv4Literal as helperIsLoopbackIpv4Literal,
  isTrustedLoopbackHost as helperIsTrustedLoopbackHost,
  taintedEgressHostFor as helperTaintedEgressHostFor,
  taintedEgressReasonCode as helperTaintedEgressReasonCode,
} from "../src/sentinel/policy-default-helpers.js";
import {
  defaultDecision,
  isBrowserBackgroundTelemetry,
  isLoopbackIpv4Literal,
  isTrustedLoopbackHost,
  taintedEgressHostFor,
  taintedEgressReasonCode,
} from "../src/sentinel/policy-defaults.js";
import type { WebsiteCredentialService } from "../src/credentials/service.js";
import { BROWSER_TOOL_NAMES } from "../src/sandbox/browser-tool-schemas.js";
import {
  browserAction as actionBuilderBrowserAction,
  executeBrowserSnapshot,
} from "../src/sandbox/browser-tool-actions.js";
import {
  executeBrowserInteraction,
  isBrowserInteractionTool,
} from "../src/sandbox/browser-interaction-handlers.js";
import {
  browserAction,
  executeBrowserTool,
} from "../src/sandbox/browser-tool-handlers.js";
import {
  normalizeSimulatedHttpAction,
  runPolicySimulation,
  SIMULATED_TAINT_SOURCES,
} from "../src/sentinel/sentinel-simulator.js";
import {
  hasTaskScopedApprovalGrant,
  taskActionMatches,
} from "../src/sentinel/task-grant-matcher.js";

function sampleArtifact(overrides: Partial<ArtifactDto> = {}): ArtifactDto {
  return {
    id: "art-1",
    title: "Weekly Plan",
    fileName: "plan.md",
    kind: "markdown",
    mimeType: "text/markdown",
    size: 42,
    threadId: "thread-1",
    runId: "run-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeToolContext() {
  return {
    threadId: "thread-1",
    runId: "run-1",
    signal: new AbortController().signal,
  };
}

function makeSandboxStub(
  overrides: Partial<SandboxClientLike> = {},
): SandboxClientLike {
  return {
    isConfigured: () => true,
    writeFile: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as SandboxClientLike;
}

describe("Ticket 03 v16 artifact-tool-helpers decomposition", () => {
  it("re-exports workspace and write-tool symbols with identical references", () => {
    expect(ARTIFACT_TOOL_NAMES).toBe(workspaceToolNames);
    expect(artifactAction).toBe(workspaceArtifactAction);
    expect(normalizeWorkspaceFileName).toBe(workspaceNormalizeFileName);
    expect(publishWorkspaceArtifact).toBe(workspacePublishArtifact);
    expect(createDeleteArtifactTool).toBe(writeDeleteArtifactTool);
    expect(createCreateSpaceTool).toBe(writeCreateSpaceTool);
    expect(createCreateDocumentTool).toBe(writeCreateDocumentTool);
    expect(createUpdateArtifactTool).toBe(writeUpdateArtifactTool);
  });

  it("normalizes workspace file names, picks aliases, and builds actions", () => {
    expect(workspaceArtifactAction("list_artifacts", "read", { q: "x" })).toEqual({
      kind: "tool",
      target: "artifact",
      method: "list_artifacts",
      params: { q: "x" },
      access: "read",
    });
    expect(
      workspaceArtifactAction("create_document", "write", {}, { path: null }),
    ).toEqual({
      kind: "tool",
      target: "artifact",
      method: "create_document",
      path: null,
      params: {},
      access: "write",
    });

    expect(pickFileNameParam({ fileName: "a.md", filename: "b.md" })).toBe("a.md");
    expect(pickFileNameParam({ filename: "b.md" })).toBe("b.md");
    expect(pickFileNameParam({})).toBeNull();

    expect(
      workspaceNormalizeFileName(null, "space-123.html", ".html"),
    ).toBe("space-123.html");
    expect(
      workspaceNormalizeFileName("notes\\weekly", "fallback.md", ".md"),
    ).toBe("notes/weekly.md");
    expect(
      workspaceNormalizeFileName("REPORT.MD", "fallback.md", ".md"),
    ).toBe("REPORT.MD");
    expect(
      workspaceNormalizeFileName("draft.txt", "fallback.md", ".md"),
    ).toBe("draft.txt.md");

    for (const bad of ["../escape.md", "/abs.md", "dir/", ".", "..", "a\0b.md"]) {
      expect(() =>
        workspaceNormalizeFileName(bad, "fallback.md", ".md"),
      ).toThrow(ToolExecutionError);
    }
  });

  it("publishes workspace artifacts and translates sandbox/write failures", async () => {
    const artifact = sampleArtifact();
    const publish = vi.fn(async () => artifact);
    const writeFile = vi.fn(async () => undefined);
    const artifacts = { publish } as unknown as ArtifactService;
    const sandbox = makeSandboxStub({ writeFile });
    const signal = new AbortController().signal;

    const result = await workspacePublishArtifact({
      artifacts,
      sandbox,
      threadId: "thread-1",
      runId: "run-1",
      signal,
      title: "Weekly Plan",
      body: "# Hello",
      rawFileName: "notes\\plan",
      fallbackBase: "doc.md",
      extension: ".md",
      kindLabel: "Document",
    });
    expect(result).toBe(artifact);
    expect(writeFile).toHaveBeenCalledWith("notes/plan.md", "# Hello", { signal });
    expect(publish).toHaveBeenCalledWith({
      path: "notes/plan.md",
      title: "Weekly Plan",
      threadId: "thread-1",
      runId: "run-1",
      signal,
    });

    await expect(
      workspacePublishArtifact({
        artifacts,
        sandbox: makeSandboxStub({ isConfigured: () => false }),
        threadId: "thread-1",
        runId: "run-1",
        signal,
        title: "Space",
        body: "<p>hi</p>",
        rawFileName: null,
        fallbackBase: "space.html",
        extension: ".html",
        kindLabel: "Space",
      }),
    ).rejects.toThrow("SANDBOX_NOT_CONFIGURED: Sandbox is required to create a Space");

    await expect(
      workspacePublishArtifact({
        artifacts: {
          publish: vi.fn(async () => {
            throw new Error("disk full");
          }),
        } as unknown as ArtifactService,
        sandbox: makeSandboxStub(),
        threadId: "thread-1",
        runId: "run-1",
        signal,
        title: "Doc",
        body: "body",
        rawFileName: null,
        fallbackBase: "doc.md",
        extension: ".md",
        kindLabel: "Document",
      }),
    ).rejects.toThrow("disk full");
  });

  it("executes artifact write tools and validates required arguments", async () => {
    const createdSpace = sampleArtifact({ id: "art-s", title: "Demo Space", fileName: "demo.html", kind: "code", mimeType: "text/html" });
    const createdDoc = sampleArtifact({ id: "art-d", title: "Spec Doc" });
    const updatedDoc = sampleArtifact({ id: "art-d", title: "Spec v2" });
    const artifacts = {
      get: vi.fn(() => createdDoc),
      delete: vi.fn(async () => undefined),
      publish: vi.fn(async ({ title }: { title: string }) =>
        title === "Demo Space" ? createdSpace : createdDoc,
      ),
      update: vi.fn(async () => updatedDoc),
    } as unknown as ArtifactService;
    const sandbox = makeSandboxStub();
    const ctx = makeToolContext();

    const spaceTool = writeCreateSpaceTool(artifacts, sandbox);
    expect(spaceTool.buildAction({ title: "Demo Space", html: "<h1>Hi</h1>" })).toMatchObject({
      method: "create_space",
      access: "write",
    });
    expect(spaceTool.describeStep({ title: "Demo Space" }, createdSpace)).toBe(
      "已创建空间「Demo Space」并发布为产物",
    );
    expect(spaceTool.describeStep({ title: "Demo Space" }, undefined)).toBe(
      "创建空间「Demo Space」",
    );
    expect(
      await spaceTool.execute(
        { title: "Demo Space", html: "<h1>Hi</h1>", filename: "demo" },
        ctx,
      ),
    ).toBe(createdSpace);
    await expect(spaceTool.execute({ title: " ", html: "<h1>Hi</h1>" }, ctx)).rejects.toThrow(
      "INVALID_ARGUMENTS",
    );

    const docTool = writeCreateDocumentTool(artifacts, sandbox);
    expect(docTool.buildAction({ title: "Spec Doc", content: "text" })).toMatchObject({
      method: "create_document",
      access: "write",
    });
    expect(docTool.describeStep({ title: "Spec Doc" }, createdDoc)).toBe(
      "已创建文档「Spec Doc」并发布为产物",
    );
    expect(
      await docTool.execute(
        { title: "Spec Doc", content: "text", fileName: "spec.md" },
        ctx,
      ),
    ).toBe(createdDoc);
    await expect(docTool.execute({ title: "Spec Doc", content: "" }, ctx)).rejects.toThrow(
      "INVALID_ARGUMENTS",
    );

    const updateTool = writeUpdateArtifactTool(artifacts);
    expect(updateTool.buildAction({ id: "art-d", title: "Spec v2" })).toMatchObject({
      method: "update_artifact",
      access: "write",
    });
    expect(updateTool.describeStep({}, updatedDoc)).toBe("已更新产物「Spec v2」");
    expect(await updateTool.execute({ id: "art-d", title: "Spec v2" }, ctx)).toBe(
      updatedDoc,
    );
    await expect(updateTool.execute({ title: "No Id" }, ctx)).rejects.toThrow(
      "INVALID_ARGUMENTS: artifactId is required",
    );
    await expect(updateTool.execute({ artifactId: "art-d" }, ctx)).rejects.toThrow(
      "INVALID_ARGUMENTS: title or content is required",
    );

    const deleteTool = writeDeleteArtifactTool(artifacts);
    expect(deleteTool.buildAction({ id: "art-d" })).toMatchObject({
      method: "delete_artifact",
      access: "write",
    });
    expect(await deleteTool.execute({ id: "art-d" }, ctx)).toEqual({
      deleted: true,
      artifactId: "art-d",
      id: "art-d",
      title: "Spec Doc",
      summary: "已删除产物「Spec Doc」",
    });
    expect(deleteTool.describeStep({}, { title: "Spec Doc" })).toBe(
      "已删除产物「Spec Doc」",
    );
    await expect(deleteTool.execute({}, ctx)).rejects.toThrow(
      "INVALID_ARGUMENTS: artifactId is required",
    );
  });

  it("keeps list and read artifact tools working through the facade", async () => {
    const doc = sampleArtifact();
    const bin = sampleArtifact({ id: "art-b", title: "Photo", fileName: "photo.png", kind: "image", mimeType: "image/png" });
    const list = vi.fn(() => [doc]);
    const readContent = vi.fn(async (id: string) =>
      id === "art-b"
        ? { artifact: bin, bytes: Buffer.from([1, 2, 3]) }
        : { artifact: doc, bytes: Buffer.from("abcdefghij") },
    );
    const artifacts = { list, readContent } as unknown as ArtifactService;
    const ctx = makeToolContext();

    const listTool = createListArtifactsTool(artifacts);
    const listResult = await listTool.execute(
      { kind: "markdown", query: "Weekly", threadId: " thread-1 " },
      ctx,
    );
    expect(list).toHaveBeenCalledWith({
      kind: "markdown",
      q: "Weekly",
      threadId: "thread-1",
    });
    expect(listResult).toEqual({
      artifacts: [doc],
      count: 1,
      summary: "找到 1 个产物",
    });
    expect(listTool.describeStep({}, listResult)).toBe("找到 1 个产物");
    await expect(listTool.execute({ kind: "unknown_kind" }, ctx)).rejects.toThrow(
      "INVALID_ARTIFACT_KIND",
    );

    const readTool = createReadArtifactTool(artifacts);
    const truncated = await readTool.execute({ artifactId: "art-1", maxChars: 4 }, ctx);
    expect(truncated).toMatchObject({
      content: "abcd",
      text: "abcd",
      isBinary: false,
      truncated: true,
      summary: "读取产物「Weekly Plan」（内容已截断）",
    });
    const full = await readTool.execute({ id: "art-1", maxChars: 100 }, ctx);
    expect(full).toMatchObject({
      content: "abcdefghij",
      isBinary: false,
      truncated: false,
    });
    const binary = await readTool.execute({ artifactId: "art-b" }, ctx);
    expect(binary).toMatchObject({
      content: null,
      text: null,
      isBinary: true,
      truncated: false,
    });
    await expect(readTool.execute({}, ctx)).rejects.toThrow(
      "INVALID_ARGUMENTS: artifactId is required",
    );
  });
});

describe("Ticket 03 v16 policy-defaults decomposition", () => {
  it("re-exports policy default helper symbols with identical references", () => {
    expect(isBrowserBackgroundTelemetry).toBe(helperIsBrowserBackgroundTelemetry);
    expect(isLoopbackIpv4Literal).toBe(helperIsLoopbackIpv4Literal);
    expect(isTrustedLoopbackHost).toBe(helperIsTrustedLoopbackHost);
    expect(taintedEgressReasonCode).toBe(helperTaintedEgressReasonCode);
    expect(taintedEgressHostFor).toBe(helperTaintedEgressHostFor);
  });

  it("creates structured default decisions preserving optional reasonParams", () => {
    const withoutParams = createDefaultDecision("allow", "sandbox_tools_allowed");
    expect(withoutParams).toEqual({
      effect: "allow",
      source: "default",
      policyId: null,
      policyName: null,
      reason: "Default: Sandbox workspace tools are allowed",
      reasonCode: "sandbox_tools_allowed",
    });
    expect("reasonParams" in withoutParams).toBe(false);

    const withParams = createDefaultDecision("allow", "builtin_tools_allowed", {
      target: "memory",
    });
    expect(withParams.reasonParams).toEqual({ target: "memory" });
  });

  it("validates strict IPv4 loopback literals and trusted loopback hosts", () => {
    expect(helperIsLoopbackIpv4Literal("127.0.0.1")).toBe(true);
    expect(helperIsLoopbackIpv4Literal("127.255.255.254")).toBe(true);
    for (const invalid of [
      "127.0.0.1.evil.com",
      "127.evil.com",
      "128.0.0.1",
      "127.00.0.1",
      "127.0.0.256",
      "127.0.0",
    ]) {
      expect(helperIsLoopbackIpv4Literal(invalid)).toBe(false);
    }

    for (const loopback of [
      "localhost",
      "api.localhost",
      "::1",
      "[::1]",
      "0:0:0:0:0:0:0:1",
      "127.0.0.1",
    ]) {
      expect(helperIsTrustedLoopbackHost(loopback)).toBe(true);
    }
    for (const remote of ["example.com", "127.0.0.1.evil.com", "notlocalhost"]) {
      expect(helperIsTrustedLoopbackHost(remote)).toBe(false);
    }
  });

  it("detects browser background telemetry across nested and array headers", () => {
    const nested = normalizeAction({
      kind: "http",
      target: "telemetry.example.com",
      method: "POST",
      client: "browser",
      params: {
        headers: {
          "Sec-Fetch-Mode": ["no-cors"],
          "Sec-Fetch-Dest": "empty",
          "Sec-Fetch-Site": "same-origin",
        },
      },
    });
    expect(helperIsBrowserBackgroundTelemetry(nested)).toBe(true);

    const direct = normalizeAction({
      kind: "http",
      target: "telemetry.example.com",
      method: "POST",
      client: "browser",
      params: {
        "sec-fetch-mode": "no-cors",
        "sec-fetch-dest": "empty",
        "sec-fetch-site": "none",
      },
    });
    expect(helperIsBrowserBackgroundTelemetry(direct)).toBe(true);

    expect(
      helperIsBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "telemetry.example.com",
          method: "GET",
          client: "browser",
          params: {
            "sec-fetch-mode": "no-cors",
            "sec-fetch-dest": "empty",
            "sec-fetch-site": "same-site",
          },
        }),
      ),
    ).toBe(false);
    expect(
      helperIsBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "telemetry.example.com",
          method: "POST",
          client: "browser",
          params: {
            "sec-fetch-mode": "no-cors",
            "sec-fetch-dest": "empty",
            "sec-fetch-site": "cross-site",
          },
        }),
      ),
    ).toBe(false);
    expect(
      helperIsBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "telemetry.example.com",
          method: "POST",
          client: "script",
          params: {
            "sec-fetch-mode": "no-cors",
            "sec-fetch-dest": "empty",
            "sec-fetch-site": "same-origin",
          },
        }),
      ),
    ).toBe(false);
  });

  it("keeps tainted egress reason codes fail-safe and computes target hosts", () => {
    expect(helperTaintedEgressReasonCode(["prompt_injection_detected"])).toBe(
      "prompt_injection_egress_requires_approval",
    );
    expect(helperTaintedEgressReasonCode([])).toBe(
      "tainted_egress_requires_approval",
    );
    expect(helperTaintedEgressReasonCode(undefined)).toBe(
      "tainted_egress_requires_approval",
    );
    expect(
      helperTaintedEgressReasonCode([
        "prompt_injection_detected",
        "private_memory",
      ]),
    ).toBe("tainted_egress_requires_approval");
    expect(helperTaintedEgressReasonCode(["unknown_source"])).toBe(
      "tainted_egress_requires_approval",
    );

    expect(
      helperTaintedEgressHostFor(
        normalizeAction({ kind: "http", target: "api.example.com", method: "GET" }),
      ),
    ).toBe("api.example.com");
    expect(
      helperTaintedEgressHostFor(
        normalizeAction({
          kind: "tool",
          target: "browser",
          method: "browser_navigate",
          params: { url: "https://example.com/page" },
        }),
      ),
    ).toBe("example.com");
    expect(
      helperTaintedEgressHostFor(
        normalizeAction({
          kind: "tool",
          target: "browser",
          method: "browser_navigate",
          params: { url: "http://127.0.0.1:3000/" },
        }),
      ),
    ).toBeNull();
    expect(
      helperTaintedEgressHostFor(
        normalizeAction({
          kind: "tool",
          target: "browser",
          method: "browser_navigate",
          params: { url: "http://localhost:3000/" },
        }),
      ),
    ).toBeNull();
    expect(
      helperTaintedEgressHostFor(
        normalizeAction({
          kind: "tool",
          target: "browser",
          method: "browser_navigate",
          params: { url: "http://[::1]:3000/" },
        }),
      ),
    ).toBeNull();
    expect(
      helperTaintedEgressHostFor(
        normalizeAction({
          kind: "tool",
          target: "browser",
          method: "browser_navigate",
          params: { url: "https://127.0.0.1.evil.com/" },
        }),
      ),
    ).toBe("127.0.0.1.evil.com");
    expect(
      helperTaintedEgressHostFor(
        normalizeAction({
          kind: "tool",
          target: "memory",
          method: "read_memory",
          access: "read",
        }),
      ),
    ).toBeNull();
  });

  it("evaluates connector, http, and tool default decisions", () => {
    expect(
      defaultDecision(
        normalizeAction({
          kind: "connector",
          target: "gmail",
          method: "list",
          access: "read",
        }),
        { connectorPreset: "always" },
      ),
    ).toMatchObject({ effect: "ask", reasonCode: "connector_preset_always_ask" });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "connector",
          target: "gmail",
          method: "list",
          access: "read",
        }),
        { connectorDefaultEffect: () => "deny" },
      ),
    ).toMatchObject({
      effect: "deny",
      reasonCode: "connector_permission_effect",
      reasonParams: { connector: "gmail", access: "read", effect: "deny" },
    });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "connector",
          target: "gmail",
          method: "list",
          access: "read",
        }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "connector_read_allowed" });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "connector",
          target: "gmail",
          method: "send",
          access: "write",
        }),
        {},
      ),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "connector_write_requires_approval",
    });

    expect(
      defaultDecision(
        normalizeAction({ kind: "http", target: "example.com", method: "GET" }),
        { networkPreset: "always" },
      ),
    ).toMatchObject({ effect: "ask", reasonCode: "network_preset_always_ask" });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "http",
          target: "api.tavily.com",
          method: "POST",
          params: { operation: "web_search" },
        }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "web_search_allowed" });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "http",
          target: "example.com",
          method: "CONNECT",
          client: "script",
        }),
        {},
      ),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "script_connect_requires_approval",
    });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "http",
          target: "example.com",
          method: "CONNECT",
          client: "browser",
        }),
        {},
      ),
    ).toMatchObject({
      effect: "allow",
      reasonCode: "passthrough_connect_allowed",
    });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "http",
          target: "example.com",
          method: "GET",
          client: "script",
        }),
        {},
      ),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "script_http_requires_approval",
    });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "http",
          target: "example.com",
          method: "HEAD",
          client: "browser",
        }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "public_web_get_allowed" });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "http",
          target: "telemetry.example.com",
          method: "POST",
          client: "browser",
          params: {
            "sec-fetch-mode": "no-cors",
            "sec-fetch-dest": "empty",
            "sec-fetch-site": "same-origin",
          },
        }),
        {},
      ),
    ).toMatchObject({
      effect: "allow",
      reasonCode: "browser_telemetry_allowed",
    });

    expect(
      defaultDecision(
        normalizeAction({
          kind: "http",
          target: "api.example.com",
          method: "POST",
          client: "browser",
        }),
        {},
      ),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "http_write_requires_approval",
    });

    expect(
      defaultDecision(
        normalizeAction({ kind: "tool", target: "sandbox", method: "exec" }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "sandbox_tools_allowed" });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "tool",
          target: "browser",
          method: "browser_navigate",
        }),
        { browserPermission: () => "ask" },
      ),
    ).toMatchObject({ effect: "ask", reasonCode: "browser_permission_effect" });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "tool",
          target: "browser",
          method: "browser_read",
        }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "browser_tools_allowed" });
    expect(
      defaultDecision(
        normalizeAction({ kind: "tool", target: "routine", method: "list" }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "routine_tools_allowed" });
    for (const target of [
      "thread",
      "memory",
      "goal",
      "feed",
      "idea",
      "artifact",
      "agent",
    ]) {
      expect(
        defaultDecision(
          normalizeAction({ kind: "tool", target, method: "op" }),
          {},
        ),
      ).toMatchObject({
        effect: "allow",
        reasonCode: "builtin_tools_allowed",
        reasonParams: { target },
      });
    }
    expect(
      defaultDecision(
        normalizeAction({
          kind: "tool",
          target: "system_file",
          method: "read_system_file",
          access: "read",
        }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "system_file_read_allowed" });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "tool",
          target: "system_file",
          method: "write_system_file",
          access: "write",
          params: { path: "SOUL.md" },
        }),
        {},
      ),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "protected_system_file_requires_approval",
    });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "tool",
          target: "system_file",
          method: "write_system_file",
          access: "write",
          params: { path: "NOTES.md" },
        }),
        {},
      ),
    ).toMatchObject({
      effect: "allow",
      reasonCode: "system_file_update_allowed",
    });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "tool",
          target: "custom_plugin",
          method: "inspect",
          access: "read",
        }),
        {},
      ),
    ).toMatchObject({ effect: "allow", reasonCode: "read_only_tool_allowed" });
    expect(
      defaultDecision(
        normalizeAction({
          kind: "tool",
          target: "custom_plugin",
          method: "mutate",
          access: "write",
        }),
        {},
      ),
    ).toMatchObject({ effect: "ask", reasonCode: "tool_requires_approval" });
  });
});

describe("Ticket 03 v16 browser-tool-handlers decomposition", () => {
  const sampleSnapshot = (url = "https://app.example.com/login") => ({
    url,
    title: "Login",
    text: "Enter credentials",
    refs: [],
    tabs: [],
  });

  const makeCtx = () => ({
    runId: "run-1",
    signal: new AbortController().signal,
  });

  it("re-exports browserAction and builds read/write/credential actions", () => {
    expect(browserAction).toBe(actionBuilderBrowserAction);
    for (const readTool of [
      BROWSER_TOOL_NAMES.read,
      BROWSER_TOOL_NAMES.snapshot,
      BROWSER_TOOL_NAMES.screenshot,
      BROWSER_TOOL_NAMES.listCredentials,
    ]) {
      expect(browserAction(readTool, {})).toMatchObject({
        kind: "tool",
        target: "browser",
        method: readTool,
        access: "read",
      });
    }
    expect(
      browserAction(BROWSER_TOOL_NAMES.navigate, { url: "https://example.com" }),
    ).toMatchObject({
      method: BROWSER_TOOL_NAMES.navigate,
      path: "https://example.com",
      access: "write",
    });

    const credentials = {
      getSummary: vi.fn((id: string) =>
        id === "cred-1"
          ? {
              id: "cred-1",
              name: "Example",
              url: "https://app.example.com/login",
              host: "app.example.com",
              username: "alice",
            }
          : null,
      ),
    } as unknown as WebsiteCredentialService;

    expect(
      browserAction(
        BROWSER_TOOL_NAMES.fillCredential,
        { credentialId: " cred-1 " },
        credentials,
      ),
    ).toEqual({
      kind: "tool",
      target: "browser",
      method: BROWSER_TOOL_NAMES.fillCredential,
      path: "cred-1",
      params: {
        credentialId: " cred-1 ",
        url: "https://app.example.com/login",
        credentialName: "Example",
        credentialHost: "app.example.com",
        username: "alice",
      },
      access: "write",
    });
    expect(
      browserAction(
        BROWSER_TOOL_NAMES.fillCredential,
        { credentialId: "missing" },
        credentials,
      ),
    ).toMatchObject({
      method: BROWSER_TOOL_NAMES.fillCredential,
      path: null,
      access: "write",
    });
  });

  it("notifies state and wraps errors inside executeBrowserSnapshot", async () => {
    const notifyState = vi.fn(async () => undefined);
    const out = await executeBrowserSnapshot(
      async () => sampleSnapshot("https://example.com"),
      notifyState,
    );
    expect(notifyState).toHaveBeenCalledTimes(1);
    expect(out).toContain("https://example.com");

    await expect(
      executeBrowserSnapshot(async () => {
        throw new Error("boom");
      }, notifyState),
    ).rejects.toThrow(ToolExecutionError);
  });

  it("routes interaction tools cleanly and enforces credential host and redaction checks", async () => {
    expect(isBrowserInteractionTool(BROWSER_TOOL_NAMES.click)).toBe(true);
    expect(isBrowserInteractionTool(BROWSER_TOOL_NAMES.fillCredential)).toBe(true);
    expect(isBrowserInteractionTool(BROWSER_TOOL_NAMES.navigate)).toBe(false);

    const notifyState = vi.fn(async () => undefined);
    const browserClick = vi.fn(async () => sampleSnapshot());
    const browserFill = vi.fn(async () => sampleSnapshot());
    const browserScroll = vi.fn(async () => sampleSnapshot());
    const browserWait = vi.fn(async () => sampleSnapshot());
    const browserKeyboard = vi.fn(async () => sampleSnapshot());
    const browserRead = vi.fn(async () => sampleSnapshot("https://app.example.com/login"));
    const sandbox = {
      browserClick,
      browserFill,
      browserScroll,
      browserWait,
      browserKeyboard,
      browserRead,
    } as unknown as SandboxClientLike;
    const ctx = makeCtx();

    await executeBrowserInteraction(
      BROWSER_TOOL_NAMES.click,
      { ref: "[ref=e2]", timeoutMs: 1000 },
      ctx,
      { sandbox, notifyState },
    );
    expect(browserClick).toHaveBeenCalledWith(
      "run-1",
      { ref: "e2" },
      { timeoutMs: 1000, signal: ctx.signal },
    );

    await executeBrowserInteraction(
      BROWSER_TOOL_NAMES.fill,
      { ref: "[ref=e3]", value: "hello", submit: true },
      ctx,
      { sandbox, notifyState },
    );
    expect(browserFill).toHaveBeenCalledWith(
      "run-1",
      { ref: "e3", value: "hello", submit: true, timeoutMs: undefined },
      { signal: ctx.signal },
    );

    await executeBrowserInteraction(
      BROWSER_TOOL_NAMES.scroll,
      { deltaY: 200 },
      ctx,
      { sandbox, notifyState },
    );
    expect(browserScroll).toHaveBeenCalledWith(
      "run-1",
      { deltaY: 200 },
      { signal: ctx.signal },
    );

    await executeBrowserInteraction(
      BROWSER_TOOL_NAMES.wait,
      { ms: 50 },
      ctx,
      { sandbox, notifyState },
    );
    expect(browserWait).toHaveBeenCalledWith(
      "run-1",
      { ms: 50 },
      { signal: ctx.signal },
    );

    await executeBrowserInteraction(
      BROWSER_TOOL_NAMES.keyboard,
      { key: "Enter" },
      ctx,
      { sandbox, notifyState },
    );
    expect(browserKeyboard).toHaveBeenCalledWith(
      "run-1",
      { key: "Enter" },
      { signal: ctx.signal },
    );

    expect(
      await executeBrowserInteraction(
        BROWSER_TOOL_NAMES.listCredentials,
        {},
        ctx,
        { sandbox, notifyState },
      ),
    ).toBe(JSON.stringify({ credentials: [] }));

    const secret = "s3cr3t-pass!";
    const credentials = {
      listSummaries: vi.fn(() => [{ id: "cred-1", host: "app.example.com" }]),
      getWebsiteCredentialWithPassword: vi.fn((id: string) => {
        if (id !== "cred-1") throw new Error("missing");
        return {
          summary: { name: "App", host: "app.example.com", username: "alice" },
          password: secret,
        };
      }),
    } as unknown as WebsiteCredentialService;

    expect(
      await executeBrowserInteraction(
        BROWSER_TOOL_NAMES.listCredentials,
        {},
        ctx,
        { sandbox, credentials, notifyState },
      ),
    ).toContain("cred-1");

    await expect(
      executeBrowserInteraction(
        BROWSER_TOOL_NAMES.fillCredential,
        {
          credentialId: "cred-1",
          usernameSelector: "#u",
          passwordSelector: "#p",
        },
        ctx,
        { sandbox, notifyState },
      ),
    ).rejects.toThrow("CREDENTIAL_SERVICE_UNAVAILABLE");

    await expect(
      executeBrowserInteraction(
        BROWSER_TOOL_NAMES.fillCredential,
        {
          credentialId: "unknown",
          usernameSelector: "#u",
          passwordSelector: "#p",
        },
        ctx,
        { sandbox, credentials, notifyState },
      ),
    ).rejects.toThrow("CREDENTIAL_NOT_FOUND");

    browserFill.mockClear();
    browserRead.mockResolvedValueOnce(sampleSnapshot("https://evil.example.net/login"));
    await expect(
      executeBrowserInteraction(
        BROWSER_TOOL_NAMES.fillCredential,
        {
          credentialId: "cred-1",
          usernameSelector: "#u",
          passwordSelector: "#p",
        },
        ctx,
        { sandbox, credentials, notifyState },
      ),
    ).rejects.toThrow("CREDENTIAL_HOST_MISMATCH");
    expect(browserFill).not.toHaveBeenCalled();

    browserFill.mockClear();
    browserRead.mockResolvedValueOnce(sampleSnapshot("https://app.example.com/login"));
    await executeBrowserTool(
      BROWSER_TOOL_NAMES.fillCredential,
      {
        credentialId: "cred-1",
        usernameSelector: "#u",
        passwordSelector: "#p",
        submit: true,
      },
      ctx,
      { sandbox, credentials, notifyState },
    );
    expect(browserFill).toHaveBeenNthCalledWith(
      1,
      "run-1",
      { selector: "#u", value: "alice", timeoutMs: undefined },
      { signal: ctx.signal },
    );
    expect(browserFill).toHaveBeenNthCalledWith(
      2,
      "run-1",
      { selector: "#p", value: secret, submit: true, timeoutMs: undefined },
      { signal: ctx.signal },
    );

    browserRead.mockResolvedValueOnce(sampleSnapshot("https://app.example.com/login"));
    browserFill
      .mockResolvedValueOnce(sampleSnapshot())
      .mockRejectedValueOnce(new Error(`failed filling ${secret} in #p`));
    await expect(
      executeBrowserTool(
        BROWSER_TOOL_NAMES.fillCredential,
        {
          credentialId: "cred-1",
          usernameSelector: "#u",
          passwordSelector: "#p",
        },
        ctx,
        { sandbox, credentials, notifyState },
      ),
    ).rejects.toThrow("failed filling [redacted] in #p");
  });

  it("executes navigate, read, snapshot fallback, back, tabs, screenshot, and rejects unknown tools", async () => {
    const notifyState = vi.fn(async () => undefined);
    const browserNavigate = vi.fn(async () => sampleSnapshot("https://example.com"));
    const browserRead = vi.fn(async () => sampleSnapshot("https://example.com/read"));
    const browserSnapshot = vi.fn(async () => sampleSnapshot("https://example.com/snap"));
    const browserBack = vi.fn(async () => sampleSnapshot("https://example.com/back"));
    const browserTabs = vi.fn(async () => ({ tabs: [] }));
    const browserScreenshot = vi.fn(async () => ({ path: "out.png", mimeType: "image/png" }));
    const sandbox = {
      browserNavigate,
      browserRead,
      browserSnapshot,
      browserBack,
      browserTabs,
      browserScreenshot,
    } as unknown as SandboxClientLike;
    const ctx = makeCtx();

    expect(
      await executeBrowserTool(
        BROWSER_TOOL_NAMES.navigate,
        { url: "https://example.com" },
        ctx,
        { sandbox, notifyState },
      ),
    ).toContain("https://example.com");
    expect(
      await executeBrowserTool(BROWSER_TOOL_NAMES.read, {}, ctx, {
        sandbox,
        notifyState,
      }),
    ).toContain("https://example.com/read");
    expect(
      await executeBrowserTool(BROWSER_TOOL_NAMES.snapshot, {}, ctx, {
        sandbox,
        notifyState,
      }),
    ).toContain("https://example.com/snap");
    expect(
      await executeBrowserTool(BROWSER_TOOL_NAMES.snapshot, {}, ctx, {
        sandbox: { browserRead } as unknown as SandboxClientLike,
        notifyState,
      }),
    ).toContain("https://example.com/read");
    expect(
      await executeBrowserTool(BROWSER_TOOL_NAMES.back, { timeoutMs: 2000 }, ctx, {
        sandbox,
        notifyState,
      }),
    ).toContain("https://example.com/back");
    expect(
      await executeBrowserTool(
        BROWSER_TOOL_NAMES.tabs,
        { action: "list" },
        ctx,
        { sandbox, notifyState },
      ),
    ).toBe(JSON.stringify({ tabs: [] }, null, 2));
    expect(
      await executeBrowserTool(
        BROWSER_TOOL_NAMES.screenshot,
        { path: "out.png" },
        ctx,
        { sandbox, notifyState },
      ),
    ).toContain("out.png");
    await expect(
      executeBrowserTool("unknown_browser_tool" as never, {}, ctx, {
        sandbox,
        notifyState,
      }),
    ).rejects.toThrow("BROWSER_UNAVAILABLE: Unknown browser tool");
  });
});

describe("Ticket 03 v16 sentinel service decomposition", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("normalizes simulated HTTP actions and runs zero-side-effect simulations", () => {
    expect(SIMULATED_TAINT_SOURCES).toEqual({
      none: [],
      sensitive_data: ["private_memory"],
      prompt_injection: ["prompt_injection_detected"],
    });
    expect(normalizeSimulatedHttpAction("example.com", null)).toEqual({
      target: "example.com",
      path: null,
    });
    expect(normalizeSimulatedHttpAction("example.com", "/api")).toEqual({
      target: "example.com",
      path: "/api",
    });
    expect(
      normalizeSimulatedHttpAction("https://Example.COM:8443/v1/items", null),
    ).toEqual({
      target: "example.com",
      path: "/v1/items",
    });
    expect(
      normalizeSimulatedHttpAction("https://Example.COM:8443/v1/items", "/"),
    ).toEqual({
      target: "example.com",
      path: "/v1/items",
    });
    expect(
      normalizeSimulatedHttpAction(
        "https://Example.COM:8443/v1/items",
        "/override",
      ),
    ).toEqual({
      target: "example.com",
      path: "/override",
    });
    expect(
      normalizeSimulatedHttpAction("api.example.com/v2/users", null),
    ).toEqual({
      target: "api.example.com",
      path: "/v2/users",
    });
    expect(normalizeSimulatedHttpAction("http://[::invalid", "/x")).toEqual({
      target: "http://[::invalid",
      path: "/x",
    });

    const evaluateWithResolvedTaint = vi.fn(() =>
      createDefaultDecision("ask", "tainted_egress_requires_approval", {
        host: "example.com",
      }),
    );
    const persistedEmpty = runPolicySimulation(
      {
        actionKind: "tool",
        target: "browser",
        method: "browser_navigate",
        path: "https://example.com/report",
        runId: "run-persisted",
        taintMode: "prompt_injection",
      },
      {
        getPersistedTaintSources: () => [],
        evaluateWithResolvedTaint,
      },
    );
    expect(persistedEmpty.taintContext).toEqual({
      runTainted: true,
      taintMode: "prompt_injection",
      sources: ["prompt_injection_detected"],
    });
    expect(evaluateWithResolvedTaint).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "tool",
        target: "browser",
        method: "browser_navigate",
        path: "https://example.com/report",
        params: { url: "https://example.com/report" },
      }),
      {
        runId: "run-persisted",
        runTainted: true,
        runTaintSources: ["prompt_injection_detected"],
      },
    );

    const existingUrlKept = runPolicySimulation(
      {
        actionKind: "tool",
        target: "browser",
        method: "browser_navigate",
        path: "https://other.example.com/",
        params: { url: "https://kept.example.com/" },
        taintMode: "sensitive_data",
      },
      {
        getPersistedTaintSources: () => null,
        evaluateWithResolvedTaint,
      },
    );
    expect(existingUrlKept.taintContext.sources).toEqual(["private_memory"]);
    expect(evaluateWithResolvedTaint).toHaveBeenLastCalledWith(
      expect.objectContaining({
        params: { url: "https://kept.example.com/" },
      }),
      expect.objectContaining({ runTainted: true }),
    );

    const merged = runPolicySimulation(
      {
        actionKind: "http",
        target: "https://API.example.com/v1/send",
        method: "POST",
        runId: "run-1",
        taintMode: "sensitive_data",
      },
      {
        getPersistedTaintSources: () => ["email_content", "private_memory"],
        evaluateWithResolvedTaint,
      },
    );
    expect(merged.normalizedAction).toMatchObject({
      kind: "http",
      target: "api.example.com",
      host: "api.example.com",
      path: "/v1/send",
    });
    expect(merged.taintContext).toEqual({
      runTainted: true,
      taintMode: "sensitive_data",
      sources: ["email_content", "private_memory"],
    });
  });

  it("matches task-scoped approval grants including legacy and edited parameters", async () => {
    expect(
      taskActionMatches(
        normalizeAction({
          kind: "http",
          target: "api.example.com",
          method: "POST",
          path: "/v1",
        }),
        normalizeAction({
          kind: "http",
          target: "API.example.com",
          method: "post",
          path: "/v1",
        }),
      ),
    ).toBe(true);
    expect(
      taskActionMatches(
        normalizeAction({
          kind: "http",
          target: "api.example.com",
          method: "POST",
          path: "/v1",
        }),
        normalizeAction({
          kind: "http",
          target: "api.example.com",
          method: "POST",
          path: "/v2",
        }),
      ),
    ).toBe(false);
    expect(
      taskActionMatches(
        normalizeAction({
          kind: "tool",
          target: "system_file",
          method: "write_system_file",
          params: { path: "SOUL.md" },
        }),
        normalizeAction({
          kind: "tool",
          target: "system_file",
          method: "write_system_file",
          params: { path: "USER.md" },
        }),
      ),
    ).toBe(false);

    const temp = await createTempDir("v16-task-grants");
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      approvalSweepIntervalMs: 0,
    });
    cleanups.push(async () => {
      cp.close();
      await temp.cleanup();
    });

    const db = cp.sentinel.dbHandle;
    const now = Date.UTC(2026, 0, 1);
    const future = Date.UTC(2099, 0, 1);
    db.insert(threads)
      .values({
        id: "thread-1",
        kind: "main",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(runs)
      .values([
        {
          id: "run-a",
          threadId: "thread-1",
          status: "running",
          createdAt: now,
        },
        {
          id: "run-b",
          threadId: "thread-1",
          status: "running",
          createdAt: now,
        },
      ])
      .run();
    db.insert(sentinelApprovals)
      .values([
        {
          id: "apr-task",
          runId: "run-a",
          threadId: "thread-1",
          toolName: "http_request",
          actionKind: "http",
          target: "api.example.com",
          method: "POST",
          path: "/send",
          params: JSON.stringify({}),
          status: "approved",
          decisionScope: "task",
          remember: false,
          createdAt: now,
          expiresAt: future,
        },
        {
          id: "apr-legacy",
          runId: "run-a",
          threadId: "thread-1",
          toolName: "http_request",
          actionKind: "http",
          target: "legacy.example.com",
          method: "POST",
          path: "/hook",
          params: JSON.stringify({}),
          status: "approved",
          decisionScope: null,
          remember: true,
          policyId: null,
          createdAt: now,
          expiresAt: future,
        },
        {
          id: "apr-edited-tool",
          runId: "run-a",
          threadId: "thread-1",
          toolName: "write_system_file",
          actionKind: "tool",
          target: "system_file",
          method: "write_system_file",
          path: "SOUL.md",
          params: JSON.stringify({ path: "SOUL.md" }),
          editedParams: JSON.stringify({ path: "NOTES.md" }),
          status: "edited",
          decisionScope: "task",
          remember: false,
          createdAt: now,
          expiresAt: future,
        },
        {
          id: "apr-edited-http",
          runId: "run-a",
          threadId: "thread-1",
          toolName: "http_request",
          actionKind: "http",
          target: "old.example.com",
          method: "POST",
          path: "/old",
          params: JSON.stringify({ url: "https://old.example.com/old", method: "POST" }),
          editedParams: JSON.stringify({
            url: "https://new.example.com/new",
            method: "PUT",
          }),
          status: "edited",
          decisionScope: "task",
          remember: false,
          createdAt: now,
          expiresAt: future,
        },
      ])
      .run();

    expect(
      hasTaskScopedApprovalGrant(db, "run-a", {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/send",
      }),
    ).toBe(true);
    expect(
      hasTaskScopedApprovalGrant(db, "run-b", {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/send",
      }),
    ).toBe(false);
    expect(
      hasTaskScopedApprovalGrant(db, "run-a", {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/other",
      }),
    ).toBe(false);
    expect(
      hasTaskScopedApprovalGrant(db, "run-a", {
        kind: "http",
        target: "legacy.example.com",
        method: "POST",
        path: "/hook",
      }),
    ).toBe(true);

    expect(
      hasTaskScopedApprovalGrant(db, "run-a", {
        kind: "tool",
        target: "system_file",
        method: "write_system_file",
        params: { path: "NOTES.md" },
      }),
    ).toBe(true);
    expect(
      hasTaskScopedApprovalGrant(db, "run-a", {
        kind: "tool",
        target: "system_file",
        method: "write_system_file",
        params: { path: "SOUL.md" },
      }),
    ).toBe(false);

    expect(
      hasTaskScopedApprovalGrant(db, "run-a", {
        kind: "http",
        target: "new.example.com",
        method: "PUT",
        path: "/new",
      }),
    ).toBe(true);
    expect(
      hasTaskScopedApprovalGrant(db, "run-a", {
        kind: "http",
        target: "old.example.com",
        method: "POST",
        path: "/old",
      }),
    ).toBe(false);

    cp.sentinel.policies.create({
      name: "Deny send",
      effect: "deny",
      host: "api.example.com",
      method: "POST",
      path: "/send",
      priority: 100,
    });
    expect(
      cp.sentinel.evaluate(
        {
          kind: "http",
          target: "api.example.com",
          method: "POST",
          path: "/send",
        },
        { runId: "run-a" },
      ),
    ).toMatchObject({ effect: "deny", reasonCode: "rule_deny_matched" });
  });
});

describe("Ticket 03 v16 decomposed control-plane import graph", () => {
  it("keeps extracted control-plane modules wired without circular ESM imports", () => {
    const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
    const srcRoot = fileURLToPath(new URL("../src", import.meta.url));
    const requiredModules = [
      "artifacts/artifact-workspace-publish.ts",
      "artifacts/artifact-write-tools.ts",
      "sentinel/policy-default-helpers.ts",
      "sandbox/browser-tool-actions.ts",
      "sandbox/browser-interaction-handlers.ts",
      "sentinel/sentinel-simulator.ts",
      "sentinel/task-grant-matcher.ts",
    ];
    for (const relativePath of requiredModules) {
      expect(
        existsSync(path.join(srcRoot, relativePath)),
        `missing extracted module ${relativePath}`,
      ).toBe(true);
    }

    const wiring: Array<[string, string]> = [
      ["artifacts/artifact-tool-helpers.ts", "artifact-workspace-publish"],
      ["artifacts/artifact-tool-helpers.ts", "artifact-write-tools"],
      ["sentinel/policy-defaults.ts", "policy-default-helpers"],
      ["sandbox/browser-tool-handlers.ts", "browser-tool-actions"],
      ["sandbox/browser-tool-handlers.ts", "browser-interaction-handlers"],
      ["sentinel/service.ts", "sentinel-simulator"],
      ["sentinel/service.ts", "task-grant-matcher"],
    ];
    for (const [target, leaf] of wiring) {
      const source = readFileSync(path.join(srcRoot, target), "utf8");
      expect(source).toMatch(new RegExp(`from\\s+["']\\./${leaf}\\.js["']`));
    }

    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          entry.isFile() &&
          entry.name.endsWith(".ts") &&
          !entry.name.endsWith(".test.ts")
        ) {
          files.push(full);
        }
      }
    };
    walk(srcRoot);
    const fileSet = new Set(files);
    const importRe =
      /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
    const graph = new Map<string, string[]>();
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const dependencies: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const specifier = match[1]!;
        if (!specifier.startsWith(".")) continue;
        const resolved = path.resolve(
          path.dirname(file),
          specifier.replace(/\.js$/, ".ts"),
        );
        if (fileSet.has(resolved)) dependencies.push(resolved);
      }
      graph.set(file, dependencies);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const cycles: string[][] = [];
    const stack: string[] = [];
    const visit = (file: string): void => {
      if (visiting.has(file)) {
        const index = stack.indexOf(file);
        cycles.push(
          [...stack.slice(index), file].map((item) =>
            path.relative(repoRoot, item),
          ),
        );
        return;
      }
      if (visited.has(file)) return;
      visiting.add(file);
      stack.push(file);
      for (const dependency of graph.get(file) ?? []) visit(dependency);
      stack.pop();
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file);

    expect(cycles).toEqual([]);
  });
});
