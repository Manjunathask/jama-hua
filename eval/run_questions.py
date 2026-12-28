"""How often does the app understand what a worker asks?

python -m eval.run_questions        shows how many questions there are
python -m eval.run_questions --yes  asks Prism, for about 20 paise
"""

import argparse
import asyncio
import json
import sys
from collections import Counter
from pathlib import Path

from app import ask, config
from app.engine import check
from app.sarvam_api import Sarvam
from app.schemas import CheckRequest

ROOT = Path(__file__).resolve().parent.parent
PER_MINUTE = 90


async def main(yes: bool, only: list[str]) -> None:
    sets = json.loads((ROOT / "eval" / "questions.json").read_text(encoding="utf8"))
    papers = (ROOT / "public" / "samples" / "savitha" / "readings.json").read_bytes()
    asked = ask.questions(check(CheckRequest.model_validate_json(papers)))
    count = sum(len(sets[name]) for name in only)
    print(f"{count} questions, about {count * 60 / PER_MINUTE:.0f} seconds")
    if not yes:
        raise SystemExit("Pass --yes to ask them.")
    sarvam = Sarvam(api_key=config.load().api_key)

    async def one(turn: int, text: str) -> tuple:
        await asyncio.sleep(turn * 60 / PER_MINUTE)
        return ask.understand(await sarvam.decide(text, asked))

    questions = [(name, *item) for name in only for item in sets[name]]
    replies = await asyncio.gather(*(one(turn, item[2]) for turn, item in enumerate(questions)))
    right, total, months = Counter(), Counter(), Counter()
    for (name, lang, text, wanted, *month), (intent, sure, named) in zip(questions, replies, strict=True):
        total[name, lang] += 1
        good = intent in wanted.split("|")
        right[name, lang] += good
        months[name] += named == (month[0] if month else None)
        if not good or named != (month[0] if month else None):
            print(f"  {name} {lang}: {text} Wanted {wanted} {month or ''}, got {intent} {named or ''} ({sure:.2f})")
    for name in only:
        langs = ", ".join(f"{lang} {right[name, lang]}/{total[name, lang]}" for lang in ("kn-IN", "hi-IN", "en-IN"))
        size = len(sets[name])
        print(f"{name}: understood {sum(right[name, x] for _, x in total if _ == name)} of {size} ({langs})")
        print(f"{name}: right about the month in {months[name]} of {size}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true")
    parser.add_argument("--set", nargs="+", choices=("tuned", "held_out"), default=["tuned", "held_out"])
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")  # A Windows terminal cannot print Kannada otherwise.
    asyncio.run(main(args.yes, args.set))
