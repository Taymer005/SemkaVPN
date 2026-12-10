from semkavpn.checker import build_outbound
from semkavpn.models import ParsedNode

UUID = "11111111-1111-4111-8111-111111111111"
REALITY_KEY = "jNXHt1yRo0vDuchQlIP6Z0ZvjT3KtzVI-T4E7RoLJS0"


def node(uri: str) -> ParsedNode:
    return ParsedNode("key", uri, "vless", "example.com", 443)


def test_build_vless_tls_outbound():
    result = build_outbound(node(
        f"vless://{UUID}@example.com:443?security=tls&sni=example.com&type=ws&path=%2Fedge"
    ))
    assert result is not None
    assert result["type"] == "vless"
    assert result["tls"]["enabled"] is True
    assert result["transport"]["type"] == "ws"


def test_build_vless_reality_public_key_alias_and_default_utls():
    result = build_outbound(node(
        f"vless://{UUID}@example.com:443?security=reality&pb={REALITY_KEY}&sid=abcd&type=tcp"
    ))
    assert result is not None
    assert result["tls"]["reality"]["public_key"] == REALITY_KEY
    assert result["tls"]["utls"] == {"enabled": True, "fingerprint": "chrome"}


def test_reality_rejects_malformed_public_key():
    result = build_outbound(node(
        f"vless://{UUID}@example.com:443?security=reality&pbk=not-a-public-key"
    ))
    assert result is None


def test_build_vless_http_transport():
    result = build_outbound(node(
        f"vless://{UUID}@example.com:443?security=tls&type=h2&host=front.example&path=%2Fedge"
    ))
    assert result is not None
    assert result["transport"] == {
        "type": "http",
        "host": ["front.example"],
        "path": "/edge",
    }


def test_vision_flow_with_non_tcp_transport_is_rejected():
    result = build_outbound(node(
        f"vless://{UUID}@example.com:443?security=tls&flow=xtls-rprx-vision&type=ws"
    ))
    assert result is None


def test_non_vless_never_gets_an_outbound():
    item = ParsedNode("key", f"vmess://{UUID}@example.com:443", "vmess", "example.com", 443)
    assert build_outbound(item) is None
