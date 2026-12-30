import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace, SandboxWorkspaceError } from "@muse/sandbox";
import {
  SYSTEM_FILE_NAMES,
  type SandboxListDirectoryResult,
  type SystemFileContentResponse,
  type SystemFilesListResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  SandboxRpcError,
  type SandboxClientLike,
  type SandboxHealthOutcome,
} from "../src/sandbox/client.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

async function translateWorkspaceError<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof SandboxWorkspaceError) {
      throw new SandboxRpcError(error.code, error.message, error.status);
    }
    throw error;
  }
}

class LocalSandboxClient implements SandboxClientLike {
  constructor(
    private readonly workspace: SandboxWorkspace,
    private readonly failingDirs: ReadonlySet<string> = new Set(),
  ) {}

  isConfigured(): boolean {
    return true;
  }

  async health(): Promise<SandboxHealthOutcome> {
    return {
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    };
  }

  readFile(filePath: string, options?: { signal?: AbortSignal }) {
    return translateWorkspaceError(
      this.workspace.readFile(filePath, { signal: options?.signal }),
    );
  }

  readFileRaw(filePath: string, options?: { signal?: AbortSignal }) {
    return translateWorkspaceError(
      this.workspace.readFileRaw(filePath, { signal: options?.signal }),
    );
  }

  writeFile(
    filePath: string,
    content: string,
    options?: { signal?: AbortSignal },
  ) {
    return translateWorkspaceError(
      this.workspace.writeFile(filePath, content, { signal: options?.signal }),
    );
  }

  writeFileBytes(
    filePath: string,
    bytes: Uint8Array,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.writeFile(
      filePath,
      Buffer.from(bytes).toString("base64"),
      { encoding: "base64", signal: options?.signal },
    );
  }

  deleteFile(filePath: string, options?: { signal?: AbortSignal }) {
    return translateWorkspaceError(
      this.workspace.deleteFile(filePath, { signal: options?.signal }),
    );
  }

  async listDirectory(
    dirPath = ".",
    options?: { signal?: AbortSignal },
  ): Promise<SandboxListDirectoryResult> {
    if (this.failingDirs.has(dirPath)) {
      throw new SandboxRpcError("PERMISSION_DENIED", `Cannot list ${dirPath}`, 403);
    }
    return translateWorkspaceError(
      this.workspace.listDirectory(dirPath, { signal: options?.signal }),
    );
  }

  runShell(
    command: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ) {
    return this.workspace.runShell(command, options);
  }

  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.publishArtifact(artifactId, sourcePath, {
      signal: options?.signal,
    });
  }

  readArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readArtifact(artifactId, { signal: options?.signal });
  }

  deleteArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.deleteArtifact(artifactId, {
      signal: options?.signal,
    });
  }

  resetWorkspace(options?: {
    clearBrowserProfile?: boolean;
    signal?: AbortSignal;
  }) {
    return this.workspace.resetWorkspace(options);
  }
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  workspaceRoot: string;
}

async function createHarness(
  temp: TempDir,
  options: { failingDirs?: ReadonlySet<string> } = {},
): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  await mkdir(workspaceRoot, { recursive: true });
  const sandboxClient = new LocalSandboxClient(
    new SandboxWorkspace({ root: workspaceRoot }),
    options.failingDirs,
  );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return {
    cp,
    server,
    cookie: sessionCookieFrom(setup),
    workspaceRoot,
  };
}

