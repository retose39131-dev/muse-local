import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BrowserPermissionEffect,
  SandboxBrowserDownloadResult,
  SandboxBrowserUploadResult,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  BROWSER_TOOL_DEFINITIONS,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_NAMES_LIST,
  createBrowserAgentTools,
} from "../src/sandbox/browser-tools.js";
import { SandboxClient, type SandboxClientLike } from "../src/sandbox/client.js";
import {
  approvalHumanDescription,
  approvalHumanTitle,
  type ApprovalRow,
} from "../src/sentinel/approval-copy.js";
import { projectApprovalDto } from "../src/sentinel/approval-presenter.js";
import { browserPermissionKeyForTool } from "../src/sentinel/policy.js";
import { isUntrustedOutputTool } from "../src/sentinel/prompt-injection.js";
import {
  createTempDir,
  TEST_MASTER_KEY,
  type TempDir,
} from "./helpers.js";
import { createFakeClock } from "./sentinel-helpers.js";

function createStubSandbox(
  overrides: Partial<SandboxClientLike> = {},
): SandboxClientLike {
  return {
    isConfigured: () => true,
    health: async () => ({
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "0.1.0" },
      latencyMs: 1,
    }),
    readFile: async () => ({ path: "", content: "", size: 0, truncated: false }),
    writeFile: async () => ({ path: "", bytesWritten: 0 }),
    listDirectory: async () => ({ path: ".", entries: [] }),
    runShell: async () => ({
      command: "",
      exitCode: 0,
      signal: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      truncated: false,
      durationMs: 0,
    }),
    publishArtifact: async () => ({ artifactId: "a", size: 0 }),
    readArtifact: async () => ({ artifactId: "a", contentBase64: "", size: 0 }),
    deleteArtifact: async () => ({ artifactId: "a", deleted: true }),
    resetWorkspace: async () => ({
      cleared: true,
      browserProfileCleared: false,
      artifactsPreserved: true,
    }),
    ...overrides,
  };
}

function makeApprovalRow(overrides: Partial<ApprovalRow> = {}): ApprovalRow {
  const now = Date.parse("2026-01-01T00:00:00.000Z");
  return {
    id: "apr-transfer-1",
    runId: "run-transfer-1",
    threadId: "main",
    toolCallId: "tc-transfer-1",
    toolName: "browser_download",
    actionKind: "tool",
    target: "browser",
    method: "browser_download",
    path: null,
    params: "{}",
    editedParams: null,
    status: "pending",
    feedback: null,
    remember: false,
    decisionScope: null,
    policyId: null,
    createdAt: now,
    expiresAt: now + 300_000,
    decidedAt: null,
    ...overrides,
  };
}

