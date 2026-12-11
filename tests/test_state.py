from datetime import UTC, datetime

import pytest

from semkavpn.models import ParsedNode, ProbeResult
from semkavpn.state import (
    active_records,
    candidate_keys,
    empty_state,
    iso,
    load_state,
    merge_discovered,
    parse_time,
    prune_state,
    record_probe,
)


def test_corrupt_state_fails_instead_of_silently_resetting(tmp_path):
    path = tmp_path / "nodes.json"
    path.write_text("{broken", encoding="utf-8")

    with pytest.raises(ValueError, match="valid JSON"):
        load_state(path)


def test_naive_datetime_is_treated_as_utc():
    value = datetime(2026, 12, 10, 12, 0, 0)
    assert iso(value) == "2026-12-10T12:00:00Z"
    assert parse_time("2026-12-10T12:00:00") == datetime(2026, 12, 10, 12, tzinfo=UTC)


def test_unknown_probe_does_not_increment_failure_streak():
    state = empty_state()
    node = ParsedNode("key", "vless://id@example.com:443", "vless", "example.com", 443)
    merge_discovered(state, [node])
    record_probe(state, "key", ProbeResult("failure", message="timeout"), 3)
    record_probe(state, "key", ProbeResult("unknown", message="control endpoint unavailable"), 3)

    assert state["nodes"]["key"]["status"] == "suspect"
    assert state["nodes"]["key"]["failure_streak"] == 0
    assert state["nodes"]["key"]["failure_checks"] == 1
    assert state["nodes"]["key"]["last_probe_status"] == "unknown"


def test_only_vless_nodes_enter_runtime_state():
    state = empty_state()
    valid = ParsedNode("v", "vless://id@example.com:443", "vless", "example.com", 443)
    invalid = ParsedNode("x", "vmess://id@example.com:443", "vmess", "example.com", 443)

    merge_discovered(state, [valid, invalid])

    assert list(state["nodes"]) == ["v"]



def test_saved_cache_state_never_contains_vless_credentials_or_hosts(tmp_path):
    state = empty_state()
    node = ParsedNode(
        "opaque-sha256-key",
        "vless://11111111-1111-4111-8111-111111111111@secret.example:443?security=tls",
        "vless",
        "secret.example",
        443,
        name="private-node",
        sources=("private-feed",),
    )
    merge_discovered(state, [node])
    path = tmp_path / "nodes.json"

    from semkavpn.state import save_state
    save_state(path, state)

    cached = path.read_text(encoding="utf-8")
    assert "vless://" not in cached
    assert "11111111-1111-4111-8111-111111111111" not in cached
    assert "secret.example" not in cached
    assert "private-feed" not in cached
    loaded = load_state(path)
    assert loaded["nodes"]["opaque-sha256-key"]["status"] == "unverified"


def test_load_state_repairs_legacy_records_missing_embedded_key(tmp_path):
    import json

    path = tmp_path / "nodes.json"
    path.write_text(
        json.dumps({
            "schema_version": 1,
            "nodes": {
                "opaque-key": {
                    "status": "active",
                    "success_checks": 2,
                    "failure_checks": 0,
                    "last_success_at": "2026-12-10T12:00:00Z",
                }
            },
        }),
        encoding="utf-8",
    )

    loaded = load_state(path)

    assert loaded["nodes"]["opaque-key"]["key"] == "opaque-key"
    assert loaded["nodes"]["opaque-key"]["failure_streak"] == 0
    assert loaded["nodes"]["opaque-key"]["status"] == "active"
    # Without a last_checked_at timestamp, the latest result cannot be proven.
    assert loaded["nodes"]["opaque-key"]["last_probe_status"] == "unknown"




def test_pruning_preserves_active_nodes_before_unverified_nodes():
    state = empty_state()
    now = datetime(2026, 12, 10, 12, tzinfo=UTC)
    for index in range(3):
        node = ParsedNode(
            str(index),
            f"vless://11111111-1111-4111-8111-11111111111{index}@node{index}.example:443",
            "vless",
            f"node{index}.example",
            443,
        )
        merge_discovered(state, [node], now=now)
    state["nodes"]["0"]["status"] = "active"
    state["nodes"]["0"]["last_success_at"] = iso(now)
    state["nodes"]["1"]["status"] = "suspect"
    state["nodes"]["1"]["last_success_at"] = iso(now)

    prune_state(state, max_nodes=2, now=now)

    assert set(state["nodes"]) == {"0", "1"}