describe("System Files recursive listing (GET /api/system-files?recursive=1)", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sysfiles-recursive");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("keeps default GET /api/system-files flat while ?recursive=1 returns nested files with Cache-Control: no-store", async () => {
    harness = await createHarness(temp);
    await mkdir(path.join(harness.workspaceRoot, "notes/deep"), { recursive: true });
    await mkdir(path.join(harness.workspaceRoot, ".git/objects"), { recursive: true });
    await mkdir(path.join(harness.workspaceRoot, "node_modules/pkg"), { recursive: true });
    await mkdir(path.join(harness.workspaceRoot, ".cache/tmp"), { recursive: true });

    await writeFile(path.join(harness.workspaceRoot, "top.md"), "# Top", "utf8");
    await writeFile(path.join(harness.workspaceRoot, "SOUL.md"), "duplicate core", "utf8");
    await writeFile(path.join(harness.workspaceRoot, "notes/plan.md"), "# Q4 Plan", "utf8");
    await writeFile(
      path.join(harness.workspaceRoot, "notes/deep/roadmap.md"),
      "# Roadmap",
      "utf8",
    );
    await writeFile(path.join(harness.workspaceRoot, ".git/HEAD"), "ref: main", "utf8");
    await writeFile(
      path.join(harness.workspaceRoot, "node_modules/pkg/index.js"),
      "export {};",
      "utf8",
    );
    await writeFile(path.join(harness.workspaceRoot, ".cache/tmp/junk.txt"), "junk", "utf8");

    const flatRes = await fetch(`${harness.server.url}/api/system-files`, {
      headers: { cookie: harness.cookie },
    });
    expect(flatRes.status).toBe(200);
    expect(flatRes.headers.get("cache-control")).toBe("no-store");
    const flatBody = (await flatRes.json()) as SystemFilesListResponse;
    expect(flatBody.files.slice(0, SYSTEM_FILE_NAMES.length).map((f) => f.name)).toEqual([
      ...SYSTEM_FILE_NAMES,
    ]);
    expect(flatBody.files.some((f) => f.path === "top.md")).toBe(true);
    expect(flatBody.files.some((f) => f.path === "notes" && f.kind === "directory")).toBe(
      true,
    );
    expect(flatBody.files.some((f) => f.path === "notes/plan.md")).toBe(false);

    const recursiveRes = await fetch(
      `${harness.server.url}/api/system-files?recursive=1`,
      { headers: { cookie: harness.cookie } },
    );
    expect(recursiveRes.status).toBe(200);
    expect(recursiveRes.headers.get("cache-control")).toBe("no-store");
    const recursiveBody = (await recursiveRes.json()) as SystemFilesListResponse;

    expect(
      recursiveBody.files.slice(0, SYSTEM_FILE_NAMES.length).map((f) => f.name),
    ).toEqual([...SYSTEM_FILE_NAMES]);
    expect(recursiveBody.files.filter((f) => f.path === "SOUL.md")).toHaveLength(1);

    const nestedPlan = recursiveBody.files.find((f) => f.path === "notes/plan.md");
    expect(nestedPlan).toMatchObject({
      name: "plan.md",
      path: "notes/plan.md",
      kind: "file",
      editable: true,
      isCore: false,
    });
    expect(recursiveBody.files.some((f) => f.path === "notes/deep/roadmap.md")).toBe(true);
    expect(recursiveBody.files.some((f) => f.path.includes(".git"))).toBe(false);
    expect(recursiveBody.files.some((f) => f.path.includes("node_modules"))).toBe(false);
    expect(recursiveBody.files.some((f) => f.path.includes(".cache"))).toBe(false);

    const contentRes = await fetch(
      `${harness.server.url}/api/system-files/content?path=${encodeURIComponent("notes/plan.md")}`,
      { headers: { cookie: harness.cookie } },
    );
    expect(contentRes.status).toBe(200);
    const contentBody = (await contentRes.json()) as SystemFileContentResponse;
    expect(contentBody).toMatchObject({
      name: "plan.md",
      path: "notes/plan.md",
      content: "# Q4 Plan",
    });
  });

  it("bounds recursion depth and entry count and skips unreadable subdirectories silently", async () => {
    harness = await createHarness(temp, {
      failingDirs: new Set(["unreadable"]),
    });

    await mkdir(path.join(harness.workspaceRoot, "unreadable"), { recursive: true });
    await writeFile(path.join(harness.workspaceRoot, "unreadable/secret.md"), "hidden", "utf8");

    // Depth 0: root, 1: d1, 2: d1/d2, 3: d1/d2/d3, 4: d1/d2/d3/d4, 5: d1/d2/d3/d4/d5
    await mkdir(path.join(harness.workspaceRoot, "d1/d2/d3/d4/d5"), { recursive: true });
    await writeFile(
      path.join(harness.workspaceRoot, "d1/d2/d3/d4/within-depth.md"),
      "ok",
      "utf8",
    );
    await writeFile(
      path.join(harness.workspaceRoot, "d1/d2/d3/d4/d5/too-deep.md"),
      "too deep",
      "utf8",
    );

    const res = await fetch(`${harness.server.url}/api/system-files?recursive=1`, {
      headers: { cookie: harness.cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SystemFilesListResponse;
    expect(body.files.some((f) => f.path === "d1/d2/d3/d4/within-depth.md")).toBe(true);
    expect(body.files.some((f) => f.path === "d1/d2/d3/d4/d5/too-deep.md")).toBe(false);
    expect(body.files.some((f) => f.path === "unreadable/secret.md")).toBe(false);

    // Populate > 200 files in a folder to verify max entry bound (200 workspace entries)
    await mkdir(path.join(harness.workspaceRoot, "bulk"), { recursive: true });
    await Promise.all(
      Array.from({ length: 220 }, (_, i) =>
        writeFile(
          path.join(harness!.workspaceRoot, `bulk/file-${String(i).padStart(3, "0")}.md`),
          `#${i}`,
          "utf8",
        ),
      ),
    );
    const cappedRes = await fetch(`${harness.server.url}/api/system-files?recursive=1`, {
      headers: { cookie: harness.cookie },
    });
    expect(cappedRes.status).toBe(200);
    const cappedBody = (await cappedRes.json()) as SystemFilesListResponse;
    const workspaceEntries = cappedBody.files.filter((f) => !f.isCore);
    expect(workspaceEntries.length).toBeLessThanOrEqual(200);
  });
});
