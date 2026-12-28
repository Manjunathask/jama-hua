"""The sentences of First Salary. The screens and the voice use the same file per language."""

from __future__ import annotations

import json
import re
from functools import lru_cache

from app.config import ROOT
from app.schemas import Lang

FOLDER = ROOT / "public" / "first" / "words"
LANGUAGES = ("en-IN", "hi-IN", "kn-IN")
MOST_VALUES = 12
# What the phone may put into a sentence: numbers, dates and short names. Never a whole text.
VALUE = re.compile(r"[^\n<>{}]{0,90}")


@lru_cache
def words(lang: Lang) -> dict[str, str]:
    file = FOLDER / f"{lang}.json"
    english = json.loads((FOLDER / "en-IN.json").read_text(encoding="utf-8"))
    return english | (json.loads(file.read_text(encoding="utf-8")) if file.is_file() else {})


def sentence(key: str, values: dict[str, str], lang: Lang) -> str | None:
    """The sentence with its values filled in, or None if we have no such sentence."""
    text = words(lang).get(key)
    if text is None or len(values) > MOST_VALUES or not all(VALUE.fullmatch(v) for v in values.values()):
        return None
    return re.sub(r"\{(\w+)\}", lambda m: values.get(m[1], m[0]), text)


def card_text(card: str, facts: dict[str, str], lang: Lang) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: facts.get(m[1], m[0]), words(lang)[f"card.{card}.text"])
