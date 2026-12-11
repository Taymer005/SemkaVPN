from __future__ import annotations

import base64
import hashlib
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta
from pathlib import Path
from statistics import median
from urllib.parse import parse_qs, quote, urlsplit, urlunsplit

import yaml

from .collector import fetch_source, load_sources
from .models import ProbeResult
from .state import (
    active_records,
    availability_score,
    candidate_keys,
    iso,
    load_state,
    merge_discovered,
    parse_time,
    prune_state,
    record_probe,
    save_state,
    utc_now,
)
from .xray_checker import XrayChecker


def _atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(content, encoding="utf-8")
    temp.replace(path)


def _load_yaml(path: str | Path) -> dict:
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise TypeError(f"{path} must contain a YAML object")
    return data



_COUNTRY_NAMES_RU = {
    "AE": "ОАЭ", "AR": "Аргентина", "AT": "Австрия", "AU": "Австралия",
    "BD": "Бангладеш", "BE": "Бельгия", "BG": "Болгария", "BR": "Бразилия",
    "CA": "Канада", "CH": "Швейцария", "CL": "Чили", "CN": "Китай",
    "CO": "Колумбия", "CZ": "Чехия", "DE": "Германия", "DK": "Дания",
    "EE": "Эстония", "ES": "Испания", "FI": "Финляндия", "FR": "Франция",
    "GB": "Великобритания", "GR": "Греция", "HK": "Гонконг", "HR": "Хорватия",
    "HU": "Венгрия", "ID": "Индонезия", "IE": "Ирландия", "IL": "Израиль",
    "IN": "Индия", "IS": "Исландия", "IT": "Италия", "JP": "Япония",
    "KH": "Камбоджа", "KR": "Южная Корея", "KZ": "Казахстан", "LT": "Литва",
    "LU": "Люксембург", "LV": "Латвия", "MD": "Молдова", "MX": "Мексика",
    "MY": "Малайзия", "NL": "Нидерланды", "NO": "Норвегия", "NZ": "Новая Зеландия",
    "PH": "Филиппины", "PK": "Пакистан", "PL": "Польша", "PT": "Португалия",
    "RO": "Румыния", "RS": "Сербия", "RU": "Россия", "SA": "Саудовская Аравия",
    "SE": "Швеция", "SG": "Сингапур", "SI": "Словения", "SK": "Словакия",
    "TH": "Таиланд", "TR": "Турция", "TW": "Тайвань", "UA": "Украина",
    "US": "США", "VN": "Вьетнам", "ZA": "ЮАР",
    "UK": "Великобритания",
}


def _country_from_name(name: str) -> str | None:
    if not name:
        return None

    # Country flags are pairs of Unicode regional-indicator symbols.
    indicators = [
        ord(char) - 0x1F1E6
        for char in name
        if 0x1F1E6 <= ord(char) <= 0x1F1FF
    ]
    if len(indicators) >= 2:
        code = "".join(chr(ord("A") + value) for value in indicators[:2])
        if code in _COUNTRY_NAMES_RU:
            return _COUNTRY_NAMES_RU[code]

    # Many feeds label nodes with an ISO country code (for example: "DE reality-001").
    code_match = re.search(r"(?<![A-Z])([A-Z]{2})(?![A-Z])", name)
    if code_match and code_match.group(1) in _COUNTRY_NAMES_RU:
        return _COUNTRY_NAMES_RU[code_match.group(1)]

    normalized = name.casefold()
    aliases = (
        (("germany", "deutschland", "германия", "frankfurt", "berlin", "hamburg", "munich"), "Германия"),
        (("netherlands", "nederland", "holland", "нидерланды", "голландия", "amsterdam", "rotterdam", "eindhoven"), "Нидерланды"),
        (("united states", "united states of america", "usa", "сша", "соединенные штаты"), "США"),
        (("united kingdom", "great britain", "britain", "великобритания", "англия"), "Великобритания"),
        (("france", "франция"), "Франция"),
        (("japan", "япония"), "Япония"),
        (("singapore", "сингапур"), "Сингапур"),
        (("hong kong", "hongkong", "гонконг"), "Гонконг"),
        (("russia", "россия", "российская федерация"), "Россия"),
        (("sweden", "швеция"), "Швеция"),
        (("finland", "финляндия", "helsinki", "tampere", "turku"), "Финляндия"),
        (("poland", "польша", "warsaw", "warszawa", "krakow", "gdansk", "wroclaw"), "Польша"),
        (("turkey", "turkiye", "турция"), "Турция"),
        (("switzerland", "швейцария"), "Швейцария"),
        (("estonia", "эстония", "tallinn", "tartu"), "Эстония"),
        (("lithuania", "литва"), "Литва"),
        (("canada", "канада"), "Канада"),
        (("austria", "австрия"), "Австрия"),
        (("belgium", "бельгия"), "Бельгия"),
        (("spain", "испания"), "Испания"),
        (("italy", "италия"), "Италия"),
        (("ireland", "ирландия"), "Ирландия"),
        (("united arab emirates", "uae", "оаэ"), "ОАЭ"),
        (("kazakhstan", "казахстан", "astana", "almaty", "nursultan"), "Казахстан"),
    )
    for terms, country in aliases:
        if any(term in normalized for term in terms):
            return country
    return None


