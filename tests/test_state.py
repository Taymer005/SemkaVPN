import json
from datetime import datetime, timezone

import pytest

from semkavpn.models import ParsedNode, ProbeResult
from semkavpn.state import (
    empty_state, iso, load_state, merge_discovered, parse_time, record_probe,
)


def test_corrupt_state_fails_instead_of_silently_resetting(tmp_path):
    path = tmp_path / "nodes.json"
    path.write_text("{broken", encoding="utf-8")

    with pytest.raises(ValueError, match="valid JSON"):
        load_state(path)


def test_naive_datetime_is_treated_as_utc():
    value = datetime(2026, 12, 10, 12, 0, 0)
    assert iso(value) == "2026-12-10T12:00:00Z"
    assert parse_time("2026-12-10T12:00:00") == datetime(2026, 12, 10, 12, tzinfo=timezone.utc)


def test_unknown_probe_does_not_increment_failure_streak():
    state = empty_state()
    node = ParsedNode("key", "vless://id@example.com:443", "vless", "example.com", 443)
    merge_discovered(state, [node])
    record_probe(state, "key", ProbeResult("failure", message="timeout"), 3)
    record_probe(state, "key", ProbeResult("unknown", message="control endpoint unavailable"), 3)

    assert state["nodes"]["key"]["status"] == "unverified"
    assert state["nodes"]["key"]["failure_streak"] == 0
    assert state["nodes"]["key"]["failure_checks"] == 1


def test_only_vless_nodes_enter_runtime_state():
    state = empty_state()
    valid = ParsedNode("v", "vless://id@example.com:443", "vless", "example.com", 443)
    invalid = ParsedNode("x", "vmess://id@example.com:443", "vmess", "example.com", 443)

    merge_discovered(state, [valid, invalid])

    assert list(state["nodes"]) == ["v"]
