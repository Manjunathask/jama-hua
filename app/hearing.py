"""Turn what someone says about their money into amounts, and a question into something the phone can answer.

The model only sorts words into boxes. It never advises, adds up or fills a gap.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

MOST_RUPEES = 100_000_000
UNITS = {
    1: "ek|एक|ondu|ಒಂದು|ಒಂದೂ",
    2: "do|दो|eradu|ಎರಡು|ಎರಡೂ",
    3: "teen|तीन|mooru|muru|ಮೂರು|ಮೂರೂ",
    4: "chaar|char|चार|naalku|nalku|ನಾಲ್ಕು|ನಾಲ್ಕೂ",
    5: "paanch|panch|पांच|पाँच|aidu|ಐದು|ಐದೂ",
    6: "chhe|chhah|chah|छह|छः|aaru|ಆರು|ಆರೂ",
    7: "saat|सात|elu|ಏಳು|ಏಳೂ",
    8: "aath|आठ|entu|ಎಂಟು|ಎಂಟೂ",
    9: "nau|नौ|ombattu|ಒಂಬತ್ತು|ಒಂಬತ್ತೂ",
}
SUPPORTED = re.compile(
    r"depend|responsib|support|look after|zimm?edaa?ri|jimm?edaa?ri|sambh|nodko"
    r"|जिम्मेदारी|ज़िम्मेदारी|निर्भर|संभाल|सँभाल|ಅವಲಂಬ|ಜವಾಬ್ದಾರಿ|ನೋಡಿಕೊ",
    re.IGNORECASE,
)

AMOUNTS = {
    "comes_in": "salary or other money arriving each month",
    "cost": "one monthly cost for themselves, such as rent, food or travel",
    "all_costs": "one total for everything that goes out in a month",
    "left_over": "what remains unspent at the end of the month",
    "sent_home": "money given to parents or family each month",
    "emi": "loan instalment each month",
    "saving": "put aside each month: SIP, RD, PPF, chit fund",
    "in_savings": "lying in a bank account now",
    "in_deposits": "in FD or RD now",
    "invested": "in mutual funds, shares, PPF, EPF or gold now",
    "card": "credit card bill not paid in full, still owed",
    "loan": "other loan still owed in total",
    "package": "CTC or salary for a whole year",
}

_PROMPTS = Path(__file__).with_name("prompts")
TELL = (_PROMPTS / "tell.txt").read_text(encoding="utf-8")
TELL = TELL.replace("{fields}", "\n".join(f"- {name}: {meaning}" for name, meaning in AMOUNTS.items())).strip()
QUERY = (_PROMPTS / "query.txt").read_text(encoding="utf-8").strip()
PRICE = (_PROMPTS / "price.txt").read_text(encoding="utf-8").strip()

ASKED = {
    "comes_in": "how much comes in each month",
    "own_costs": "how much goes out each month for themselves",
    "sent_home": "how much they send home each month",
    "emi": "how much goes to loan instalments each month",
    "in_savings": "how much is lying in their bank account",
    "in_deposits": "how much is in FD or RD",
    "card": "how much is still owed on a credit card",
}
FIELD_OF = {"own_costs": "all_costs"}


INSURANCE = re.compile(
    r"insur|mediclaim|bima|health|cover|बीमा|इंश्योर|इन्श्योर|हेल्थ|कवर|ಇನ್ಶೂರ|ಇನ್ಷೂರ|ವಿಮೆ|ಹೆಲ್ತ್|ಕವರ್", re.IGNORECASE
)


class Amount(BaseModel):
    what: str = Field(max_length=60)
    field: Literal[
        "comes_in",
        "cost",
        "all_costs",
        "left_over",
        "sent_home",
        "emi",
        "saving",
        "in_savings",
        "in_deposits",
        "invested",
        "card",
        "loan",
        "package",
    ]
    rupees: int = Field(ge=0, le=MOST_RUPEES)


class Heard(Amount):
    sure: bool = True


class Told(BaseModel):
    amounts: list[Amount] = Field(max_length=20)
    depends: Literal["yes", "no", "not said"]
    cover: Literal["employer", "own", "both", "none", "not said"]
    income: Literal["new", "uncertain", "not said"]


Category = Literal[
    "food_out",
    "snacks",
    "groceries",
    "rent",
    "home",
    "travel",
    "bills",
    "subscriptions",
    "shopping",
    "health",
    "fun",
    "fees",
    "cash",
    "to_people",
    "saving",
    "loan",
    "tax",
    "salary",
    "interest",
    "refund",
    "other_in",
    "other",
    "any",
]


class Query(BaseModel):
    op: Literal["total", "count", "biggest", "list", "compare"]
    category: Category
    words: str = Field(max_length=60)
    direction: Literal["out", "in"]
    period: Literal["last_month", "this_month", "month", "last_days", "all"]
    month: str = Field(max_length=7)
    days: int = Field(ge=0, le=400)


class Price(BaseModel):
    """What something costs that they would like to have."""

    thing: str = Field(max_length=60)
    rupees: int = Field(ge=0, le=MOST_RUPEES)
    monthly: bool


def _strict(model: type[BaseModel], name: str) -> dict[str, Any]:
    """The JSON schema in the form the model's strict mode accepts."""

    def tidy(node: Any, defs: dict) -> Any:
        if isinstance(node, list):
            return [tidy(item, defs) for item in node]
        if not isinstance(node, dict):
            return node
        if "$ref" in node:
            return tidy(defs[node["$ref"].split("/")[-1]], defs)
        kept = {k: tidy(node[k], defs) for k in ("type", "enum", "items") if k in node}
        if node.get("type") == "object":
            fields = {name: tidy(field, defs) for name, field in node["properties"].items()}
            kept |= {"properties": fields, "required": list(fields), "additionalProperties": False}
        return kept

    schema = model.model_json_schema()
    return {
        "type": "json_schema",
        "json_schema": {"name": name, "strict": True, "schema": tidy(schema, schema.get("$defs", {}))},
    }


