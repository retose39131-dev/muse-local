#!/usr/bin/env bash
# Generates the host-side Vault master key (32 random bytes, base64 encoded).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

if [ -f "$MASTER_KEY_FILE" ]; then
  chmod 600 "$MASTER_KEY_FILE" 2>/dev/null || true
  log "master key already exists at ${MASTER_KEY_FILE}"
  log "back it up offline; without it Vault secrets cannot be decrypted."
  exit 0
fi

command -v openssl >/dev/null 2>&1 || die "openssl is required to generate the Vault master key."
mkdir -p "$(dirname "$MASTER_KEY_FILE")"
chmod 700 "$(dirname "$MASTER_KEY_FILE")" 2>/dev/null || true
umask 077
openssl rand -base64 32 | tr -d '\n' > "$MASTER_KEY_FILE"
printf '\n' >> "$MASTER_KEY_FILE"
chmod 600 "$MASTER_KEY_FILE"

log "generated Vault master key at ${MASTER_KEY_FILE} (mode 600)"
log "back it up offline. Losing this key makes Vault secrets unrecoverable."
