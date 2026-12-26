#!/usr/bin/env bash
# SemkaVPN operator installer: VLESS + REALITY + XTLS Vision on your own server.
# No domain or TLS certificate is needed. Debian/Ubuntu with systemd.
#
#   sudo bash install-xray-node.sh              install, or print the existing link again
#   sudo bash install-xray-node.sh --uninstall  stop publishing this server
#
# Optional environment variables:
#   PUBLIC_ADDRESS    public IP or domain of this server (detected when empty)
#   PORT              listening TCP port (default 443)
#   REALITY_TARGET    TLS 1.3 site to imitate (default www.microsoft.com:443)
#   SERVER_LABEL      name shown in HAPP
#   OPERATOR_NAME     public nickname used for attribution
#   SEMKAVPN_CONSENT  set to "yes" to accept the terms without a prompt
#   CONFIG_ONLY_DIR   write the server config there and install nothing (used by tests)
set -euo pipefail

XRAY_VERSION="v26.12.22"
XRAY_SHA_AMD64="70d9c5eaee8950b117c1a00ee118ae1e65d3bfd4217c7447a4b37b0cb9d7d34e"
XRAY_SHA_ARM64="8285bb6947cd549abdee391ec022860bdf1230a410b4fc57bd2ecbedbe9c4bd6"
SERVICE="semkavpn-xray"
LIB_DIR="/usr/local/lib/semkavpn"

PORT="${PORT:-443}"
REALITY_TARGET="${REALITY_TARGET:-www.microsoft.com:443}"
SERVER_LABEL="${SERVER_LABEL:-SemkaVPN volunteer}"
OPERATOR_NAME="${OPERATOR_NAME:-volunteer}"
PUBLIC_ADDRESS="${PUBLIC_ADDRESS:-}"
CONFIG_ONLY_DIR="${CONFIG_ONLY_DIR:-}"
STATE_DIR="${CONFIG_ONLY_DIR:-/etc/semkavpn}"
XRAY_BIN="${XRAY_BIN:-$LIB_DIR/xray}"

fail() { echo "Error: $*" >&2; exit 1; }

if [[ "${1:-}" == "--uninstall" ]]; then
  (( EUID == 0 )) || fail "run with sudo"
  systemctl disable --now "$SERVICE" 2>/dev/null || true
  rm -rf "/etc/systemd/system/$SERVICE.service" "$LIB_DIR" /etc/semkavpn
  systemctl daemon-reload
  echo "Removed. The server no longer accepts connections; SemkaVPN drops it at its next hourly check."
  exit 0
fi

