from __future__ import annotations

import ipaddress
import socket
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

import yaml

from .parser import parse_subscription


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urlparse(newurl)
        if parsed.scheme != "https" or not parsed.hostname:
            raise urllib.error.URLError("redirect to non-HTTPS URL blocked")
        _validate_public_host(parsed.hostname)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _validate_public_host(host: str) -> None:
    if host.lower() in {"localhost", "localhost.localdomain"}:
        raise ValueError("local source hosts are not allowed")
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            raise ValueError("non-public source IP is not allowed")
        return
    except ValueError as exc:
        try:
            ipaddress.ip_address(host)
        except ValueError:
            pass
        else:
            raise exc
    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses:
        raise ValueError(f"source host cannot be resolved: {host}")
    for item in addresses:
        ip = ipaddress.ip_address(item[4][0])
        if not ip.is_global:
            raise ValueError(f"source resolves to a non-public address: {host}")


def load_sources(path: str | Path, max_sources: int = 25) -> list[dict]:
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    sources = data.get("sources", [])
    if not isinstance(sources, list):
        raise ValueError("sources.yaml must contain a list named 'sources'")
    enabled = [s for s in sources if isinstance(s, dict) and s.get("enabled", True)]
    for source in enabled:
        if source.get("authorized") is not True:
            raise ValueError(
                f"source {source.get('name', '<unnamed>')} must set authorized: true; "
                "only ingest feeds you own or are explicitly allowed to test and republish"
            )
    if len(enabled) > max_sources:
        raise ValueError(f"source count exceeds configured limit ({max_sources})")
    for source in enabled:
        url = urlparse(str(source.get("url", "")))
        if url.scheme != "https" or not url.hostname:
            raise ValueError(f"source {source.get('name', '<unnamed>')} must use HTTPS")
    return enabled


def fetch_source(source: dict, timeout: int, max_bytes: int, user_agent: str) -> tuple[list, str | None]:
    url = str(source["url"])
    host = urlparse(url).hostname
    _validate_public_host(host or "")
    request = urllib.request.Request(
        url,
        headers={"User-Agent": user_agent, "Accept": "text/plain,application/octet-stream;q=0.9,*/*;q=0.5"},
    )
    opener = urllib.request.build_opener(SafeRedirectHandler())
    try:
        with opener.open(request, timeout=timeout) as response:
            final_url = urlparse(response.geturl())
            if final_url.scheme != "https":
                return [], "redirected to non-HTTPS URL"
            _validate_public_host(final_url.hostname or "")
            raw = response.read(max_bytes + 1)
            if len(raw) > max_bytes:
                return [], f"source exceeded {max_bytes} byte limit"
        text = raw.decode("utf-8-sig", errors="replace")
        nodes = parse_subscription(text, source=str(source.get("name", host)))
        return nodes[:int(source.get("max_nodes", 2000))], None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        return [], str(exc)[:240]
