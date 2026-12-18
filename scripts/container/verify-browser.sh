#!/usr/bin/env bash
# Verifies the real Sandbox live-browser stack inside the running Apple
# container pair: Playwright Chromium navigation through Sentinel, page read,
# form fill, screenshot, Takeover mutex lock/release and websockify reachability.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

require_container_cli
container_exists "$CONTROL_CONTAINER" || die "${CONTROL_CONTAINER} is not running. Start with scripts/container/up.sh."
container_exists "$SANDBOX_CONTAINER" || die "${SANDBOX_CONTAINER} is not running. Start with scripts/container/up.sh."

log "running live-browser E2E checks from ${CONTROL_CONTAINER} against ${SANDBOX_CONTAINER}"
if ! OUTPUT="$(container exec "$CONTROL_CONTAINER" node -e '
  const fs = require("node:fs");
  const http = require("node:http");
  const net = require("node:net");
  let WebSocket;
  try {
    WebSocket = require("ws");
  } catch {
    WebSocket = require("/app/packages/control-plane/node_modules/ws");
  }

  dataUrl();
  function dataUrl() {
    const file = process.env.MUSE_SANDBOX_URL_FILE;
    let base = process.env.MUSE_SANDBOX_URL || "";
    if (file && fs.existsSync(file)) {
      base = fs.readFileSync(file, "utf8").trim() || base;
    }
    base = base.replace(/\/+$/, "");
    return base;
  }

  function rpc(base, payload, timeoutMs = 30000) {
    return fetch(base + "/rpc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    }).then(async (response) => ({
      status: response.status,
      body: await response.json(),
    }));
  }

  function startTarget() {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const html = "<!doctype html><html><head><title>Muse Browser E2E</title></head>" +
          "<body><h1 id=\"heading\">Browser check</h1>" +
          "<input id=\"name\" /><button id=\"go\">Go</button></body></html>";
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "content-length": String(Buffer.byteLength(html)),
        });
        res.end(html);
      });
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        resolve({ server, port: server.address().port });
      });
    });
  }

  function checkVnc(base) {
    const url = new URL(base);
    const port = Number(process.env.MUSE_SANDBOX_VNC_PORT || "6080");
    const wsUrl = "ws://" + url.hostname + ":" + port + "/websockify";
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(wsUrl, ["binary"], {
        handshakeTimeout: 8000,
      });
      const timer = setTimeout(() => {
        socket.terminate();
        reject(new Error("Timed out connecting to websockify " + wsUrl));
      }, 10000);
      socket.once("open", () => {
        clearTimeout(timer);
        socket.close();
        resolve(true);
      });
      socket.once("error", (error) => {
        clearTimeout(timer);
        reject(new Error("websockify connection failed: " + error.message));
      });
    });
  }

  (async () => {
    const base = dataUrl();
    const target = await startTarget();
    const runId = "verify-browser-" + Date.now();
    try {
      const nav = await rpc(base, {
        method: "browser.navigate",
        runId,
        url: "http://127.0.0.1:" + target.port + "/",
      });
      if (nav.status !== 200 || !nav.body.ok) {
        throw new Error("navigate failed: " + JSON.stringify(nav));
      }
      if (nav.body.result.title !== "Muse Browser E2E") {
        throw new Error("unexpected page title: " + JSON.stringify(nav.body.result));
      }

      const fill = await rpc(base, {
        method: "browser.fill",
        runId,
        selector: "#name",
        value: "Muse Local",
      });
      if (fill.status !== 200 || !fill.body.ok) {
        throw new Error("fill failed: " + JSON.stringify(fill));
      }

      const shot = await rpc(base, {
        method: "browser.screenshot",
        runId,
        path: "screenshots/verify-browser.png",
      });
      if (shot.status !== 200 || !shot.body.ok || shot.body.result.bytes <= 0) {
        throw new Error("screenshot failed: " + JSON.stringify(shot));
      }

      const lock = await rpc(base, { method: "browser.takeover.lock" });
      if (lock.status !== 200 || !lock.body.ok || !lock.body.result.locked) {
        throw new Error("takeover lock failed: " + JSON.stringify(lock));
      }
      const blocked = await rpc(base, { method: "browser.read", runId });
      if (blocked.status !== 423 || blocked.body.ok) {
        throw new Error("agent browser action was not blocked during Takeover: " + JSON.stringify(blocked));
      }
      const release = await rpc(base, { method: "browser.takeover.release" });
      if (
        release.status !== 200 ||
        !release.body.ok ||
        release.body.result.locked ||
        !release.body.result.page ||
        !release.body.result.page.url.includes("127.0.0.1")
      ) {
        throw new Error("takeover release failed: " + JSON.stringify(release));
      }

      const state = await rpc(base, { method: "browser.state" });
      if (!state.body.ok || !state.body.result.tabs.some((tab) => tab.runId === runId)) {
        throw new Error("browser state missing run tab: " + JSON.stringify(state));
      }

      const vnc = await checkVnc(base);
      await rpc(base, { method: "browser.closeTab", runId });
      console.log(JSON.stringify({ navigated: nav.body.result.url, screenshot: shot.body.result.path, vnc }));
    } finally {
      target.server.close();
    }
  })().catch((error) => {
    console.error(error);
    process.exit(1);
  });
')"; then
  die "Live-browser container verification failed."
fi

log "PASS: Sandbox Chromium -> Sentinel -> target, screenshot, Takeover mutex and websockify verified (${OUTPUT})"
