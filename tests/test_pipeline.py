import json
from datetime import UTC, datetime, timedelta

import pytest

from semkavpn.models import ParsedNode, ProbeResult
from semkavpn.pipeline import _country_from_name, _subscription_uris, run_pipeline


class PassingChecker:
    def check(self, node):
        return ProbeResult("success", latency_ms=42.5, message="ok")


def test_pipeline_publishes_only_verified_vless_and_redacts_source_url(tmp_path, monkeypatch):
    from semkavpn import pipeline

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 36\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    node = ParsedNode(
        key="a" * 64,
        uri="vless://11111111-1111-4111-8111-111111111111@example.com:443?security=tls",
        protocol="vless",
        host="example.com",
        port=443,
        name="test",
        sources=("private-feed",),
    )
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: [{
        "name": "private-feed",
        "url": "https://feed.example/private?token=secret",
        "authorized": True,
        "max_nodes": 10,
    }])
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: ([node], None))

    output = tmp_path / "public"
    state_path = tmp_path / "state" / "nodes.json"
    status = run_pipeline(
        sources_file,
        settings_file,
        state_path,
        output,
        checker=PassingChecker(),
        now=datetime(2026, 12, 10, tzinfo=UTC),
    )

    feed = (output / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    public_status = (output / "status.json").read_text(encoding="utf-8")

    assert feed.startswith("#profile-title: SemkaVPN - Free\n#profile-update-interval: 1\n")
    assert "vless://" in feed
    assert status["health"] == "operational"
    assert status["published_nodes"] == 1
    assert status["probe_results"]["success"] == 1
    assert status["latency_ms"]["average"] == 42.5
    assert status["probe"]["environment"] == "GitHub Actions ubuntu-latest runner"
    assert "does not prove availability" in status["probe"]["meaning"]
    assert status["state_reconciliation"]["active_recent"] == 1
    assert status["state_reconciliation"]["published_feed_vless_lines"] == 1
    assert "private-feed" in public_status
    assert "feed.example" not in public_status
    assert "token=secret" not in public_status

    # The cache snapshot contains health metrics only, never raw endpoint data.
    cached_state = state_path.read_text(encoding="utf-8")
    assert "vless://" not in cached_state
    assert "example.com" not in cached_state
    assert "11111111-1111-4111-8111-111111111111" not in cached_state

    # A later run must restore the metrics, rematerialize the URI from the
    # source feed, and continue the node's reliability history.
    second_status = run_pipeline(
        sources_file,
        settings_file,
        state_path,
        output,
        checker=PassingChecker(),
        now=datetime(2026, 12, 10, tzinfo=UTC),
    )
    from semkavpn.state import load_state
    restored = load_state(state_path)
    assert second_status["nodes"]["active"] == 1
    assert second_status["state_reconciliation"]["active_recent"] == 1
    assert (output / "subscriptions" / "vless.txt").read_text(encoding="utf-8").count("vless://") == 1
    assert restored["nodes"]["a" * 64]["success_checks"] == 2


def test_pipeline_clears_previous_subscription_when_no_sources_are_configured(tmp_path, monkeypatch):
    monkeypatch.delenv("SEMKAVPN_SOURCES_JSON", raising=False)
    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 36\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    output = tmp_path / "public"
    subscriptions = output / "subscriptions"
    subscriptions.mkdir(parents=True)
    (subscriptions / "all.txt").write_text(
        "vless://11111111-1111-4111-8111-111111111111@old.example:443\n",
        encoding="utf-8",
    )
    (subscriptions / "vless.txt").write_text(
        "vless://11111111-1111-4111-8111-111111111111@old.example:443\n",
        encoding="utf-8",
    )
    (subscriptions / "vless.b64").write_text("stale-base64\n", encoding="utf-8")
    (subscriptions / "base64.txt").write_text("stale-base64\n", encoding="utf-8")

    status = run_pipeline(
        sources_file,
        settings_file,
        tmp_path / "state" / "nodes.json",
        output,
        checker=PassingChecker(),
        now=datetime(2026, 12, 10, tzinfo=UTC),
    )

    assert status["health"] == "setup_required"
    assert status["published_nodes"] == 0
    assert status["sources_configured"] == 0
    assert status["publication"] == "disabled_no_sources"
    assert status["subscription_bytes"] == 0
    assert "vless://" not in (subscriptions / "all.txt").read_text(encoding="utf-8")
    assert "vless://" not in (subscriptions / "vless.txt").read_text(encoding="utf-8")
    assert (subscriptions / "vless.b64").read_text(encoding="utf-8") == ""
    assert (subscriptions / "base64.txt").read_text(encoding="utf-8") == ""




class MixedChecker:
    def check(self, node):
        if node.key == "a" * 64:
            return ProbeResult("success", latency_ms=35.0, message="ok")
        return ProbeResult("failure", message="probe failed")


def test_pipeline_marks_health_degraded_when_some_nodes_fail(tmp_path, monkeypatch):
    from semkavpn import pipeline

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 36\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    good = ParsedNode(
        key="a" * 64,
        uri="vless://11111111-1111-4111-8111-111111111111@good.example:443?security=tls",
        protocol="vless",
        host="good.example",
        port=443,
        sources=("feed",),
    )
    bad = ParsedNode(
        key="b" * 64,
        uri="vless://22222222-2222-4222-8222-222222222222@bad.example:443?security=tls",
        protocol="vless",
        host="bad.example",
        port=443,
        sources=("feed",),
    )
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: [{
        "name": "feed", "url": "https://feed.example/list", "authorized": True, "max_nodes": 10
    }])
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: ([good, bad], None))

    output = tmp_path / "public"
    status = pipeline.run_pipeline(
        sources_file,
        settings_file,
        tmp_path / "state" / "nodes.json",
        output,
        checker=MixedChecker(),
        now=datetime(2026, 12, 10, tzinfo=UTC),
    )

    assert status["health"] == "degraded"
    assert status["published_nodes"] == 1
    assert status["nodes"]["active"] == 1
    assert status["nodes"]["suspect"] == 1


