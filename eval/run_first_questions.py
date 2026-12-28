"""Does First Salary understand what is asked, and does it explain without inventing anything?

python -m eval.run_first_questions --yes [--answers]    asks Prism, and 105B with --answers
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

from app import config, first, topics
from app.sarvam_api import Sarvam
from app.words_first import card_text

ROOT = Path(__file__).resolve().parent.parent
FACTS = {
    "savings_rate": "2.5",
    "deposit_rate": "6.25",
    "deposit_highest": "6.6",
    "price_rise": "6.17",
    "ppf_rate": "7.1",
    "ppf_years": "15",
    "epf_rate": "8.25",
    "insured": "₹5,00,000",
}


def language_of(text: str) -> str:
    if any("\u0c80" <= c <= "\u0cff" for c in text):
        return "kn-IN"
    hindi = {"kya", "hai", "ab", "ka", "pe", "mein", "ki", "toh", "ho", "kaun", "mere"}
    return "hi-IN" if hindi & set(text.lower().split()) else "en-IN"


async def main(answers: bool) -> None:
    items = json.loads((ROOT / "eval" / "first_questions.json").read_text(encoding="utf8"))["questions"]
    sarvam = Sarvam(api_key=config.load().api_key)
    at_once = asyncio.Semaphore(5)

    async def one(said: str) -> tuple:
        async with at_once:
            kind, card, sure = topics.understand(await sarvam.decide(said, topics.questions()))
            text = None
            if answers and kind == "idea" and card:
                asked = first.Ask(said=said, lang=language_of(said), today="2026-12-28", facts=FACTS)
                text = await first.explain(sarvam, asked, card)
                if text == card_text(card, FACTS, asked.lang) and card not in first.WORD_FOR_WORD:
                    text = "[card] " + text
            return kind, card, sure, text

    replies = await asyncio.gather(*(one(said) for said, _, _ in items))
    right = 0
    for (said, kind, card), (got, got_card, sure, text) in zip(items, replies, strict=True):
        fine = got == kind and (kind not in ("idea",) or got_card == card)
        right += fine
        if not fine:
            print(f"  WRONG {said}\n      got {got}/{got_card} ({sure:.2f}), wanted {kind}/{card}")
        if text:
            print(f"  {said}\n      {text}")
    print(f"{right} of {len(items)} understood")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true", required=True)
    parser.add_argument("--answers", action="store_true")
    options = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    asyncio.run(main(options.answers))
