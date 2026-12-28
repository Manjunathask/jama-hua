"""The sentences of First Salary. The screens and the voice use the same file per language."""

from __future__ import annotations

import json
import re
from functools import lru_cache

from app.config import ROOT
from app.schemas import Lang

FOLDER = ROOT / "app" / "texts"
LANGUAGES = ("en-IN", "hi-IN", "kn-IN")
# What the phone may put into a sentence: numbers, dates and short names. Never a whole text.
# These are filled with another short sentence or phrase of our own.
LONGER = {"step": 100, "when": 80, "what": 60}


@lru_cache
def words(lang: Lang) -> dict[str, str]:
    file = FOLDER / f"{lang}.json"
    english = json.loads((FOLDER / "en-IN.json").read_text(encoding="utf-8"))
    return english | (json.loads(file.read_text(encoding="utf-8")) if file.is_file() else {})


def sentence(key: str, values: dict[str, str], lang: Lang) -> str | None:
    """The sentence with its values filled in, or None if we have no such sentence."""
    text = words(lang).get(key)
    if text is None or not values.keys() <= set(re.findall(r"\{(\w+)\}", text)):
        return None
    if not all(len(v) <= LONGER.get(k, 40) and not re.search(r"[\n<>{}]", v) for k, v in values.items()):
        return None
    return re.sub(r"\{(\w+)\}", lambda m: values.get(m[1], m[0]), text)


def spoken(text: str) -> str:
    """Helplines are said digit by digit. Read as amounts, they could be dialled wrongly."""
    return re.sub(r"(?<![\d,.])(1930|14416|112)(?![\d,.]\d|\d)", lambda m: " ".join(m[1]), text)


@lru_cache
def facts() -> dict[str, str]:
    """The rates and limits in the explanations. A test keeps them equal to public/first/facts.js."""
    return json.loads((FOLDER / "facts.json").read_text(encoding="utf-8"))


def card_text(card: str, lang: Lang) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: facts()[m[1]], words(lang)[f"card.{card}.text"])
