from datetime import datetime, timezone

from semkavpn.models import ParsedNode, ProbeResult
from semkavpn.pipeline import run_pipeline


class PassingChecker:
    def check(self, node):
        return ProbeResult("success", latency_ms=42.5, message="ok")


def test_pipeline_publishes_only_verified_vless_and_redacts_source_url(tmp_path, monkeypatch):
    import semkavpn.pipeline as pipeline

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
        now=datetime(2026, 12, 10, tzinfo=timezone.utc),
    )

    feed = (output / "subscriptions" / "vless.txt").read_text(encoding="utf-8")
    public_status = (output / "status.json").read_text(encoding="utf-8")

    assert feed.strip().startswith("vless://")
    assert status["health"] == "operational"
    assert status["published_nodes"] == 1
    assert status["probe_results"]["success"] == 1
    assert status["latency_ms"]["average"] == 42.5
    assert "private-feed" in public_status
    assert "feed.example" not in public_status
    assert "token=secret" not in public_status