_COUNTRY_FLAGS = {
    "ОАЭ": "🇦🇪", "Аргентина": "🇦🇷", "Австрия": "🇦🇹", "Австралия": "🇦🇺",
    "Бангладеш": "🇧🇩", "Чили": "🇨🇱", "Колумбия": "🇨🇴", "Камбоджа": "🇰🇭",
    "Бельгия": "🇧🇪", "Болгария": "🇧🇬", "Бразилия": "🇧🇷", "Канада": "🇨🇦",
    "Швейцария": "🇨🇭", "Китай": "🇨🇳", "Чехия": "🇨🇿", "Германия": "🇩🇪",
    "Дания": "🇩🇰", "Эстония": "🇪🇪", "Испания": "🇪🇸", "Финляндия": "🇫🇮",
    "Франция": "🇫🇷", "Великобритания": "🇬🇧", "Греция": "🇬🇷", "Гонконг": "🇭🇰",
    "Хорватия": "🇭🇷", "Венгрия": "🇭🇺", "Индонезия": "🇮🇩", "Ирландия": "🇮🇪",
    "Израиль": "🇮🇱", "Индия": "🇮🇳", "Исландия": "🇮🇸", "Италия": "🇮🇹",
    "Япония": "🇯🇵", "Южная Корея": "🇰🇷", "Казахстан": "🇰🇿", "Литва": "🇱🇹",
    "Люксембург": "🇱🇺", "Латвия": "🇱🇻", "Молдова": "🇲🇩", "Мексика": "🇲🇽",
    "Малайзия": "🇲🇾", "Нидерланды": "🇳🇱", "Норвегия": "🇳🇴", "Новая Зеландия": "🇳🇿",
    "Филиппины": "🇵🇭", "Пакистан": "🇵🇰", "Польша": "🇵🇱", "Португалия": "🇵🇹",
    "Румыния": "🇷🇴", "Сербия": "🇷🇸", "Россия": "🇷🇺", "Швеция": "🇸🇪",
    "Сингапур": "🇸🇬", "Словения": "🇸🇮", "Словакия": "🇸🇰", "Таиланд": "🇹🇭",
    "Саудовская Аравия": "🇸🇦",
    "Турция": "🇹🇷", "Тайвань": "🇹🇼", "Украина": "🇺🇦", "США": "🇺🇸",
    "Вьетнам": "🇻🇳", "ЮАР": "🇿🇦",
}


_PREFERRED_COUNTRY_ORDER = (
    "Германия",
    "Нидерланды",
    "Эстония",
    "Финляндия",
    "Польша",
    "Казахстан",
)


def _country_priority(name: str) -> int:
    country = _country_from_name(name)
    try:
        return _PREFERRED_COUNTRY_ORDER.index(country)
    except ValueError:
        return len(_PREFERRED_COUNTRY_ORDER)


def _transport_priority(uri: str) -> int:
    query = parse_qs(urlsplit(uri).query, keep_blank_values=True)
    security = (query.get("security") or ["none"])[-1].lower()
    network = (query.get("type") or query.get("network") or ["tcp"])[-1].lower()
    network = {"raw": "tcp", "splithttp": "xhttp"}.get(network, network)
    fingerprint = (query.get("fp") or [""])[-1].lower()

    # Keep the user's known-good TLS/XHTTP/QQ profile close to the preferred
    # TCP REALITY group rather than burying it with unrelated transports.
    if security == "reality" and network == "tcp":
        return 0
    if security == "tls" and network == "xhttp" and fingerprint == "qq":
        return 1
    return 2


