#!/usr/bin/env bash
# Starts the dual-container Muse Local topology using Apple's native `container` CLI:
#   muse-control  -> default (outbound) + muse-internal (private)
#   muse-sandbox  -> muse-internal only (no direct internet route)
#
# Startup order is deliberately one-way so Apple container IPAM never forces a
# restart loop:
#   1. start muse-control (never restarted) on the internal + outbound networks
#   2. read CONTROL_IP from container inspect and wait for Control Plane health
#   3. copy ONLY the public Sentinel root CA certificate out of Control Plane
#      into a read-only host directory mounted into the Sandbox trust store
#   4. start muse-sandbox with CONTROL_IP, Sentinel proxy env and CA mounted
#   5. write SANDBOX_IP into the Control Plane's /data/sandbox.url
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

require_container_cli
ensure_outbound_network "$OUTBOUND_NETWORK"

if [ ! -f "$MASTER_KEY_FILE" ]; then
  die "Vault master key not found at ${MASTER_KEY_FILE}. Run scripts/container/generate-master-key.sh and back up the key first."
fi

MASTER_KEY_DIR="$(cd "$(dirname "$MASTER_KEY_FILE")" && pwd)"
MASTER_KEY_NAME="$(basename "$MASTER_KEY_FILE")"

validate_bool_flag() {
  local name="$1"
  local val="$2"
  if [ "$val" != "0" ] && [ "$val" != "1" ]; then
    die "${name} must be 0 or 1 (got '${val}')."
  fi
}

validate_bool_flag "MUSE_SKIP_BUILD" "${MUSE_SKIP_BUILD:-0}"
validate_bool_flag "MUSE_BUILD_CONTROL" "${MUSE_BUILD_CONTROL:-1}"
validate_bool_flag "MUSE_BUILD_SANDBOX" "${MUSE_BUILD_SANDBOX:-1}"
validate_bool_flag "MUSE_PRUNE_IMAGES" "${MUSE_PRUNE_IMAGES:-1}"

build_control=1
build_sandbox=1
if [ "${MUSE_SKIP_BUILD:-0}" = "1" ]; then
  build_control=0
  build_sandbox=0
else
  build_control="${MUSE_BUILD_CONTROL:-1}"
  build_sandbox="${MUSE_BUILD_SANDBOX:-1}"
fi

if [ "$build_control" -eq 0 ] && ! container image inspect "$CONTROL_IMAGE" >/dev/null 2>&1; then
  die "Image ${CONTROL_IMAGE} not found locally; omit MUSE_SKIP_BUILD=1 / MUSE_BUILD_CONTROL=0 to build it first."
fi
if [ "$build_sandbox" -eq 0 ] && ! container image inspect "$SANDBOX_IMAGE" >/dev/null 2>&1; then
  die "Image ${SANDBOX_IMAGE} not found locally; omit MUSE_SKIP_BUILD=1 / MUSE_BUILD_SANDBOX=0 to build it first."
fi

built_any=0
if [ "$build_control" -eq 1 ]; then
  log "building ${CONTROL_IMAGE} (Dockerfile.control)"
  container build -t "$CONTROL_IMAGE" -f "${ROOT_DIR}/docker/Dockerfile.control" "$ROOT_DIR"
  built_any=1
fi
if [ "$build_sandbox" -eq 1 ]; then
  log "building ${SANDBOX_IMAGE} (Dockerfile.sandbox)"
  container build -t "$SANDBOX_IMAGE" -f "${ROOT_DIR}/docker/Dockerfile.sandbox" "$ROOT_DIR"
  built_any=1
fi

ensure_network_internal "$INTERNAL_NETWORK"
ensure_volume "$CONTROL_DATA_VOLUME"
ensure_volume "$SANDBOX_DATA_VOLUME"

# Start from a clean container pair; persistent data lives in named volumes.
remove_container_if_exists "$CONTROL_CONTAINER"
remove_container_if_exists "$SANDBOX_CONTAINER"

