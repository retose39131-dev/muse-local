import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSandboxApp } from "../src/app.js";

describe("Sandbox health service", () => {
  let server: ReturnType<typeof serve>;
  let baseUrl: string;

  beforeAll(async () => {
    server = serve({
      fetch: createSandboxApp().fetch,
      hostname: "127.0.0.1",
      port: 0,
    });
    if (!server.listening) await once(server, "listening");
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("answers /health over real HTTP with the sandbox identity", async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({
      status: "ok",
      service: "muse-sandbox",
      version: "0.1.0",
    });
  });

  it("returns 404 JSON for unknown routes", async () => {
    const response = await fetch(`${baseUrl}/nope`);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });
});
