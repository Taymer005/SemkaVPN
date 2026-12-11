from __future__ import annotations

import base64
import binascii
import hashlib
import ipaddress
import re
from urllib.parse import parse_qs, unquote, urlencode, urlsplit, urlunsplit
from uuid import UUID

from .models import ParsedNode

# VLESS is the only accepted URI scheme.
SUPPORTED_SCHEMES = frozenset({"vless"})
LINK_RE = re.compile(r"(?i)vless://[^\s\"'<>]+")


def _decode_b64(value: str) -> bytes:
    value = value.strip()
    value += "=" * ((4 - len(value) % 4) % 4)
    try:
        return base64.urlsafe_b64decode(value.encode("ascii"))
    except (ValueError, binascii.Error, UnicodeEncodeError):
        return base64.b64decode(value.encode("ascii"), validate=True)


def _public_host(host: str) -> bool:
    if not host:
        return False
    normalized = host.rstrip(".").lower()
    if normalized in {"localhost", "localhost.localdomain"} or normalized.endswith(
        (".localhost", ".local", ".internal", ".test", ".invalid")
    ):
        return False
    try:
        return ipaddress.ip_address(normalized).is_global
    except ValueError:
        if len(normalized) > 253:
            return False
        labels = normalized.split(".")
        if any(not label or len(label) > 63 for label in labels):
            return False
        return all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", label) for label in labels)


def _normal_uri(uri: str) -> tuple[str, str]:
    parts = urlsplit(uri)
    query = {
        key: values[-1]
        for key, values in parse_qs(parts.query, keep_blank_values=True).items()
        if values
    }

    # Normalize aliases so the same Xray profile has one stable identity.
    aliases = {
        "sni": ("serverName",),
        "pbk": ("pb", "publicKey", "password"),
        "sid": ("shortId",),
        "spx": ("spiderX",),
        "serviceName": ("service_name",),
    }
    for canonical, alternatives in aliases.items():
        if not query.get(canonical):
            for alternative in alternatives:
                if query.get(alternative):
                    query[canonical] = query[alternative]
                    break
        for alternative in alternatives:
            query.pop(alternative, None)

    network = (query.get("type") or query.get("network") or "tcp").strip().lower()
    network = {"raw": "tcp", "splithttp": "xhttp"}.get(network, network)
    query.pop("network", None)
    query["type"] = network

    security = (query.get("security") or "none").strip().lower()
    query["security"] = security

    # These options are not part of a RAW/TCP connection. Public feeds often
    # vary them as junk metadata, creating dozens of fake "different" servers.
    irrelevant_by_network = {
        "tcp": {"host", "path", "authority", "serviceName", "mode", "extra"},
        "ws": {"authority", "serviceName", "mode", "extra"},
        "grpc": {"path", "extra"},
        "xhttp": {"authority", "serviceName"},
        "httpupgrade": {"authority", "serviceName", "mode", "extra"},
    }
    for key in irrelevant_by_network.get(network, set()):
        query.pop(key, None)

    if security != "reality":
        for key in ("pbk", "sid", "spx"):
            query.pop(key, None)
    if security not in {"tls", "reality"}:
        for key in ("sni", "fp", "alpn", "allowInsecure", "insecure"):
            query.pop(key, None)
    if security == "reality":
        for key in ("alpn", "allowInsecure", "insecure"):
            query.pop(key, None)

    query_items = sorted(query.items())
    clean = urlunsplit(("vless", parts.netloc.lower(), parts.path, urlencode(query_items), ""))
    return clean, clean


def parse_node(uri: str, source: str = "") -> ParsedNode | None:
    uri = uri.strip().strip("\"'<> ").rstrip(",;)")
    # Some upstream feeds JSON-escape query separators inside plain-text URIs.
    uri = uri.replace(r"\u0026", "&")
    if not uri or not uri.lower().startswith("vless://"):
        return None
    try:
        parts = urlsplit(uri)
        if parts.scheme.lower() != "vless":
            return None
        user_id = unquote(parts.username or "")
        if not user_id or parts.password is not None:
            return None
        try:
            UUID(user_id)
        except ValueError:
            # Current Xray also accepts custom VLESS identifiers that map to
            # UUIDv5, provided the UTF-8 value is shorter than 30 bytes.
            encoded_id = user_id.encode("utf-8")
            if len(encoded_id) >= 30 or any(ord(char) < 32 for char in user_id):
                return None
        host = (parts.hostname or "").rstrip(".").lower()
        port = parts.port or 0
        if not _public_host(host) or not 1 <= port <= 65535:
            return None
        query = parse_qs(parts.query, keep_blank_values=True)
        insecure_values = query.get("allowInsecure", []) + query.get("insecure", [])
        if any(value.strip().lower() in {"1", "true", "yes"} for value in insecure_values):
            return None
        canonical, normalized_uri = _normal_uri(uri)
        name = unquote(parts.fragment or "")
    except (ValueError, TypeError, UnicodeDecodeError):
        return None

    key = hashlib.sha256(("vless\n" + canonical).encode("utf-8")).hexdigest()
    return ParsedNode(
        key=key, uri=normalized_uri, protocol="vless", host=host, port=port,
        name=name, sources=(source,) if source else (),
    )


def parse_subscription(text: str, source: str = "", depth: int = 0) -> list[ParsedNode]:
    if depth > 2:
        return []
    text = text.lstrip("\ufeff\n\r\t ")
    found: dict[str, ParsedNode] = {}
    for match in LINK_RE.finditer(text):
        item = parse_node(match.group(0), source=source)
        if item:
            previous = found.get(item.key)
            if previous:
                found[item.key] = ParsedNode(
                    key=item.key, uri=previous.uri, protocol="vless",
                    host=previous.host, port=previous.port,
                    name=previous.name or item.name,
                    sources=tuple(sorted(set(previous.sources + item.sources))),
                )
            else:
                found[item.key] = item
    if found:
        return list(found.values())

    compact = "".join(text.split())
    if compact and len(compact) <= 4_000_000 and re.fullmatch(r"[A-Za-z0-9_+/=-]+", compact):
        try:
            decoded = _decode_b64(compact).decode("utf-8-sig")
            if "vless://" in decoded.lower():
                return parse_subscription(decoded, source=source, depth=depth + 1)
        except (ValueError, UnicodeDecodeError, binascii.Error):
            pass
    return []