TOLD_SHAPE = _strict(Told, "told")
QUERY_SHAPE = _strict(Query, "query")
PRICE_SHAPE = _strict(Price, "price")


def tell_messages(said: str, asked: str | None) -> list[dict[str, str]]:
    """`asked` is what the app had just asked, so that a bare "30" is understood."""
    hint = ""
    if asked:
        field = FIELD_OF.get(asked, asked)
        hint = (
            f'\n\nThe app had just asked {ASKED[asked]}. A bare number answers that: use field "{field}". '
            f'If they say none, nothing or no, write field "{field}" with 0 rupees.'
        )
    return [{"role": "system", "content": TELL + hint}, {"role": "user", "content": said}]


def query_messages(said: str, today: str) -> list[dict[str, str]]:
    return [{"role": "system", "content": f"{QUERY}\nToday is {today}."}, {"role": "user", "content": said}]


def price_messages(said: str) -> list[dict[str, str]]:
    return [{"role": "system", "content": PRICE}, {"role": "user", "content": said}]


def with_digits(said: str) -> str:
    """ "dedh lakh" becomes "1.5 lakh", "sava do" 2.25, "saadhe teen" 3.5 and "ondu vare" 1.5."""
    for value, names in UNITS.items():
        said = re.sub(rf"\b(?:sava|savaa|सवा)\s+(?:{names})(?!\w)", f"{value}.25", said, flags=re.IGNORECASE)
        said = re.sub(rf"\b(?:saadhe|sadhe|साढ़े|साढ़े)\s+(?:{names})(?!\w)", f"{value}.5", said, flags=re.IGNORECASE)
        said = re.sub(rf"(?<!\w)(?:{names})\s*(?:vare|ವರೆ)(?!\w)", f"{value}.5", said, flags=re.IGNORECASE)
    said = re.sub(r"(?<!\w)(?:dedh|डेढ़|डेढ़)(?!\w)", "1.5", said, flags=re.IGNORECASE)
    said = re.sub(r"(?<!\w)(?:dhai|dhaai|ढाई)(?!\w)", "2.5", said, flags=re.IGNORECASE)
    return re.sub(r"(?<!\w)(?:sava|savaa|सवा)(?=\s+(?:lakh|लाख))", "1.25", said, flags=re.IGNORECASE)