def test_single_failure_is_tolerated_until_failure_threshold(tmp_path, monkeypatch):
    from semkavpn import pipeline

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 2\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    node = ParsedNode(
        key="c" * 64,
        uri="vless://33333333-3333-4333-8333-333333333333@node.example:443?security=tls",
        protocol="vless",
        host="node.example",
        port=443,
        name="DE test",
        sources=("authorized-feed",),
    )
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: [{
        "name": "authorized-feed", "url": "https://feed.example/list",
        "authorized": True, "max_nodes": 10,
    }])
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: ([node], None))

    state_path = tmp_path / "state" / "nodes.json"
    state_path.parent.mkdir(parents=True)
    state_path.write_text(json.dumps({
        "schema_version": 1,
        "nodes": {
            node.key: {
                "status": "active",
                "failure_streak": 0,
                "success_checks": 2,
                "failure_checks": 0,
                "latency_ema_ms": 42.5,
                "last_checked_at": "2026-12-10T00:45:00Z",
                "last_success_at": "2026-12-10T00:45:00Z",
            }
        },
    }), encoding="utf-8")

    output = tmp_path / "public"
    subscriptions = output / "subscriptions"
    subscriptions.mkdir(parents=True)
    stale_feed = "#profile-title: SemkaVPN - Free\n" + node.uri + "\n"
    for filename in ("all.txt", "vless.txt"):
        (subscriptions / filename).write_text(stale_feed, encoding="utf-8")
    for filename in ("base64.txt", "vless.b64"):
        (subscriptions / filename).write_text("stale-base64", encoding="utf-8")

    class FailingChecker:
        def check(self, _node):
            return ProbeResult("failure", message="probe failed")

    status = pipeline.run_pipeline(
        sources_file,
        settings_file,
        state_path,
        output,
        checker=FailingChecker(),
        now=datetime(2026, 12, 10, 1, 0, tzinfo=UTC),
    )

    assert status["nodes"]["suspect"] == 1
    assert status["published_nodes"] == 1
    assert status["publication"] == "preserved_last_good"
    assert status["last_good_saved_at"] == "2026-12-10T00:45:00Z"
    assert "node.example" in (subscriptions / "vless.txt").read_text(encoding="utf-8")
    assert (subscriptions / "vless.b64").read_text(encoding="utf-8").strip()
    assert "node.example" in (subscriptions / "all.txt").read_text(encoding="utf-8")


