import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import {
  chromium,
  type BrowserContext,
  type Page,
} from "playwright-core";
import {
  findChromiumExecutable,
  type SandboxBrowserOptions,
} from "./browser-config.js";

export interface LaunchedBrowserContext {
  context: BrowserContext;
  seedPage: Page | null;
}

function launchArgs(options: SandboxBrowserOptions): string[] {
  const args = [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-translate",
    "--metrics-recording-only",
    "--mute-audio",
    `--window-size=${options.viewportWidth ?? 1440},${options.viewportHeight ?? 900}`,
  ];
  if (options.proxyServer) {
    args.push(`--proxy-server=${options.proxyServer}`);
    if (options.proxyBypassList) {
      args.push(`--proxy-bypass-list=${options.proxyBypassList}`);
    }
  }
  return args;
}

export async function launchSandboxBrowserContext(
  options: SandboxBrowserOptions,
  explicitExecutablePath?: string | null,
): Promise<LaunchedBrowserContext> {
  const executablePath = await findChromiumExecutable(
    explicitExecutablePath ?? undefined,
  );
  await mkdir(options.profileDir, { recursive: true });
  const context = await chromium.launchPersistentContext(options.profileDir, {
    executablePath,
    headless: options.headless ?? false,
    args: launchArgs(options),
    viewport: {
      width: options.viewportWidth ?? 1440,
      height: options.viewportHeight ?? 900,
    },
    ignoreHTTPSErrors: options.ignoreHttpsErrors ?? false,
    acceptDownloads: true,
  });
  const initialPages = context.pages();
  const seed = initialPages.find((page) => !page.isClosed()) ?? null;
  // Keep the first page open as a seed: headed Chromium exits when its
  // final page closes, which would break later newPage() calls.
  if (seed) {
    for (const page of initialPages) {
      if (page === seed || page.isClosed()) continue;
      // Close extra startup pages only while the seed page remains alive.
      if (seed.isClosed()) break;
      await page.close().catch(() => undefined);
    }
  }
  return { context, seedPage: seed };
}

export async function clearBrowserProfileDirectory(
  profileDir: string,
): Promise<void> {
  await mkdir(profileDir, { recursive: true });
  const entries = await readdir(profileDir);
  for (const entry of entries) {
    await rm(path.join(profileDir, entry), { recursive: true, force: true });
  }
}
