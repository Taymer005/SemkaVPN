from __future__ import annotations

import base64
import binascii
import ipaddress
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from .models import ParsedNode, ProbeResult

PROBE_URL = "https://www.gstatic.com/generate_204"
SUPPORTED_FINGERPRINTS = frozenset({
    "chrome", "firefox", "edge", "safari", "360", "qq",
    "ios", "android", "random", "randomized",
})


def _query(uri: str) -> dict[str, str]:
    values = parse_qs(urlsplit(uri).query, keep_blank_values=True)
    return {key: items[-1] for key, items in values.items() if items}


def _tls(query: dict[str, str], host: str, enabled: bool = True) -> dict:
    tls = {
        "enabled": enabled,
        "server_name": query.get("sni") or query.get("serverName") or query.get("host") or host,
        "insecure": False,
    }
    alpn = query.get("alpn")
    if alpn:
        tls["alpn"] = [part.strip() for part in alpn.split(",") if part.strip()]
    fingerprint = query.get("fp", "").lower()
    if fingerprint and fingerprint != "unsafe" and fingerprint in SUPPORTED_FINGERPRINTS:
        tls["utls"] = {"enabled": True, "fingerprint": fingerprint}
    return tls


def _transport(query: dict[str, str], network: str, host: str) -> dict | None:
    network = (network or "tcp").lower()
    if network in {"tcp", "raw", ""}:
        return None
    if network == "ws":
        headers = {"Host": query["host"]} if query.get("host") else {}
        return {"type": "ws", "path": query.get("path") or "", "headers": headers}
    if network == "grpc":
        return {
            "type": "grpc",
            "service_name": query.get("serviceName") or query.get("service_name") or "",
        }
    if network == "httpupgrade":
        return {
            "type": "httpupgrade",
            "path": query.get("path") or "",
            "host": query.get("host") or host,
        }
    if network in {"http", "h2"}:
        hosts = [part.strip() for part in query.get("host", "").split(",") if part.strip()]
        return {"type": "http", "path": query.get("path") or "", "host": hosts}
    return {"_unsupported": network}


def _valid_reality_public_key(value: str) -> bool:
    if not value:
        return False
    try:
        encoded = value.encode("ascii")
        encoded += b"=" * ((4 - len(encoded) % 4) % 4)
        decoded = base64.b64decode(encoded, altchars=b"-_", validate=True)
        return len(decoded) == 32
    except (ValueError, UnicodeEncodeError, binascii.Error):
        return False


def build_outbound(node: ParsedNode) -> dict | None:
    if node.protocol != "vless" or not node.uri.lower().startswith("vless://"):
        return None
    try:
        parsed = urlsplit(node.uri)
        query = _query(node.uri)
    except ValueError:
        return None
    host, port = node.host, node.port
    user_id = unquote(parsed.username or "")
    if not user_id or parsed.password is not None:
        return None

    security = query.get("security", "").lower()
    encryption = query.get("encryption", "none").lower()
    if encryption not in {"", "none"}:
        return None

    public_key = query.get("pbk") or query.get("pb") or query.get("publicKey") or ""
    if security == "reality":
        if not _valid_reality_public_key(public_key):
            return None
        short_id = query.get("sid") or query.get("shortId") or ""
        if not re.fullmatch(r"[0-9a-fA-F]{0,16}", short_id):
            return None
        fingerprint = (query.get("fp") or "chrome").lower()
        if fingerprint not in SUPPORTED_FINGERPRINTS:
            return None
    elif security not in {"", "none", "tls"}:
        return None

    flow = query.get("flow", "")
    if flow and flow != "xtls-rprx-vision":
        return None

    transport = _transport(query, query.get("type", "tcp"), host)
    if transport and transport.get("_unsupported"):
        return None
    if flow and transport:
        # Vision is only valid on the raw TCP VLESS stream.
        return None

    outbound = {
        "type": "vless",
        "tag": "proxy",
        "server": host,
        "server_port": port,
        "uuid": user_id,
        "tls": _tls(query, host, security in {"tls", "reality"}),
    }
    if flow:
        outbound["flow"] = flow
    if security == "reality":
        fingerprint = (query.get("fp") or "chrome").lower()
        outbound["tls"]["utls"] = {"enabled": True, "fingerprint": fingerprint}
        outbound["tls"]["reality"] = {
            "enabled": True,
            "public_key": public_key,
            "short_id": query.get("sid") or query.get("shortId") or "",
        }
    if transport:
        outbound["transport"] = transport
    return outbound


