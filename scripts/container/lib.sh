#!/usr/bin/env bash
# Shared configuration and helpers for the Apple `container` orchestration scripts.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"

CONTROL_CONTAINER="${MUSE_CONTROL_CONTAINER:-muse-control}"
SANDBOX_CONTAINER="${MUSE_SANDBOX_CONTAINER:-muse-sandbox}"
CONTROL_IMAGE="${MUSE_CONTROL_IMAGE:-muse-control:local}"
SANDBOX_IMAGE="${MUSE_SANDBOX_IMAGE:-muse-sandbox:local}"
INTERNAL_NETWORK="${MUSE_INTERNAL_NETWORK:-muse-internal}"
OUTBOUND_NETWORK="${MUSE_OUTBOUND_NETWORK:-default}"
CONTROL_DATA_VOLUME="${MUSE_CONTROL_DATA_VOLUME:-muse-control-data}"
SANDBOX_DATA_VOLUME="${MUSE_SANDBOX_DATA_VOLUME:-muse-sandbox-data}"

MUSE_PORT="${MUSE_PORT:-8787}"
SANDBOX_PORT="${MUSE_SANDBOX_PORT:-8788}"
SENTINEL_PROXY_PORT="${MUSE_SENTINEL_PROXY_PORT:-8790}"
SANDBOX_VNC_PORT="${MUSE_SANDBOX_VNC_PORT:-6080}"
MUSE_STATE_DIR="${MUSE_STATE_DIR:-${HOME}/.muse-local}"
MASTER_KEY_FILE="${MUSE_MASTER_KEY_FILE:-${MUSE_STATE_DIR}/master.key}"
SENTINEL_CA_HOST_DIR="${MUSE_SENTINEL_CA_HOST_DIR:-${MUSE_STATE_DIR}/sentinel-ca}"

log() {
  printf '[muse-container] %s\n' "$*"
}

die() {
  printf '[muse-container] ERROR: %s\n' "$*" >&2
  exit 1
}

require_container_cli() {
  command -v container >/dev/null 2>&1 \
    || die "Apple 'container' CLI not found. Install it on macOS 26+ and run 'container system start'."
}

container_exists() {
  container inspect "$1" >/dev/null 2>&1
}

remove_container_if_exists() {
  local name="$1"
  if container_exists "$name"; then
    container stop "$name" >/dev/null 2>&1 || true
    container delete "$name" >/dev/null 2>&1 || container delete --force "$name" >/dev/null 2>&1 || true
  fi
}

ensure_network_internal() {
  local network="$1"
  if container network list --quiet 2>/dev/null | grep -Fxq "$network"; then
    return 0
  fi
  log "creating internal network ${network}"
  container network create --internal "$network" >/dev/null
}

ensure_outbound_network() {
  local network="$1"
  if ! container network list --quiet 2>/dev/null | grep -Fxq "$network"; then
    die "network '${network}' not found. Start the container service with 'container system start' first."
  fi
}

ensure_volume() {
  local volume="$1"
  if container volume inspect "$volume" >/dev/null 2>&1; then
    return 0
  fi
  log "creating persistent volume ${volume}"
  container volume create "$volume" >/dev/null
}

# Prints the IPv4 address (without CIDR suffix) of a container on a given network.
# Uses python3, jq, or macOS JXA as available; never relies on custom-network DNS.
container_network_ip() {
  local container_name="$1"
  local network="$2"
  local json ip

  json="$(container inspect "$container_name" 2>/dev/null)" || return 1

  if command -v python3 >/dev/null 2>&1; then
    ip="$(printf '%s' "$json" | python3 -c '
import json, sys
data = json.load(sys.stdin)
container = data[0] if isinstance(data, list) else data
networks = (container.get("status") or {}).get("networks") or []
want = sys.argv[1]
for item in networks:
    if item.get("network") == want:
        print(str(item.get("ipv4Address", "")).split("/")[0])
        sys.exit(0)
sys.exit(1)
' "$network")"
  elif command -v jq >/dev/null 2>&1; then
    ip="$(printf '%s' "$json" | jq -r --arg network "$network" '
      (if type == "array" then .[0] else . end)
      | (.status.networks // [])
      | map(select(.network == $network))
      | .[0].ipv4Address // empty
    ' | head -n1 | cut -d/ -f1)"
  elif command -v osascript >/dev/null 2>&1; then
    ip="$(osascript -l JavaScript -e '
      function run(argv) {
        const data = JSON.parse(argv[0]);
        const container = Array.isArray(data) ? data[0] : data;
        const networks = (container.status && container.status.networks) || [];
        const match = networks.find((item) => item.network === argv[1]);
        if (!match || !match.ipv4Address) return "";
        return String(match.ipv4Address).split("/")[0];
      }
    ' "$json" "$network")"
  else
    die "Need python3, jq or osascript to parse 'container inspect' JSON."
  fi

  ip="$(printf '%s' "$ip" | tr -d '[:space:]')"
  [ -n "$ip" ] || return 1
  printf '%s\n' "$ip"
}

wait_for_http() {
  local url="$1"
  local attempts="${2:-60}"
  local i
  for ((i = 1; i <= attempts; i++)); do
    if curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}
