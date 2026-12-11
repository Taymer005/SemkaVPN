from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

STATE_SCHEMA_VERSION = 1


def utc_now() -> datetime:
    return datetime.now(UTC)


def iso(dt: datetime | None = None) -> str:
    value = dt or utc_now()
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.astimezone(UTC)
    except (ValueError, TypeError):
        return None


def empty_state() -> dict:
    return {"schema_version": STATE_SCHEMA_VERSION, "nodes": {}}


def load_state(path: str | Path) -> dict:
    path = Path(path)
    if not path.exists():
        return empty_state()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"runtime state is not valid JSON: {path}") from exc
    except OSError as exc:
        raise ValueError(f"runtime state cannot be read: {path}") from exc

    if not isinstance(data, dict):
        raise TypeError("runtime state root must be a JSON object")
    if data.get("schema_version") != STATE_SCHEMA_VERSION:
        raise ValueError("unsupported state schema; add a migration instead of silently resetting state")
    if not isinstance(data.get("nodes"), dict):
        raise TypeError("runtime state must contain a nodes object")
    for key, record in data["nodes"].items():
        if not isinstance(key, str) or not isinstance(record, dict):
            raise TypeError("runtime state contains an invalid node record")
        protocol = record.get("protocol")
        uri = record.get("uri")
        if protocol is not None and protocol != "vless":
            raise ValueError("runtime state contains a non-VLESS record")
        if uri is not None and not str(uri).lower().startswith("vless://"):
            raise ValueError("runtime state contains a non-VLESS URI")

        # Earlier cache snapshots could omit the redundant record key.
        # The dictionary key is canonical and safely repairs that metadata.
        record["key"] = key
        record.setdefault("status", "unverified")
        record.setdefault("failure_streak", 0)
        record.setdefault("success_checks", 0)
        record.setdefault("failure_checks", 0)
        record.setdefault("latency_ema_ms", None)
        record.setdefault("last_checked_at", None)
        record.setdefault("last_success_at", None)
        if "last_probe_status" not in record:
            last_checked = parse_time(record.get("last_checked_at"))
            last_success = parse_time(record.get("last_success_at"))
            record["last_probe_status"] = (
                "success"
                if record.get("status") == "active"
                and last_checked is not None
                and last_success is not None
                and last_success >= last_checked
                else "unknown"
            )

        raw_window = record.get("window", [])
        valid_window = []
        if isinstance(raw_window, list):
            for sample in raw_window[-24:]:
                if (
                    isinstance(sample, dict)
                    and sample.get("status") in {"success", "failure"}
                    and parse_time(sample.get("at")) is not None
                ):
                    valid_window.append({
                        "status": sample["status"],
                        "at": iso(parse_time(sample["at"])),
                    })
        record["window"] = valid_window[-24:]
    return data


