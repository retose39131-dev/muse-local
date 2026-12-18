import { serve } from "@hono/node-server";
import { SERVICE_NAMES } from "@muse/shared";
import { createSandboxRuntime, SANDBOX_VERSION } from "./app.js";

function parsePort(raw: string | undefined): number {
  if (!raw) return 8788;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid MUSE_SANDBOX_PORT: ${raw}`);
  }
  return port;
}

const hostname = process.env.MUSE_SANDBOX_HOST ?? "0.0.0.0";
const port = parsePort(process.env.MUSE_SANDBOX_PORT);
const runtime = createSandboxRuntime();
const app = runtime.app;

const server = serve({ fetch: app.fetch, hostname, port }, (info) => {
  console.log(
    `[${SERVICE_NAMES.sandbox}] listening on http://${info.address}:${info.port} (v${SANDBOX_VERSION})`,
  );
});

function shutdown(signal: string): void {
  console.log(`[${SERVICE_NAMES.sandbox}] received ${signal}, shutting down`);
  server.close((error) => {
    void runtime.close().finally(() => {
      if (error) {
        console.error("[muse-sandbox] shutdown failed", error);
        process.exit(1);
      }
      process.exit(0);
    });
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
