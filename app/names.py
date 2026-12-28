"""Compare clear names on the two papers."""

import re
import unicodedata
from collections import Counter

_COMPANY_WORDS = {"pvt", "private", "ltd", "limited"}
_SPELLINGS = (
    ("ksh", "x"), ("sh", "s"), ("th", "t"), ("dh", "d"), ("bh", "b"), ("gh", "g"), ("kh", "k"),
    ("ph", "f"), ("ee", "i"), ("oo", "u"), ("w", "v"), ("y", "i"),
)  # fmt: skip


def _sound(word: str) -> str:
    """Savitha and Savita, or Lakshmi and Laxmi, are one name spelled two ways."""
    for spelling, plain in _SPELLINGS:
        word = word.replace(spelling, plain)
    word = re.sub(r"(.)\1+", r"\1", word)
    return re.sub(r"(nat|es)a$", r"\1", word)


def _words(name: str) -> list[str]:
    text = unicodedata.normalize("NFC", name.casefold())
    # Keep vowel marks in names written in Indian scripts.
    spaced = "".join(c if c.isalnum() or unicodedata.category(c).startswith("M") else " " for c in text)
    return [_sound(word) for word in spaced.split()]


def _match(left: list[str], right: list[str], *, allow_omitted_initials: bool) -> bool:
    first, second = "".join(left), "".join(right)
    if first == second:
        return True
    if min(len(first), len(second)) <= 1:
        return False

    # Pair full words first so an initial cannot take a better match.
    a, b = Counter(left), Counter(right)
    left_only, right_only = a - b, b - a
    for words, other in ((left_only, right_only), (right_only, left_only)):
        for word, count in words.items():
            if len(word) == 1:
                continue
            if other[word[0]] < count:
                return False
            other[word[0]] -= count
            words[word] = 0
    if allow_omitted_initials:
        return left_only.total() == 0 or right_only.total() == 0
    return left_only.total() == right_only.total() == 0


def same_person(first: str, second: str) -> bool:
    left, right = _words(first), _words(second)
    if len(left) > len(right):
        left, right = right, left
    if len(left) == 1 and len(left[0]) > 1 and left[0] in right:
        return True
    return _match(left, right, allow_omitted_initials=True)


def _company_words(name: str) -> list[str]:
    name = re.sub(r"^\s*m\s*[/\.]+\s*s\b", "", name, flags=re.I)
    return [word for word in _words(name) if word not in {_sound(w) for w in _COMPANY_WORDS}]


def same_company(first: str, second: str) -> bool:
    return _match(_company_words(first), _company_words(second), allow_omitted_initials=False)
