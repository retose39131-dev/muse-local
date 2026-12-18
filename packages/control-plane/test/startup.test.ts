import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTempDir, type TempDir } from "./helpers.js";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));

function runEntrypoint(
  env: Record<string, string>,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: PACKAGE_ROOT,
      env: {
        ...process.env,
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", reject);
    child.once("exit", (code) => resolve({ code, stdout, stderr }));
  });
}

describe("Control Plane process startup", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("startup");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("exits non-zero with an explicit message when the Vault master key is missing", async () => {
    const result = await runEntrypoint({
      MUSE_DATA_DIR: temp.dir,
      MUSE_MASTER_KEY: "",
      MUSE_MASTER_KEY_FILE: "",
    });

    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/startup failed/i);
    expect(result.stderr).toMatch(/missing vault master key/i);
  });
});
