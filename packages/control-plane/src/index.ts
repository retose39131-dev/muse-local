import type { Server as HttpServer } from "node:http";
import { serve } from "@hono/node-server";
import { SERVICE_NAMES } from "@muse/shared";
import { attachControlPlaneWebSocket, createControlPlane } from "./app.js";
import { loadConfig, type ControlPlaneConfig } from "./config.js";

async function start(): Promise<void> {
  let config: ControlPlaneConfig;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[${SERVICE_NAMES.controlPlane}] startup failed: ${message}`);
    process.exit(1);
  }

  let controlPlane: ReturnType<typeof createControlPlane>;
  try {
    controlPlane = createControlPlane({
      dataDir: config.dataDir,
      dbPath: config.dbPath,
      masterKey: config.masterKey,
      webDistDir: config.webDistDir,
      sandboxUrl: config.sandboxUrl,
      sandboxUrlFile: config.sandboxUrlFile,
      sandboxTimeoutMs: config.sandboxTimeoutMs,
      sessionTtlMs: config.sessionTtlMs,
      cookieSecure: config.cookieSecure,
      approvalTimeoutMs: config.approvalTimeoutMs,
      caDir: config.caDir,
      version: config.version,
      sandboxVncUrl: config.sandboxVncUrl,
      sandboxVncPort: config.sandboxVncPort,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[${SERVICE_NAMES.controlPlane}] startup failed: ${message}`);
    process.exit(1);
  }

  try {
    const proxyAddress = await controlPlane.sentinelProxy.listen(
      config.sentinelProxyPort,
      config.sentinelProxyHost,
    );
    console.log(
      `[${SERVICE_NAMES.controlPlane}] Sentinel proxy listening on ${proxyAddress.url} (internal CA at ${config.caDir})`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `[${SERVICE_NAMES.controlPlane}] Sentinel proxy startup failed: ${message}`,
    );
    controlPlane.close();
    process.exit(1);
  }

  const server = serve(
    {
      fetch: controlPlane.app.fetch,
      hostname: config.host,
      port: config.port,
    },
    (info) => {
      console.log(
        `[${SERVICE_NAMES.controlPlane}] listening on http://${info.address}:${info.port}`,
      );
      console.log(
        `[${SERVICE_NAMES.controlPlane}] Vault unlocked (AES-256-GCM), database: ${config.dbPath}`,
      );
      console.log(
        `[${SERVICE_NAMES.controlPlane}] sandbox target: ${
          config.sandboxUrl ??
          (config.sandboxUrlFile
            ? `file:${config.sandboxUrlFile}`
            : "not configured")
        }`,
      );
    },
  );
  attachControlPlaneWebSocket(
    controlPlane.app,
    server as unknown as HttpServer,
  );

  const shutdown = (signal: string): void => {
    console.log(
      `[${SERVICE_NAMES.controlPlane}] received ${signal}, shutting down`,
    );
    server.close((error) => {
      controlPlane.close();
      if (error) {
        console.error(`[${SERVICE_NAMES.controlPlane}] shutdown failed`, error);
        process.exit(1);
      }
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

void start();
