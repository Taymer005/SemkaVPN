from __future__ import annotations

import html
import ipaddress
import json
import os
import re
import socket
import urllib.error
import urllib.request
from datetime import UTC, datetime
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

        source_format = str(source.get("format", "text")).lower()
        if source_format not in {"text", "json", "outlinekeys"}:
            raise ValueError(f"source {name} format must be text, json or outlinekeys")
        source["format"] = source_format
        if source_format == "json":
            sections = source.get("json_sections")
            if sections is not None and (
                not isinstance(sections, list)
                or not sections
                or any(not isinstance(item, str) or not item for item in sections)
            ):
                raise ValueError(f"source {name} json_sections must be a non-empty list of names")

        metadata_url = source.get("metadata_url")
        if metadata_url is not None:
            if not isinstance(metadata_url, str) or not metadata_url.strip():
                raise ValueError(f"source {name} metadata_url must be a non-empty HTTPS URL")
            metadata_parsed = urlparse(metadata_url.strip())
            if metadata_parsed.scheme != "https" or not metadata_parsed.hostname:
                raise ValueError(f"source {name} metadata_url must use HTTPS")
            if metadata_parsed.username or metadata_parsed.password or len(metadata_url) > 4096:
                raise ValueError(f"source {name} metadata_url is invalid")

        max_age = source.get("max_age_hours")
        if max_age is not None and (
            not isinstance(max_age, (int, float))
            or isinstance(max_age, bool)
            or not 1 <= max_age <= 168
        ):
            raise ValueError(f"source {name} max_age_hours must be from 1 to 168")
        if max_age is not None and source_format not in {"json", "outlinekeys"} and not metadata_url:
            raise ValueError(
                f"source {name} text max_age_hours requires metadata_url"
            )
        if metadata_url and max_age is None:
            raise ValueError(
                f"source {name} metadata_url requires max_age_hours"
            )
        if metadata_url:
            source["metadata_url"] = metadata_url.strip()

        # Keep the resolved URL only in memory. It is never written to the public status file.
        source["url"] = url_value.strip()
        source.pop("url_env", None)

    return enabled


def _extract_json_uris(data: object, sections: list[str] | None = None) -> list[str]:
    """Extract VLESS URIs from selected JSON sections without trusting arbitrary string fields."""
    roots = [data]
    if sections is not None:
        if not isinstance(data, dict):
            return []
        roots = [data.get(section) for section in sections]

    found: list[str] = []

    def visit(value: object) -> None:
        if isinstance(value, dict):
            for field in ("best", "key"):
                candidate = value.get(field)
                if isinstance(candidate, str) and candidate.lstrip().lower().startswith("vless://"):
                    found.append(candidate.strip())
            for field, child in value.items():
                if field not in {"best", "key"}:
                    visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    for root in roots:
        visit(root)
    return list(dict.fromkeys(found))


def _parse_source_timestamp(value: object) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    normalized = value.strip().replace(" UTC", "+00:00")
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def _source_age_error(value: object, source: dict, field_name: str) -> str | None:
    updated_at = _parse_source_timestamp(value)
    if updated_at is None:
        return f"source metadata has no valid {field_name} timestamp"
    source["upstream_updated_at"] = updated_at.isoformat().replace("+00:00", "Z")
    age_seconds = (datetime.now(UTC) - updated_at).total_seconds()
    max_age_hours = float(source["max_age_hours"])
    if age_seconds < -300:
        return "source timestamp is unexpectedly in the future"
    if age_seconds > max_age_hours * 3600:
        return f"source is older than {max_age_hours:g} hours"
    return None


def _safe_error(exc: Exception, source_url: str) -> str:
    message = str(exc).replace(source_url, "[source URL redacted]")
    message = re.sub(r"https?://[^\s'\"]+", "[URL redacted]", message)
    return message[:240] or exc.__class__.__name__



