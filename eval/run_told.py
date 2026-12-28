"""How well does the app understand someone describing their money?

python -m eval.run_told --yes    asks Sarvam 105B, for well under a rupee
"""

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path

from app import config, first
from app.sarvam_api import Sarvam

ROOT = Path(__file__).resolve().parent.parent


def flat(told: first.Understood) -> dict:
    """Single costs and one total for all costs go into the same line of the page."""
    out: dict = {}
    for amount in told.amounts:
        field = "costs" if amount.field in ("cost", "all_costs") else amount.field
        out[field] = out.get(field, 0) + amount.rupees
    if not out.get("loan"):
        out.pop("loan", None)
    return out | {k: v for k in ("depends", "cover", "income") if (v := getattr(told, k)) != "not said"}


def doubted(told: first.Understood) -> bool:
    return bool(told.unused) or not all(amount.sure for amount in told.amounts)


async def main() -> None:
    cases = json.loads((ROOT / "eval" / "told.json").read_text(encoding="utf8"))
    items = [(None, *x) for x in cases["sentences"]] + [tuple(x) for x in cases["short_answers"]]
    sarvam = Sarvam(api_key=config.load().api_key)
    at_once = asyncio.Semaphore(3)

    async def one(asked: str | None, said: str) -> tuple[first.Understood, float]:
        async with at_once:
            start = time.monotonic()
            told = await first.understand(sarvam, first.Tell(said=said, asked=asked), ValueError)
            return told, time.monotonic() - start

    replies = await asyncio.gather(*(one(asked, said) for asked, said, _ in items))
    right = 0
    for (_, said, wanted), (told, _) in zip(items, replies, strict=True):
        got = flat(told)
        wanted = {("costs" if k in ("cost", "all_costs") else k): v for k, v in wanted.items() if (k, v) != ("loan", 0)}
        right += got == wanted
        if got != wanted:
            wrong = {k: (got.get(k), wanted.get(k)) for k in got.keys() | wanted.keys() if got.get(k) != wanted.get(k)}
            print(f"  {said}\n      got, wanted: {wrong}{'  (the app says it is unsure)' if doubted(told) else ''}")
    times = sorted(seconds for _, seconds in replies)
    print(f"{right} of {len(items)} fully right. Half were understood within {times[len(times) // 2]:.1f} s")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true", required=True)
    parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    asyncio.run(main())
