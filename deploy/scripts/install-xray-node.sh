#!/usr/bin/env bash
set -euo pipefail

: "${XRAY_UUID:?Set XRAY_UUID to a generated user UUID before provisioning}"
: "${XRAY_DOMAIN:?Set XRAY_DOMAIN to a domain you control before provisioning}"
: "${XRAY_PORT:?Set XRAY_PORT to the intended public TLS port before provisioning}"
: "${XRAY_WS_PATH:?Set XRAY_WS_PATH to a non-empty WebSocket path before provisioning}"

cat >&2 <<'NOTICE'
This script is a deployment template. Review it, configure TLS certificates and firewall rules,
and install Xray using your approved package/release process. It will not invent a domain,
certificate, UUID, public endpoint, or production payment node.
NOTICE

install -d -m 0750 /etc/semkavpn
cat > /etc/semkavpn/xray-node.env <<EOF
XRAY_UUID=${XRAY_UUID}
XRAY_DOMAIN=${XRAY_DOMAIN}
XRAY_PORT=${XRAY_PORT}
XRAY_WS_PATH=${XRAY_WS_PATH}
EOF
chmod 0600 /etc/semkavpn/xray-node.env

echo "Node identity template written to /etc/semkavpn/xray-node.env. Complete Xray installation and TLS configuration before registration."