def _fetch_outlinekeys_nodes(
    listing_html: str,
    source: dict,
    opener,
    timeout: int,
    max_bytes: int,
    user_agent: str,
) -> tuple[list, str | None]:
    """Read a small page of public VLESS cards and fetch their public detail pages."""
    key_ids = list(dict.fromkeys(
        re.findall(r"""href=["']?/key/(\d+)/?["']?""", listing_html, flags=re.IGNORECASE)
    ))
    key_ids = key_ids[:int(source.get("max_nodes", 40))]
    if not key_ids:
        return [], "OutlineKeys listing contained no public VLESS key links"

    from time import sleep

    nodes = []
    checked_times = []
    failures = 0
    source_name = str(source.get("name", "OutlineKeys.com VLESS"))
    max_age_hours = float(source.get("max_age_hours", 2))
    for key_id in key_ids:
        detail_url = f"https://outlinekeys.com/key/{key_id}/"
        try:
            _validate_public_host("outlinekeys.com")
            request = urllib.request.Request(
                detail_url,
                headers={
                    "User-Agent": user_agent,
                    "Accept": "text/html,application/xhtml+xml",
                },
            )
            with opener.open(request, timeout=timeout) as response:
                final_url = urlparse(response.geturl())
                if final_url.scheme != "https" or final_url.hostname != "outlinekeys.com":
                    raise ValueError("key detail redirected outside OutlineKeys HTTPS")
                raw = response.read(min(max_bytes, 500_000) + 1)
                if len(raw) > min(max_bytes, 500_000):
                    raise ValueError("key detail exceeded size limit")
            page = html.unescape(raw.decode("utf-8-sig", errors="replace"))
            if not re.search(r"\bOnline\b", page, flags=re.IGNORECASE):
                continue
            timestamp_match = re.search(
                r"checked\s+(\d{1,2}\s+[A-Za-z]{3}\s+\d{4},\s+\d{2}:\d{2}\s+UTC)",
                page,
                flags=re.IGNORECASE,
            )
            if not timestamp_match:
                continue
            try:
                checked_at = datetime.strptime(
                    timestamp_match.group(1), "%d %b %Y, %H:%M UTC"
                ).replace(tzinfo=UTC)
            except ValueError:
                continue
            age_seconds = (datetime.now(UTC) - checked_at).total_seconds()
            if age_seconds < -300 or age_seconds > max_age_hours * 3600:
                continue
            uri_match = re.search(r"vless://[^\s<>\"']+", page, flags=re.IGNORECASE)
            if not uri_match:
                continue
            uri = uri_match.group(0).rstrip(".,);")
            parsed = parse_subscription(uri, source=source_name)
            if parsed:
                nodes.extend(parsed[:1])
                checked_times.append(checked_at)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError, UnicodeError):
            failures += 1
        sleep(0.15)

    if checked_times:
        newest = max(checked_times)
        source["upstream_updated_at"] = newest.isoformat().replace("+00:00", "Z")
    if not nodes:
        return [], (
            "OutlineKeys returned no VLESS keys within the freshness window"
            if failures == 0
            else f"OutlineKeys detail pages failed or were stale ({failures} request errors)"
        )
    return nodes, None


def fetch_source(source: dict, timeout: int, max_bytes: int, user_agent: str) -> tuple[list, str | None]:
    url = str(source["url"])
    host = urlparse(url).hostname
    try:
        _validate_public_host(host or "")
        opener = urllib.request.build_opener(SafeRedirectHandler())

        # Some text/base64 feeds publish their generation timestamp in a
        # separate manifest. Validate that manifest before accepting the feed.
        metadata_url = source.get("metadata_url")
        if metadata_url:
            metadata_url = str(metadata_url)
            metadata_host = urlparse(metadata_url).hostname
            _validate_public_host(metadata_host or "")
            metadata_request = urllib.request.Request(
                metadata_url,
                headers={
                    "User-Agent": user_agent,
                    "Accept": "application/json",
                },
            )
            with opener.open(metadata_request, timeout=timeout) as metadata_response:
                metadata_final = urlparse(metadata_response.geturl())
                if metadata_final.scheme != "https":
                    return [], "metadata redirected to non-HTTPS URL"
                _validate_public_host(metadata_final.hostname or "")
                metadata_raw = metadata_response.read(max_bytes + 1)
                if len(metadata_raw) > max_bytes:
                    return [], f"metadata exceeded {max_bytes} byte limit"
            metadata = json.loads(metadata_raw.decode("utf-8-sig", errors="replace"))
            metadata_field = str(source.get("updated_at_field", "generated_at"))
            timestamp_value = (
                metadata.get(metadata_field)
                if isinstance(metadata, dict)
                else None
            )
            age_error = _source_age_error(timestamp_value, source, metadata_field)
            if age_error:
                return [], age_error

        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": user_agent,
                "Accept": "application/json,text/plain,application/octet-stream;q=0.9,*/*;q=0.5",
            },
        )
        with opener.open(request, timeout=timeout) as response:
            final_url = urlparse(response.geturl())
            if final_url.scheme != "https":
                return [], "redirected to non-HTTPS URL"
            _validate_public_host(final_url.hostname or "")
            raw = response.read(max_bytes + 1)
            if len(raw) > max_bytes:
                return [], f"source exceeded {max_bytes} byte limit"
        text = raw.decode("utf-8-sig", errors="replace")
        if source.get("format", "text") == "outlinekeys":
            return _fetch_outlinekeys_nodes(text, source, opener, timeout, max_bytes, user_agent)
        if source.get("format", "text") == "json":
            data = json.loads(text)
            max_age_hours = source.get("max_age_hours")
            if max_age_hours is not None and not source.get("metadata_url"):
                updated_field = str(source.get("updated_at_field", "updated_at"))
                timestamp_value = (
                    data.get(updated_field) if isinstance(data, dict) else None
                )
                age_error = _source_age_error(timestamp_value, source, updated_field)
                if age_error:
                    return [], age_error
            entries = _extract_json_uris(data, source.get("json_sections"))
            if not entries:
                return [], "JSON source contained no VLESS entries in selected sections"
            text = "\n".join(entries)
        nodes = parse_subscription(text, source=str(source.get("name", host)))
        return nodes[:int(source.get("max_nodes", 2000))], None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, TypeError, UnicodeError) as exc:
        return [], _safe_error(exc, url)
