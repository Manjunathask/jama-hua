"""Fixed English letters for the worker to review before sending."""

import re
import unicodedata
from typing import Literal

from app.schemas import CheckResult, MonthResult, Who
from app.words import amount, date_name, month_name


class NothingToWrite(ValueError):
    """No missing or short month to ask about."""


_LINK = re.compile(
    r"(?:[a-z][a-z0-9+.-]*://|mailto:|www\.)\S+"
    r"|(?:[\w.+-]+@)?(?:[\w-]+\.)+[^\W\d_]{2,}\b(?:[/?#:]\S*)?",
    re.IGNORECASE,
)


def _clean_note(note: str) -> str:
    text = "".join(c for c in note if c.isspace() or unicodedata.category(c) not in {"Cc", "Cf"})
    return " ".join(_LINK.sub("", text).split())


def _identity(who: Who) -> str:
    name = (who.employee or "").strip() or "[your name]"
    company = f" at {who.employer}" if who.employer else ""
    identity = f"I am {name}. I am writing about my PF contributions{company}."
    if who.member_id:
        return f"{identity} My member ID is {who.member_id}."
    if who.uan_last4:
        return f"{identity} My account is under UAN ending {who.uan_last4[-4:]}."
    return identity


def _month_line(m: MonthResult) -> str:
    assert m.month
    month = month_name("en-IN", m.month, with_year=True)
    cut = f"PF cut {amount(m.cut)}. " if m.cut else ""
    if m.state == "short":
        return f"{month} — {cut}I found only {amount(m.arrived)} in my passbook."
    return f"{month} — {cut}I could not find a deposit in my passbook."


def letter(result: CheckResult, to: Literal["employer", "epfo"], note: str = "") -> tuple[str, list[str]]:
    months = [m for m in result.months if m.month and m.state in {"missing", "short"}]
    if not months:
        raise NothingToWrite

    subject = "Request to check my PF deposits"
    paragraphs = [
        "Dear EPFO team," if to == "epfo" else "Dear Payroll team,",
        _identity(result.who),
        "My payslips show PF deductions for the months below. "
        "I could not find a matching deposit for the full amount in my PF passbook.",
    ]
    if result.as_of:
        day = date_name("en-IN", result.as_of, with_year=True)
        if result.as_of_source == "user":
            paragraphs.append(f"I got this copy of my passbook on {day}.")
        else:
            paragraphs.append(f"I checked my passbook up to {day}.")
    paragraphs.extend(_month_line(m) for m in months)

    if words := _clean_note(note):
        paragraphs.append(f"In my own words: {words}")

    if to == "epfo":
        paragraphs.append(
            "Could you please check with my employer whether these contributions were paid in full? "
            "If so, please ask them to share the challan and my ECR entry. "
            "If any amount is still due, please ask when it will be paid."
        )
    else:
        paragraphs.append(
            "Could you please check whether these contributions were paid in full? "
            "If so, please share the challan and my ECR entry. "
            "If any amount is still due, when will it be paid?"
        )
    paragraphs.append("Thank you for your help.")
    return subject, paragraphs