log "starting ${CONTROL_CONTAINER} on ${OUTBOUND_NETWORK} + ${INTERNAL_NETWORK}"
container run -d \
  --name "$CONTROL_CONTAINER" \
  --network "$OUTBOUND_NETWORK" \
  --network "$INTERNAL_NETWORK" \
  --publish "${MUSE_PORT}:8787" \
  --volume "${CONTROL_DATA_VOLUME}:/data" \
  --volume "${MASTER_KEY_DIR}:/run/secrets:ro" \
  --env "PORT=8787" \
  --env "MUSE_DATA_DIR=/data" \
  --env "MUSE_DB_PATH=/data/muse.sqlite3" \
  --env "MUSE_MASTER_KEY_FILE=/run/secrets/${MASTER_KEY_NAME}" \
  --env "MUSE_WEB_DIST=/app/packages/web/dist" \
  --env "MUSE_SANDBOX_URL_FILE=/data/sandbox.url" \
  --env "MUSE_SENTINEL_PROXY_HOST=0.0.0.0" \
  --env "MUSE_SENTINEL_PROXY_PORT=${SENTINEL_PROXY_PORT}" \
  --env "MUSE_SANDBOX_VNC_PORT=${SANDBOX_VNC_PORT}" \
  "$CONTROL_IMAGE" >/dev/null

CONTROL_IP="$(container_network_ip "$CONTROL_CONTAINER" "$INTERNAL_NETWORK")" \
  || die "Could not read ${CONTROL_CONTAINER} IPv4 address from 'container inspect' on ${INTERNAL_NETWORK}."
log "muse-control internal IP: ${CONTROL_IP}"

log "waiting for ${CONTROL_CONTAINER} health at http://127.0.0.1:${MUSE_PORT}/api/health"
if ! wait_for_http "http://127.0.0.1:${MUSE_PORT}/api/health" 90; then
  log "control plane health check failed; recent logs:"
  container logs "$CONTROL_CONTAINER" || true
  die "muse-control did not become healthy on port ${MUSE_PORT}."
fi

# Only the public certificate is copied out. The CA private key remains inside
# the Control Plane data volume and is never mounted into the Sandbox.
mkdir -p "$SENTINEL_CA_HOST_DIR"
chmod 0755 "$SENTINEL_CA_HOST_DIR"
rm -f "${SENTINEL_CA_HOST_DIR}/ca.crt" "${SENTINEL_CA_HOST_DIR}/ca.crt.tmp"
wrote_ca=0
for i in $(seq 1 20); do
  if container exec "$CONTROL_CONTAINER" cat /data/sentinel-ca/ca.crt \
    > "${SENTINEL_CA_HOST_DIR}/ca.crt.tmp" 2>/dev/null \
    && grep -q "BEGIN CERTIFICATE" "${SENTINEL_CA_HOST_DIR}/ca.crt.tmp"; then
    mv "${SENTINEL_CA_HOST_DIR}/ca.crt.tmp" "${SENTINEL_CA_HOST_DIR}/ca.crt"
    chmod 0644 "${SENTINEL_CA_HOST_DIR}/ca.crt"
    wrote_ca=1
    break
  fi
  rm -f "${SENTINEL_CA_HOST_DIR}/ca.crt.tmp"
  sleep 1
done
[ "$wrote_ca" -eq 1 ] || die "Could not read the Sentinel public CA certificate from ${CONTROL_CONTAINER}."
log "Sentinel public CA certificate exported to ${SENTINEL_CA_HOST_DIR}/ca.crt"

SENTINEL_PROXY_URL="http://${CONTROL_IP}:${SENTINEL_PROXY_PORT}"

# Apple custom networks have no container-name DNS: inject the already-started
# Control Plane address into the Sandbox at creation time. Only the public CA
# certificate directory is mounted read-only into the Sandbox.
log "starting ${SANDBOX_CONTAINER} on ${INTERNAL_NETWORK} (control ${CONTROL_IP}, sentinel proxy ${SENTINEL_PROXY_URL})"
container run -d \
  --name "$SANDBOX_CONTAINER" \
  --network "$INTERNAL_NETWORK" \
  --volume "${SANDBOX_DATA_VOLUME}:/sandbox" \
  --volume "${SENTINEL_CA_HOST_DIR}:/run/muse-ca:ro" \
  --env "MUSE_SANDBOX_PORT=${SANDBOX_PORT}" \
  --env "MUSE_CONTROL_INTERNAL_IP=${CONTROL_IP}" \
  --env "MUSE_CONTROL_INTERNAL_URL=http://${CONTROL_IP}:8787" \
  --env "MUSE_SENTINEL_CA_FILE=/run/muse-ca/ca.crt" \
  --env "HTTP_PROXY=${SENTINEL_PROXY_URL}" \
  --env "HTTPS_PROXY=${SENTINEL_PROXY_URL}" \
  --env "http_proxy=${SENTINEL_PROXY_URL}" \
  --env "https_proxy=${SENTINEL_PROXY_URL}" \
  --env "NO_PROXY=localhost,127.0.0.1,::1" \
  --env "no_proxy=localhost,127.0.0.1,::1" \
  --env "NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt" \
  --env "SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt" \
  --env "MUSE_SANDBOX_VNC_PORT=5900" \
  --env "MUSE_SANDBOX_WEBSOCKIFY_PORT=${SANDBOX_VNC_PORT}" \
  --env "MUSE_SANDBOX_BROWSER_PROFILE=/sandbox/browser-profile" \
  "$SANDBOX_IMAGE" >/dev/null