def test_subscription_labels_use_country_and_independent_numbering():
    from urllib.parse import unquote, urlsplit

    nodes = {
        "a": ParsedNode(
            key="a", uri="vless://11111111-1111-4111-8111-111111111111@de1.example:443",
            protocol="vless", host="de1.example", port=443, name="🇩🇪 DE reality-1",
        ),
        "b": ParsedNode(
            key="b", uri="vless://22222222-2222-4222-8222-222222222222@de2.example:443",
            protocol="vless", host="de2.example", port=443, name="🇩🇪 DE reality-2",
        ),
        "c": ParsedNode(
            key="c", uri="vless://33333333-3333-4333-8333-333333333333@us1.example:443",
            protocol="vless", host="us1.example", port=443, name="🇺🇸 US reality-1",
        ),
    }
    active = [{"key": "a"}, {"key": "c"}, {"key": "b"}]

    labels = [
        unquote(urlsplit(uri).fragment)
        for uri in _subscription_uris(active, nodes)
    ]

    assert labels == [
        "🇩🇪 SemkaVPN - Германия #1",
        "🇩🇪 SemkaVPN - Германия #2",
        "🇺🇸 SemkaVPN - США #1",
    ]
    assert _country_from_name("🇩🇪 DE reality-1") == "Германия"


def test_subscription_orders_fastest_first_and_adds_happ_metadata():
    from urllib.parse import unquote, urlsplit

    from semkavpn.pipeline import _subscription_preamble

    nodes = {
        "slow": ParsedNode(
            key="slow", uri="vless://11111111-1111-4111-8111-111111111111@slow.example:443",
            protocol="vless", host="slow.example", port=443, name="🇩🇪 DE",
        ),
        "fast": ParsedNode(
            key="fast", uri="vless://22222222-2222-4222-8222-222222222222@fast.example:443",
            protocol="vless", host="fast.example", port=443, name="🇩🇪 DE",
        ),
        "medium": ParsedNode(
            key="medium", uri="vless://33333333-3333-4333-8333-333333333333@medium.example:443",
            protocol="vless", host="medium.example", port=443, name="🇺🇸 US",
        ),
    }
    active = [
        {"key": "slow", "latency_ema_ms": 800.0},
        {"key": "fast", "latency_ema_ms": 90.0},
        {"key": "medium", "latency_ema_ms": 240.0},
    ]
    labels = [
        unquote(urlsplit(uri).fragment)
        for uri in _subscription_uris(active, nodes)
    ]
    assert labels == [
        "🇩🇪 SemkaVPN - Германия #1",
        "🇩🇪 SemkaVPN - Германия #2",
        "🇺🇸 SemkaVPN - США #1",
    ]
    assert _subscription_preamble() == (
        "#profile-title: SemkaVPN - Free\n"
        "#profile-update-interval: 1\n"
    )



