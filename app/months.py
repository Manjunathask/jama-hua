"""Wage months and the dates used to check a passbook."""

import re
from collections.abc import Iterator
from datetime import date, timedelta

from app.schemas import MONTH_PATTERN, Month

DUE_LABEL = re.compile(r"\bdue[\s-]*month\b", re.IGNORECASE)

_MOVED_DEADLINES = {
    "2026-09": date(2026, 10, 31),  # EPFO circular of 13 October 2026
}


def valid(month: Month | None) -> bool:
    return bool(month and re.fullmatch(MONTH_PATTERN, month) and "0001-01" <= month < "9999-12")


def shift(month: Month, count: int) -> Month:
    year, index = divmod(int(month[5:]) - 1 + count, 12)
    return f"{int(month[:4]) + year:04d}-{index + 1:02d}"


def between(first: Month, last: Month) -> Iterator[Month]:
    month = shift(first, 1)
    while month < last:
        yield month
        month = shift(month, 1)


def deadline(month: Month) -> date:
    if month in _MOVED_DEADLINES:
        return _MOVED_DEADLINES[month]
    return date.fromisoformat(shift(month, 1) + "-15")


def show_by(month: Month) -> date:
    return deadline(month) + timedelta(days=15)


def year_edges(financial_year: str | None) -> tuple[Month, Month] | None:
    if not financial_year or not re.fullmatch(r"[0-9]{4}-[0-9]{4}", financial_year):
        return None
    start, end = financial_year.split("-")
    if int(end) != int(start) + 1:
        return None
    return f"{start}-03", f"{end}-03"