SANDBOX_IP="$(container_network_ip "$SANDBOX_CONTAINER" "$INTERNAL_NETWORK")" \
  || die "Could not read ${SANDBOX_CONTAINER} IPv4 address from 'container inspect' on ${INTERNAL_NETWORK}."
log "muse-sandbox internal IP: ${SANDBOX_IP}"

SANDBOX_URL="http://${SANDBOX_IP}:${SANDBOX_PORT}"
log "writing ${SANDBOX_URL} to /data/sandbox.url inside ${CONTROL_CONTAINER}"
wrote_url=0
for i in $(seq 1 15); do
  if container exec "$CONTROL_CONTAINER" sh -c \
    "printf '%s\n' '${SANDBOX_URL}' > /data/sandbox.url.tmp && mv /data/sandbox.url.tmp /data/sandbox.url" \
    >/dev/null 2>&1; then
    wrote_url=1
    break
  fi
  sleep 1
done
[ "$wrote_url" -eq 1 ] || die "Could not write /data/sandbox.url inside ${CONTROL_CONTAINER}."

log "verifying ${CONTROL_CONTAINER} -> ${SANDBOX_CONTAINER} health over ${INTERNAL_NETWORK}"
for i in $(seq 1 30); do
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
      .then((body) => {
        if (body.status !== "ok" || body.service !== "muse-sandbox") process.exit(1);
      })
      .catch(() => process.exit(1));
  ' >/dev/null 2>&1; then
    log "control plane reached sandbox health over internal network"
    break
  fi
  if [ "$i" -eq 30 ]; then
    log "sandbox logs:"
    container logs "$SANDBOX_CONTAINER" || true
    die "Control Plane could not reach Sandbox at ${SANDBOX_URL}."
  fi
  sleep 1
done

if [ "$built_any" -eq 1 ] && [ "${MUSE_PRUNE_IMAGES:-1}" = "1" ]; then
  log "pruning dangling images superseded by this build"
  if ! container image prune >/dev/null 2>&1; then
    log "warning: 'container image prune' failed; run it manually to reclaim dangling image snapshots"
  fi
fi

cat <<EOF

Muse Local is running.

  Web UI:        http://127.0.0.1:${MUSE_PORT}
  Control Plane: ${CONTROL_CONTAINER} (internal ${CONTROL_IP})
  Sandbox:       ${SANDBOX_CONTAINER} (internal ${SANDBOX_IP}, no outbound internet)
  Internal net:  ${INTERNAL_NETWORK} (--internal)
  Sentinel:      ${SENTINEL_PROXY_URL} (internal only; Sandbox HTTP_PROXY/HTTPS_PROXY)
  CA trust cert: ${SENTINEL_CA_HOST_DIR}/ca.crt (public only, mounted read-only in Sandbox)
  Data volumes:  ${CONTROL_DATA_VOLUME}, ${SANDBOX_DATA_VOLUME}
  Master key:    ${MASTER_KEY_FILE} (mounted read-only at /run/secrets/${MASTER_KEY_NAME})
  Sandbox URL:   ${SANDBOX_URL} (written to /data/sandbox.url)

Next:
  scripts/container/verify-isolation.sh   # prove sandbox cannot reach the internet
  scripts/container/verify-browser.sh     # prove Chromium/Sentinel/Takeover/VNC inside containers
  scripts/container/status.sh             # inspect the running pair
  scripts/container/down.sh               # stop both containers (data kept)
EOF
