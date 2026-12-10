import base64

from semkavpn.parser import parse_node, parse_subscription

UUID = "11111111-1111-4111-8111-111111111111"


def test_vless_uri_is_parsed_and_display_name_is_not_identity():
    first = f"vless://{UUID}@example.com:443?security=tls&sni=example.com#one"
    second = f"vless://{UUID}@example.com:443?sni=example.com&security=tls#two"
    a = parse_node(first, "one")
    b = parse_node(second, "two")
    assert a is not None and b is not None
    assert a.key == b.key
    assert a.protocol == "vless"


def test_json_escaped_ampersands_in_query_are_normalized():
    uri = (
        f"vless://{UUID}@example.com:443?security=reality\\u0026"
        "sni=example.com\\u0026fp=firefox\\u0026pbk=AAAA\\u0026"
        "sid=1234\\u0026type=tcp\\u0026flow=xtls-rprx-vision#test"
    )
    node = parse_node(uri, "escaped-feed")
    assert node is not None
    assert "security=reality" in node.uri
    assert "&sni=example.com" in node.uri
    assert "&flow=xtls-rprx-vision" in node.uri

def test_non_vless_protocols_are_rejected():
    assert parse_node(f"vmess://{UUID}@example.com:443") is None
    assert parse_node(f"trojan://{UUID}@example.com:443") is None
    assert parse_node(f"ss://{UUID}@example.com:443") is None


def test_vless_user_info_must_contain_only_uuid():
    assert parse_node(f"vless://{UUID}:unexpected@example.com:443?security=tls") is None


def test_private_hosts_and_insecure_tls_are_rejected():
    assert parse_node(f"vless://{UUID}@127.0.0.1:443?security=tls") is None
    assert parse_node(f"vless://{UUID}@localhost:443?security=tls") is None
    assert parse_node(f"vless://{UUID}@example.com:443?security=tls&allowInsecure=1") is None


def test_base64_subscription_keeps_only_vless():
    payload = (
        f"vless://{UUID}@example.com:443?security=tls\n"
        f"trojan://{UUID}@example.org:443\n"
    )
    nodes = parse_subscription(base64.b64encode(payload.encode()).decode(), "feed")
    assert len(nodes) == 1
    assert nodes[0].protocol == "vless"
