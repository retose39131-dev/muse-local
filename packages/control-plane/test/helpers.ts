import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Server as HttpServer } from "node:http";
import { serve } from "@hono/node-server";
import type { Hono } from "hono";
import { attachControlPlaneWebSocket } from "../src/app.js";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const TEST_TMP_ROOT = path.join(REPO_ROOT, ".cache", "test-tmp");

export const TEST_MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
);
export const TEST_MASTER_KEY_B64 = TEST_MASTER_KEY.toString("base64");
export const TEST_OWNER_PASSWORD = "correct-horse-battery-staple";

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

export function repoRoot(): string {
  return REPO_ROOT;
}

export interface RunningServer {
  url: string;
  close: () => Promise<void>;
}

export async function startHttpServer(
  app: Pick<Hono, "fetch">,
): Promise<RunningServer> {
  const server = serve({
    fetch: app.fetch,
    hostname: "127.0.0.1",
    port: 0,
  });

  if (!server.listening) {
    await once(server, "listening");
  }
  const address = server.address() as AddressInfo;
  attachControlPlaneWebSocket(app, server as unknown as HttpServer);

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export function sessionCookieFrom(response: Response): string {
  const cookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];
  const session = cookies.find((value) =>
    value.startsWith("muse_session="),
  );
  if (!session) {
    throw new Error(
      `Expected a muse_session Set-Cookie header, received: ${JSON.stringify(cookies)}`,
    );
  }
  return session.split(";")[0] ?? "";
}

export function rawSessionSetCookie(response: Response): string {
  const header = response.headers.getSetCookie?.()[0] ?? response.headers.get("set-cookie");
  return header ?? "";
}

export async function readJson<T = unknown>(response: Response): Promise<T> {
  return (await response.json()) as T;
}
