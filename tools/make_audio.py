"""Record the sentences that the examples always speak, so that trying them costs nothing.

    python -m tools.make_audio --lang kn-IN hi-IN en-IN        shows what is missing and the cost
    python -m tools.make_audio --lang kn-IN hi-IN en-IN --yes  records it

A sentence is found again by its key: the first 16 characters of the SHA-256 of the
language, a line feed and the text. The browser works out the same key.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
from collections.abc import Iterator
from pathlib import Path

from app import ask as asking
from app import config
from app.engine import check
from app.sarvam_api import Sarvam
from app.schemas import CheckRequest
from app.words import lines_for

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "public" / "samples"
AUDIO = ROOT / "public" / "audio"
INDEX = AUDIO / "index.json"
TAPPED = ("what_now", "why_missing", "are_you_sure")
RUPEES_PER_CHARACTER = 2 / 1000


def key_of(lang: str, text: str) -> str:
    return hashlib.sha256(f"{lang}\n{text}".encode()).hexdigest()[:16]


def read_json(path: Path) -> dict | list:
    return json.loads(path.read_text(encoding="utf-8"))


def sentences(lang: str) -> Iterator[str]:
    screen = ROOT / "public" / "strings" / f"{lang}.json"
    if screen.is_file() and (greeting := read_json(screen).get("speak_papers")):
        yield greeting
    for sample in read_json(SAMPLES / "index.json"):
        request = CheckRequest(**read_json(SAMPLES / sample["readings"]), lang=lang)
        result = check(request)
        yield from (text for _, text in lines_for(result, request))
        for intent in TAPPED:
            yield from (text for _, text in asking.answer(intent, result, lang)[0])


async def main() -> None:
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument("--lang", nargs="+", default=["kn-IN", "hi-IN", "en-IN"])
    options.add_argument("--yes", action="store_true")
    chosen = options.parse_args()

    index = read_json(INDEX) if INDEX.is_file() else {}
    wanted = {key_of(lang, text): (lang, text) for lang in chosen.lang for text in sentences(lang)}
    new = {key: pair for key, pair in wanted.items() if key not in index}
    characters = sum(len(text) for _, text in new.values())
    print(f"{len(wanted)} sentences, {len(new)} to record, about Rs {characters * RUPEES_PER_CHARACTER:.2f}")
    if not new or not chosen.yes:
        return

    settings = config.load()
    if not settings.api_key:
        raise SystemExit("Put SARVAM_API_KEY in .env first.")
    sarvam = Sarvam(api_key=settings.api_key)
    for key, (lang, text) in new.items():
        path = AUDIO / lang / f"{key}.mp3"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(await sarvam.speak(text, lang))
        index[key] = f"{lang}/{key}.mp3"
        INDEX.write_text(json.dumps(index, indent=1, sort_keys=True), encoding="utf-8")
    print(f"Recorded {len(new)}.")


if __name__ == "__main__":
    asyncio.run(main())