def test_pipeline_keeps_recently_verified_nodes_not_checked_this_run(tmp_path, monkeypatch):
    from semkavpn import pipeline
    from semkavpn.state import empty_state, iso, merge_discovered, save_state

    now = datetime(2026, 12, 11, 0, 0, tzinfo=UTC)
    old = ParsedNode(
        key="a" * 64,
        uri="vless://11111111-1111-4111-8111-111111111111@old.example:443?security=tls",
        protocol="vless",
        host="old.example",
        port=443,
        name="🇩🇪 Germany",
        sources=("previous-feed",),
    )
    fresh = ParsedNode(
        key="b" * 64,
        uri="vless://22222222-2222-4222-8222-222222222222@fresh.example:443?security=tls",
        protocol="vless",
        host="fresh.example",
        port=443,
        name="🇫🇮 Finland",
        sources=("new-feed",),
    )

    state = empty_state()
    merge_discovered(state, [old], now=now)
    state["nodes"][old.key]["status"] = "active"
    state["nodes"][old.key]["success_checks"] = 4
    state["nodes"][old.key]["latency_ema_ms"] = 320.0
    state["nodes"][old.key]["last_success_at"] = iso(now.replace(hour=22, day=10))
    state["nodes"][old.key]["last_checked_at"] = iso(now.replace(hour=22, day=10))
    state["nodes"][old.key]["last_probe_status"] = "success"
    state_path = tmp_path / "state" / "nodes.json"
    save_state(state_path, state)

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 1\n  new_nodes_per_run: 1\n"
        "  concurrency: 1\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 36\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: [{
        "name": "new-feed", "url": "https://feed.example/sub.txt",
        "authorized": True, "max_nodes": 10,
    }])
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: ([old, fresh], None))

    output = tmp_path / "public"
    status = pipeline.run_pipeline(
        sources_file,
        settings_file,
        state_path,
        output,
        checker=PassingChecker(),
        now=now,
    )

    feed = (output / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    assert status["checked_this_run"] == 1
    assert status["published_nodes"] == 2
    assert "old.example" in feed
    assert "fresh.example" in feed



class LatencyChecker:
    def check(self, node):
        latency = 4200.0 if node.host == "slow.example" else 240.0
        return ProbeResult("success", latency_ms=latency, message="ok")


def test_pipeline_does_not_publish_nodes_over_latency_ceiling(tmp_path, monkeypatch):
    from semkavpn import pipeline

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 36\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n"
        "  max_output_nodes: 90\n  max_latency_ms: 2000\n",
        encoding="utf-8",
    )
    fast = ParsedNode(
        key="a" * 64,
        uri="vless://11111111-1111-4111-8111-111111111111@fast.example:443?security=tls",
        protocol="vless",
        host="fast.example",
        port=443,
        name="fast",
        sources=("feed",),
    )
    slow = ParsedNode(
        key="b" * 64,
        uri="vless://22222222-2222-4222-8222-222222222222@slow.example:443?security=tls",
        protocol="vless",
        host="slow.example",
        port=443,
        name="slow",
        sources=("feed",),
    )
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: [{
        "name": "feed", "url": "https://feed.example/list", "authorized": True, "max_nodes": 10
    }])
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: ([fast, slow], None))

    output = tmp_path / "public"
    status = pipeline.run_pipeline(
        sources_file,
        settings_file,
        tmp_path / "state" / "nodes.json",
        output,
        checker=LatencyChecker(),
        now=datetime(2026, 12, 10, tzinfo=UTC),
    )

    feed = (output / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    assert status["published_nodes"] == 1
    assert "fast.example" in feed
    assert "slow.example" not in feed


def test_subscription_prioritizes_requested_countries_in_order():
    from urllib.parse import unquote, urlsplit

    country_names = [
        "🇩🇪 Germany",
        "🇳🇱 Netherlands",
        "🇪🇪 Tallinn",
        "🇫🇮 Helsinki",
        "🇵🇱 Warsaw",
        "🇰🇿 Almaty",
        "🇺🇸 USA",
    ]
    nodes = {
        str(index): ParsedNode(
            key=str(index),
            uri=f"vless://{index + 1:08d}-1111-4111-8111-111111111111@node{index}.example:443",
            protocol="vless",
            host=f"node{index}.example",
            port=443,
            name=name,
        )
        for index, name in enumerate(country_names)
    }
    # The US node has the lowest latency, but preferred countries must come first.
    active = [
        {"key": str(index), "latency_ema_ms": 1.0 if index == 6 else 200.0 - index}
        for index in reversed(range(len(country_names)))
    ]

    labels = [
        unquote(urlsplit(uri).fragment)
        for uri in _subscription_uris(active, nodes)
    ]

    assert labels == [
        "🇩🇪 SemkaVPN - Германия #1",
        "🇳🇱 SemkaVPN - Нидерланды #1",
        "🇪🇪 SemkaVPN - Эстония #1",
        "🇫🇮 SemkaVPN - Финляндия #1",
        "🇵🇱 SemkaVPN - Польша #1",
        "🇰🇿 SemkaVPN - Казахстан #1",
        "🇺🇸 SemkaVPN - США #1",
    ]


def test_pipeline_publishes_up_to_200_verified_nodes(tmp_path, monkeypatch):
    from semkavpn import pipeline

    now = datetime(2026, 12, 11, 0, 0, tzinfo=UTC)
    nodes = [
        ParsedNode(
            key=f"{index:064x}",
            uri=f"vless://{index + 1:08d}-1111-4111-8111-111111111111@node{index}.example:443?security=tls",
            protocol="vless",
            host=f"node{index}.example",
            port=443,
            name=("🇩🇪 Germany" if index == 0 else "🇺🇸 USA"),
            sources=("authorized-feed",),
        )
        for index in range(205)
    ]
    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 300\n  new_nodes_per_run: 300\n"
        "  concurrency: 12\n  node_timeout_seconds: 14\n"
        "  failure_threshold: 3\n  active_grace_hours: 1\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 200\n  max_latency_ms: 2000\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: [{
        "name": "authorized-feed",
        "url": "https://feed.example/list",
        "authorized": True,
        "max_nodes": 300,
    }])
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: (nodes, None))

    output = tmp_path / "public"
    status = pipeline.run_pipeline(
        sources_file,
        settings_file,
        tmp_path / "state" / "nodes.json",
        output,
        checker=PassingChecker(),
        now=now,
    )

    feed = (output / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    assert status["checked_this_run"] == 205
    assert status["published_nodes"] == 200
    assert status["target_nodes"] == 200
    assert status["target_reached"] is True
    assert feed.count("vless://") == 200
    assert "node0.example" in feed.splitlines()[2]


def test_latest_inconclusive_probe_preserves_recently_verified_node(tmp_path, monkeypatch):
    from semkavpn import pipeline
    from semkavpn.state import empty_state, iso, merge_discovered, save_state

    now = datetime(2026, 12, 11, 0, 0, tzinfo=UTC)
    node = ParsedNode(
        key="f" * 64,
        uri="vless://11111111-1111-4111-8111-111111111111@uncertain.example:443?security=tls",
        protocol="vless",
        host="uncertain.example",
        port=443,
        name="🇩🇪 Germany",
        sources=("authorized-feed",),
    )
    state = empty_state()
    merge_discovered(state, [node], now=now)
    record = state["nodes"][node.key]
    record["status"] = "active"
    record["success_checks"] = 2
    record["latency_ema_ms"] = 75.0
    record["last_success_at"] = iso(now - timedelta(minutes=20))
    state_path = tmp_path / "state" / "nodes.json"
    save_state(state_path, state)

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 0\n"
        "  concurrency: 2\n  node_timeout_seconds: 14\n"
        "  failure_threshold: 3\n  active_grace_hours: 1\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 200\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: [{
        "name": "authorized-feed", "url": "https://feed.example/list",
        "authorized": True, "max_nodes": 10,
    }])
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: ([node], None))

    class InconclusiveChecker:
        def check(self, _node):
            return ProbeResult("unknown", message="probe unavailable")

    status = pipeline.run_pipeline(
        sources_file,
        settings_file,
        state_path,
        tmp_path / "public",
        checker=InconclusiveChecker(),
        now=now,
    )
    assert status["nodes"]["active"] == 1
    assert status["published_nodes"] == 1
    assert status["publication"] == "preserved_last_good"
    assert status["last_good_saved_at"] == iso(now - timedelta(minutes=20))
    assert "uncertain.example" in (
        (tmp_path / "public" / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    )


def test_subscription_prefers_tcp_reality_within_each_country():
    from urllib.parse import urlsplit

    nodes = {
        "tls": ParsedNode(
            key="tls",
            uri="vless://11111111-1111-4111-8111-111111111111@tls.example:443?security=tls&type=tcp",
            protocol="vless", host="tls.example", port=443, name="🇩🇪 Germany",
        ),
        "reality": ParsedNode(
            key="reality",
            uri="vless://22222222-2222-4222-8222-222222222222@reality.example:443?security=reality&type=tcp&flow=xtls-rprx-vision",
            protocol="vless", host="reality.example", port=443, name="🇩🇪 Germany",
        ),
    }
    active = [
        {"key": "tls", "latency_ema_ms": 30.0},
        {"key": "reality", "latency_ema_ms": 80.0},
    ]

    ordered = _subscription_uris(active, nodes)
    assert urlsplit(ordered[0]).hostname == "reality.example"


def test_transport_priority_keeps_tcp_reality_and_known_good_tls_xhttp_qq_first():
    from semkavpn.pipeline import _transport_priority

    reality = (
        "vless://11111111-1111-4111-8111-111111111111@example.com:443"
        "?security=reality&type=tcp&flow=xtls-rprx-vision"
    )
    known_good = (
        "vless://22222222-2222-4222-8222-222222222222@example.com:443"
        "?security=tls&type=xhttp&fp=qq"
    )
    other = (
        "vless://33333333-3333-4333-8333-333333333333@example.com:443"
        "?security=tls&type=ws&fp=chrome"
    )

    assert _transport_priority(reality) == 0
    assert _transport_priority(known_good) == 1
    assert _transport_priority(other) == 2



def test_subscription_uses_repeat_success_history_before_latency():
    from urllib.parse import urlsplit

    nodes = {
        "new_fast": ParsedNode(
            key="new_fast",
            uri="vless://11111111-1111-4111-8111-111111111111@new-fast.example:443?security=reality&type=tcp",
            protocol="vless", host="new-fast.example", port=443, name="🇩🇪 Germany",
        ),
        "repeat_stable": ParsedNode(
            key="repeat_stable",
            uri="vless://22222222-2222-4222-8222-222222222222@repeat-stable.example:443?security=reality&type=tcp",
            protocol="vless", host="repeat-stable.example", port=443, name="🇩🇪 Germany",
        ),
    }
    active = [
        {
            "key": "new_fast", "success_checks": 1, "failure_checks": 2,
            "latency_ema_ms": 25.0,
        },
        {
            "key": "repeat_stable", "success_checks": 8, "failure_checks": 0,
            "latency_ema_ms": 180.0,
        },
    ]

    ordered = _subscription_uris(active, nodes)
    assert urlsplit(ordered[0]).hostname == "repeat-stable.example"



def test_xray_config_diagnostics_use_safe_specific_categories():
    from semkavpn.pipeline import _diagnostic_bucket

    cases = {
        "Xray config rejected: unknown field in generated profile": "xray_config_unknown_field",
        "Xray config rejected: invalid character in JSON": "xray_config_parse_error",
        "Xray config rejected: invalid REALITY public key": "xray_config_reality_settings",
        "Xray config rejected: invalid TLS fingerprint": "xray_config_tls_settings",
        "Xray config rejected: invalid xhttp transport mode": "xray_config_transport_settings",
        "Xray config rejected: opaque configuration error": "xray_config_other",
    }

    for message, expected in cases.items():
        assert _diagnostic_bucket(ProbeResult("unknown", message=message)) == expected



def test_pipeline_preserves_recent_retention_feed_without_resetting_its_timestamp(tmp_path, monkeypatch):
    from semkavpn import pipeline
    from semkavpn.state import empty_state, iso, merge_discovered, save_state

    now = datetime(2026, 12, 12, 12, 0, tzinfo=UTC)
    saved_at = "2026-12-12T08:00:00Z"
    node = ParsedNode(
        key="d" * 64,
        uri="vless://44444444-4444-4444-8444-444444444444@retained.example:443?security=reality&type=tcp&fp=chrome",
        protocol="vless",
        host="retained.example",
        port=443,
        name="🇩🇪 Germany",
        sources=("SemkaVPN retention feed",),
    )
    state = empty_state()
    merge_discovered(state, [node], now=now)
    record = state["nodes"][node.key]
    record["status"] = "active"
    record["success_checks"] = 3
    record["latency_ema_ms"] = 80.0
    record["last_success_at"] = iso(now - timedelta(hours=1))
    record["last_checked_at"] = iso(now - timedelta(hours=1))
    record["last_probe_status"] = "success"
    state_path = tmp_path / "state" / "nodes.json"
    save_state(state_path, state)

    sources = [
        {"name": "primary-feed", "url": "https://primary.example/list", "authorized": True},
        {"name": "SemkaVPN retention", "url": "https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt",
         "fallback": True, "authorized": True},
    ]
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: sources)
    def fetch(source, **_kwargs):
        if source.get("fallback"):
            source["upstream_updated_at"] = saved_at
            return [node], None
        return [], "temporary upstream outage"
    monkeypatch.setattr(pipeline, "fetch_source", fetch)

    class UnknownChecker:
        def check(self, _node):
            return ProbeResult("unknown", message="runner network unavailable")

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 3\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    output = tmp_path / "public"
    status = pipeline.run_pipeline(
        sources_file, settings_file, state_path, output,
        checker=UnknownChecker(), now=now,
    )

    feed = (output / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    assert status["publication"] == "preserved_last_good"
    assert status["last_good_saved_at"] == iso(now - timedelta(hours=1))
    assert status["published_nodes"] == 1
    assert "retained.example" in feed
    assert status["subscription_sha256"] == __import__("hashlib").sha256(feed.encode()).hexdigest()


def test_pipeline_refuses_to_deploy_placeholder_when_sources_and_retention_are_unavailable(
    tmp_path, monkeypatch
):
    from semkavpn import pipeline

    sources = [
        {"name": "primary-feed", "url": "https://primary.example/list", "authorized": True},
        {"name": "SemkaVPN retention", "url": "https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt",
         "fallback": True, "authorized": True},
    ]
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: sources)
    monkeypatch.setattr(pipeline, "fetch_source", lambda *_args, **_kwargs: ([], "network unavailable"))

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 3\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    output = tmp_path / "public"
    subscriptions = output / "subscriptions"
    subscriptions.mkdir(parents=True)
    (subscriptions / "vless.txt").write_text("keep-existing-feed", encoding="utf-8")

    with pytest.raises(RuntimeError, match="refusing to deploy"):
        pipeline.run_pipeline(
            sources_file, settings_file, tmp_path / "state" / "nodes.json", output,
            checker=PassingChecker(), now=datetime(2026, 12, 12, tzinfo=UTC),
        )

    assert (subscriptions / "vless.txt").read_text(encoding="utf-8") == "keep-existing-feed"