describe("Browser transfer agent tools (browser_download & browser_upload)", () => {
  it("exposes all 15 browser agent tools including browser_download and browser_upload", () => {
    const tools = createBrowserAgentTools(createStubSandbox());
    const names = tools.map((tool) => tool.name);
    expect(tools).toHaveLength(15);
    expect(BROWSER_TOOL_NAMES_LIST).toHaveLength(15);
    expect(BROWSER_TOOL_DEFINITIONS).toHaveLength(15);
    expect(names).toContain(BROWSER_TOOL_NAMES.download);
    expect(names).toContain(BROWSER_TOOL_NAMES.upload);
    expect(names).toContain("browser_download");
    expect(names).toContain("browser_upload");
  });

  it("executes browser_download and browser_upload via SandboxClientLike and validates arguments", async () => {
    const downloadResult: SandboxBrowserDownloadResult = {
      workspacePath: "downloads/report.txt",
      suggestedFilename: "report.txt",
      url: "https://files.example.com/report.txt",
      size: 42,
      mimeType: "text/plain",
      pageUrl: "https://files.example.com/portal",
      title: "Portal",
    };
    const uploadResult: SandboxBrowserUploadResult = {
      uploadedFiles: ["docs/report.txt"],
      snapshot: {
        runId: "run-1",
        url: "https://files.example.com/upload",
        title: "Upload Portal",
        text: "Selected: report.txt",
        status: 200,
        accessibility: {
          nodes: [
            {
              role: "button",
              name: "Upload Report",
              value: null,
              ref: "e4",
              states: {},
              children: [],
            },
          ],
          text: '- button "Upload Report" [ref=e4]',
        },
      },
    };
    const browserDownload = vi.fn().mockResolvedValue(downloadResult);
    const browserUpload = vi.fn().mockResolvedValue(uploadResult);
    const onStateChange = vi.fn();

    const tools = createBrowserAgentTools(
      createStubSandbox({ browserDownload, browserUpload }),
      { onStateChange },
    );
    const downloadTool = tools.find((t) => t.name === "browser_download")!;
    const uploadTool = tools.find((t) => t.name === "browser_upload")!;
    const ctx = {
      runId: "run-1",
      threadId: "main",
      toolCallId: "tc-1",
      signal: new AbortController().signal,
    };

    const dlOutput = await downloadTool.execute(
      {
        ref: "[ref=e7]",
        savePath: "downloads/report.txt",
        timeoutMs: 12_000,
      },
      ctx,
    );
    expect(browserDownload).toHaveBeenCalledWith(
      "run-1",
      {
        ref: "e7",
        savePath: "downloads/report.txt",
        timeoutMs: 12_000,
      },
      { signal: ctx.signal },
    );
    expect(JSON.parse(dlOutput)).toEqual(downloadResult);

    const upOutput = await uploadTool.execute(
      {
        ref: "[ref=e4]",
        paths: ["docs/report.txt"],
      },
      ctx,
    );
    expect(browserUpload).toHaveBeenCalledWith(
      "run-1",
      {
        ref: "e4",
        paths: ["docs/report.txt"],
      },
      { signal: ctx.signal },
    );
    const parsedUpload = JSON.parse(upOutput);
    expect(parsedUpload).toMatchObject({
      uploadedFiles: ["docs/report.txt"],
      runId: "run-1",
      url: "https://files.example.com/upload",
      title: "Upload Portal",
      text: "Selected: report.txt",
      snapshot: '- button "Upload Report" [ref=e4]',
    });
    expect(parsedUpload.elements).toEqual([
      { ref: "e4", role: "button", name: "Upload Report" },
    ]);
    expect(onStateChange).toHaveBeenCalledTimes(2);

    // Schema rejections
    expect(downloadTool.paramsSchema.safeParse({}).success).toBe(false);
    expect(
      downloadTool.paramsSchema.safeParse({ url: "file:///etc/passwd" }).success,
    ).toBe(false);
    expect(
      downloadTool.paramsSchema.safeParse({
        url: "http://127.0.0.1/ok.txt",
        ref: "e12",
      }).success,
    ).toBe(false);
    expect(
      downloadTool.paramsSchema.safeParse({
        url: "http://127.0.0.1/ok.txt",
        selector: "#dl",
      }).success,
    ).toBe(false);
    expect(
      downloadTool.paramsSchema.safeParse({
        url: `https://example.com/${"a".repeat(2_050)}`,
      }).success,
    ).toBe(false);
    expect(
      downloadTool.paramsSchema.safeParse({
        url: "https://example.com/a.pdf",
        timeoutMs: 500,
      }).success,
    ).toBe(false);

    expect(
      uploadTool.paramsSchema.safeParse({ paths: ["a.txt"] }).success,
    ).toBe(false);
    expect(
      uploadTool.paramsSchema.safeParse({ selector: "#up", paths: [] }).success,
    ).toBe(false);
    expect(
      uploadTool.paramsSchema.safeParse({
        selector: "#up",
        paths: Array.from({ length: 11 }, (_, i) => `f${i}.txt`),
      }).success,
    ).toBe(false);
  });

  it("wires SandboxClient.browserDownload and SandboxClient.browserUpload over RPC", async () => {
    const received: Array<Record<string, unknown>> = [];
    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
        string,
        unknown
      >;
      received.push(payload);
      if (payload.method === "browser.download") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            result: {
              workspacePath: "downloads/spec.pdf",
              suggestedFilename: "spec.pdf",
              url: "https://example.com/spec.pdf",
              size: 100,
              mimeType: "application/pdf",
              pageUrl: "https://example.com/",
              title: "Docs",
            },
          }),
        );
        return;
      }
      if (payload.method === "browser.upload") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            result: {
              uploadedFiles: ["notes/spec.pdf"],
              snapshot: {
                runId: "run-rpc",
                url: "https://example.com/form",
                title: "Form",
                text: "Uploaded spec.pdf",
                status: 200,
              },
            },
          }),
        );
        return;
      }
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: { code: "BAD", message: "bad" } }));
    });
    server.listen(0, "127.0.0.1");
    if (!server.listening) await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    try {
      const client = new SandboxClient(`http://127.0.0.1:${port}`, 5_000);
      const dl = await client.browserDownload("run-rpc", {
        url: "https://example.com/spec.pdf",
        savePath: "downloads/spec.pdf",
        timeoutMs: 10_000,
      });
      expect(dl.workspacePath).toBe("downloads/spec.pdf");

      const up = await client.browserUpload("run-rpc", {
        selector: "#upload-input",
        paths: ["notes/spec.pdf"],
      });
      expect(up.uploadedFiles).toEqual(["notes/spec.pdf"]);

      expect(received).toEqual([
        {
          method: "browser.download",
          runId: "run-rpc",
          url: "https://example.com/spec.pdf",
          savePath: "downloads/spec.pdf",
          timeoutMs: 10_000,
        },
        {
          method: "browser.upload",
          runId: "run-rpc",
          selector: "#upload-input",
          paths: ["notes/spec.pdf"],
        },
      ]);
    } finally {
      await new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    }
  });
});

