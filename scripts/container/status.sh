#!/usr/bin/env bash
# Shows the dual-container topology, internal IPs and health endpoints.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

require_container_cli

for name in "$CONTROL_CONTAINER" "$SANDBOX_CONTAINER"; do
  if container inspect "$name" >/dev/null 2>&1; then
    sandbox_state="$(container inspect "$name" | python3 -c 'import json,sys; d=json.load(sys.stdin); c=d[0] if isinstance(d,list) else d; print((c.get("status") or {}).get("state","unknown"))' 2>/dev/null || true)"
    log "${name}: ${sandbox_state:-unknown}"
  else
    log "${name}: not created"
  fi
done

if control_ip="$(container_network_ip "$CONTROL_CONTAINER" "$INTERNAL_NETWORK" 2>/dev/null)"; then
  log "control internal IP (${INTERNAL_NETWORK}): ${control_ip}"
fi
if sandbox_ip="$(container_network_ip "$SANDBOX_CONTAINER" "$INTERNAL_NETWORK" 2>/dev/null)"; then
  log "sandbox internal IP (${INTERNAL_NETWORK}): ${sandbox_ip}"
fi

if curl -fsS --max-time 3 "http://127.0.0.1:${MUSE_PORT}/api/health" >/dev/null 2>&1; then
  log "control plane health: ok (http://127.0.0.1:${MUSE_PORT})"
else
  log "control plane health: unreachable"
fi

if container exec "$CONTROL_CONTAINER" node -e '
  const fs = require("node:fs");
  const file = process.env.MUSE_SANDBOX_URL_FILE;
  let base = process.env.MUSE_SANDBOX_URL || "";
  if (file && fs.existsSync(file)) {
    base = fs.readFileSync(file, "utf8").trim() || base;
  }
  const url = base.replace(/\/+$/, "") + "/health";
  fetch(url, { signal: AbortSignal.timeout(2000) })
    .then((r) => { if (!r.ok) process.exit(1); return r.json(); })
    .then((body) => { if (body.status !== "ok") process.exit(1); })
    .catch(() => process.exit(1));
' >/dev/null 2>&1; then
  log "control -> sandbox health: ok"
else
  log "control -> sandbox health: unreachable"
fi
