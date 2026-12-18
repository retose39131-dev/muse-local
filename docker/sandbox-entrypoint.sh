#!/bin/sh
# Refreshes the Sandbox trust store with the public Sentinel root CA certificate
# mounted read-only from the host. The CA private key never enters the Sandbox.
set -eu

CA_SOURCE="${MUSE_SENTINEL_CA_FILE:-/run/muse-ca/ca.crt}"
CA_ANCHOR_DIR="/usr/local/share/ca-certificates"
CA_ANCHOR="${CA_ANCHOR_DIR}/muse-sentinel-ca.crt"
CA_BUNDLE="/etc/ssl/certs/ca-certificates.crt"

if [ -f "$CA_SOURCE" ]; then
  mkdir -p "$CA_ANCHOR_DIR"
  cp "$CA_SOURCE" "$CA_ANCHOR"
  chmod 0644 "$CA_ANCHOR"
  if command -v update-ca-certificates >/dev/null 2>&1; then
    update-ca-certificates >/dev/null 2>&1 || true
  fi

  # Chromium on Debian reads NSS databases rather than the OpenSSL bundle.
  if command -v certutil >/dev/null 2>&1; then
    for nss_db in /root/.pki/nssdb /sandbox/browser-profile/nssdb; do
      mkdir -p "$nss_db"
      if [ ! -f "$nss_db/cert9.db" ]; then
        certutil -N -d "sql:${nss_db}" --empty-password >/dev/null 2>&1 || true
      fi
      certutil -D -d "sql:${nss_db}" -n "Muse Sentinel Local Root CA" >/dev/null 2>&1 || true
      certutil -A -d "sql:${nss_db}" -n "Muse Sentinel Local Root CA" -t "C,," -i "$CA_SOURCE" >/dev/null 2>&1 || true
    done
  fi
fi

# Keep proxy settings available to login shells spawned inside the Sandbox.
if [ -n "${HTTP_PROXY:-}" ] || [ -n "${HTTPS_PROXY:-}" ]; then
  mkdir -p /etc/profile.d
  cat > /etc/profile.d/muse-sentinel-proxy.sh <<EOF
export HTTP_PROXY="${HTTP_PROXY:-}"
export HTTPS_PROXY="${HTTPS_PROXY:-}"
export http_proxy="${http_proxy:-${HTTP_PROXY:-}}"
export https_proxy="${https_proxy:-${HTTPS_PROXY:-}}"
export NO_PROXY="${NO_PROXY:-localhost,127.0.0.1,::1}"
export no_proxy="${no_proxy:-${NO_PROXY:-localhost,127.0.0.1,::1}}"
EOF
  chmod 0644 /etc/profile.d/muse-sentinel-proxy.sh
fi

if [ -f "$CA_BUNDLE" ]; then
  export NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-$CA_BUNDLE}"
  export SSL_CERT_FILE="${SSL_CERT_FILE:-$CA_BUNDLE}"
fi

# Starts the Xvfb + TigerVNC + noVNC/websockify stack used by the headed
# Chromium live browser and Owner Takeover. VNC itself binds to loopback only;
# noVNC is exposed on the internal container network and proxied to the Web UI
# through the authenticated Control Plane /api/browser/vnc WebSocket tunnel.
start_graphics_stack() {
  if [ "${MUSE_SANDBOX_BROWSER_HEADLESS:-0}" = "1" ]; then
    return 0
  fi

  export DISPLAY="${DISPLAY:-:99}"
  geometry="${MUSE_BROWSER_GEOMETRY:-1440x900x24}"
  vnc_port="${MUSE_SANDBOX_VNC_PORT:-5900}"
  ws_port="${MUSE_SANDBOX_WEBSOCKIFY_PORT:-6080}"
  novnc_web="${MUSE_NOVNC_WEB:-/usr/share/novnc}"

  if command -v Xvfb >/dev/null 2>&1; then
    Xvfb "$DISPLAY" -screen 0 "$geometry" -nolisten tcp -ac >/var/log/muse-xvfb.log 2>&1 &
    sleep 0.5
  fi

  if command -v x0vncserver >/dev/null 2>&1; then
    x0vncserver -display "$DISPLAY" -rfbport "$vnc_port" \
      -interface 127.0.0.1 -SecurityTypes None >/var/log/muse-x0vnc.log 2>&1 &
  elif command -v Xvnc >/dev/null 2>&1; then
    Xvnc "$DISPLAY" -geometry "${geometry%x*}" -depth 24 \
      -rfbport "$vnc_port" -interface 127.0.0.1 -SecurityTypes None \
      >/var/log/muse-xvnc.log 2>&1 &
  fi

  if command -v websockify >/dev/null 2>&1; then
    websockify --web="$novnc_web" "0.0.0.0:${ws_port}" "127.0.0.1:${vnc_port}" \
      >/var/log/muse-websockify.log 2>&1 &
  fi
}

start_graphics_stack

exec "$@"