def save_state(path: str | Path, state: dict) -> None:
    # GitHub Actions caches are readable by people who can open PRs against
    # the repository. Persist only non-reversible health metadata, never
    # VLESS URIs, UUIDs, server hosts, source URLs, or raw probe errors.
    safe_fields = {
        "key", "status", "failure_streak", "success_checks", "failure_checks",
        "latency_ema_ms", "first_seen_at", "last_seen_at",
        "last_checked_at", "last_success_at", "last_probe_status", "window",
    }
    safe_nodes = {
        key: {field: value for field, value in record.items() if field in safe_fields}
        for key, record in state.get("nodes", {}).items()
    }
    safe_state = {"schema_version": STATE_SCHEMA_VERSION, "nodes": safe_nodes}
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(safe_state, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temp.replace(path)


def merge_discovered(state: dict, discovered: list, now: datetime | None = None) -> None:
    now = now or utc_now()
    stamp = iso(now)
    nodes = state.setdefault("nodes", {})
    for node in discovered:
        if node.protocol != "vless" or not node.uri.lower().startswith("vless://"):
            continue
        current = nodes.get(node.key)
        if current:
            current["sources"] = sorted(set(current.get("sources", []) + list(node.sources)))
            if node.name and not current.get("name"):
                current["name"] = node.name
            current["last_seen_at"] = stamp
            current["protocol"] = "vless"
            current["host"] = node.host
            current["port"] = node.port
            current["uri"] = node.uri
        else:
            nodes[node.key] = {
                "key": node.key, "uri": node.uri, "protocol": "vless",
                "host": node.host, "port": node.port, "name": node.name,
                "sources": list(node.sources), "status": "unverified",
                "failure_streak": 0, "success_checks": 0, "failure_checks": 0,
                "latency_ema_ms": None, "first_seen_at": stamp, "last_seen_at": stamp,
                "last_checked_at": None, "last_success_at": None,
                "last_probe_status": "unknown", "last_error": "",
            }


def record_probe(state: dict, key: str, result, failure_threshold: int, now: datetime | None = None) -> None:
    if result.status not in {"success", "failure", "unknown"}:
        raise ValueError(f"unsupported probe status: {result.status}")
    now = now or utc_now()
    stamp = iso(now)
    record = state["nodes"][key]
    record["last_checked_at"] = stamp
    record["last_probe_status"] = result.status
    if result.status in {"success", "failure"}:
        window = record.get("window", [])
        if not isinstance(window, list):
            window = []
        window.append({"status": result.status, "at": stamp})
        record["window"] = window[-24:]
    if result.status == "success":
        record["status"] = "active"
        record["failure_streak"] = 0
        record["success_checks"] = int(record.get("success_checks", 0)) + 1
        record["last_success_at"] = stamp
        record["last_error"] = ""
        if result.latency_ms is not None:
            old = record.get("latency_ema_ms")
            record["latency_ema_ms"] = round(
                result.latency_ms if old is None else old * 0.7 + result.latency_ms * 0.3, 1
            )
    elif result.status == "failure":
        record["failure_streak"] = int(record.get("failure_streak", 0)) + 1
        record["failure_checks"] = int(record.get("failure_checks", 0)) + 1
        record["last_error"] = (result.message or "probe failed")[:180]
        record["status"] = "dead" if record["failure_streak"] >= failure_threshold else "suspect"
    else:
        # Infrastructure and inconclusive results must never count as node failures.
        record["failure_streak"] = 0
        if record.get("status") not in {"active", "suspect", "dead"}:
            record["status"] = "unverified"
        record["last_error"] = (result.message or "probe unavailable")[:180]


def candidate_keys(
    state: dict,
    limit: int,
    new_node_budget: int = 20,
    priority=None,
) -> list[str]:
    nodes = state.get("nodes", {})

    def oldest(items):
        return sorted(items, key=lambda item: (
            priority(item[1]) if priority else (),
            parse_time(item[1].get("last_checked_at")) or datetime.min.replace(tzinfo=UTC),
            item[0],
        ))

    if limit <= 0:
        return []
    entries = list(nodes.items())
    suspects = oldest([(k, v) for k, v in entries if v.get("status") == "suspect"])
    active = oldest([(k, v) for k, v in entries if v.get("status") == "active"])
    discovery = oldest([(k, v) for k, v in entries if v.get("status") in {"unverified", "dead"}])
    # Reserve capacity for three groups so a large suspect queue cannot
    # starve recently working nodes or newly discovered candidates indefinitely.
    new_budget = min(max(0, new_node_budget), limit)
    maintenance_budget = limit - new_budget
    suspect_budget = min(len(suspects), maintenance_budget // 2)
    active_budget = min(len(active), maintenance_budget - suspect_budget)
    discovery_budget = min(len(discovery), new_budget)

    selected = suspects[:suspect_budget]
    selected.extend(active[:active_budget])
    selected.extend(discovery[:discovery_budget])

    # Reallocate unused capacity when one group is smaller than its budget.
    selected_keys = {key for key, _ in selected}
    remaining = limit - len(selected)
    for pool in (suspects, active, discovery):
        if remaining <= 0:
            break
        for item in pool:
            if item[0] in selected_keys:
                continue
            selected.append(item)
            selected_keys.add(item[0])
            remaining -= 1
            if remaining <= 0:
                break

    return [key for key, _ in selected]


def availability_score(record: dict) -> float:
    """Return recent success ratio, falling back to lifetime counters for legacy records."""
    window = record.get("window", [])
    if isinstance(window, list):
        completed = [
            sample.get("status")
            for sample in window[-24:]
            if isinstance(sample, dict) and sample.get("status") in {"success", "failure"}
        ]
        if completed:
            return sum(status == "success" for status in completed) / len(completed)

    successes = max(0, int(record.get("success_checks", 0) or 0))
    failures = max(0, int(record.get("failure_checks", 0) or 0))
    total = successes + failures
    return successes / total if total else 0.0


def active_records(state: dict, grace_hours: int, now: datetime | None = None) -> list[dict]:
    now = now or utc_now()
    cutoff = now - timedelta(hours=grace_hours)
    active = []
    for record in state.get("nodes", {}).values():
        if record.get("status") not in {"active", "suspect"}:
            continue
        last_success = parse_time(record.get("last_success_at"))
        if last_success and last_success >= cutoff:
            active.append(record)

    active.sort(key=lambda r: (
        0 if r.get("status") == "active" else 1,
        -availability_score(r),
        -int(r.get("success_checks", 0)),
        r.get("latency_ema_ms") if r.get("latency_ema_ms") is not None else 10**9,
        r.get("key", ""),
    ))
    return active


def prune_state(state: dict, max_nodes: int = 10000, dead_retention_days: int = 14, now: datetime | None = None) -> None:
    now = now or utc_now()
    nodes = state.get("nodes", {})
    cutoff = now - timedelta(days=dead_retention_days)
    for key in list(nodes):
        record = nodes[key]
        if record.get("status") == "dead":
            last = parse_time(record.get("last_checked_at")) or parse_time(record.get("last_seen_at"))
            if last and last < cutoff:
                del nodes[key]
    if len(nodes) > max_nodes:
        ordered = sorted(nodes.items(), key=lambda item: (
            1 if item[1].get("status") in {"active", "suspect"} else 0,
            parse_time(item[1].get("last_success_at")) or datetime.min.replace(tzinfo=UTC),
        ), reverse=True)
        state["nodes"] = dict(ordered[:max_nodes])
