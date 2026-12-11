from __future__ import annotations

import base64
import binascii
import ipaddress
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from .models import ParsedNode, ProbeResult

PROBE_URLS = ("https://www.gstatic.com/generate_204", "https://cp.cloudflare.com/generate_204")
SUPPORTED_FLOWS = {"", "xtls-rprx-vision", "xtls-rprx-vision-udp443"}
SUPPORTED_NETWORKS = {"", "tcp", "raw", "ws", "grpc", "xhttp", "splithttp", "httpupgrade"}


def _query(uri: str) -> dict[str, str]:
    parsed = parse_qs(urlsplit(uri).query, keep_blank_values=True)
    return {key: values[-1] for key, values in parsed.items() if values}


def _first(query: dict[str, str], *keys: str, default: str = "") -> str:
    for key in keys:
        value = query.get(key, "")
        if value:
            return value
    return default


def _public_host(host: str) -> bool:
    try:
        addresses = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError:
        return False
    if not addresses:
        return False
    for item in addresses:
        try:
            if not ipaddress.ip_address(item[4][0]).is_global:
                return False
        except ValueError:
            return False
    return True


def _valid_reality_key(value: str) -> bool:
    if not value:
        return False
    try:
        encoded = value.encode("ascii")
        encoded += b"=" * ((4 - len(encoded) % 4) % 4)
        decoded = base64.b64decode(encoded, altchars=b"-_", validate=True)
        return len(decoded) == 32
    except (ValueError, UnicodeEncodeError, binascii.Error):
        return False


def _valid_short_id(value: str) -> bool:
    return len(value) <= 16 and len(value) % 2 == 0 and all(
        char in "0123456789abcdefABCDEF" for char in value
    )


def build_xray_outbound(node: ParsedNode) -> dict | None:
    if node.protocol != "vless" or not node.uri.lower().startswith("vless://"):
        return None

    try:
        parsed = urlsplit(node.uri)
        query = _query(node.uri)
        user_id = unquote(parsed.username or "")
    except (ValueError, TypeError):
        return None

    if not user_id or parsed.password is not None or not node.host or not 1 <= node.port <= 65535:
        return None

    network = _first(query, "type", "network", default="tcp").lower()
    if network not in SUPPORTED_NETWORKS:
        return None
    if network in {"", "tcp", "raw"}:
        network = "raw"
    elif network == "splithttp":
        network = "xhttp"

    security = query.get("security", "none").lower()
    if security not in {"none", "tls", "reality"}:
        return None

    encryption = query.get("encryption", "none") or "none"
    if encryption != "none":
        # Post-quantum VLESS Encryption is version/key specific; never silently
        # omit it from a probe, because that would test a different configuration.
        return None

    flow = query.get("flow", "")
    if flow not in SUPPORTED_FLOWS:
        return None
    if flow and network != "raw":
        return None

    if security == "reality":
        if network not in {"raw", "grpc", "xhttp"}:
            return None
        public_key = _first(query, "pbk", "pb", "publicKey", "password")
        short_id = _first(query, "sid", "shortId")
        if not _valid_reality_key(public_key) or not _valid_short_id(short_id):
            return None
        reality = {
            "serverName": _first(query, "sni", "serverName", default=node.host),
            "fingerprint": _first(query, "fp", default="chrome"),
            "password": public_key,
            "shortId": short_id,
        }
        spider_x = _first(query, "spx", "spiderX")
        if spider_x:
            reality["spiderX"] = spider_x
        stream_security = {"security": "reality", "realitySettings": reality}
    elif security == "tls":
        if network in {"raw", "ws", "grpc", "xhttp", "httpupgrade"}:
            tls = {
                "serverName": _first(query, "sni", "serverName", default=node.host),
                "allowInsecure": False,
            }
            fingerprint = query.get("fp", "").lower()
            if fingerprint and fingerprint not in {"unsafe", "none"}:
                tls["fingerprint"] = fingerprint
            alpn = [item.strip() for item in query.get("alpn", "").split(",") if item.strip()]
            if alpn:
                tls["alpn"] = alpn
            stream_security = {"security": "tls", "tlsSettings": tls}
        else:
            return None
    else:
        if network not in {"raw", "ws", "grpc", "xhttp", "httpupgrade"}:
            return None
        stream_security = {"security": "none"}

    stream_settings = {"network": network, **stream_security}

    if network == "ws":
        ws_settings = {"path": query.get("path", "")}
        host_header = _first(query, "host")
        if host_header:
            ws_settings["headers"] = {"Host": host_header.split(",")[0].strip()}
        stream_settings["wsSettings"] = ws_settings
    elif network == "grpc":
        grpc_settings = {
            "serviceName": _first(query, "serviceName", "service_name"),
            "multiMode": _first(query, "mode").lower() in {"multi", "multimode"},
        }
        authority = _first(query, "authority", "host")
        if authority:
            grpc_settings["authority"] = authority
        stream_settings["grpcSettings"] = grpc_settings
    elif network == "xhttp":
        xhttp_settings = {
            "path": query.get("path", ""),
            "mode": _first(query, "mode", default="auto"),
        }
        host_header = _first(query, "host")
        if host_header:
            xhttp_settings["host"] = host_header
        extra = query.get("extra")
        if extra:
            try:
                decoded_extra = json.loads(extra)
            except (json.JSONDecodeError, TypeError):
                return None
            if not isinstance(decoded_extra, dict):
                return None
            xhttp_settings["extra"] = decoded_extra
        stream_settings["xhttpSettings"] = xhttp_settings
    elif network == "httpupgrade":
        httpupgrade_settings = {"path": query.get("path", "")}
        host_header = _first(query, "host")
        if host_header:
            httpupgrade_settings["host"] = host_header
        stream_settings["httpupgradeSettings"] = httpupgrade_settings

    user = {"id": user_id, "encryption": encryption}
    if flow:
        user["flow"] = flow

    return {
        "tag": "proxy",
        "protocol": "vless",
        "settings": {
            "vnext": [{
                "address": node.host,
                "port": node.port,
                "users": [user],
            }]
        },
        "streamSettings": stream_settings,
    }


