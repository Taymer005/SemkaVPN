from __future__ import annotations

import subprocess
from types import SimpleNamespace

from semkavpn.models import ParsedNode
from semkavpn.xray_checker import _valid_short_id, build_xray_outbound

UUID = "11111111-1111-4111-8111-111111111111"
REALITY_KEY = "jNXHt1yRo0vDuchQlIP6Z0ZvjT3KtzVI-T4E7RoLJS0"


def node(uri: str) -> ParsedNode:
    from urllib.parse import urlsplit

    parsed = urlsplit(uri)
    return ParsedNode(
        key="test",
        uri=uri,
        protocol="vless",
        host=parsed.hostname or "",
        port=parsed.port or 443,
        name="test",
    )


def test_build_xray_reality_vision_tcp_outbound():
    result = build_xray_outbound(node(
        f"vless://{UUID}@example.com:443?security=reality&pbk={REALITY_KEY}"
        "&sid=abcd&fp=chrome&sni=www.example.com&type=tcp&flow=xtls-rprx-vision"
    ))
    assert result is not None
    assert result["protocol"] == "vless"
    assert result["streamSettings"]["network"] == "raw"
    assert result["streamSettings"]["security"] == "reality"
    assert result["streamSettings"]["realitySettings"]["password"] == REALITY_KEY
    assert result["streamSettings"]["realitySettings"]["shortId"] == "abcd"
    assert result["settings"]["vnext"][0]["users"][0]["flow"] == "xtls-rprx-vision"


def test_build_xray_tls_tcp_outbound():
    result = build_xray_outbound(node(
        f"vless://{UUID}@example.com:443?security=tls&sni=www.example.com&type=tcp"
    ))
    assert result is not None
    assert result["streamSettings"]["network"] == "raw"
    assert result["streamSettings"]["security"] == "tls"
    assert result["streamSettings"]["tlsSettings"]["serverName"] == "www.example.com"


def test_build_xray_websocket_tls_outbound():
    result = build_xray_outbound(node(
        f"vless://{UUID}@example.com:443?security=tls&sni=cdn.example.com"
        "&type=ws&host=cdn.example.com&path=%2Fedge"
    ))
    assert result is not None
    assert result["streamSettings"]["wsSettings"] == {
        "path": "/edge",
        "headers": {"Host": "cdn.example.com"},
    }


def test_build_xray_grpc_reality_outbound():
    result = build_xray_outbound(node(
        f"vless://{UUID}@example.com:443?security=reality&pbk={REALITY_KEY}"
        "&sid=abcd&sni=www.example.com&type=grpc&serviceName=edge"
    ))
    assert result is not None
    assert result["streamSettings"]["network"] == "grpc"
    assert result["streamSettings"]["grpcSettings"]["serviceName"] == "edge"


def test_build_xray_xhttp_reality_outbound():
    result = build_xray_outbound(node(
        f"vless://{UUID}@example.com:443?security=reality&pbk={REALITY_KEY}"
        "&sid=abcd&sni=www.example.com&type=xhttp&mode=packet-up"
        "&path=%2Fedge&extra=%7B%22scMaxEachPostBytes%22%3A100000%7D"
    ))
    assert result is not None
    assert result["streamSettings"]["network"] == "xhttp"
    assert result["streamSettings"]["xhttpSettings"]["path"] == "/edge"
    assert result["streamSettings"]["xhttpSettings"]["mode"] == "packet-up"
    assert result["streamSettings"]["xhttpSettings"]["extra"]["scMaxEachPostBytes"] == 100000


def test_reality_rejects_odd_or_non_hex_short_id():
    assert not _valid_short_id("abc")
    assert not _valid_short_id("zz")
    assert _valid_short_id("")
    assert _valid_short_id("aabbccdd")


def test_reality_over_websocket_is_rejected():
    assert build_xray_outbound(node(
        f"vless://{UUID}@example.com:443?security=reality&pbk={REALITY_KEY}"
        "&sid=abcd&type=ws"
    )) is None


def test_non_vless_outbound_is_rejected():
    item = ParsedNode(
        "test",
        f"vmess://{UUID}@example.com:443",
        "vmess",
        "example.com",
        443,
    )
    assert build_xray_outbound(item) is None



def test_checker_reports_xray_config_error_before_starting_process(monkeypatch):
    from semkavpn.xray_checker import XrayChecker

    checker = XrayChecker(timeout_seconds=14)
    checker.binary = "/fake/xray"
    checker.curl = "/fake/curl"
    monkeypatch.setattr("semkavpn.xray_checker._public_host", lambda _host: True)

    def rejected_config(*_args, **_kwargs):
        return SimpleNamespace(
            returncode=1,
            stdout="",
            stderr="unknown field in generated profile",
        )

    def unexpected_start(*_args, **_kwargs):
        raise AssertionError("Xray process must not start when config validation fails")

    monkeypatch.setattr(subprocess, "run", rejected_config)
    monkeypatch.setattr(subprocess, "Popen", unexpected_start)

    result = checker.check(node(
        f"vless://{UUID}@example.com:443?security=reality&pbk={REALITY_KEY}"
        "&sid=abcd&fp=chrome&sni=www.example.com&type=tcp&flow=xtls-rprx-vision"
    ))

    assert result.status == "unknown"
    assert result.message.startswith("Xray config rejected:")
    assert "unknown field" in result.message


def test_build_xray_tls_xhttp_qq_outbound():
    result = build_xray_outbound(node(
        f"vless://{UUID}@example.com:443?security=tls&sni=www.example.com"
        "&fp=qq&type=xhttp&path=%2Fedge"
    ))
    assert result is not None
    assert result["streamSettings"]["network"] == "xhttp"
    assert result["streamSettings"]["tlsSettings"]["fingerprint"] == "qq"
    assert result["streamSettings"]["xhttpSettings"]["path"] == "/edge"
