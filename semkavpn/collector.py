from __future__ import annotations

import ipaddress
import json
import os
import re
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
    except ValueError:
        ip = None
    if ip is not None:
        if not ip.is_global:
            raise ValueError("non-public source IP is not allowed")
        return

    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses:
        raise ValueError("source host cannot be resolved")
    for item in addresses:
        address = ipaddress.ip_address(item[4][0])
        if not address.is_global:
            raise ValueError("source resolves to a non-public address")


def _load_secret_sources() -> list[dict]:
    raw = os.environ.get("SEMKAVPN_SOURCES_JSON", "").strip()
    if not raw:
        return []
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError("SEMKAVPN_SOURCES_JSON must contain a valid JSON array") from exc
    if not isinstance(data, list) or any(not isinstance(item, dict) for item in data):
        raise TypeError("SEMKAVPN_SOURCES_JSON must contain an array of source objects")
    return data


def load_sources(path: str | Path, max_sources: int = 25) -> list[dict]:
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise TypeError("sources.yaml must contain a YAML object")
    file_sources = data.get("sources", [])
    if not isinstance(file_sources, list):
        raise TypeError("sources.yaml must contain a list named sources")

    combined = file_sources + _load_secret_sources()
    enabled = [dict(source) for source in combined
               if isinstance(source, dict) and source.get("enabled", True)]
    if len(enabled) > max_sources:
        raise ValueError(f"source count exceeds configured limit ({max_sources})")

    for index, source in enumerate(enabled, start=1):
        name = str(source.get("name") or f"source-{index}")[:80]
        source["name"] = name
        if source.get("authorized") is not True:
            raise ValueError(
                f"source {name} must set authorized: true; only ingest feeds you own "
                "or are explicitly allowed to test and republish"
            )

        url_env = source.get("url_env")
        url_value = os.environ.get(str(url_env), "") if url_env else source.get("url", "")
        if not isinstance(url_value, str) or not url_value.strip():
            variable = str(url_env) if url_env else "url"
            raise ValueError(f"source {name} has no URL (check {variable})")
        url = urlparse(url_value.strip())
        if url.scheme != "https" or not url.hostname:
            raise ValueError(f"source {name} must use an HTTPS URL")
        if url.username or url.password:
            raise ValueError(f"source {name} must not embed credentials in the URL")
        if len(url_value) > 4096:
            raise ValueError(f"source {name} URL is too long")

        max_nodes = source.get("max_nodes", 2000)
        if not isinstance(max_nodes, int) or isinstance(max_nodes, bool) or not 1 <= max_nodes <= 10000:
            raise ValueError(f"source {name} max_nodes must be an integer from 1 to 10000")

        # Keep the resolved URL only in memory. It is never written to the public status file.
        source["url"] = url_value.strip()
        source.pop("url_env", None)

    return enabled


def _safe_error(exc: Exception, source_url: str) -> str:
    message = str(exc).replace(source_url, "[source URL redacted]")
    message = re.sub(r"https?://[^\s'\"]+", "[URL redacted]", message)
    return message[:240] or exc.__class__.__name__


def fetch_source(source: dict, timeout: int, max_bytes: int, user_agent: str) -> tuple[list, str | None]:
    url = str(source["url"])
    host = urlparse(url).hostname
    try:
        _validate_public_host(host or "")
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": user_agent,
                "Accept": "text/plain,application/octet-stream;q=0.9,*/*;q=0.5",
            },
        )
        opener = urllib.request.build_opener(SafeRedirectHandler())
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
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, TypeError, UnicodeError) as exc:
        return [], _safe_error(exc, url)