def test_candidate_rotation_does_not_starve_active_and_new_nodes():
    state = empty_state()
    for index in range(120):
        state["nodes"][f"suspect-{index:03d}"] = {
            "status": "suspect", "last_checked_at": "2026-12-10T00:00:00Z"
        }
        state["nodes"][f"active-{index:03d}"] = {
            "status": "active", "last_checked_at": "2026-12-10T00:00:00Z"
        }
        state["nodes"][f"new-{index:03d}"] = {
            "status": "unverified", "last_checked_at": None
        }

    selected = candidate_keys(state, limit=90, new_node_budget=30)

    assert len(selected) == 90
    assert any(key.startswith("suspect-") for key in selected)
    assert any(key.startswith("active-") for key in selected)
    assert any(key.startswith("new-") for key in selected)



def test_active_records_excludes_nodes_verified_more_than_two_hours_ago():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=UTC)
    state = {
        "nodes": {
            "fresh": {
                "key": "fresh",
                "status": "active",
                "last_success_at": iso(now.replace(hour=11)),
                "success_checks": 3,
                "failure_checks": 0,
            },
            "stale": {
                "key": "stale",
                "status": "active",
                "last_success_at": "2026-12-11T09:59:00Z",
                "success_checks": 3,
                "failure_checks": 0,
            },
        }
    }

    active = active_records(state, grace_hours=2, now=now)

    assert [record["key"] for record in active] == ["fresh"]



def test_last_probe_status_survives_private_state_cache(tmp_path):
    from semkavpn.state import save_state

    state = empty_state()
    node = ParsedNode("key", "vless://id@example.com:443", "vless", "example.com", 443)
    merge_discovered(state, [node])
    record_probe(state, "key", ProbeResult("success", latency_ms=50.0), 3)
    path = tmp_path / "nodes.json"

    save_state(path, state)
    loaded = load_state(path)
    assert loaded["nodes"]["key"]["last_probe_status"] == "success"

    record_probe(loaded, "key", ProbeResult("unknown", message="probe unavailable"), 3)
    save_state(path, loaded)
    loaded_again = load_state(path)
    assert loaded_again["nodes"]["key"]["last_probe_status"] == "unknown"
    assert loaded_again["nodes"]["key"]["window"] == [
        {"status": "success", "at": loaded_again["nodes"]["key"]["window"][0]["at"]}
    ]
    assert loaded_again["nodes"]["key"]["window"][0]["at"].endswith("Z")


def test_candidate_rotation_uses_optional_country_priority():
    state = empty_state()
    state["nodes"] = {
        "us-node": {"status": "unverified", "last_checked_at": None, "country": "USA"},
        "de-node": {"status": "unverified", "last_checked_at": None, "country": "Germany"},
        "nl-node": {"status": "unverified", "last_checked_at": None, "country": "Netherlands"},
    }

    def priority(record):
        return ({"Germany": 0, "Netherlands": 1}.get(record["country"], 2),)
    selected = candidate_keys(state, limit=2, new_node_budget=2, priority=priority)

    assert selected == ["de-node", "nl-node"]



def test_probe_window_keeps_24_definite_results_and_ignores_unknown():
    from semkavpn.state import availability_score

    state = empty_state()
    node = ParsedNode("window-key", "vless://id@example.com:443", "vless", "example.com", 443)
    merge_discovered(state, [node])

    for _ in range(12):
        record_probe(state, node.key, ProbeResult("success", latency_ms=50.0), 3)
    for _ in range(12):
        record_probe(state, node.key, ProbeResult("failure", message="probe failed"), 3)
    record_probe(state, node.key, ProbeResult("unknown", message="runner unavailable"), 3)

    record = state["nodes"][node.key]
    assert len(record["window"]) == 24
    assert availability_score(record) == 0.5
    assert record["failure_checks"] == 12
    assert record["last_probe_status"] == "unknown"


def test_legacy_reliability_uses_lifetime_counters_until_window_exists():
    from semkavpn.state import availability_score

    assert availability_score({"success_checks": 8, "failure_checks": 2}) == 0.8
    assert availability_score({"success_checks": 0, "failure_checks": 0}) == 0.0