def _host_is_public(host: str, port: int) -> bool:
    try:
        records = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        return False
    if not records:
        return False
    for record in records:
        try:
            if not ipaddress.ip_address(record[4][0]).is_global:
                return False
        except ValueError:
            return False
    return True


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class SingBoxChecker:
    def __init__(self, timeout_seconds: int = 12, test_url: str = PROBE_URL, binary: str = "sing-box"):
        self.timeout_seconds = max(4, int(timeout_seconds))
        binary = os.environ.get("SEMKAVPN_SING_BOX", binary)
        self.binary = shutil.which(binary) or (binary if Path(binary).exists() else None)
        if test_url != PROBE_URL:
            raise ValueError(f"probe URL is fixed to {PROBE_URL} to prevent arbitrary outbound requests")
        self.test_url = PROBE_URL
        self.curl = shutil.which("curl")
        self._preflight_lock = threading.Lock()
        self._preflight_ok: bool | None = None

    def _target_available(self) -> bool:
        if self._preflight_ok is not None:
            return self._preflight_ok
        with self._preflight_lock:
            if self._preflight_ok is None:
                try:
                    result = subprocess.run(
                        [self.curl, "--disable", "--silent", "--show-error", "--output", os.devnull,
                         "--write-out", "%{http_code}", "--max-time", "8", self.test_url],
                        capture_output=True, text=True, timeout=10, check=False,
                    )
                    self._preflight_ok = result.returncode == 0 and result.stdout.strip() == "204"
                except (OSError, subprocess.TimeoutExpired):
                    self._preflight_ok = False
        return self._preflight_ok

    def check(self, node: ParsedNode) -> ProbeResult:
        if not self.binary or not self.curl:
            return ProbeResult("unknown", message="sing-box or curl is not installed")
        if not self._target_available():
            return ProbeResult("unknown", message="control HTTPS target is unavailable from the runner")
        outbound = build_outbound(node)
        if not outbound:
            return ProbeResult("unknown", message="VLESS variant is not supported by the probe adapter")
        if not _host_is_public(node.host, node.port):
            return ProbeResult("unknown", message="node host does not resolve exclusively to public IP addresses")

        port = _free_port()
        config = {
            "log": {"level": "error"},
            "inbounds": [{
                "type": "socks", "tag": "probe-in",
                "listen": "127.0.0.1", "listen_port": port,
            }],
            "outbounds": [outbound],
            "route": {"final": "proxy"},
        }
        with tempfile.TemporaryDirectory(prefix="semkavpn-probe-") as temp_dir:
            config_path = Path(temp_dir) / "config.json"
            config_path.write_text(json.dumps(config), encoding="utf-8")
            process = None
            try:
                process = subprocess.Popen(
                    [self.binary, "run", "-c", str(config_path)],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    stdin=subprocess.DEVNULL, start_new_session=(os.name != "nt"),
                )
                deadline = time.monotonic() + min(4.0, self.timeout_seconds / 2)
                ready = False
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        return ProbeResult(
                            "unknown",
                            message="sing-box rejected the generated config or exited before startup",
                        )
                    try:
                        with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                            ready = True
                            break
                    except OSError:
                        time.sleep(0.1)
                if not ready:
                    return ProbeResult(
                        "unknown", message="local SOCKS listener did not start; probe inconclusive"
                    )

                network_start = time.monotonic()
                result = subprocess.run(
                    [
                        self.curl, "--disable", "--silent", "--show-error", "--output", os.devnull,
                        "--write-out", "%{http_code}", "--connect-timeout", "4",
                        "--max-time", str(self.timeout_seconds),
                        "--proxy", f"socks5h://127.0.0.1:{port}", self.test_url,
                    ],
                    capture_output=True, text=True,
                    timeout=self.timeout_seconds + 2, check=False,
                )
                if result.returncode == 0 and result.stdout.strip() == "204":
                    return ProbeResult(
                        "success", (time.monotonic() - network_start) * 1000,
                        "HTTPS probe returned 204",
                    )
                message = (result.stderr or f"unexpected HTTP status: {result.stdout.strip()}").strip()
                return ProbeResult("failure", None, message[:180])
            except (OSError, subprocess.TimeoutExpired) as exc:
                return ProbeResult("unknown", message=str(exc)[:180])
            finally:
                if process is not None and process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=2)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=2)
