import json
from pathlib import Path
from string import Formatter

import pytest

STRINGS = Path(__file__).resolve().parents[1] / "app" / "strings"


def placeholders(text: str) -> set[str]:
    assert isinstance(text, str) and text.strip()
    return {field for _, field, _, _ in Formatter().parse(text) if field is not None}


@pytest.mark.parametrize("path", sorted(STRINGS.glob("*.json")), ids=lambda path: path.name)
def test_language_matches_english(path: Path):
    english = json.loads((STRINGS / "en-IN.json").read_text(encoding="utf-8"))
    strings = json.loads(path.read_text(encoding="utf-8"))
    assert strings.keys() == english.keys()
    assert isinstance(strings["months"], list)
    assert len(strings["months"]) == 12
    for key, original in english.items():
        if key == "months":
            for name, expected in zip(strings[key], original, strict=True):
                assert placeholders(name) == placeholders(expected), key
        else:
            assert placeholders(strings[key]) == placeholders(original), key
