import { describe, expect, it } from "vitest";
import {
  browserRefSchema,
  SANDBOX_RPC_METHODS,
  sandboxBrowserDownloadRequestSchema,
  sandboxBrowserDownloadResultSchema,
  sandboxBrowserUploadRequestSchema,
  sandboxBrowserUploadResultSchema,
  sandboxFileWriteRequestSchema,
  sandboxResetRequestSchema,
  sandboxRpcFailureSchema,
  sandboxRpcRequestSchema,
} from "../src/sandbox-rpc.js";

describe("sandbox RPC schemas facade", () => {
  it("covers all 31 SANDBOX_RPC_METHODS inside the discriminated union", () => {
    expect(SANDBOX_RPC_METHODS).toHaveLength(31);
    const unionOptions = sandboxRpcRequestSchema.options.map((schema) =>
      schema.shape.method.value,
    );
    expect([...unionOptions].sort()).toEqual([...SANDBOX_RPC_METHODS].sort());
  });

  it("validates FS, Shell, Artifact, Workspace, HTTP, and failure schemas", () => {
    expect(
      sandboxRpcRequestSchema.parse({ method: "fs.glob", pattern: "*.md" }),
    ).toEqual({ method: "fs.glob", pattern: "*.md", path: "." });
    expect(sandboxRpcRequestSchema.parse({ method: "fs.list" })).toEqual({
      method: "fs.list",
      path: ".",
    });
    expect(
      sandboxRpcRequestSchema.safeParse({ method: "fs.read", path: "" })
        .success,
    ).toBe(false);

    expect(
      sandboxRpcRequestSchema.parse({
        method: "shell.exec",
        command: "ls -la",
        timeoutMs: 5_000,
        proxyAuth: { username: "run-1", password: "secret" },
      }),
    ).toEqual({
      method: "shell.exec",
      command: "ls -la",
      timeoutMs: 5_000,
      proxyAuth: { username: "run-1", password: "secret" },
    });
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "shell.exec",
        command: "x".repeat(20_001),
      }).success,
    ).toBe(false);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "shell.exec",
        command: "echo ok",
        timeoutMs: 300_001,
      }).success,
    ).toBe(false);

    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "artifact.publish",
        artifactId: "report_1.pdf",
        path: "out/report.pdf",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "artifact.read",
        artifactId: "../escape",
      }).success,
    ).toBe(false);
    expect(
      sandboxRpcRequestSchema.parse({
        method: "workspace.reset",
        clearBrowserProfile: true,
      }),
    ).toEqual({
      method: "workspace.reset",
      clearBrowserProfile: true,
    });
    expect(
      sandboxFileWriteRequestSchema.safeParse({
        path: "notes.md",
        content: "hello",
      }).success,
    ).toBe(true);
    expect(
      sandboxResetRequestSchema.parse({ clearBrowserProfile: false }),
    ).toEqual({ clearBrowserProfile: false });
    expect(
      sandboxRpcFailureSchema.parse({
        ok: false,
        error: { code: "NOT_FOUND", message: "missing" },
      }),
    ).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "missing" },
    });
  });

  it("validates browser RPC schemas and element refs", () => {
    expect(browserRefSchema.safeParse("e12").success).toBe(true);
    expect(browserRefSchema.safeParse("[ref=e42]").success).toBe(true);
    expect(browserRefSchema.safeParse("invalid").success).toBe(false);

    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.navigate",
        runId: "run-1",
        url: "https://example.com",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.navigate",
        runId: "run-1",
        url: "ftp://example.com",
      }).success,
    ).toBe(false);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.click",
        runId: "run-1",
        ref: "e5",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.fill",
        runId: "run-1",
        selector: "#q",
        value: "muse",
        submit: true,
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.tabs",
        runId: "run-1",
        action: "switch",
        targetRunId: "run-2",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.keyboard",
        runId: "run-1",
        key: "Enter",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.takeover.lock",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.takeover.release",
      }).success,
    ).toBe(true);
  });

  it("validates browser.download and browser.upload request and result schemas", () => {
    expect(
      sandboxBrowserDownloadRequestSchema.safeParse({
        method: "browser.download",
        runId: "run-1",
        ref: "e5",
        savePath: "downloads/report.txt",
        timeoutMs: 15_000,
      }).success,
    ).toBe(true);
    expect(
      sandboxBrowserDownloadRequestSchema.safeParse({
        method: "browser.download",
        url: "https://example.com/report.txt",
      }).success,
    ).toBe(true);
    expect(
      sandboxBrowserDownloadRequestSchema.safeParse({
        method: "browser.download",
        runId: "run-1",
      }).success,
    ).toBe(false);
    expect(
      sandboxBrowserDownloadRequestSchema.safeParse({
        method: "browser.download",
        url: "https://example.com/report.txt",
        timeoutMs: 500,
      }).success,
    ).toBe(false);
    expect(
      sandboxBrowserDownloadRequestSchema.safeParse({
        method: "browser.download",
        url: "https://example.com/report.txt",
        timeoutMs: 60_001,
      }).success,
    ).toBe(false);
    expect(
      sandboxBrowserDownloadRequestSchema.safeParse({
        method: "browser.download",
        url: "http://127.0.0.1/ok.txt",
        ref: "e12",
      }).success,
    ).toBe(false);
    expect(
      sandboxBrowserDownloadRequestSchema.safeParse({
        method: "browser.download",
        url: "http://127.0.0.1/ok.txt",
        selector: "#dl",
      }).success,
    ).toBe(false);

    expect(
      sandboxBrowserDownloadResultSchema.safeParse({
        workspacePath: "downloads/report.txt",
        suggestedFilename: "report.txt",
        url: "https://example.com/report.txt",
        size: 128,
        mimeType: "text/plain",
        pageUrl: "https://example.com/",
        title: "Downloads",
      }).success,
    ).toBe(true);

    expect(
      sandboxBrowserUploadRequestSchema.safeParse({
        method: "browser.upload",
        runId: "run-1",
        selector: "#upload-input",
        paths: ["docs/report.txt"],
      }).success,
    ).toBe(true);
    expect(
      sandboxBrowserUploadRequestSchema.safeParse({
        method: "browser.upload",
        ref: "e3",
        paths: ["a.txt", "b.txt"],
      }).success,
    ).toBe(true);
    expect(
      sandboxBrowserUploadRequestSchema.safeParse({
        method: "browser.upload",
        paths: ["docs/report.txt"],
      }).success,
    ).toBe(false);
    expect(
      sandboxBrowserUploadRequestSchema.safeParse({
        method: "browser.upload",
        selector: "#upload-input",
        paths: [],
      }).success,
    ).toBe(false);
    expect(
      sandboxBrowserUploadRequestSchema.safeParse({
        method: "browser.upload",
        selector: "#upload-input",
        paths: Array.from({ length: 11 }, (_, i) => `f${i}.txt`),
      }).success,
    ).toBe(false);

    expect(
      sandboxBrowserUploadResultSchema.safeParse({
        uploadedFiles: ["docs/report.txt"],
        snapshot: {
          runId: "run-1",
          url: "https://example.com/upload",
          title: "Upload",
          text: "Selected report.txt",
          status: 200,
        },
      }).success,
    ).toBe(true);

    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.download",
        selector: "#download-link",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.upload",
        ref: "e4",
        paths: ["notes/a.txt"],
      }).success,
    ).toBe(true);
  });
});
