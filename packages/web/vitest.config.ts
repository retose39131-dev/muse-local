import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const here = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(here, "src"),
      "@muse/shared": path.resolve(here, "../shared/src/index.ts"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["test/setup.ts"],
    include: ["test/*.test.{ts,tsx}"],
    exclude: ["test/**/*.browser.test.{ts,tsx}"],
    testTimeout: 20_000,
  },
});
