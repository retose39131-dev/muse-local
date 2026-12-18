#!/usr/bin/env bash
# Runs the full smoke verification suite against the running dual-container pair:
#   1. topology and health status
#   2. network isolation (Sandbox has no direct internet route)
#   3. Control Plane -> Sandbox RPC over the internal network
#   4. Live Browser, Sentinel proxy, Takeover mutex and noVNC/websockify
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

require_container_cli
container_exists "$CONTROL_CONTAINER" || die "${CONTROL_CONTAINER} is not running. Start with scripts/container/up.sh."
container_exists "$SANDBOX_CONTAINER" || die "${SANDBOX_CONTAINER} is not running. Start with scripts/container/up.sh."

log "running dual-container smoke verification"
"${SCRIPT_DIR}/status.sh"
"${SCRIPT_DIR}/verify-isolation.sh"
"${SCRIPT_DIR}/verify-rpc.sh"
"${SCRIPT_DIR}/verify-browser.sh"
log "all container smoke checks passed."
