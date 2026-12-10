from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class ParsedNode:
    key: str
    uri: str
    protocol: str
    host: str
    port: int
    name: str = ""
    sources: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class ProbeResult:
    status: str  # success | failure | unknown
    latency_ms: float | None = None
    message: str = ""
