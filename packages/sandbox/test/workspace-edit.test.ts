import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SANDBOX_RPC_METHODS,
  sandboxRpcRequestSchema,
  type SandboxEditFileResult,
  type SandboxRpcResponse,
} from "@muse/shared";
import { createSandboxApp } from "../src/app.js";
import { SandboxWorkspace, SandboxWorkspaceError } from "../src/workspace.js";

describe("Sandbox surgical file edit (fs.edit)", () => {
  let tempRoot: string;
  let workspaceDir: string;
  let outsideDir: string;
  let closeServer: (() => Promise<void>) | null = null;

  beforeEach(async () => {
    const cache = path.resolve(process.cwd(), "..", "..", ".cache", "test-tmp");
    await mkdir(cache, { recursive: true });
    tempRoot = await mkdtemp(path.join(cache, "sandbox-edit-"));
    workspaceDir = path.join(tempRoot, "workspace");
    outsideDir = path.join(tempRoot, "outside");
    await mkdir(workspaceDir, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
  });

  afterEach(async () => {
    await closeServer?.();
    closeServer = null;
    await rm(tempRoot, { recursive: true, force: true });
  });

  it("exposes fs.edit in @muse/shared RPC method list and discriminated union", () => {
    expect(SANDBOX_RPC_METHODS).toContain("fs.edit");
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "fs.edit",
        path: "notes.md",
        target: "old",
        replacement: "new",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "fs.edit",
        path: "notes.md",
        target: "",
        replacement: "new",
      }).success,
    ).toBe(false);
  });

  it("replaces a single unique occurrence in-place and returns accurate line range and byte count", async () => {
    const filePath = path.join(workspaceDir, "src", "config.ts");
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(
      filePath,
      "const a = 1;\nconst mode = 'dev';\nconst b = 2;\n",
      "utf8",
    );

    const workspace = new SandboxWorkspace({ root: workspaceDir });
    const result = await workspace.editFile("src/config.ts", {
      target: "const mode = 'dev';",
      replacement: "const mode = 'prod';\nconst strict = true;",
    });

    expect(result).toEqual({
      path: "src/config.ts",
      replacements: 1,
      bytesWritten: Buffer.byteLength(
        "const a = 1;\nconst mode = 'prod';\nconst strict = true;\nconst b = 2;\n",
        "utf8",
      ),
      firstChangedLine: 2,
      lastChangedLine: 3,
    });
    expect(await readFile(filePath, "utf8")).toBe(
      "const a = 1;\nconst mode = 'prod';\nconst strict = true;\nconst b = 2;\n",
    );
  });

  it("never corrupts replacement text containing JS String.replace special tokens ($&, $1, $$, $')", async () => {
    const filePath = path.join(workspaceDir, "template.txt");
    await writeFile(filePath, "header\nPRICE=__TOKEN__\nfooter\n", "utf8");

    const workspace = new SandboxWorkspace({ root: workspaceDir });
    const result = await workspace.editFile("template.txt", {
      target: "__TOKEN__",
      replacement: "$&-$1-$$-$'-`$+`",
    });

    expect(result.replacements).toBe(1);
    expect(result.firstChangedLine).toBe(2);
    expect(result.lastChangedLine).toBe(2);
    expect(await readFile(filePath, "utf8")).toBe(
      "header\nPRICE=$&-$1-$$-$'-`$+`\nfooter\n",
    );
  });

  it("rejects missing and ambiguous targets with 409 without mutating the file, and supports replaceAll", async () => {
    const filePath = path.join(workspaceDir, "notes.md");
    const initial = "alpha\nTODO: one\nmiddle\nTODO: two\nomega\n";
    await writeFile(filePath, initial, "utf8");

    const workspace = new SandboxWorkspace({ root: workspaceDir });

    await expect(
      workspace.editFile("notes.md", {
        target: "NON_EXISTENT",
        replacement: "DONE",
      }),
    ).rejects.toMatchObject({
      code: "EDIT_TARGET_NOT_FOUND",
      status: 409,
    });

    await expect(
      workspace.editFile("notes.md", {
        target: "TODO:",
        replacement: "DONE:",
      }),
    ).rejects.toMatchObject({
      code: "EDIT_TARGET_AMBIGUOUS",
      status: 409,
      message: expect.stringMatching(/matched 2 times.*replaceAll: true/i),
    });
    expect(await readFile(filePath, "utf8")).toBe(initial);

    const replaced = await workspace.editFile("notes.md", {
      target: "TODO:",
      replacement: "DONE:",
      replaceAll: true,
    });
    expect(replaced).toEqual({
      path: "notes.md",
      replacements: 2,
      bytesWritten: Buffer.byteLength(
        "alpha\nDONE: one\nmiddle\nDONE: two\nomega\n",
        "utf8",
      ),
      firstChangedLine: 2,
      lastChangedLine: 4,
    });
    expect(await readFile(filePath, "utf8")).toBe(
      "alpha\nDONE: one\nmiddle\nDONE: two\nomega\n",
    );
  });

  it("enforces path safety, file existence, non-empty target, directory checks, and maxWriteBytes", async () => {
    const workspace = new SandboxWorkspace({
      root: workspaceDir,
      maxWriteBytes: 32,
    });
    await writeFile(path.join(outsideDir, "secret.txt"), "secret", "utf8");
    await symlink(outsideDir, path.join(workspaceDir, "escape-link"));
    await mkdir(path.join(workspaceDir, "subdir"), { recursive: true });
    await writeFile(path.join(workspaceDir, "small.txt"), "hello world", "utf8");

    await expect(
      workspace.editFile("../outside/secret.txt", {
        target: "secret",
        replacement: "pwned",
      }),
    ).rejects.toMatchObject({ code: "PATH_ESCAPE", status: 403 });

    await expect(
      workspace.editFile("escape-link/secret.txt", {
        target: "secret",
        replacement: "pwned",
      }),
    ).rejects.toMatchObject({ code: "PATH_ESCAPE", status: 403 });

    await expect(
      workspace.editFile(".", { target: "a", replacement: "b" }),
    ).rejects.toBeInstanceOf(SandboxWorkspaceError);

    await expect(
      workspace.editFile("subdir", { target: "a", replacement: "b" }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      workspace.editFile("missing.txt", { target: "a", replacement: "b" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    await expect(
      workspace.editFile("small.txt", { target: "", replacement: "x" }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      workspace.editFile("small.txt", {
        target: "world",
        replacement: "x".repeat(64),
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE", status: 413 });
    expect(await readFile(path.join(workspaceDir, "small.txt"), "utf8")).toBe(
      "hello world",
    );
  });

  it("rejects existing files exceeding maxWriteBytes with FILE_TOO_LARGE (413) before reading them into memory", async () => {
    const workspace = new SandboxWorkspace({
      root: workspaceDir,
      maxWriteBytes: 32,
    });
    const oversized = "alpha-" + "x".repeat(64);
    await writeFile(path.join(workspaceDir, "oversized.txt"), oversized, "utf8");

    // Non-existent target still fails with 413 FILE_TOO_LARGE rather than 409 EDIT_TARGET_NOT_FOUND
    await expect(
      workspace.editFile("oversized.txt", {
        target: "DOES_NOT_EXIST",
        replacement: "short",
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE", status: 413 });

    // Even a shrinking replacement fails with 413 before readFile
    await expect(
      workspace.editFile("oversized.txt", {
        target: oversized,
        replacement: "tiny",
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE", status: 413 });
    expect(await readFile(path.join(workspaceDir, "oversized.txt"), "utf8")).toBe(
      oversized,
    );
  });

  it("handles fs.edit end-to-end through the Sandbox HTTP /rpc router", async () => {
    await writeFile(
      path.join(workspaceDir, "doc.md"),
      "# Title\nstatus: draft\n",
      "utf8",
    );
    const app = createSandboxApp({
      workspaceRoot: workspaceDir,
      artifactsRoot: path.join(tempRoot, "artifacts"),
      browserProfileRoot: path.join(tempRoot, "browser-profile"),
    });
    const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
    if (!server.listening) await once(server, "listening");
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });

    const okRes = await fetch(`${baseUrl}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        method: "fs.edit",
        path: "doc.md",
        target: "status: draft",
        replacement: "status: published",
      }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      ok: true;
      result: SandboxEditFileResult;
    };
    expect(okBody.ok).toBe(true);
    expect(okBody.result).toMatchObject({
      path: "doc.md",
      replacements: 1,
      firstChangedLine: 2,
      lastChangedLine: 2,
    });

    const missRes = await fetch(`${baseUrl}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        method: "fs.edit",
        path: "doc.md",
        target: "status: draft",
        replacement: "status: archived",
      }),
    });
    expect(missRes.status).toBe(409);
    expect((await missRes.json()) as SandboxRpcResponse).toMatchObject({
      ok: false,
      error: { code: "EDIT_TARGET_NOT_FOUND" },
    });
  });
});