def test_pipeline_does_not_restore_confirmed_dead_nodes_from_retention_feed(tmp_path, monkeypatch):
    from semkavpn import pipeline
    from semkavpn.state import empty_state, merge_discovered, record_probe, save_state

    now = datetime(2026, 12, 12, 16, 0, tzinfo=UTC)
    saved_at = "2026-12-12T14:00:00Z"
    node = ParsedNode(
        key="e" * 64,
        uri="vless://55555555-5555-4555-8555-555555555555@dead.example:443?security=reality&type=tcp&fp=chrome",
        protocol="vless",
        host="dead.example",
        port=443,
        name="🇩🇪 Germany",
        sources=("SemkaVPN retention feed",),
    )
    state = empty_state()
    merge_discovered(state, [node], now=now)
    for _ in range(3):
        record_probe(
            state,
            node.key,
            ProbeResult("failure", message="confirmed connection failure"),
            failure_threshold=3,
            now=now,
        )
    assert state["nodes"][node.key]["status"] == "dead"
    state_path = tmp_path / "state" / "nodes.json"
    save_state(state_path, state)

    sources = [
        {"name": "primary-feed", "url": "https://primary.example/list", "authorized": True},
        {
            "name": "SemkaVPN retention",
            "url": "https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt",
            "fallback": True,
            "authorized": True,
        },
    ]
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: sources)

    def fetch(source, **_kwargs):
        if source.get("fallback"):
            source["upstream_updated_at"] = saved_at
            return [node], None
        return [], "temporary upstream outage"

    monkeypatch.setattr(pipeline, "fetch_source", fetch)

    class UnknownChecker:
        def check(self, _node):
            return ProbeResult("unknown", message="runner network unavailable")

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 3\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    status = pipeline.run_pipeline(
        sources_file, settings_file, state_path, tmp_path / "public",
        checker=UnknownChecker(), now=now,
    )

    feed = (tmp_path / "public" / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    assert status["publication"] == "withdrawn_confirmed_failures"
    assert status["published_nodes"] == 0
    assert status["last_good_saved_at"] is None
    assert "vless://" not in feed



def test_pipeline_does_not_publish_unverified_retention_nodes_after_cache_loss(tmp_path, monkeypatch):
    from semkavpn import pipeline

    now = datetime(2026, 12, 12, 17, 0, tzinfo=UTC)
    saved_at = "2026-12-12T15:00:00Z"
    node = ParsedNode(
        key="f" * 64,
        uri="vless://66666666-6666-4666-8666-666666666666@unverified.example:443?security=reality&type=tcp&fp=chrome",
        protocol="vless",
        host="unverified.example",
        port=443,
        name="🇩🇪 Germany",
        sources=("SemkaVPN retention feed",),
    )
    sources = [
        {"name": "primary-feed", "url": "https://primary.example/list", "authorized": True},
        {
            "name": "SemkaVPN retention",
            "url": "https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt",
            "fallback": True,
            "authorized": True,
        },
    ]
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: sources)

    def fetch(source, **_kwargs):
        if source.get("fallback"):
            source["upstream_updated_at"] = saved_at
            return [node], None
        return [], "temporary upstream outage"

    monkeypatch.setattr(pipeline, "fetch_source", fetch)

    class UnknownChecker:
        def check(self, _node):
            return ProbeResult("unknown", message="runner network unavailable")

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 3\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    output = tmp_path / "public"
    subscriptions = output / "subscriptions"
    subscriptions.mkdir(parents=True)
    (subscriptions / "vless.txt").write_text("existing-live-feed", encoding="utf-8")

    with pytest.raises(RuntimeError, match="without a recent successful probe"):
        pipeline.run_pipeline(
            sources_file,
            settings_file,
            tmp_path / "state" / "nodes.json",
            output,
            checker=UnknownChecker(),
            now=now,
        )

    assert (subscriptions / "vless.txt").read_text(encoding="utf-8") == "existing-live-feed"


