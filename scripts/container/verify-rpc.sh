#!/usr/bin/env bash
# Verifies real Control Plane -> Sandbox RPC over the internal network inside the
# running Apple container pair: write/read/list roundtrip plus path-escape guard.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

require_container_cli
container_exists "$CONTROL_CONTAINER" || die "${CONTROL_CONTAINER} is not running. Start with scripts/container/up.sh."
container_exists "$SANDBOX_CONTAINER" || die "${SANDBOX_CONTAINER} is not running. Start with scripts/container/up.sh."

log "calling Sandbox RPC from ${CONTROL_CONTAINER} over ${INTERNAL_NETWORK}"
if ! OUTPUT="$(container exec "$CONTROL_CONTAINER" node -e '
  const fs = require("node:fs");
  const file = process.env.MUSE_SANDBOX_URL_FILE;
  let base = process.env.MUSE_SANDBOX_URL || "";
  if (file && fs.existsSync(file)) {
    base = fs.readFileSync(file, "utf8").trim() || base;
  }
  const endpoint = base.replace(/\/+$/, "") + "/rpc";

  async function rpc(payload) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  }

  (async () => {
    const marker = "muse-rpc-check-" + Date.now();
    const write = await rpc({
      method: "fs.write",
      path: "verify-rpc/check.txt",
      content: marker,
    });
    if (write.status !== 200 || !write.body.ok) {
      throw new Error("write failed: " + JSON.stringify(write));
    }
    const read = await rpc({
      method: "fs.read",
      path: "verify-rpc/check.txt",
    });
    if (read.status !== 200 || !read.body.ok || read.body.result.content !== marker) {
      throw new Error("read failed: " + JSON.stringify(read));
    }
    const list = await rpc({ method: "fs.list", path: "verify-rpc" });
    if (
      list.status !== 200 ||
      !list.body.ok ||
      !list.body.result.entries.some((entry) => entry.name === "check.txt")
    ) {
      throw new Error("list failed: " + JSON.stringify(list));
    }
    const escape = await rpc({ method: "fs.read", path: "../escape.txt" });
    if (
      escape.status !== 403 ||
      escape.body.ok ||
      escape.body.error.code !== "PATH_ESCAPE"
    ) {
      throw new Error("path escape guard failed: " + JSON.stringify(escape));
    }
    console.log(JSON.stringify({ bytes: write.body.result.bytesWritten, entries: list.body.result.entries.length }));
  })().catch((error) => {
    console.error(error);
    process.exit(1);
  });
')"; then
  die "Sandbox RPC verification failed."
fi

log "PASS: Sandbox RPC roundtrip and path boundary verified (${OUTPUT})"
