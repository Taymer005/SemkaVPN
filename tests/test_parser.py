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
    assert "flow=xtls-rprx-vision" in node.uri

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



def test_tcp_reality_irrelevant_host_and_path_variants_are_deduplicated():
    first = (
        f"vless://{UUID}@example.com:443?security=reality"
        "&sni=www.cloudflare.com&fp=chrome"
        "&pbk=Svl81isn16RPAFnjtmYw7A6TPnsEPLHuYYaJht65Rzc"
        "&sid=abcd1234&flow=xtls-rprx-vision&type=tcp"
        "&host=%2Ftelegram-junk&path=%2Fnot-a-tcp-option#Finland-19"
    )
    second = (
        f"vless://{UUID}@example.com:443?security=reality&type=raw&flow=xtls-rprx-vision"
        "&sid=abcd1234&pbk=Svl81isn16RPAFnjtmYw7A6TPnsEPLHuYYaJht65Rzc"
        "&fp=chrome&sni=www.cloudflare.com#Germany-variant"
    )

    a = parse_node(first, "feed-a")
    b = parse_node(second, "feed-b")

    assert a is not None and b is not None
    assert a.key == b.key
    assert "host=" not in a.uri
    assert "path=" not in a.uri
    assert "type=tcp" in a.uri


def test_websocket_path_remains_part_of_server_identity():
    first = f"vless://{UUID}@example.com:443?security=tls&type=ws&path=%2Fone"
    second = f"vless://{UUID}@example.com:443?security=tls&type=ws&path=%2Ftwo"

    a = parse_node(first, "feed")
    b = parse_node(second, "feed")

    assert a is not None and b is not None
    assert a.key != b.key


def test_custom_vless_identifier_is_accepted_when_short_enough():
    assert parse_node("vless://semka-node-19@example.com:443?security=tls") is not None


def test_custom_vless_identifier_over_29_utf8_bytes_is_rejected():
    assert parse_node("vless://this-custom-identifier-is-too-long@example.com:443?security=tls") is None



def test_reality_fingerprint_variants_remain_distinct():
    base = (
        f"vless://{UUID}@reality.example:443?security=reality"
        "&sni=www.example.com&pbk=Svl81isn16RPAFnjtmYw7A6TPnsEPLHuYYaJht65Rzc"
        "&sid=abcd1234&type=tcp&flow=xtls-rprx-vision&fp="
    )
    chrome = parse_node(base + "chrome#Germany")
    firefox = parse_node(base + "firefox#Germany")

    assert chrome is not None and firefox is not None
    assert chrome.key != firefox.key
    assert "fp=chrome" in chrome.uri
    assert "fp=firefox" in firefox.uri