class XrayChecker:
    def __init__(
        self,
        timeout_seconds: int = 200,
        test_url: str | None = None,
        binary: str = "xray",
    ):
        self.timeout_seconds = max(5, int(timeout_seconds))
        binary = os.environ.get("SEMKAVPN_XRAY", binary)
        self.binary = shutil.which(binary) or (binary if Path(binary).exists() else None)
        if test_url is not None and test_url not in PROBE_URLS:
            raise ValueError("probe URL must be one of the pinned HTTPS control targets")
        self.test_urls = (test_url,) if test_url else PROBE_URLS
        self.curl = shutil.which("curl")

    @staticmethod
    def _port() -> int:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.bind(("127.0.0.1", 0))
            return int(sock.getsockname()[1])

    def check(self, node: ParsedNode) -> ProbeResult:
        if not self.binary:
            return ProbeResult("unknown", message="Xray-core is not installed")
        if not self.curl:
            return ProbeResult("unknown", message="curl is not installed")

        outbound = build_xray_outbound(node)
        if outbound is None:
            return ProbeResult("unknown", message="VLESS transport or security parameters are unsupported or invalid")
        if not _public_host(node.host):
            return ProbeResult("unknown", message="server host DNS does not resolve exclusively to public IP addresses")

        socks_port = self._port()
        config = {
            "log": {"loglevel": "warning", "access": "none"},
            "inbounds": [{
                "tag": "probe-in",
                "listen": "127.0.0.1",
                "port": socks_port,
                "protocol": "socks",
                "settings": {"auth": "noauth", "udp": False},
            }],
            "outbounds": [
                outbound,
                {"tag": "direct", "protocol": "freedom", "settings": {}},
            ],
            "routing": {
                "domainStrategy": "AsIs",
                "rules": [{
                    "type": "field",
                    "inboundTag": ["probe-in"],
                    "outboundTag": "proxy",
                }],
            },
        }

        with tempfile.TemporaryDirectory(prefix="semkavpn-xray-probe-") as temp_dir:
            config_path = Path(temp_dir) / "config.json"
            log_path = Path(temp_dir) / "xray.log"
            config_path.write_text(json.dumps(config), encoding="utf-8")
            process = None
            try:
                validation = subprocess.run(
                    [self.binary, "-test", "-c", str(config_path)],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if validation.returncode != 0:
                    detail = (validation.stderr or validation.stdout or "configuration rejected").strip()
                    return ProbeResult(
                        "unknown",
                        message=f"Xray config rejected: {detail[-240:]}"[:180],
                    )

                with log_path.open("w", encoding="utf-8") as log_file:
                    process = subprocess.Popen(
                        [self.binary, "run", "-c", str(config_path)],
                        stdout=subprocess.DEVNULL,
                        stderr=log_file,
                        stdin=subprocess.DEVNULL,
                    )
                    deadline = time.monotonic() + 30
                    ready = False
                    while time.monotonic() < deadline:
                        if process.poll() is not None:
                            log_file.flush()
                            detail = log_path.read_text(encoding="utf-8", errors="replace")[-500:]
                            return ProbeResult("unknown", message=f"Xray failed to start: {detail.strip()}"[:180])
                        try:
                            with socket.create_connection(("127.0.0.1", socks_port), timeout=0.25):
                                ready = True
                                break
                        except OSError:
                            time.sleep(0.1)
                    if not ready:
                        return ProbeResult("unknown", message="Xray SOCKS listener did not start")

                    failures = []
                    probe_deadline = time.monotonic() + self.timeout_seconds
                    for target in self.test_urls:
                        remaining = probe_deadline - time.monotonic()
                        if remaining <= 0:
                            failures.append(f"{target}: overall probe timeout")
                            break
                        probe_start = time.monotonic()
                        connect_timeout = min(20.0, max(5.0, remaining))
                        try:
                            result = subprocess.run(
                                [
                                    self.curl, "--disable", "--silent", "--show-error",
                                    "--output", os.devnull, "--write-out", "%{http_code}",
                                    "--connect-timeout", str(round(connect_timeout, 1)),
                                    "--max-time", str(round(remaining, 1)),
                                    "--proxy", f"socks5h://127.0.0.1:{socks_port}", target,
                                ],
                                capture_output=True,
                                text=True,
                                timeout=remaining + 3,
                                check=False,
                            )
                        except subprocess.TimeoutExpired:
                            failures.append(f"{target}: timed out")
                            continue
                        elapsed = (time.monotonic() - probe_start) * 1000
                        if result.returncode == 0 and result.stdout.strip() == "204":
                            return ProbeResult("success", elapsed, "Xray proxy HTTPS probe returned 204")
                        message = (result.stderr or f"HTTP {result.stdout.strip() or 'no response'}").strip()
                        failures.append(f"{target}: {message[:100]}")

                    log_file.flush()
                    detail = log_path.read_text(encoding="utf-8", errors="replace")[-500:]
                    message = "; ".join(failures)
                    if detail.strip():
                        message = f"{message}; Xray: {detail.strip()}"
                    return ProbeResult("failure", None, message[:180])
            except (OSError, subprocess.TimeoutExpired) as exc:
                return ProbeResult("unknown", message=f"Xray probe exception: {exc}"[:180])
            finally:
                if process is not None and process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=2)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=2)
