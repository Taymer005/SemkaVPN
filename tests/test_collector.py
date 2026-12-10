import json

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



def test_live_repository_enables_only_attributed_mit_public_feed(monkeypatch):
    from pathlib import Path

    monkeypatch.delenv("SEMKAVPN_SOURCES_JSON", raising=False)
    source_file = Path(__file__).resolve().parents[1] / "config" / "sources.yaml"

    sources = load_sources(source_file)

    assert len(sources) == 3
    assert sources[0]["name"] == "735754647/Free-Nodes public feed (MIT attribution)"
    assert sources[0]["url"] == "https://735754647.github.io/Free-Nodes/v2ray-raw.txt"
    assert sources[0]["authorized"] is True
    assert sources[0]["max_nodes"] == 1000
    assert sources[1]["name"] == "indelingDanil/MyAppVPN-subs VLESS feed (MIT attribution)"
    assert sources[1]["authorized"] is True
    assert sources[1]["max_nodes"] == 500
    assert sources[2]["name"] == "morpheusadam/v2ray-config REALITY bundle (MIT attribution)"
    assert sources[2]["url"] == "https://raw.githubusercontent.com/morpheusadam/v2ray-config/main/subs/bundles/reality.txt"
    assert sources[2]["authorized"] is True
    assert sources[2]["max_nodes"] == 10000