def _named_uri(uri: str, display_name: str) -> str:
    parts = urlsplit(uri)
    return urlunsplit((
        parts.scheme,
        parts.netloc,
        parts.path,
        parts.query,
        quote(display_name, safe=""),
    ))


def _reliability_score(record: dict) -> float:
    """Use the recent 24-probe window, with a legacy lifetime fallback."""
    return availability_score(record)


def _subscription_uris(active: list[dict], discovered_by_key: dict) -> list[str]:
    ordered = sorted(
        active,
        key=lambda record: (
            _transport_priority(discovered_by_key[record["key"]].uri),
            _country_priority(discovered_by_key[record["key"]].name),
            -_reliability_score(record),
            -int(record.get("success_checks", 0) or 0),
            record.get("latency_ema_ms") is None,
            record.get("latency_ema_ms") if record.get("latency_ema_ms") is not None else float("inf"),
            record.get("key", ""),
        ),
    )
    country_counts: dict[str, int] = {}
    output: list[str] = []
    for record in ordered:
        node = discovered_by_key[record["key"]]
        country = _country_from_name(node.name) or "Неизвестно"
        country_counts[country] = country_counts.get(country, 0) + 1
        flag = _COUNTRY_FLAGS.get(country, "🌐")
        label = f"{flag} SemkaVPN - {country} #{country_counts[country]}"
        output.append(_named_uri(node.uri, label))
    return output


def _subscription_preamble() -> str:
    return "#profile-title: SemkaVPN - Free\n#profile-update-interval: 1\n"


def _write_subscription_files(subscriptions_dir: Path, content: str) -> None:
    """Write all public subscription formats from one validated VLESS snapshot."""
    lines = [line.strip() for line in content.splitlines() if line.strip()]
    uri_lines = [line for line in lines if line.lower().startswith("vless://")]
    invalid = [
        line for line in lines
        if not line.startswith("#") and not line.lower().startswith("vless://")
    ]
    if invalid:
        raise ValueError("refusing to publish a non-VLESS subscription line")
    if len(uri_lines) != len(set(uri_lines)):
        raise ValueError("refusing to publish duplicate VLESS entries")

    encoded = base64.b64encode(content.encode("utf-8")).decode("ascii") + "\n" if uri_lines else ""
    _atomic_write(subscriptions_dir / "all.txt", content)
    _atomic_write(subscriptions_dir / "vless.txt", content)
    _atomic_write(subscriptions_dir / "base64.txt", encoded)
    _atomic_write(subscriptions_dir / "vless.b64", encoded)


def _diagnostic_bucket(result: ProbeResult) -> str:
    message = (result.message or "").casefold()
    if result.status == "unknown":
        if "xray config rejected" in message:
            detail = message.partition("xray config rejected:")[2] or message
            if "unknown field" in detail or "unknown key" in detail:
                return "xray_config_unknown_field"
            if any(term in detail for term in ("invalid character", "unexpected end", "unmarshal", "json syntax", "parse error")):
                return "xray_config_parse_error"
            if any(term in detail for term in ("reality", "publickey", "public key", "shortid", "short id", "spiderx")):
                return "xray_config_reality_settings"
            if any(term in detail for term in ("tls", "fingerprint", "alpn")):
                return "xray_config_tls_settings"
            if any(term in detail for term in ("xhttp", "grpc", "websocket", "httpupgrade", "transport", "network")):
                return "xray_config_transport_settings"
            return "xray_config_other"
        if "unsupported or invalid" in message:
            return "invalid_or_unsupported_link"
        if "dns" in message or "resolve" in message:
            return "dns_resolution"
        if "not installed" in message:
            return "checker_runtime_missing"
        if "failed to start" in message or "listener did not start" in message:
            return "xray_startup_or_config"
        return "inconclusive_probe"
    if "timed out" in message or "timeout" in message:
        return "connection_timeout"
    if "connection refused" in message:
        return "connection_refused"
    if any(term in message for term in ("reality", "tls", "handshake", "certificate")):
        return "tls_or_reality_handshake"
    if "resolve" in message or "dns" in message:
        return "dns_resolution"
    if "control url returned" in message:
        return "proxy_request_failed"
    return "proxy_connection_failed"



