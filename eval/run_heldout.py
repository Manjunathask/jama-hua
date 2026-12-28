"""Sentences and questions that somebody else wrote, without seeing ours. Nothing was tuned on them.

python -m eval.run_heldout --yes    asks 105B and Prism, for a few rupees
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

from app import config, first, topics
from app.sarvam_api import Sarvam, SarvamProblem

FOLDER = Path(__file__).resolve().parent / "heldout"
COSTS = ("cost", "all_costs")


def read(told: first.Understood) -> dict[str, int]:
    out: dict[str, int] = {}
    whole = any(a.field == "all_costs" for a in told.amounts)
    for amount in told.amounts:
        if whole and amount.field == "cost":
            continue
        field = "costs" if amount.field in COSTS else amount.field
        out[field] = out.get(field, 0) + amount.rupees
    return out


async def patiently(call, *args):
    """The service allows a limited number of calls a minute."""
    for pause in (4, 8, 15, 20):
        try:
            return await call(*args)
        except SarvamProblem as problem:
            if problem.code != "limit_reached":
                raise
            await asyncio.sleep(pause)
    return await call(*args)


async def main() -> None:
    sarvam = Sarvam(api_key=config.load().api_key)
    told = json.loads((FOLDER / "told.json").read_text(encoding="utf8"))
    asked = json.loads((FOLDER / "asked.json").read_text(encoding="utf8"))
    few, some = asyncio.Semaphore(2), asyncio.Semaphore(3)

    async def tell(said: str) -> first.Understood:
        async with few:
            return await patiently(first.understand, sarvam, first.Tell(said=said), ValueError)

    async def ask(said: str) -> tuple:
        async with some:
            return topics.understand(await patiently(sarvam.decide, said, topics.questions()))

    readings, kinds = await asyncio.gather(
        asyncio.gather(*(tell(item["said"]) for item in told)),
        asyncio.gather(*(ask(item["asked"]) for item in asked)),
    )
    amounts = right_amounts = right = silent = 0
    for item, reading in zip(told, readings, strict=True):
        got, want = read(reading), item["want"]
        got = {k: v for k, v in got.items() if v or k in want}
        wrong = {k: (got.get(k), want.get(k)) for k in got.keys() | want.keys() if got.get(k) != want.get(k)}
        amounts += len(want)
        right_amounts += sum(got.get(k) == v for k, v in want.items())
        right += not wrong
        if wrong:
            unsure = bool(reading.unused) or not all(a.sure for a in reading.amounts)
            silent += not unsure
            print(f"  {item['said']}\n      got, wanted: {wrong}{'  (the app says it is unsure)' if unsure else ''}")
    print(f"{right} of {len(told)} sentences fully right, {right_amounts} of {amounts} amounts right")
    print(f"{silent} sentences wrong without a warning\n")
    good = 0
    for item, (kind, card, sure) in zip(asked, kinds, strict=True):
        good += kind == item["want"]
        if kind != item["want"]:
            print(f"  {item['asked']}\n      got {kind}/{card} ({sure:.2f}), wanted {item['want']}")
    print(f"{good} of {len(asked)} questions understood")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true", required=True)
    parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    asyncio.run(main())
