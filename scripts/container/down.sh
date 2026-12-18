#!/usr/bin/env bash
# Stops and removes the Muse Local containers. Named volumes are kept by default.
# Pass --volumes to also delete persistent data, --network to delete muse-internal,
# or --all for both.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

remove_volumes=0
remove_network=0
for arg in "$@"; do
  case "$arg" in
    --volumes) remove_volumes=1 ;;
    --network) remove_network=1 ;;
    --all) remove_volumes=1; remove_network=1 ;;
    -h|--help)
      cat <<'EOF'
Usage: down.sh [--volumes] [--network] [--all]
  --volumes  Also delete muse-control-data and muse-sandbox-data
  --network  Also delete the internal network (requires both containers removed)
  --all      Both of the above
EOF
      exit 0
      ;;
    *) die "Unknown option: ${arg}" ;;
  esac
done

require_container_cli

log "stopping ${CONTROL_CONTAINER}"
remove_container_if_exists "$CONTROL_CONTAINER"
log "stopping ${SANDBOX_CONTAINER}"
remove_container_if_exists "$SANDBOX_CONTAINER"

if [ "$remove_volumes" -eq 1 ]; then
  for volume in "$CONTROL_DATA_VOLUME" "$SANDBOX_DATA_VOLUME"; do
    if container volume inspect "$volume" >/dev/null 2>&1; then
      log "deleting volume ${volume}"
      container volume delete "$volume" >/dev/null || die "Failed to delete volume ${volume}"
    fi
  done
fi

if [ "$remove_network" -eq 1 ]; then
  if container network list --quiet 2>/dev/null | grep -Fxq "$INTERNAL_NETWORK"; then
    log "deleting internal network ${INTERNAL_NETWORK}"
    container network delete "$INTERNAL_NETWORK" >/dev/null || die "Failed to delete network ${INTERNAL_NETWORK} (are containers still attached?)"
  fi
fi

log "Muse Local stopped."