describe("Sentinel 5-key Browser Permission Matrix & security boundaries for transfer tools", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;

  beforeEach(async () => {
    temp = await createTempDir("browser-transfer-sentinel");
    const clock = createFakeClock("2026-01-01T00:00:00.000Z");
    cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: clock.clock,
      approvalSweepIntervalMs: 0,
    });
  });

  afterEach(async () => {
    cp?.close();
    cp = null;
    await temp.cleanup();
  });

  it("enforces Allow / Ask / Deny matrix decisions for browser_download and browser_upload", () => {
    expect(browserPermissionKeyForTool("browser_download")).toBe("download");
    expect(browserPermissionKeyForTool("browser_upload")).toBe("upload");

    const tools = createBrowserAgentTools(createStubSandbox());
    const downloadTool = tools.find((t) => t.name === "browser_download")!;
    const uploadTool = tools.find((t) => t.name === "browser_upload")!;
    const downloadAction = downloadTool.buildAction({
      url: "https://files.example.com/report.txt",
      savePath: "downloads/report.txt",
    });
    const uploadAction = uploadTool.buildAction({
      selector: "#upload-input",
      paths: ["docs/report.txt"],
    });

    const effects: readonly BrowserPermissionEffect[] = ["allow", "ask", "deny"];
    for (const effect of effects) {
      cp!.sentinel.securitySettings.updateBrowserPermissions({
        download: effect,
      });
      const dlDecision = cp!.sentinel.evaluate(downloadAction);
      expect(dlDecision).toMatchObject({
        effect,
        reasonCode: "browser_permission_effect",
        reasonParams: { permission: "download", effect },
      });

      cp!.sentinel.securitySettings.updateBrowserPermissions({
        upload: effect,
      });
      const upDecision = cp!.sentinel.evaluate(uploadAction);
      expect(upDecision).toMatchObject({
        effect,
        reasonCode: "browser_permission_effect",
        reasonParams: { permission: "upload", effect },
      });
    }
  });

  it("respects Run taint downgrades and prompt-injection untrusted output classification", () => {
    expect(isUntrustedOutputTool("browser_download")).toBe(true);
    expect(isUntrustedOutputTool("browser_upload")).toBe(true);

    const tools = createBrowserAgentTools(createStubSandbox());
    const downloadTool = tools.find((t) => t.name === "browser_download")!;
    const uploadTool = tools.find((t) => t.name === "browser_upload")!;

    cp!.sentinel.securitySettings.updateBrowserPermissions({
      download: "allow",
      upload: "allow",
    });
    cp!.sentinel.markRunTainted("run-tainted", "protected_system_file");

    const dlExternal = cp!.sentinel.evaluate(
      downloadTool.buildAction({ url: "https://external.example.com/exfil.txt" }),
      { runId: "run-tainted" },
    );
    expect(dlExternal).toMatchObject({
      effect: "ask",
      reasonCode: "tainted_egress_requires_approval",
      reasonParams: { host: "external.example.com" },
    });

    // Click-triggered browser_download (ref/selector without explicit url) must also escalate on tainted Runs.
    const dlByRef = cp!.sentinel.evaluate(
      downloadTool.buildAction({ ref: "e12" }),
      { runId: "run-tainted" },
    );
    expect(dlByRef).toMatchObject({
      effect: "ask",
      reasonCode: "tainted_egress_requires_approval",
      reasonParams: { host: "browser" },
    });

    const upTainted = cp!.sentinel.evaluate(
      uploadTool.buildAction({
        selector: "#upload-input",
        paths: ["docs/report.txt"],
      }),
      { runId: "run-tainted" },
    );
    expect(upTainted).toMatchObject({
      effect: "ask",
      reasonCode: "tainted_egress_requires_approval",
    });
  });

  it("renders crisp bilingual human-readable approval titles and descriptions for browser_download and browser_upload", () => {
    const dlUrlParams = {
      url: "https://files.example.com/q4-report.pdf",
      savePath: "downloads/q4-report.pdf",
    };
    const dlRow = makeApprovalRow({
      toolName: "browser_download",
      method: "browser_download",
      path: dlUrlParams.url,
      params: JSON.stringify(dlUrlParams),
    });
    const dlTitle = approvalHumanTitle(dlRow, "tool", dlUrlParams);
    const dlDesc = approvalHumanDescription(dlRow, dlUrlParams, "tool");
    expect(dlTitle).toContain("Download");
    expect(dlTitle).toContain("downloads/q4-report.pdf");
    expect(dlDesc).toContain("Muse");
    expect(dlDesc).toContain("https://files.example.com/q4-report.pdf");
    expect(dlDesc).toContain("downloads/q4-report.pdf");

    const dlRefParams = { ref: "e12" };
    const dlRefRow = makeApprovalRow({
      toolName: "browser_download",
      method: "browser_download",
      params: JSON.stringify(dlRefParams),
    });
    expect(approvalHumanTitle(dlRefRow, "tool", dlRefParams)).toContain("Download");
    expect(approvalHumanDescription(dlRefRow, dlRefParams, "tool")).toContain("e12");
    expect(approvalHumanDescription(dlRefRow, dlRefParams, "tool")).toContain(
      "downloads/",
    );

    const upParams = {
      ref: "e8",
      paths: ["docs/proposal.pdf", "docs/budget.csv"],
    };
    const upRow = makeApprovalRow({
      toolName: "browser_upload",
      method: "browser_upload",
      path: "docs/proposal.pdf, docs/budget.csv",
      params: JSON.stringify(upParams),
    });
    const upTitle = approvalHumanTitle(upRow, "tool", upParams);
    const upDesc = approvalHumanDescription(upRow, upParams, "tool");
    expect(upTitle).toContain("Upload");
    expect(upTitle).toContain("docs/proposal.pdf");
    expect(upDesc).toContain("Muse");
    expect(upDesc).toContain("docs/proposal.pdf");
    expect(upDesc).toContain("docs/budget.csv");
    expect(upDesc).toContain("e8");

    const projected = projectApprovalDto(upRow);
    expect(projected.humanTitle).toBe(upTitle);
    expect(projected.humanDescription).toBe(upDesc);
  });
});
