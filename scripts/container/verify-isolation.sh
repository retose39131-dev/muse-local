#!/usr/bin/env bash
# Verifies the core network boundary of the dual-container topology:
#   1. muse-sandbox cannot reach the public internet directly.
#   2. muse-control can reach muse-sandbox over the --internal network by IP.
#   3. muse-sandbox is attached only to the internal network.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

require_container_cli
container_exists "$CONTROL_CONTAINER" || die "${CONTROL_CONTAINER} is not running. Start with scripts/container/up.sh."
container_exists "$SANDBOX_CONTAINER" || die "${SANDBOX_CONTAINER} is not running. Start with scripts/container/up.sh."

log "checking that ${SANDBOX_CONTAINER} has no outbound internet access"
if container exec "$SANDBOX_CONTAINER" env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY \
  curl -fsS --connect-timeout 5 --max-time 8 https://1.1.1.1 -o /dev/null >/dev/null 2>&1; then
  die "ISOLATION FAILURE: ${SANDBOX_CONTAINER} reached https://1.1.1.1 directly."
fi
if container exec "$SANDBOX_CONTAINER" env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY \
  curl -fsS --connect-timeout 5 --max-time 8 https://example.com -o /dev/null >/dev/null 2>&1; then
  die "ISOLATION FAILURE: ${SANDBOX_CONTAINER} reached https://example.com directly."
fi
log "PASS: direct outbound internet from Sandbox is blocked"

log "checking Sandbox proxy environment and Sentinel CA trust mount"
if ! container exec "$SANDBOX_CONTAINER" sh -c '[ -n "$HTTP_PROXY" ] && [ -n "$HTTPS_PROXY" ] && [ -f /run/muse-ca/ca.crt ] && [ -f /usr/local/share/ca-certificates/muse-sentinel-ca.crt ]'; then
  die "FAIL: Sandbox is missing the Sentinel proxy environment or public CA trust certificate."
fi
log "PASS: Sandbox outbound proxy env and Sentinel CA trust certificate are configured"

log "checking that ${CONTROL_CONTAINER} reaches ${SANDBOX_CONTAINER} health over ${INTERNAL_NETWORK}"
if ! container exec "$CONTROL_CONTAINER" node -e '
  const fs = require("node:fs");
  const file = process.env.MUSE_SANDBOX_URL_FILE;
  let base = process.env.MUSE_SANDBOX_URL || "";
  if (file && fs.existsSync(file)) {
    base = fs.readFileSync(file, "utf8").trim() || base;
  }
  const url = base.replace(/\/+$/, "") + "/health";
  fetch(url, { signal: AbortSignal.timeout(3000) })
    .then((r) => { if (!r.ok) process.exit(1); return r.json(); })
    .then((body) => {
      if (body.status !== "ok" || body.service !== "muse-sandbox") process.exit(1);
      console.log(JSON.stringify(body));
    })
    .catch((error) => { console.error(error); process.exit(1); });
' >/dev/null; then
  die "FAIL: ${CONTROL_CONTAINER} could not reach ${SANDBOX_CONTAINER} health."
fi
log "PASS: Control Plane -> Sandbox health succeeds over internal network"

SANDBOX_NETWORK_COUNT="$(container inspect "$SANDBOX_CONTAINER" | python3 -c '
import json, sys
data = json.load(sys.stdin)
container = data[0] if isinstance(data, list) else data
print(len(((container.get("status") or {}).get("networks") or [])))
')"
if [ "$SANDBOX_NETWORK_COUNT" != "1" ]; then
  die "ISOLATION FAILURE: ${SANDBOX_CONTAINER} is attached to ${SANDBOX_NETWORK_COUNT} networks (expected 1: ${INTERNAL_NETWORK})."
fi
SANDBOX_NETWORK_NAME="$(container inspect "$SANDBOX_CONTAINER" | python3 -c '
import json, sys
data = json.load(sys.stdin)
container = data[0] if isinstance(data, list) else data
network = ((container.get("status") or {}).get("networks") or [{}])[0].get("network", "")
print(network)
')"
if [ "$SANDBOX_NETWORK_NAME" != "$INTERNAL_NETWORK" ]; then
  die "ISOLATION FAILURE: ${SANDBOX_CONTAINER} is on network '${SANDBOX_NETWORK_NAME}', expected '${INTERNAL_NETWORK}'."
fi
log "PASS: Sandbox is attached only to ${INTERNAL_NETWORK}"

log "network isolation verification complete."