[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && (( PORT >= 1 && PORT <= 65535 )) || fail "PORT must be 1-65535"
[[ "$REALITY_TARGET" =~ ^[A-Za-z0-9.-]+:[0-9]{1,5}$ ]] || fail "REALITY_TARGET must look like host:443"
[[ "$OPERATOR_NAME" =~ ^[A-Za-z0-9\ ._@-]{3,60}$ ]] || fail "OPERATOR_NAME: 3-60 Latin letters, digits, space or ._@-"
(( ${#SERVER_LABEL} >= 1 && ${#SERVER_LABEL} <= 60 )) || fail "SERVER_LABEL must be 1-60 characters"
SNI="${REALITY_TARGET%:*}"

cat >&2 <<'TERMS'

Before you continue / Перед установкой:
  1. This server is yours, or you are authorized to administer it.
     Это ваш сервер или у вас есть право им управлять.
  2. Its connection link will be PUBLIC in the SemkaVPN subscription; anyone can use it.
     Ссылка подключения будет ПУБЛИЧНОЙ: пользоваться сможет любой.
  3. SemkaVPN checks it every hour, including a ~1 MB speed test (about 0.7 GB a month).
     SemkaVPN проверяет сервер каждый час, включая замер скорости (~0,7 ГБ в месяц).
  4. Users' traffic leaves from your IP address, so abuse reports may reach you.
     Трафик пользователей идёт с вашего IP, и жалобы могут прийти вам.

TERMS
if [[ "${SEMKAVPN_CONSENT:-}" != "yes" ]]; then
  { : < /dev/tty; } 2>/dev/null || fail "no terminal; set SEMKAVPN_CONSENT=yes to accept the terms"
  read -r -p "Type yes to agree / Напишите yes для согласия: " answer < /dev/tty
  [[ "$answer" == "yes" ]] || fail "not accepted; nothing was installed"
fi

if [[ -z "$CONFIG_ONLY_DIR" ]]; then
  (( EUID == 0 )) || fail "run with sudo"
  command -v systemctl >/dev/null || fail "systemd is required"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl unzip ca-certificates iproute2 >/dev/null
  case "$(uname -m)" in
    x86_64) asset="Xray-linux-64.zip"; sha="$XRAY_SHA_AMD64" ;;
    aarch64|arm64) asset="Xray-linux-arm64-v8a.zip"; sha="$XRAY_SHA_ARM64" ;;
    *) fail "unsupported CPU: $(uname -m)" ;;
  esac
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/xray.zip" "https://github.com/XTLS/Xray-core/releases/download/$XRAY_VERSION/$asset"
  echo "$sha  $tmp/xray.zip" | sha256sum -c - >/dev/null || fail "Xray checksum mismatch"
  install -d -m 0755 "$LIB_DIR"
  unzip -o -q "$tmp/xray.zip" xray geoip.dat -d "$LIB_DIR"
  chmod 0755 "$LIB_DIR/xray"
  rm -rf "$tmp"
fi

if [[ -z "$PUBLIC_ADDRESS" ]]; then
  PUBLIC_ADDRESS="$(curl -4 -fsS --max-time 10 https://api.ipify.org || curl -4 -fsS --max-time 10 https://ifconfig.me/ip || true)"
fi
[[ "$PUBLIC_ADDRESS" =~ ^[A-Za-z0-9.:-]+$ ]] || fail "could not detect the public address; set PUBLIC_ADDRESS"
[[ "$PUBLIC_ADDRESS" =~ ^(10\.|127\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]] \
  && fail "$PUBLIC_ADDRESS is a private address; set PUBLIC_ADDRESS to the public one"

install -d -m 0750 "$STATE_DIR"
# Keys are kept across runs so that an already published link stays valid.
if [[ -f "$STATE_DIR/node.env" ]]; then
  # shellcheck disable=SC1091
  source "$STATE_DIR/node.env"
else
  UUID="$("$XRAY_BIN" uuid)"
  keys="$("$XRAY_BIN" x25519)"
  PRIVATE_KEY="$(awk -F': *' '/^PrivateKey/ {print $2}' <<<"$keys")"
  PUBLIC_KEY="$(awk -F': *' '/PublicKey/ {print $2}' <<<"$keys")"
  SHORT_ID="$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
  [[ -n "$PRIVATE_KEY" && -n "$PUBLIC_KEY" ]] || fail "could not generate REALITY keys"
  ( umask 077; printf 'UUID=%s\nPRIVATE_KEY=%s\nPUBLIC_KEY=%s\nSHORT_ID=%s\n' \
      "$UUID" "$PRIVATE_KEY" "$PUBLIC_KEY" "$SHORT_ID" > "$STATE_DIR/node.env" )
fi

# The freedom "firewall" keeps public users away from the operator's own network and from SMTP.
( umask 027; cat > "$STATE_DIR/config.json" <<JSON
{
  "log": { "loglevel": "warning" },
  "inbounds": [{
    "listen": "0.0.0.0",
    "port": $PORT,
    "protocol": "vless",
    "settings": { "clients": [{ "id": "$UUID", "flow": "xtls-rprx-vision" }], "decryption": "none" },
    "streamSettings": {
      "network": "raw",
      "security": "reality",
      "realitySettings": { "target": "$REALITY_TARGET", "serverNames": ["$SNI"], "privateKey": "$PRIVATE_KEY", "shortIds": ["$SHORT_ID"] }
    },
    "sniffing": { "enabled": true, "destOverride": ["http", "tls", "quic"] }
  }],
  "outbounds": [
    { "protocol": "freedom", "tag": "direct", "settings": { "firewall": [
      { "action": "block", "ip": ["geoip:private"] },
      { "action": "block", "network": "tcp", "port": "25" }
    ] } },
    { "protocol": "freedom", "tag": "block", "settings": { "firewall": [{ "action": "block" }] } }
  ],
  "routing": { "rules": [{ "type": "field", "protocol": ["bittorrent"], "outboundTag": "block" }] }
}
JSON
)

if [[ -z "$CONFIG_ONLY_DIR" ]]; then
  id -u semkavpn >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin semkavpn
  chown -R root:semkavpn /etc/semkavpn
  chmod 0640 /etc/semkavpn/config.json
  XRAY_LOCATION_ASSET="$LIB_DIR" "$XRAY_BIN" run -test -c /etc/semkavpn/config.json >/dev/null || fail "Xray rejected the config"
  systemctl stop "$SERVICE" 2>/dev/null || true
  [[ -z "$(ss -H -ltn "sport = :$PORT")" ]] || fail "port $PORT is busy; free it or set PORT"
  cat > "/etc/systemd/system/$SERVICE.service" <<UNIT
[Unit]
Description=SemkaVPN Xray node (VLESS + REALITY)
After=network-online.target
Wants=network-online.target

[Service]
User=semkavpn
Group=semkavpn
Environment=XRAY_LOCATION_ASSET=$LIB_DIR
ExecStart=$XRAY_BIN run -c /etc/semkavpn/config.json
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
Restart=on-failure
RestartSec=5
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable --now "$SERVICE" >/dev/null
  sleep 2
  systemctl is-active --quiet "$SERVICE" || { journalctl -u "$SERVICE" -n 20 --no-pager >&2; fail "the service did not start"; }
  if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow "$PORT/tcp" >/dev/null; fi
fi

urlencode() {
  local LC_ALL=C text="$1" out="" char code i
  for (( i = 0; i < ${#text}; i++ )); do
    char="${text:i:1}"
    case "$char" in
      [a-zA-Z0-9.~_-]) out+="$char" ;;
      *) code=$(( $(printf '%d' "'$char") & 255 )); printf -v char '%%%02X' "$code"; out+="$char" ;;
    esac
  done
  printf '%s' "$out"
}

host="$PUBLIC_ADDRESS"
[[ "$host" == *:* ]] && host="[$host]"
LINK="vless://$UUID@$host:$PORT?type=tcp&security=reality&encryption=none&flow=xtls-rprx-vision&sni=$SNI&fp=chrome&pbk=$PUBLIC_KEY&sid=$SHORT_ID#$(urlencode "$SERVER_LABEL")"

cat <<OUT

Server is ready. Open TCP port $PORT in your hosting firewall or router if needed.

SEMKAVPN_LINK=$LINK

Send the next line PRIVATELY to the SemkaVPN maintainer (not in a public issue).
Replace ISSUE_NUMBER with your consent issue:
https://github.com/Taymer005/SemkaVPN/issues/new?template=volunteer-vless-server.yml

SEMKAVPN_ENTRY={"link":"$LINK","operator":"$OPERATOR_NAME","consentUrl":"https://github.com/Taymer005/SemkaVPN/issues/ISSUE_NUMBER","kind":"volunteer","permissionGranted":true,"publicAccessGranted":true,"activeCheckGranted":true}
OUT
