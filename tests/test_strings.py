"""Every language says the same things, with the same blanks to fill in."""

import json
from pathlib import Path
from string import Formatter

import pytest

from app.schemas import LANGS

ROOT = Path(__file__).resolve().parents[1]
SPOKEN = ROOT / "app" / "strings"
ON_SCREEN = ROOT / "public" / "strings"


def blanks(text: str) -> set[str]:
    assert isinstance(text, str) and text.strip()
    return {field for _, field, _, _ in Formatter().parse(text) if field is not None}


def read(folder: Path, lang: str) -> dict:
    return json.loads((folder / f"{lang}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("lang", LANGS)
@pytest.mark.parametrize("folder", [SPOKEN, ON_SCREEN], ids=["spoken", "on screen"])
def test_language_matches_english(folder: Path, lang: str):
    english, strings = read(folder, "en-IN"), read(folder, lang)
    assert strings.keys() == english.keys()
    for key, original in english.items():
        if key != "months":
            assert blanks(strings[key]) == blanks(original), key


@pytest.mark.parametrize("lang", LANGS)
def test_twelve_months(lang: str):
    months = read(SPOKEN, lang)["months"]
    assert len(months) == len(set(months)) == 12
    assert all(name.strip() and not blanks(name) for name in months)
