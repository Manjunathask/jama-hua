"""Settings. On Vercel they come from the project's environment, on a laptop from .env."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    api_key: str | None
    live: bool
    reads_per_hour: int
    reads_per_day_for_everyone: int


def _from_file(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    pairs = (line.split("=", 1) for line in path.read_text(encoding="utf-8").splitlines() if "=" in line)
    return {k.strip(): v.strip().strip("\"'") for k, v in pairs if not k.strip().startswith("#")}


def _number(values: dict[str, str], name: str, default: int) -> int:
    text = values.get(name, "")
    return int(text) if text.isdigit() else default


def load() -> Settings:
    values = {**_from_file(ROOT / ".env"), **os.environ}
    api_key = values.get("SARVAM_API_KEY") or None
    return Settings(
        api_key=api_key,
        live=bool(api_key) and values.get("LIVE_READING", "on").lower() != "off",
        reads_per_hour=_number(values, "READS_PER_HOUR", 12),
        reads_per_day_for_everyone=_number(values, "READS_PER_DAY", 150),
    )
