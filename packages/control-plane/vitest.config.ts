import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@muse/shared": path.resolve(here, "../shared/src/index.ts"),
      "@muse/sandbox": path.resolve(here, "../sandbox/src/app.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    pool: "forks",
    testTimeout: 20_000,
  },
});
