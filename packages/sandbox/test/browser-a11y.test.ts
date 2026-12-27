import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSandboxRuntime, type SandboxRuntime } from "../src/app.js";
import { captureAccessibilitySnapshot } from "../src/a11y.js";
import { findChromiumExecutable } from "../src/browser.js";
import { createTempDir, type TempDir } from "./browser-helpers.js";

interface TargetSite {
  url: string;
  close: () => Promise<void>;
}

async function startA11ySite(): Promise<TargetSite> {
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/login") {
      const html = `<!doctype html><html><head><title>A11y Login</title></head><body>
        <h1>Login</h1>
        <label for="email">Email</label>
        <input id="email" type="email" value="owner@example.com" />
        <label for="pw">Password</label>
        <input id="pw" type="password" value="hunter2-secret" />
        <label for="otp">One-time code</label>
        <input id="otp" autocomplete="one-time-code" value="777111" />
        <button id="reveal" type="button" onclick="document.getElementById('status').textContent='secret:' + document.getElementById('pw').value">Sign in</button>
        <button id="disabled" disabled>Disabled action</button>
        <input id="remember" type="checkbox" aria-label="Remember me" checked />
        <div id="status">idle</div>
      </body></html>`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (url === "/shadow-login") {
      const html = `<!doctype html><html><head><title>Shadow Login</title></head><body>
        <h1>Shadow Login</h1>
        <muse-login></muse-login>
        <script>
          class NestedSecret extends HTMLElement {
            connectedCallback() {
              if (this.shadowRoot) return;
              const root = this.attachShadow({ mode: "open" });
              root.innerHTML = '<label id="secret-label">Recovery secret</label><input id="nested-secret-input" aria-labelledby="secret-label" value="nested-secret-456" />';
            }
          }
          class MuseOtp extends HTMLElement {
            connectedCallback() {
              if (this.shadowRoot) return;
              const root = this.attachShadow({ mode: "open" });
              root.innerHTML = '<input id="inner-otp" value="135790" />';
            }
          }
          class MuseLogin extends HTMLElement {
            connectedCallback() {
              if (this.shadowRoot) return;
              const root = this.attachShadow({ mode: "open" });
              root.innerHTML = '<label id="pw-label">Password</label><input id="shadow-pw" type="password" aria-labelledby="pw-label" value="shadow-secret-123" /><label id="otp-label">One-time code</label><input id="shadow-otp" autocomplete="one-time-code" aria-labelledby="otp-label" value="246810" /><label id="token-label">API token</label><input id="shadow-token" aria-labelledby="token-label" value="token-abc-999" /><nested-secret></nested-secret><muse-otp aria-labelledby="otp-label"></muse-otp>';
            }
          }
          customElements.define("nested-secret", NestedSecret);
          customElements.define("muse-otp", MuseOtp);
          customElements.define("muse-login", MuseLogin);
        </script>
      </body></html>`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (url === "/complex") {
      const controls: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        controls.push(
          `<label for="field-${i}">Field ${i}</label><input id="field-${i}" value="safe-${i}" />`,
        );
      }
      for (let i = 0; i < 25; i += 1) {
        controls.push(`<button type="button">Action ${i}</button>`);
      }
      for (let i = 0; i < 10; i += 1) {
        controls.push(`<input type="checkbox" aria-label="Check ${i}" />`);
      }
      const html = `<!doctype html><html><head><title>A11y Complex</title></head><body>
        <h1>Complex Form</h1>
        <label for="pw">Password</label>
        <input id="pw" type="password" value="hunter2-secret" />
        <label for="otp">One-time code</label>
        <input id="otp" autocomplete="one-time-code" value="777111" />
        <label for="recovery">Recovery phrase</label>
        <input id="recovery" data-muse-sensitive value="phrase-secret-999" />
        ${controls.join("\n")}
      </body></html>`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  });
  server.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing target port");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function flattenNodes(
  nodes: Array<Record<string, unknown>> | undefined,
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const node of nodes ?? []) {
    out.push(node);
    const children = node.children;
    if (Array.isArray(children)) {
      out.push(
        ...flattenNodes(children as Array<Record<string, unknown>>),
      );
    }
  }
  return out;
}

function findNode(
  snapshot: { accessibility?: { nodes?: Array<Record<string, unknown>> } },
  predicate: (node: Record<string, unknown>) => boolean,
): Record<string, unknown> | undefined {
  return flattenNodes(snapshot.accessibility?.nodes).find(predicate);
}

