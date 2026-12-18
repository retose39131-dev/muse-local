import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_TMP_ROOT = path.join(
  fileURLToPath(new URL("../../../", import.meta.url)),
  ".cache",
  "test-tmp",
);

export interface TempDir {
  dir: string;
  cleanup: () => Promise<void>;
}

export async function createTempDir(prefix: string): Promise<TempDir> {
  await mkdir(TEST_TMP_ROOT, { recursive: true });
  const dir = await mkdtemp(path.join(TEST_TMP_ROOT, `${prefix}-`));
  return {
    dir,
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}
