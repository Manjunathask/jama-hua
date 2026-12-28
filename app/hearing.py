"""Turn what someone says about their money into amounts, and a question into something the phone can answer.

The model only sorts words into boxes. It never advises, adds up or fills a gap.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

MOST_RUPEES = 100_000_000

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


def merge_doubles(told: Told, said: str) -> Told:
    """ "Rent and food take 25,000" is one amount. If it came back once for each, count it once."""
    spoken = [float(n.replace(",", "")) for n in re.findall(r"\d[\d,]*(?:\.\d+)?", said)]
    kept: dict[int, Amount] = {}
    amounts = []
    for amount in told.amounts:
        times = sum(n in (amount.rupees, amount.rupees / 1000, amount.rupees / 100_000) for n in spoken)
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