describe("Sandbox Browser Accessibility Tree snapshot and ref interaction", () => {
  let temp: TempDir;
  let site: TargetSite;
  let runtime: SandboxRuntime | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sandbox-browser-a11y");
    site = await startA11ySite();
    const workspaceRoot = path.join(temp.dir, "workspace");
    await mkdir(workspaceRoot, { recursive: true });
    runtime = createSandboxRuntime({
      workspaceRoot,
      browserProfileDir: path.join(temp.dir, "browser-profile"),
      browserOptions: {
        headless: true,
        ignoreHttpsErrors: true,
        defaultTimeoutMs: 10_000,
      },
    });
  });

  afterEach(async () => {
    await runtime?.close();
    runtime = null;
    await site.close();
    await temp.cleanup();
  });

  it("returns a structured accessibility tree with stable refs and masks password values in snapshots and text", async () => {
    const browser = runtime!.browser;
    const navigated = await browser.navigate({
      runId: "run-a11y",
      url: `${site.url}/login`,
    });
    expect(navigated.title).toBe("A11y Login");
    expect(navigated.accessibility).toBeDefined();
    expect(navigated.accessibility?.text ?? "").toContain("[ref=e");

    const snap = await browser.snapshot("run-a11y");
    expect(snap.accessibility?.nodes?.length).toBeGreaterThan(0);
    const button = findNode(
      snap,
      (node) => node.role === "button" && node.name === "Sign in",
    );
    expect(button).toBeDefined();
    expect(button?.ref).toMatch(/^e\d+$/);
    expect(snap.accessibility?.text).toContain(`[ref=${String(button?.ref)}]`);

    const password = findNode(
      snap,
      (node) => node.role === "textbox" && node.name === "Password",
    );
    expect(password).toBeDefined();
    expect(password?.value).toBe("[redacted]");
    const oneTimeCode = findNode(
      snap,
      (node) => node.role === "textbox" && node.name === "One-time code",
    );
    expect(oneTimeCode?.value).toBe("[redacted]");
    expect(JSON.stringify(snap)).not.toContain("hunter2-secret");
    expect(JSON.stringify(snap)).not.toContain("777111");
    expect(snap.text).not.toContain("hunter2-secret");
    expect(snap.text).not.toContain("777111");

    const email = findNode(
      snap,
      (node) => node.role === "textbox" && node.name === "Email",
    );
    expect(email?.value).toBe("owner@example.com");
    expect(email?.ref).toMatch(/^e\d+$/);

    const disabled = findNode(
      snap,
      (node) => node.role === "button" && node.name === "Disabled action",
    );
    expect(disabled?.states).toMatchObject({ disabled: true });
    const remember = findNode(snap, (node) => node.role === "checkbox");
    expect(remember?.states).toMatchObject({ checked: true });

    const filledByRef = await browser.fill({
      runId: "run-a11y",
      ref: String(email?.ref),
      value: "new-owner@example.com",
    });
    expect(
      findNode(
        filledByRef,
        (node) => node.role === "textbox" && node.name === "Email",
      )?.value,
    ).toBe("new-owner@example.com");

    const clickedByRef = await browser.click({
      runId: "run-a11y",
      ref: String(button?.ref),
    });
    expect(clickedByRef.text).toContain("secret:[redacted]");
    expect(clickedByRef.text).not.toContain("hunter2-secret");
    expect(JSON.stringify(clickedByRef)).not.toContain("hunter2-secret");

    // CSS selector interaction remains backward compatible.
    const filledBySelector = await browser.fill({
      runId: "run-a11y",
      selector: "#email",
      value: "css-owner@example.com",
    });
    expect(filledBySelector.text).toContain("secret:[redacted]");
    const clickedBySelector = await browser.click({
      runId: "run-a11y",
      selector: "#reveal",
    });
    expect(clickedBySelector.text).toContain("secret:[redacted]");
  }, 30_000);

  it("exposes browser.snapshot and ref-based click/fill over RPC while respecting Takeover lock", async () => {
    const browser = runtime!.browser;
    await browser.navigate({
      runId: "run-rpc",
      url: `${site.url}/login`,
    });
    const callRpc = async (payload: Record<string, unknown>) => {
      const response = await runtime!.app.request("/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      return { status: response.status, body: await response.json() };
    };

    const snapshotResponse = await callRpc({
      method: "browser.snapshot",
      runId: "run-rpc",
    });
    expect(snapshotResponse.status).toBe(200);
    expect(snapshotResponse.body.ok).toBe(true);
    const snapshot = snapshotResponse.body.result;
    expect(JSON.stringify(snapshot)).not.toContain("hunter2-secret");

    const email = findNode(
      snapshot,
      (node) => node.role === "textbox" && node.name === "Email",
    );
    const fillResponse = await callRpc({
      method: "browser.fill",
      runId: "run-rpc",
      ref: String(email?.ref),
      value: "rpc-owner@example.com",
    });
    expect(fillResponse.status).toBe(200);
    expect(fillResponse.body.ok).toBe(true);
    expect(JSON.stringify(fillResponse.body.result)).toContain(
      "rpc-owner@example.com",
    );

    const invalidRef = await callRpc({
      method: "browser.click",
      runId: "run-rpc",
      ref: "not-a-ref",
    });
    expect(invalidRef.status).toBe(400);
    expect(invalidRef.body.ok).toBe(false);

    const locked = await browser.lockTakeover();
    expect(locked.locked).toBe(true);
    const blocked = await callRpc({
      method: "browser.snapshot",
      runId: "run-rpc",
    });
    expect(blocked.status).toBe(423);
    expect(blocked.body.error.code).toBe("BROWSER_TAKEOVER_LOCKED");
  }, 30_000);

  it("captures and redacts a complex page with 60+ interactive controls in one snapshot", async () => {
    const browser = runtime!.browser;
    const result = await browser.navigate({
      runId: "run-complex",
      url: `${site.url}/complex`,
    });
    const nodes = flattenNodes(result.accessibility?.nodes);
    const interactive = nodes.filter((node) =>
      ["button", "textbox", "checkbox", "link", "combobox"].includes(
        String(node.role),
      ),
    );
    expect(interactive.length).toBeGreaterThanOrEqual(60);
    expect(findNode(result, (node) => node.name === "Field 0")?.value).toBe(
      "safe-0",
    );
    expect(findNode(result, (node) => node.name === "Password")?.value).toBe(
      "[redacted]",
    );
    expect(findNode(result, (node) => node.name === "One-time code")?.value).toBe(
      "[redacted]",
    );
    expect(
      findNode(result, (node) => node.name === "Recovery phrase")?.value,
    ).toBe("[redacted]");
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("hunter2-secret");
    expect(serialized).not.toContain("777111");
    expect(serialized).not.toContain("phrase-secret-999");
  }, 30_000);

  it("falls back to public ariaSnapshot parsing and DOM collection when ariaSnapshotJSON throws or is unavailable", async () => {
    const executablePath = await findChromiumExecutable(
      process.env.MUSE_CHROMIUM_BIN?.trim() || undefined,
    );
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    try {
      const page = await browser.newPage();
      await page.goto(`${site.url}/login`);
      const publicOnly = {
        evaluate: page.evaluate.bind(page),
        locator: page.locator.bind(page),
      } as unknown as Page;
      const publicSnapshot = await captureAccessibilitySnapshot(publicOnly);
      expect(publicSnapshot.snapshot.nodes.length).toBeGreaterThan(0);
      expect(
        flattenNodes(publicSnapshot.snapshot.nodes as unknown as Array<Record<string, unknown>>)
          .find((node) => node.role === "button" && node.name === "Sign in"),
      ).toBeDefined();
      expect(JSON.stringify(publicSnapshot)).not.toContain("hunter2-secret");
      expect(JSON.stringify(publicSnapshot)).not.toContain("777111");

      const throwingJson = {
        ariaSnapshotJSON: async () => {
          throw new Error("ariaSnapshotJSON is unavailable");
        },
        evaluate: page.evaluate.bind(page),
        locator: page.locator.bind(page),
      } as unknown as Page;
      const fallbackSnapshot = await captureAccessibilitySnapshot(throwingJson);
      expect(
        flattenNodes(fallbackSnapshot.snapshot.nodes as unknown as Array<Record<string, unknown>>)
          .find((node) => node.role === "textbox" && node.name === "Password")
          ?.value,
      ).toBe("[redacted]");
      expect(JSON.stringify(fallbackSnapshot)).not.toContain("hunter2-secret");

      const domOnly = {
        evaluate: page.evaluate.bind(page),
        locator: () => ({
          ariaSnapshot: async () => {
            throw new Error("ariaSnapshot is unavailable");
          },
        }),
      } as unknown as Page;
      const domSnapshot = await captureAccessibilitySnapshot(domOnly);
      expect(domSnapshot.snapshot.nodes.length).toBeGreaterThan(0);
      expect(
        flattenNodes(domSnapshot.snapshot.nodes as unknown as Array<Record<string, unknown>>)
          .find((node) => node.role === "button" && node.name === "Sign in"),
      ).toBeDefined();
      expect(JSON.stringify(domSnapshot)).not.toContain("hunter2-secret");
    } finally {
      await browser.close();
    }
  }, 30_000);

  it("redacts sensitive fields inside open Shadow DOM roots and aria-labelledby labels in accessibility snapshots and text", async () => {
    const browser = runtime!.browser;
    const result = await browser.navigate({
      runId: "run-shadow",
      url: `${site.url}/shadow-login`,
    });
    expect(result.title).toBe("Shadow Login");
    const snap = await browser.snapshot("run-shadow");
    const nodes = flattenNodes(snap.accessibility?.nodes);
    expect(
      nodes.find((node) => node.role === "textbox" && node.name === "Password")
        ?.value,
    ).toBe("[redacted]");
    expect(
      nodes.find(
        (node) => node.role === "textbox" && node.name === "One-time code",
      )?.value,
    ).toBe("[redacted]");
    expect(
      nodes.find((node) => node.role === "textbox" && node.name === "API token")
        ?.value,
    ).toBe("[redacted]");
    expect(
      nodes.find(
        (node) => node.role === "textbox" && node.name === "Recovery secret",
      )?.value,
    ).toBe("[redacted]");
    expect(
      nodes.filter(
        (node) => node.role === "textbox" && node.value === "[redacted]",
      ).length,
    ).toBeGreaterThanOrEqual(4);
    const secrets = [
      "shadow-secret-123",
      "246810",
      "token-abc-999",
      "nested-secret-456",
      "135790",
    ];
    for (const secret of secrets) {
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(JSON.stringify(snap)).not.toContain(secret);
      expect(snap.text ?? "").not.toContain(secret);
    }
  }, 30_000);

  it("keeps Shadow DOM controls visible and redacted in public ariaSnapshot and DOM fallback modes", async () => {
    const executablePath = await findChromiumExecutable(
      process.env.MUSE_CHROMIUM_BIN?.trim() || undefined,
    );
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    try {
      const page = await browser.newPage();
      await page.goto(`${site.url}/shadow-login`);
      const secrets = [
        "shadow-secret-123",
        "246810",
        "token-abc-999",
        "nested-secret-456",
        "135790",
      ];

      const publicOnly = {
        evaluate: page.evaluate.bind(page),
        locator: page.locator.bind(page),
      } as unknown as Page;
      const publicSnapshot = await captureAccessibilitySnapshot(publicOnly);
      const publicNodes = flattenNodes(
        publicSnapshot.snapshot.nodes as unknown as Array<
          Record<string, unknown>
        >,
      );
      expect(
        publicNodes.find(
          (node) => node.role === "textbox" && node.name === "Password",
        )?.value,
      ).toBe("[redacted]");
      for (const secret of secrets) {
        expect(JSON.stringify(publicSnapshot)).not.toContain(secret);
      }

      const domOnly = {
        evaluate: page.evaluate.bind(page),
        locator: () => ({
          ariaSnapshot: async () => {
            throw new Error("ariaSnapshot is unavailable");
          },
        }),
      } as unknown as Page;
      const domSnapshot = await captureAccessibilitySnapshot(domOnly);
      const domNodes = flattenNodes(
        domSnapshot.snapshot.nodes as unknown as Array<Record<string, unknown>>,
      );
      expect(
        domNodes.find(
          (node) => node.role === "textbox" && node.name === "Password",
        )?.value,
      ).toBe("[redacted]");
      expect(
        domNodes.find(
          (node) => node.role === "textbox" && node.name === "API token",
        )?.value,
      ).toBe("[redacted]");
      expect(
        domNodes.find(
          (node) => node.role === "textbox" && node.name === "Recovery secret",
        )?.value,
      ).toBe("[redacted]");
      for (const secret of secrets) {
        expect(JSON.stringify(domSnapshot)).not.toContain(secret);
      }
    } finally {
      await browser.close();
    }
  }, 30_000);

});
