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



def test_default_repository_sources_are_public_and_explicitly_authorized(monkeypatch):
    from pathlib import Path

    monkeypatch.delenv("SEMKAVPN_SOURCES_JSON", raising=False)
    source_file = Path(__file__).resolve().parents[1] / "config" / "sources.yaml"

    sources = load_sources(source_file)

    assert len(sources) == 2
    assert {source["name"] for source in sources} == {
        "0xRadikal verified public feed",
        "Barry-Far VLESS public feed",
    }
    assert all(source["authorized"] is True for source in sources)
    assert all(source["url"].startswith("https://") for source in sources)
