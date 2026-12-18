import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createControlPlane } from "../src/app.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type TempDir,
} from "./helpers.js";

describe("Web static hosting from Control Plane", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("web-static");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("serves the SPA shell, hashed assets and falls back to index.html safely", async () => {
    const webDist = path.join(temp.dir, "web-dist");
    await mkdir(path.join(webDist, "assets"), { recursive: true });
    await writeFile(
      path.join(webDist, "index.html"),
      "<!doctype html><div id=\"root\">Muse Local Shell</div>",
    );
    await writeFile(
      path.join(webDist, "assets", "app-abc123.js"),
      "console.log('muse');",
    );
    await writeFile(path.join(temp.dir, "secret.txt"), "TOP-SECRET-OUTSIDE");

    const cp = createControlPlane({
      dataDir: path.join(temp.dir, "data"),
      masterKey: TEST_MASTER_KEY,
      webDistDir: webDist,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);

    try {
      const root = await fetch(`${server.url}/`);
      expect(root.status).toBe(200);
      expect(root.headers.get("content-type")).toContain("text/html");
      expect(await root.text()).toContain("Muse Local Shell");

      const spaRoute = await fetch(`${server.url}/sentinel/policies`);
      expect(spaRoute.status).toBe(200);
      expect(await spaRoute.text()).toContain("Muse Local Shell");

      const asset = await fetch(`${server.url}/assets/app-abc123.js`);
      expect(asset.status).toBe(200);
      expect(asset.headers.get("content-type")).toContain("javascript");
      expect(await asset.text()).toContain("console.log('muse')");

      const traversal = await fetch(
        `${server.url}/%2e%2e/secret.txt`,
      );
      expect(await traversal.text()).not.toContain("TOP-SECRET");

      const apiUnauth = await fetch(`${server.url}/api/auth/me`);
      expect(apiUnauth.status).toBe(401);

      const setup = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      const cookie = sessionCookieFrom(setup);
      const missingApi = await fetch(`${server.url}/api/does-not-exist`, {
        headers: { cookie },
      });
      expect(missingApi.status).toBe(404);
      expect(missingApi.headers.get("content-type")).toContain("application/json");
    } finally {
      await server.close();
      cp.close();
    }
  });
});
