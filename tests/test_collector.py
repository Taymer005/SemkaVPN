import base64
import json
from datetime import UTC, datetime

import pytest

from semkavpn.collector import load_sources


def test_sources_can_be_loaded_from_actions_secret(tmp_path, monkeypatch):
    path = tmp_path / "sources.yaml"
    path.write_text("sources: []\n", encoding="utf-8")
    secret = [{
        "name": "private-feed",
        "url": "https://feed.example/subscription?token=private",
        "enabled": True,
        "authorized": True,
        "max_nodes": 250,
    }]
    monkeypatch.setenv("SEMKAVPN_SOURCES_JSON", json.dumps(secret))

    sources = load_sources(path)

    assert len(sources) == 1
    assert sources[0]["name"] == "private-feed"
    assert sources[0]["url"] == secret[0]["url"]


def test_sources_can_resolve_url_from_environment(tmp_path, monkeypatch):
    path = tmp_path / "sources.yaml"
    path.write_text(
        "sources:\n  - name: protected\n    url_env: FEED_URL\n"
        "    enabled: true\n    authorized: true\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("FEED_URL", "https://feed.example/sub.txt")
    monkeypatch.delenv("SEMKAVPN_SOURCES_JSON", raising=False)

    sources = load_sources(path)

    assert sources[0]["url"] == "https://feed.example/sub.txt"


def test_unauthorized_source_is_rejected(tmp_path, monkeypatch):
    path = tmp_path / "sources.yaml"
    path.write_text(
        "sources:\n  - name: not-authorized\n    url: https://feed.example/sub.txt\n"
        "    enabled: true\n    authorized: false\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("SEMKAVPN_SOURCES_JSON", raising=False)

    with pytest.raises(ValueError, match="authorized: true"):
        load_sources(path)


def test_non_https_and_embedded_credentials_are_rejected(tmp_path, monkeypatch):
    path = tmp_path / "sources.yaml"
    path.write_text(
        "sources:\n  - name: insecure\n    url: http://feed.example/sub.txt\n"
        "    enabled: true\n    authorized: true\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("SEMKAVPN_SOURCES_JSON", raising=False)

    with pytest.raises(ValueError, match="HTTPS"):
        load_sources(path)



def test_live_repository_uses_refreshed_checker_and_retention_feed(monkeypatch):
    from pathlib import Path

    monkeypatch.delenv("SEMKAVPN_SOURCES_JSON", raising=False)
    source_file = Path(__file__).resolve().parents[1] / "config" / "sources.yaml"

    sources = load_sources(source_file)

    assert len(sources) == 5
    assert sources[0]["name"] == "735754647/Free-Nodes public feed (MIT attribution)"
    assert sources[0]["url"] == "https://735754647.github.io/Free-Nodes/v2ray-raw.txt"
    assert sources[0]["authorized"] is True
    assert sources[0]["max_nodes"] == 1000
    assert sources[1]["name"] == "indelingDanil/MyAppVPN-subs VLESS feed (MIT attribution)"
    assert sources[1]["authorized"] is True
    assert sources[1]["max_nodes"] == 500
    assert sources[2]["name"].startswith("Au1rxx/free-vpn-subscriptions stable quality shard 1")
    assert sources[3]["name"].startswith("Au1rxx/free-vpn-subscriptions stable quality shard 2")
    for index in range(2, 4):
        assert sources[index]["authorized"] is True
        assert sources[index]["metadata_url"].endswith("/output/manifest.json")
        assert sources[index]["updated_at_field"] == "generated_at"
        assert sources[index]["max_age_hours"] == 36
        assert sources[index]["max_nodes"] == 2000
        assert sources[index]["url"].endswith(
            f"/output/stable/v2ray-base64-000{index - 1}.txt"
        )
    assert sources[4]["fallback"] is True
    assert sources[4]["url"] == "https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt"
    assert sources[4]["metadata_url"] == "https://taymer005.github.io/SemkaVPN/status.json"
    assert sources[4]["updated_at_field"] == "last_good_saved_at"
    assert sources[4]["max_age_hours"] == 6
        assert sources[index]["authorized"] is True
        assert sources[index]["metadata_url"].endswith("/output/manifest.json")
        assert sources[index]["updated_at_field"] == "generated_at"
        assert sources[index]["max_age_hours"] == 36
        assert sources[index]["max_nodes"] == 2000
        assert sources[index]["url"].endswith(
            f"/output/stable/v2ray-base64-000{index - 3}.txt"
        )
    assert all("tiagorrg" not in source["name"] for source in sources)
    assert all("OutlineKeys" not in source["name"] for source in sources)
    assert all("shard 3" not in source["name"] for source in sources)



def test_json_feed_extraction_uses_only_selected_full_tunnel_sections():
    from semkavpn.collector import _extract_json_uris

    first = "vless://11111111-1111-4111-8111-111111111111@one.example:443"
    second = "vless://22222222-2222-4222-8222-222222222222@two.example:443"
    excluded = "vless://33333333-3333-4333-8333-333333333333@white.example:443"
    data = {
        "updated_at": "2026-12-10 20:04 UTC",
        "germany": {"best": first, "top10": [{"key": first}, {"key": second}]},
        "w_germany": {"best": excluded, "top10": [{"key": excluded}]},
    }

    assert _extract_json_uris(data, ["germany"]) == [first, second]



def test_fetch_json_source_parses_multiple_vless_entries(tmp_path, monkeypatch):
    from semkavpn import collector

    first = (
        "vless://11111111-1111-4111-8111-111111111111"
        "@one.example:443?security=tls#One"
    )
    second = (
        "vless://22222222-2222-4222-8222-222222222222"
        "@two.example:443?security=tls#Two"
    )
    payload = json.dumps({
        "updated_at": "2026-12-10 20:04 UTC",
        "germany": {
            "best": first,
            "top10": [{"key": first}, {"key": second}],
        },
        "w_germany": {
            "best": "vless://33333333-3333-4333-8333-333333333333@excluded.example:443",
        },
    }).encode("utf-8")

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def geturl(self):
            return "https://feed.example/keys.json"

        def read(self, _limit):
            return payload

    class FakeOpener:
        def open(self, _request, timeout):
            assert timeout == 5
            return FakeResponse()

    monkeypatch.setattr(collector, "_validate_public_host", lambda _host: None)
    monkeypatch.setattr(
        collector.urllib.request,
        "build_opener",
        lambda *_handlers: FakeOpener(),
    )

    nodes, error = collector.fetch_source(
        {
            "name": "json-feed",
            "url": "https://feed.example/keys.json",
            "format": "json",
            "json_sections": ["germany"],
            "max_nodes": 10,
        },
        timeout=5,
        max_bytes=100_000,
        user_agent="SemkaVPN/test",
    )

    assert error is None
    assert {node.host for node in nodes} == {"one.example", "two.example"}


def test_base64_text_source_uses_manifest_timestamp_before_parsing(tmp_path, monkeypatch):
    from semkavpn import collector

    uri = (
        "vless://11111111-1111-4111-8111-111111111111"
        "@one.example:443?security=tls#One"
    )
    feed_payload = base64.b64encode(uri.encode("utf-8"))
    manifest_payload = json.dumps({
        "generated_at": datetime.now(UTC).isoformat(),
    }).encode("utf-8")

    class FakeResponse:
        def __init__(self, url, payload):
            self.url = url
            self.payload = payload

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def geturl(self):
            return self.url

        def read(self, _limit):
            return self.payload

    class FakeOpener:
        def open(self, request, timeout):
            assert timeout == 5
            if request.full_url.endswith("manifest.json"):
                return FakeResponse(request.full_url, manifest_payload)
            return FakeResponse(request.full_url, feed_payload)

    monkeypatch.setattr(collector, "_validate_public_host", lambda _host: None)
    monkeypatch.setattr(
        collector.urllib.request,
        "build_opener",
        lambda *_handlers: FakeOpener(),
    )

    source = {
        "name": "base64-vless",
        "url": "https://feed.example/vless.b64",
        "metadata_url": "https://feed.example/manifest.json",
        "updated_at_field": "generated_at",
        "max_age_hours": 36,
        "max_nodes": 10,
    }
    nodes, error = collector.fetch_source(
        source,
        timeout=5,
        max_bytes=100_000,
        user_agent="SemkaVPN/test",
    )

    assert error is None
    assert len(nodes) == 1
    assert nodes[0].host == "one.example"
    assert source["upstream_updated_at"]


def test_base64_text_source_rejects_stale_manifest_before_fetching_feed(monkeypatch):
    from semkavpn import collector

    manifest_payload = json.dumps({
        "generated_at": "2020-01-01T00:00:00Z",
    }).encode("utf-8")

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def geturl(self):
            return "https://feed.example/manifest.json"

        def read(self, _limit):
            return manifest_payload

    class FakeOpener:
        def __init__(self):
            self.calls = 0

        def open(self, request, timeout):
            self.calls += 1
            return FakeResponse()

    opener = FakeOpener()
    monkeypatch.setattr(collector, "_validate_public_host", lambda _host: None)
    monkeypatch.setattr(
        collector.urllib.request,
        "build_opener",
        lambda *_handlers: opener,
    )

    nodes, error = collector.fetch_source(
        {
            "name": "stale-base64-vless",
            "url": "https://feed.example/vless.b64",
            "metadata_url": "https://feed.example/manifest.json",
            "updated_at_field": "generated_at",
            "max_age_hours": 36,
            "max_nodes": 10,
        },
        timeout=5,
        max_bytes=100_000,
        user_agent="SemkaVPN/test",
    )

    assert nodes == []
    assert error == "source is older than 36 hours"
    assert opener.calls == 1


def test_outlinekeys_fetches_only_online_recent_vless_detail_pages(monkeypatch):
    from semkavpn import collector

    checked = datetime.now(UTC).strftime("%d %b %Y, %H:%M UTC")
    uri = (
        "vless://11111111-1111-4111-8111-111111111111"
        "@one.example:443?security=tls#Germany%20%2F%20OutlineKeys.com"
    )
    listing = (
        b'<a href="/key/12345/">Germany</a>'
        b'<a href="/key/12345/">duplicate</a>'
        b'<a href="/key/67890/">France</a>'
    )
    detail = (
        f'<div>Online · checked {checked}</div><code>{uri}</code>'
    ).encode()
    calls = []

    class FakeResponse:
        def __init__(self, url, payload):
            self.url = url
            self.payload = payload
        def __enter__(self):
            return self
        def __exit__(self, *_args):
            return None
        def geturl(self):
            return self.url
        def read(self, _limit):
            return self.payload

    class FakeOpener:
        def open(self, request, timeout):
            calls.append(request.full_url)
            if request.full_url.endswith("/protocols/vless/"):
                return FakeResponse(request.full_url, listing)
            return FakeResponse(request.full_url, detail)

    monkeypatch.setattr(collector, "_validate_public_host", lambda _host: None)
    monkeypatch.setattr(collector.urllib.request, "build_opener", lambda *_args: FakeOpener())
    monkeypatch.setattr("time.sleep", lambda _seconds: None)

    source = {
        "name": "OutlineKeys",
        "url": "https://outlinekeys.com/protocols/vless/",
        "format": "outlinekeys",
        "max_nodes": 10,
        "max_age_hours": 2,
    }
    nodes, error = collector.fetch_source(
        source, timeout=5, max_bytes=100_000, user_agent="SemkaVPN/test"
    )
    assert error is None
    assert len(nodes) == 2
    assert {node.host for node in nodes} == {"one.example"}
    assert calls.count("https://outlinekeys.com/key/12345/") == 1
    assert calls.count("https://outlinekeys.com/key/67890/") == 1
    assert source["upstream_updated_at"]


def test_outlinekeys_rejects_stale_or_offline_cards(monkeypatch):
    from semkavpn import collector

    old = "01 Jan 2020, 00:00 UTC"
    uri = "vless://11111111-1111-4111-8111-111111111111@one.example:443"
    listing = b'<a href="/key/12345/">Germany</a>'
    detail = f'<div>Offline · checked {old}</div><code>{uri}</code>'.encode()

    class FakeResponse:
        def __init__(self, url, payload):
            self.url = url
            self.payload = payload
        def __enter__(self):
            return self
        def __exit__(self, *_args):
            return None
        def geturl(self):
            return self.url
        def read(self, _limit):
            return self.payload

    class FakeOpener:
        def open(self, request, timeout):
            payload = listing if request.full_url.endswith("/protocols/vless/") else detail
            return FakeResponse(request.full_url, payload)

    monkeypatch.setattr(collector, "_validate_public_host", lambda _host: None)
    monkeypatch.setattr(collector.urllib.request, "build_opener", lambda *_args: FakeOpener())
    monkeypatch.setattr("time.sleep", lambda _seconds: None)
    nodes, error = collector.fetch_source(
        {
            "name": "OutlineKeys",
            "url": "https://outlinekeys.com/protocols/vless/",
            "format": "outlinekeys",
            "max_nodes": 5,
            "max_age_hours": 2,
        },
        timeout=5,
        max_bytes=100_000,
        user_agent="SemkaVPN/test",
    )
    assert nodes == []
    assert "no VLESS keys within the freshness window" in error