def run_pipeline(
    sources_path: str | Path = "config/sources.yaml",
    settings_path: str | Path = "config/settings.yaml",
    state_path: str | Path = "state/nodes.json",
    output_dir: str | Path = "public",
    checker: XrayChecker | None = None,
    now: datetime | None = None,
) -> dict:
    now = now or utc_now()
    settings = _load_yaml(settings_path)
    collector_cfg = settings.get("collector", {})
    probe_cfg = settings.get("probe", {})
    publisher_cfg = settings.get("publisher", {})

    sources = load_sources(sources_path, int(collector_cfg.get("max_sources", 25)))
    state = load_state(state_path)
    state["nodes"] = {
        key: record for key, record in state.get("nodes", {}).items()
        if record.get("protocol") in {None, "vless"}
        and (
            record.get("uri") is None
            or str(record.get("uri", "")).lower().startswith("vless://")
        )
    }

    source_results: list[dict] = []
    discovered_by_key = {}
    retention_nodes = []
    retention_saved_at = None
    for source in sources:
        nodes, error = fetch_source(
            source,
            timeout=int(collector_cfg.get("request_timeout_seconds", 18)),
            max_bytes=int(collector_cfg.get("max_source_bytes", 3_000_000)),
            user_agent=str(collector_cfg.get("user_agent", "SemkaVPN/1.0")),
        )
        source_results.append({
            "name": str(source.get("name", "unnamed"))[:80],
            "found": len(nodes),
            "ok": error is None,
            "fallback": bool(source.get("fallback", False)),
            "updated_at": source.get("upstream_updated_at"),
            "error": error,
        })
        if source.get("fallback") and error is None:
            retention_nodes = [
                node for node in nodes
                if node.protocol == "vless" and node.uri.lower().startswith("vless://")
            ]
            retention_saved_at = source.get("upstream_updated_at")
        for node in nodes:
            if node.protocol != "vless" or not node.uri.lower().startswith("vless://"):
                continue
            existing = discovered_by_key.get(node.key)
            if existing:
                from .models import ParsedNode
                discovered_by_key[node.key] = ParsedNode(
                    key=node.key, uri=existing.uri, protocol=node.protocol,
                    host=node.host, port=node.port, name=(
                        node.name
                        if _country_from_name(node.name) and not _country_from_name(existing.name)
                        else existing.name or node.name
                    ),
                    sources=tuple(sorted(set(existing.sources + node.sources))),
                )
            else:
                discovered_by_key[node.key] = node

    if not sources:
        # Without an approved feed, historical node counters must not be
        # presented as live inventory and no old endpoint can remain published.
        state["nodes"] = {}

    merge_discovered(state, list(discovered_by_key.values()), now=now)
    probe_timeout = int(probe_cfg.get("node_timeout_seconds", 14))
    checker = checker or XrayChecker(timeout_seconds=probe_timeout)
    check_limit = int(probe_cfg.get("max_checks_per_run", 360))
    concurrency = max(1, min(12, int(probe_cfg.get("concurrency", 8))))
    # Only nodes rediscovered from a currently configured source have their
    # URI materialized in memory. Persisted state intentionally contains no URI.
    current_nodes = {
        key: state["nodes"][key] for key in discovered_by_key if key in state["nodes"]
    }
    probe_state = {"schema_version": state.get("schema_version", 1), "nodes": current_nodes}
    def probe_priority(record: dict) -> tuple[int, int, int]:
        # Prefer the upstream's S/A/B-grade stable pool before general public
        # feeds. Its nodes have already passed repeated HTTP-over-proxy checks;
        # SemkaVPN still performs its own Xray probe before publication.
        source_names = record.get("sources", [])
        stable_source = any(
            "au1rxx/free-vpn-subscriptions stable quality" in str(source).lower()
            for source in source_names
        )
        return (
            _transport_priority(str(record.get("uri", ""))),
            0 if stable_source else 1,
            _country_priority(str(record.get("name", ""))),
        )

    keys = candidate_keys(
        probe_state,
        check_limit,
        int(probe_cfg.get("new_nodes_per_run", 240)),
        priority=probe_priority,
    )
    results: dict[str, ProbeResult] = {}

    with ThreadPoolExecutor(max_workers=concurrency) as executor:
        futures = {
            executor.submit(checker.check, _node_from_record(state["nodes"][key])): key
            for key in keys
        }
        for future in as_completed(futures):
            key = futures[future]
            try:
                results[key] = future.result()
            except Exception as exc:  # noqa: BLE001 - isolate a faulty probe to one node
                results[key] = ProbeResult("unknown", message=f"checker exception: {exc}"[:180])

    failure_threshold = int(probe_cfg.get("failure_threshold", 3))
    for key, result in results.items():
        record = state["nodes"][key]
        previous_successes = int(record.get("success_checks", 0))
        previous_failures = int(record.get("failure_checks", 0))
        previous_streak = int(record.get("failure_streak", 0))
        record_probe(state, key, result, failure_threshold, now=now)
        record["last_checked_at"] = iso(now)

        # Keep the transition deterministic even for records restored from
        # metadata-only Actions Cache snapshots created by older releases.
        if result.status == "success":
            if int(record.get("success_checks", 0)) == previous_successes:
                record["success_checks"] = previous_successes + 1
            record["failure_streak"] = 0
            record["status"] = "active"
            record["last_success_at"] = iso(now)
            record["last_error"] = ""
            if result.latency_ms is not None and record.get("latency_ema_ms") is None:
                record["latency_ema_ms"] = round(result.latency_ms, 1)
        elif result.status == "failure":
            if int(record.get("failure_checks", 0)) == previous_failures:
                record["failure_checks"] = previous_failures + 1
            if int(record.get("failure_streak", 0)) == previous_streak:
                record["failure_streak"] = previous_streak + 1
            record["status"] = (
                "dead" if int(record.get("failure_streak", 0)) >= failure_threshold else "suspect"
            )
            record["last_error"] = (result.message or "probe failed")[:180]
        else:
            record["failure_streak"] = 0
            if record.get("status") not in {"active", "suspect", "dead"}:
                record["status"] = "unverified"
            record["last_error"] = (result.message or "probe unavailable")[:180]

    max_output = min(200, max(1, int(publisher_cfg.get("max_output_nodes", 200))))
    max_latency_ms = float(publisher_cfg.get("max_latency_ms", 2000))
    if max_latency_ms <= 0:
        raise ValueError("publisher.max_latency_ms must be positive")
    grace_hours = int(probe_cfg.get("active_grace_hours", 1))
    # Retain recently verified nodes through transient failures. The configured
    # failure threshold, recent-success window, and latency ceiling determine
    # when a suspect node is removed from publication.
    failure_threshold = int(probe_cfg.get("failure_threshold", 3))
    active = [
        dict(record)
        for record in active_records(state, grace_hours, now=now)
        if record.get("status") in {"active", "suspect"}
        and int(record.get("failure_streak", 0) or 0) < failure_threshold
        and record.get("key") in discovered_by_key
        and discovered_by_key[record["key"]].protocol == "vless"
        and discovered_by_key[record["key"]].uri.lower().startswith("vless://")
        and record.get("last_probe_status") in {"success", "failure", "unknown"}
        and isinstance(record.get("latency_ema_ms"), (int, float))
        and record["latency_ema_ms"] <= max_latency_ms
    ]
    active.sort(key=lambda record: (
        _transport_priority(discovered_by_key[record["key"]].uri),
        _country_priority(discovered_by_key[record["key"]].name),
        -_reliability_score(record),
        -int(record.get("success_checks", 0) or 0),
        record.get("latency_ema_ms") is None,
        record.get("latency_ema_ms") if record.get("latency_ema_ms") is not None else float("inf"),
        record.get("key", ""),
    ))
    active = active[:max_output]
    active_keys = {record["key"] for record in active}
    verified_success_times = [
        parsed
        for record in active
        if (parsed := parse_time(record.get("last_success_at"))) is not None
    ]
    latest_active_success_at = max(verified_success_times, default=None)
    successful_active_keys = active_keys & {
        key for key, result in results.items() if result.status == "success"
    }

    # Prune only after current-run results have been converted into the
    # publication candidate list. Otherwise a just-checked key could be
    # removed before the publisher materializes its URI.
    prune_state(state, max_nodes=max(2000, max_output * 2))
    save_state(state_path, state)

    output_dir = Path(output_dir)
    subscriptions_dir = output_dir / "subscriptions"
    previous_feed = subscriptions_dir / "all.txt"
    source_errors = sum(1 for source in source_results if not source["ok"])
    primary_results = [
        result for source, result in zip(sources, source_results)
        if not source.get("fallback", False)
    ]
    primary_sources_complete = bool(primary_results) and all(
        result["ok"] for result in primary_results
    )
    retained_feed_available = bool(retention_nodes and retention_saved_at)
    retention_error = next(
        (
            result["error"]
            for source, result in zip(sources, source_results)
            if source.get("fallback", False)
        ),
        None,
    )
    publication_kind = "preserved_previous_feed"
    last_good_saved_at = None

    if not sources:
        # Explicitly disable the public feed when no approved inputs are configured.
        inactive_notice = (
            "# SemkaVPN subscription is inactive. "
            "No approved sources are configured.\n"
        )
        _write_subscription_files(subscriptions_dir, inactive_notice)
        publication_kind = "disabled_no_sources"
    else:
        uris = _subscription_uris(active, discovered_by_key)
        min_nodes = int(publisher_cfg.get("min_active_nodes_to_replace", 1))
        if len(uris) >= min_nodes:
            plain = _subscription_preamble() + "\n".join(uris) + "\n"
            _write_subscription_files(subscriptions_dir, plain)
            if successful_active_keys:
                last_good_saved_at = iso(now)
                publication_kind = "updated"
            elif latest_active_success_at is not None:
                # No fresh success in this run: use the last actual successful
                # node check, never the current run's wall-clock time.
                last_good_saved_at = iso(latest_active_success_at)
                publication_kind = "preserved_last_good"
            else:
                raise RuntimeError(
                    "active nodes have no recorded successful probe; "
                    "refusing to publish unverified entries"
                )
        elif retained_feed_available:
            # Only entries with a recent successful probe in the private state
            # may survive from the last-known-good feed. A lost cache creates
            # unverified records, which must never be republished as healthy.
            retention_uris = list(dict.fromkeys(
                node.uri for node in retention_nodes if node.key in active_keys
            ))
            if retention_uris:
                plain = _subscription_preamble() + "\n".join(retention_uris) + "\n"
                _write_subscription_files(subscriptions_dir, plain)
                if latest_active_success_at is None:
                    raise RuntimeError(
                        "retention entries have no recorded successful probe; "
                        "refusing to extend subscription freshness"
                    )
                last_good_saved_at = iso(latest_active_success_at)
                publication_kind = "preserved_last_good"
            else:
                dead_retention_count = sum(
                    1 for node in retention_nodes
                    if (
                        (record := state["nodes"].get(node.key)) is not None
                        and (
                            record.get("status") == "dead"
                            or int(record.get("failure_streak", 0) or 0) >= failure_threshold
                        )
                    )
                )
                if dead_retention_count == len(retention_nodes):
                    inactive_notice = "# SemkaVPN has no currently verified VLESS nodes.\n"
                    _write_subscription_files(subscriptions_dir, inactive_notice)
                    last_good_saved_at = None
                    publication_kind = "withdrawn_confirmed_failures"
                else:
                    raise RuntimeError(
                        "retention feed contains nodes without a recent successful probe; "
                        "refusing to republish unverified entries"
                    )
        elif bool(results) and all(result.status == "unknown" for result in results.values()):
            raise RuntimeError(
                "all node probes were inconclusive; refusing to withdraw or extend the subscription"
            )
        elif primary_sources_complete or (
            retention_error and "source is older than" in retention_error
        ):
            # A complete fresh collection with no valid nodes, or an explicitly
            # expired retention snapshot, must withdraw the public subscription.
            inactive_notice = "# SemkaVPN has no currently verified VLESS nodes.\n"
            _write_subscription_files(subscriptions_dir, inactive_notice)
            publication_kind = "withdrawn_no_verified_nodes"
        else:
            # Do not publish the checked-in placeholder or erase the last live
            # Pages deployment after a transient source/metadata outage.
            raise RuntimeError(
                "refresh is incomplete and no fresh or in-age retention feed is available; "
                "refusing to deploy an empty or placeholder subscription"
            )

    existing_count = _count_vless(previous_feed)
    counts = {
        "active": sum(
            1 for r in state["nodes"].values()
            if r.get("status") == "active"
            and (last_success := parse_time(r.get("last_success_at")))
            and last_success >= now - timedelta(hours=grace_hours)
        ),
        "suspect": sum(1 for r in state["nodes"].values() if r.get("status") == "suspect"),
        "dead": sum(1 for r in state["nodes"].values() if r.get("status") == "dead"),
        "unverified": sum(1 for r in state["nodes"].values() if r.get("status") == "unverified"),
    }
    probe_counts = {
        state_name: sum(1 for result in results.values() if result.status == state_name)
        for state_name in ("success", "failure", "unknown")
    }
    successful_latencies = sorted(
        result.latency_ms for result in results.values()
        if result.status == "success" and result.latency_ms is not None
    )
    diagnostics = Counter(
        _diagnostic_bucket(result)
        for result in results.values()
        if result.status != "success"
    )
    published_count = existing_count
    subscription_sha256 = (
        hashlib.sha256(previous_feed.read_bytes()).hexdigest()
        if existing_count and previous_feed.exists()
        else None
    )
    published_bytes = (
        previous_feed.stat().st_size
        if sources and previous_feed.exists()
        else 0
    )
    last_success_values = [
        record.get("last_success_at") for record in state["nodes"].values()
        if record.get("last_success_at")
    ]
    last_success_at = max(last_success_values) if last_success_values else None
    if not sources:
        health = "setup_required"
    elif (
        published_count
        and source_errors == 0
        and probe_counts["unknown"] == 0
        and probe_counts["failure"] == 0
    ):
        health = "operational"
    elif published_count:
        health = "degraded"
    else:
        health = "no_verified_nodes"

    status = {
        "project": "SemkaVPN",
        "schema_version": 2,
        "generated_at": iso(now),
        "health": health,
        "schedule": "hourly (GitHub Actions may delay scheduled runs)",
        "last_node_success_at": last_success_at,
        "last_good_saved_at": last_good_saved_at,
        "subscription_sha256": subscription_sha256,
        "nodes": counts,
        "published_nodes": min(published_count, max_output),
        "target_nodes": max_output,
        "target_reached": published_count >= max_output,
        "checked_this_run": len(results),
        "probe_results": probe_counts,
        "probe_diagnostics": dict(sorted(diagnostics.items())),
        "latency_ms": {
            "average": round(sum(successful_latencies) / len(successful_latencies), 1)
            if successful_latencies else None,
            "median": round(median(successful_latencies), 1) if successful_latencies else None,
            "samples": len(successful_latencies),
        },
        "sources_configured": len(sources),
        "sources_ok": len(sources) - source_errors,
        "sources_failed": source_errors,
        "sources": source_results,
        "publication": publication_kind,
        "subscription_bytes": published_bytes,
        "state_reconciliation": {
            "active_recent": counts["active"],
            "suspect": counts["suspect"],
            "dead": counts["dead"],
            "unverified": counts["unverified"],
            "published_feed_vless_lines": existing_count,
        },
        "probe": {
            "engine": "Xray-core",
            "environment": "GitHub Actions ubuntu-latest runner",
            "targets": ["https://www.gstatic.com/generate_204", "https://cp.cloudflare.com/generate_204"],
            "meaning": (
                "A successful check confirms only that a test HTTPS request passed through "
                "this node from GitHub Actions. It does not prove availability from a user's "
                "device or network and is not a security or anonymity audit."
            ),
        },
        "protocol_policy": "VLESS only; every non-VLESS scheme is rejected.",
        "safety_notice": (
            "Only use nodes you own or are explicitly authorized to monitor and republish. "
            "Third-party node operators may observe connection metadata."
        ),
    }
    _atomic_write(output_dir / "status.json", json.dumps(status, ensure_ascii=False, indent=2) + "\n")
    _atomic_write(
        output_dir / "_headers",
        "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n"
        "  X-Frame-Options: DENY\n  Permissions-Policy: geolocation=(), microphone=(), camera=()\n"
    )
    return status


def _node_from_record(record: dict):
    from .models import ParsedNode
    return ParsedNode(
        key=record["key"], uri=record["uri"], protocol=record["protocol"],
        host=record["host"], port=int(record["port"]), name=record.get("name", ""),
        sources=tuple(record.get("sources", [])),
    )


def _count_vless(path: Path) -> int:
    try:
        return sum(
            1 for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip().lower().startswith("vless://")
        )
    except OSError:
        return 0
