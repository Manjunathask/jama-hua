"""The three language files of First Salary must say the same things."""

import json
import re

import pytest

from app.words_first import FOLDER, LANGUAGES

ENGLISH = json.loads((FOLDER / "en-IN.json").read_text(encoding="utf-8"))
OTHERS = [lang for lang in LANGUAGES if lang != "en-IN"]


def places(text: str) -> list[str]:
    return sorted(re.findall(r"\{(\w+)\}", text))


def numbers(text: str) -> set[str]:
    return set(re.findall(r"\d[\d,.]*\d|\d", re.sub(r"\{\w+\}", "", text)))


@pytest.fixture(params=OTHERS)
def words(request) -> dict[str, str]:
    return json.loads((FOLDER / f"{request.param}.json").read_text(encoding="utf-8"))


def test_nothing_is_missing_or_left_over(words):
    assert words.keys() == ENGLISH.keys()


def test_every_place_for_a_value_is_kept(words):
    assert [k for k, text in ENGLISH.items() if places(text) != places(words[k])] == []


def test_numbers_stay_the_same(words):
    """A number may be written as a word, but no new number may appear."""
    assert [k for k, text in ENGLISH.items() if not numbers(words[k]) <= numbers(text)] == []


def test_helplines_and_sites_are_kept(words):
    for key, text in ENGLISH.items():
        for name in re.findall(r"\b(?:14416|1930|112|[a-z]+\.gov\.in)\b", text):
            assert name in words[key], key


def test_no_text_is_left_in_english(words):
    left = [
        k
        for k, text in words.items()
        if len(re.findall(r"\b[a-z]{4,}\b", re.sub(r"\{\w+\}|\S+\.gov\.in", "", text))) > 2
    ]
    assert left == []
