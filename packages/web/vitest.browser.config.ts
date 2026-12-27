import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const here = fileURLToPath(new URL(".", import.meta.url));

function findChromiumExecutable(): string | undefined {
  const candidates: string[] = [];
  if (process.env.MUSE_CHROMIUM_BIN) {
    candidates.push(process.env.MUSE_CHROMIUM_BIN);
  }
  const cache = path.join(os.homedir(), ".cache", "ms-playwright");
  if (fs.existsSync(cache)) {
    const dirs = fs
      .readdirSync(cache)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const dir of dirs) {
      candidates.push(
        path.join(cache, dir, "chrome-linux64", "chrome"),
        path.join(cache, dir, "chrome-linux", "chrome"),
      );
    }
  }
  candidates.push("/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome");
  return candidates.find((candidate) => fs.existsSync(candidate));
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@testing-library/react",
      "lucide-react",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-popover",
      "@radix-ui/react-slot",
      "@radix-ui/react-switch",
      "@radix-ui/react-tabs",
      "@radix-ui/react-tooltip",
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(here, "src"),
      "@muse/shared": path.resolve(here, "../shared/src/index.ts"),
    },
  },
  test: {
    include: [
      "test/*.browser.test.{ts,tsx}",
      "test/browser/**/*.test.{ts,tsx}",
      "src/test/**/*.browser.test.{ts,tsx}",
    ],
    setupFiles: ["test/browser/setup.ts"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({
        launchOptions: {
          executablePath: findChromiumExecutable(),
          args: ["--no-sandbox", "--disable-dev-shm-usage"],
        },
      }),
      instances: [{ browser: "chromium" }],
      viewport: { width: 1280, height: 900 },
    },
    testTimeout: 30_000,
  },
});