def test_pipeline_does_not_reset_last_good_timestamp_on_inconclusive_recheck(tmp_path, monkeypatch):
    from semkavpn import pipeline
    from semkavpn.state import empty_state, iso, merge_discovered, save_state

    now = datetime(2026, 12, 12, 17, 0, tzinfo=UTC)
    saved_at = "2026-12-12T15:00:00Z"
    node = ParsedNode(
        key="a" * 64,
        uri="vless://77777777-7777-4777-8777-777777777777@retained-known.example:443?security=reality&type=tcp&fp=chrome",
        protocol="vless",
        host="retained-known.example",
        port=443,
        name="🇩🇪 Germany",
        sources=("SemkaVPN retention feed",),
    )
    state = empty_state()
    merge_discovered(state, [node], now=now)
    record = state["nodes"][node.key]
    record["status"] = "active"
    record["success_checks"] = 4
    record["latency_ema_ms"] = 75.0
    record["last_success_at"] = iso(now - timedelta(hours=1))
    record["last_checked_at"] = iso(now - timedelta(hours=1))
    record["last_probe_status"] = "success"
    state_path = tmp_path / "state" / "nodes.json"
    save_state(state_path, state)

    sources = [
        {"name": "primary-feed", "url": "https://primary.example/list", "authorized": True},
        {
            "name": "SemkaVPN retention",
            "url": "https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt",
            "fallback": True,
            "authorized": True,
        },
    ]
    monkeypatch.setattr(pipeline, "load_sources", lambda *_args, **_kwargs: sources)

    def fetch(source, **_kwargs):
        if source.get("fallback"):
            source["upstream_updated_at"] = saved_at
            return [node], None
        return [], "temporary upstream outage"

    monkeypatch.setattr(pipeline, "fetch_source", fetch)

    class UnknownChecker:
        def check(self, _node):
            return ProbeResult("unknown", message="runner network unavailable")

    sources_file = tmp_path / "sources.yaml"
    sources_file.write_text("sources: []\n", encoding="utf-8")
    settings_file = tmp_path / "settings.yaml"
    settings_file.write_text(
        "collector:\n  max_sources: 5\n"
        "probe:\n  max_checks_per_run: 10\n  new_nodes_per_run: 10\n"
        "  concurrency: 2\n  node_timeout_seconds: 4\n"
        "  failure_threshold: 3\n  active_grace_hours: 3\n"
        "publisher:\n  min_active_nodes_to_replace: 1\n  max_output_nodes: 90\n",
        encoding="utf-8",
    )
    status = pipeline.run_pipeline(
        sources_file,
        settings_file,
        state_path,
        tmp_path / "public",
        checker=UnknownChecker(),
        now=now,
    )

    feed = (tmp_path / "public" / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    assert status["publication"] == "preserved_last_good"
    assert status["last_good_saved_at"] == iso(now - timedelta(hours=1))
    assert status["published_nodes"] == 1
    assert "retained-known.example" in feed
