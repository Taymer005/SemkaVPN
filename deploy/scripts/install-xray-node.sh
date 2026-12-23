#!/usr/bin/env bash
set -euo pipefail

: "${XRAY_UUID:?Set XRAY_UUID to a generated user UUID before provisioning}"
: "${XRAY_DOMAIN:?Set XRAY_DOMAIN to a domain you control before provisioning}"
: "${XRAY_PORT:?Set XRAY_PORT to the intended public TLS port before provisioning}"
: "${XRAY_WS_PATH:?Set XRAY_WS_PATH to a non-empty WebSocket path before provisioning}"

if [[ ! "${XRAY_UUID}" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$ ]]; then
  echo "XRAY_UUID must be a valid UUID." >&2
  exit 1
fi

if [[ ! "${XRAY_DOMAIN}" =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)+[A-Za-z]{2,63}$ ]]; then
  echo "XRAY_DOMAIN must be a valid fully-qualified domain name you control." >&2
  exit 1
fi

if [[ ! "${XRAY_PORT}" =~ ^[0-9]{1,5}$ ]] || (( XRAY_PORT < 1 || XRAY_PORT > 65535 )); then
  echo "XRAY_PORT must be an integer from 1 to 65535." >&2
  exit 1
fi

if [[ ! "${XRAY_WS_PATH}" =~ ^/[A-Za-z0-9._~/-]+$ ]] || "${XRAY_WS_PATH}" == *".."*; then
  echo "XRAY_WS_PATH must be a safe absolute URL path." >&2
  exit 1
fi

if (( EUID != 0 )); then
  echo "Run this template as root on a server you administer." >&2
  exit 1
fi

cat >&2 <<'NOTICE'
This script is a deployment template. Review it, configure TLS certificates and firewall rules,
and install Xray using your approved package/release process. It will not invent a domain,
certificate, UUID, public endpoint, or production payment node.
NOTICE

umask 077
install -d -m 0750 /etc/semkavpn
printf 'XRAY_UUID=%s\\nXRAY_DOMAIN=%s\\nXRAY_PORT=%s\\nXRAY_WS_PATH=%s\\n' \
  "${XRAY_UUID}" "${XRAY_DOMAIN}" "${XRAY_PORT}" "${XRAY_WS_PATH}" \
  > /etc/semkavpn/xray-node.env
chmod 0600 /etc/semkavpn/xray-node.env

echo "Node identity template written to /etc/semkavpn/xray-node.env. Complete Xray installation and TLS configuration before registration."
