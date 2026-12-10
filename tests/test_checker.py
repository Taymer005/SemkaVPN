from semkavpn.checker import build_outbound
from semkavpn.models import ParsedNode

UUID = "11111111-1111-4111-8111-111111111111"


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


def test_build_vless_reality_public_key_alias():
    result = build_outbound(node(
        f"vless://{UUID}@example.com:443?security=reality&pbk=example-key&sid=abcd&type=tcp"
    ))
    assert result is not None
    assert result["tls"]["reality"]["public_key"] == "example-key"


def test_non_vless_never_gets_an_outbound():
    item = ParsedNode("key", f"vmess://{UUID}@example.com:443", "vmess", "example.com", 443)
    assert build_outbound(item) is None
