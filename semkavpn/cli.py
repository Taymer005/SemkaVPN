from __future__ import annotations

import argparse
import json
import sys

from .pipeline import run_pipeline


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="semkavpn", description="SemkaVPN VLESS-only subscription manager")
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run", help="collect, verify, reconcile and publish")
    run.add_argument("--sources", default="config/sources.yaml")
    run.add_argument("--settings", default="config/settings.yaml")
    run.add_argument("--state", default="state/nodes.json")
    run.add_argument("--output", default="public")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = run_pipeline(args.sources, args.settings, args.state, args.output)
    except Exception as exc:  # noqa: BLE001 - CLI boundary reports actionable failures
        print(f"SemkaVPN error: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0