UNIT = re.compile(
    r"\s*(?:(?P<k>k\b|thousand|hazaa?r|hajaa?r|saa?vira|हजार|हज़ार|हज़ार|ಸಾವಿರ)"
    r"|(?P<lakh>lakhs?\b|laksha|lac\b|l\b|लाख|ಲಕ್ಷ)|(?P<crore>crores?\b|cr\b|करोड़|करोड़|ಕೋಟಿ)"
    r"|(?P<rupees>rupees?|rs\b|रुपये|रुपए|रुपया|ರೂಪಾಯಿ|ರೂ))",
    re.IGNORECASE,
)
TIMES = {"k": 1000, "lakh": 100_000, "crore": 10_000_000, "rupees": 1}
NUMBER = re.compile(r"(?<![\d.])(?>\d[\d,]*(?:\.\d+)?)(?!\s*%)")
RANGE = re.compile(
    r"^\s*(?:k|thousand|hazaa?r|lakh|हजार|लाख|ಸಾವಿರ|ಲಕ್ಷ)?\s*(?:to|se|and|or|ya|-|–|से|या|ರಿಂದ|ಇಂದ)\s*$", re.IGNORECASE
)
CERTAIN_FROM = 1000


class Spoken(BaseModel):
    """A number as it was said, and the rupees it can stand for. The first one is the likely one."""

    number: float
    rupees: list[float]
    clear: bool
    start: int
    end: int


def spoken_numbers(said: str) -> list[Spoken]:
    """The numbers written with digits, as speech recognition writes them. Percentages don't count."""
    plain = "".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in said)
    found = []
    for match in NUMBER.finditer(plain):
        number = float(match[0].replace(",", ""))
        unit = UNIT.match(plain, match.end())
        named = (
            unit.lastgroup
            if unit
            else "rupees"
            if re.search(r"(₹|\brs\.?)\s*$", plain[: match.start()], re.I)
            else None
        )
        # "₹22 thousand" has a unit of its own, "₹500" has not.
        if named:
            rupees, clear = [number * TIMES[named]], True
        elif number >= CERTAIN_FROM:
            rupees, clear = [number], True
        else:
            rupees, clear = [number * 1000, number * 100_000, number], False
        found.append(Spoken(number=number, rupees=rupees, clear=clear, start=match.start(), end=match.end()))
    return found


def _is(spoken: Spoken, rupees: int, only_likely: bool = False) -> bool:
    options = spoken.rupees[:1] if only_likely else spoken.rupees
    return any(abs(option - rupees) < 0.5 for option in options)


def compare(told: Told, said: str) -> tuple[list[Heard], list[float]]:
    """Holds the amounts against the numbers that were said.

    An amount is sure if a spoken number means it, such as "22" for 22,000 or "500 rupees" for 500.
    A spoken number that no amount uses is left over.
    """
    spoken = spoken_numbers(said)
    amounts = [
        Heard(
            **a.model_dump(), sure=not a.rupees or not spoken or any(_is(n, a.rupees, only_likely=True) for n in spoken)
        )
        for a in told.amounts
    ]
    left = [n.number for n in spoken if not any(_is(n, a.rupees) for a in told.amounts)]
    return amounts, left


def lower_of_ranges(told: Told, said: str) -> tuple[Told, str]:
    """ "20 to 60 thousand" is one amount, the lower one. Drops the upper one from both sides."""
    spoken = spoken_numbers(said)
    for low, high in zip(spoken, spoken[1:], strict=False):
        between = said[low.end : high.start]
        if not RANGE.match(between) or low.number >= high.number:
            continue
        # In "20 to 60 thousand" the unit belongs to both.
        scale = high.rupees[0] / high.number if high.number else 1
        small, large = low.rupees[0] if low.clear else low.number * scale, high.rupees[0]
        for upper in [a for a in told.amounts if abs(a.rupees - large) < 0.5]:
            if any(a.field == upper.field and abs(a.rupees - small) < 0.5 for a in told.amounts):
                told.amounts.remove(upper)
                said = said[: high.start] + " " * (high.end - high.start) + said[high.end :]
                return lower_of_ranges(told, said)
    return told, said


def merge_doubles(told: Told, said: str) -> Told:
    """ "Rent and food take 25,000" is one amount. If it came back once for each, count it once."""
    spoken = spoken_numbers(said)
    kept: dict[int, Amount] = {}
    amounts = []
    for amount in told.amounts:
        times = sum(_is(n, amount.rupees) for n in spoken)
        if amount.field == "cost" and amount.rupees and times == 1:
            if first := kept.get(amount.rupees):
                first.what = f"{first.what} + {amount.what}"[:60]
                continue
            kept[amount.rupees] = amount
        amounts.append(amount)
    told.amounts = amounts
    return told


def parse[T: BaseModel](text: str | None, model: type[T]) -> T | None:
    try:
        return model.model_validate(json.loads(text or ""))
    except (ValueError, ValidationError):
        return None
