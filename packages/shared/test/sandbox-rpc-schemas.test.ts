import { describe, expect, it } from "vitest";
import {
  browserRefSchema,
  SANDBOX_RPC_METHODS,
  sandboxFileWriteRequestSchema,
  sandboxResetRequestSchema,
  sandboxRpcFailureSchema,
  sandboxRpcRequestSchema,
} from "../src/sandbox-rpc.js";

describe("sandbox RPC schemas facade", () => {
  it("covers all 29 SANDBOX_RPC_METHODS inside the discriminated union", () => {
    expect(SANDBOX_RPC_METHODS).toHaveLength(29);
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
});
