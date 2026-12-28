"""Describe the two papers to Extract and turn the readings into contract values."""

import math
import re
from calendar import month_name
from collections.abc import Callable, Iterator
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.months import DUE_LABEL
from app.schemas import MAX_CODE, MAX_NAME, MAX_PAGES, Box, Passbook, PassbookRow, Payslip, Read, RowKind

PaperKind = Literal["payslip", "passbook"]


def described(description: str, kind: str = "string") -> dict:
    return {"type": kind, "description": description}


def schema_for(kind: PaperKind) -> dict:
    account = {
        "uan": described("Universal Account Number (UAN), including leading zeros"),
        "member_id": described("PF account number or member ID, including letters and zeros"),
    }
    if kind == "payslip":
        fields = {
            "employee_name": described("Name of the employee receiving pay"),
            "employer_name": described("Company or contractor issuing the payslip"),
            **account,
            "wage_month": described(
                "Month the salary is for, copied exactly as printed, such as Sep-2026 or September 2026. "
                "Not the payment date"
            ),
            "pf_cut": described("Employee PF or EPF deducted this month in rupees", "number"),
            "vpf_cut": described("Voluntary PF (VPF) deducted this month, only if listed separately", "number"),
        }
    else:
        columns = {
            "wage_month": described(
                "Wage month copied exactly as printed, such as Apr-2026 or 04/2026, null if absent"
            ),
            "credited_on": described("Transaction date copied exactly as printed, such as 12-05-2026"),
            "type": described("Transaction type CR or DR"),
            "particulars": described("Particulars exactly as printed, including any due month"),
            "employee_share": described("Employee share in rupees", "number"),
            "employer_share": described("Employer share in rupees", "number"),
            "pension_share": described("Pension share in rupees", "number"),
        }
        fields = {
            "member_name": described("Name of the PF member"),
            "establishment_name": described("Name of the registered establishment"),
            **account,
            "financial_year": described("Financial year of this statement as YYYY-YYYY"),
            "printed_on": described("Date after 'Printed On' at the end of the passbook, copied exactly as printed"),
            "total_employee_share": described(
                "Employee share only from the 'Total Contributions for the year' line", "number"
            ),
            "rows": {
                "type": "array",
                "description": "Every printed table line in order across all pages",
                "items": {"type": "object", "properties": columns},
            },
        }
    return {"type": "object", "properties": fields}


def instructions_for(kind: PaperKind) -> str:
    common = (
        "Use null for missing or unreadable values. Never guess, calculate or reformat. "
        "Copy months, dates and account numbers exactly as printed. "
        "Use 0 only for a printed zero. Keep paise in amounts. "
    )
    if kind == "payslip":
        return common + (
            "Use only current month deductions. Exclude employer PF, year-to-date amounts, ESI and professional tax. "
            "Copy PF and separate voluntary PF independently."
        )
    return common + (
        "Keep every row, including opening balances, interest, transfers, withdrawals and totals. "
        "Never infer wage month from particulars or transaction date. "
        "Use null for the yearly total unless 'Total Contributions for the year' is printed."
    )


_MONTH = re.compile(
    r"(?<![0-9])(?P<year>20[0-9]{2})-(?P<month>0[1-9]|1[0-2])(?:-[0-3][0-9])?(?![0-9])"  # 2026-09
    r"|(?<![0-9])(?:[0-3]?[0-9][-/.])?(?P<month2>0[1-9]|1[0-2])[-/.]?(?P<year2>20[0-9]{2})(?![0-9])"  # 01/09/2026
    r"|(?P<name>[a-z]{3,9})[^a-z0-9]{0,3}(?:[0-3]?[0-9],?\s+(?=20[0-9]{2}))?(?P<year3>20[0-9]{2}|[12][0-9])(?![0-9])",
    re.IGNORECASE,
)


def month_in(text: str) -> str | None:
    """The month a printed label names, or None if it names no month or more than one."""
    found = set()
    for match in _MONTH.finditer(text):
        year = match["year"] or match["year2"] or match["year3"]
        month = match["month"] or match["month2"]
        if match["name"]:
            name = match["name"].capitalize()
            month = next((f"{i:02}" for i, full in enumerate(month_name) if i and full.startswith(name)), None)
        if month:
            found.add(f"{year if len(year) == 4 else '20' + year}-{month}")
    return found.pop() if len(found) == 1 else None


def _date(text: str) -> date | None:
    # The passbook prints a time after some dates.
    match = re.match(r"([0-9]{1,4})[-/.]([0-9]{1,2}|[a-z]{3,9})[-/.]([0-9]{2,4})(?![0-9])", text, re.IGNORECASE)
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d-%b-%Y", "%d-%B-%Y"):
        try:
            return datetime.strptime("-".join(match.groups()), fmt).date() if match else None
        except ValueError:
            continue
    return None


def _year(text: str) -> str | None:
    if match := re.fullmatch(r"([0-9]{4})\s*[-–/]\s*([0-9]{2}|[0-9]{4})", text):
        start = int(match[1])
        if 0 < start < 9999 and f"{start + 1:04}".endswith(match[2]):
            return f"{start:04}-{start + 1:04}"
    return None


def money(text: str) -> int | None:
    amount = text.removeprefix("₹").strip().replace("\u00a0", " ")
    if len(amount) > 32 or not re.fullmatch(
        r"(?:[0-9]+|[0-9]{1,3}(?:[, ][0-9]{3})+|[0-9]{1,2}(?:[, ][0-9]{2})+[, ][0-9]{3})(?:\.[0-9]+)?",
        amount,
    ):
        return None
    value = Decimal(amount.replace(",", "").replace(" ", ""))
    return int(value.to_integral_value(rounding=ROUND_HALF_UP))


def _uan(text: str) -> str | None:
    digits = re.sub("[^0-9]", "", text)
    return digits if len(digits) == 12 else None


def _member_id(text: str) -> str | None:
    return re.sub("[^A-Z0-9]", "", text.upper())[:MAX_CODE] or None


def _name(text: str) -> str:
    return " ".join(text.split())[:MAX_NAME]


def _dict(value: object) -> dict:
    return value if isinstance(value, dict) else {}


def _list(value: object) -> list:
    return value if isinstance(value, list) else []


def _text(value: object) -> str | None:
    if isinstance(value, str):
        if "\0" in value or re.search(r"[\ud800-\udfff]", value):
            return None
        return value.strip() or None
    if type(value) is float and not math.isfinite(value):
        return None
    if type(value) in (int, float):
        try:
            return str(value)
        except ValueError:
            return None
    return None


def _number(value: object) -> float | None:
    try:
        number = float(value) if type(value) in (int, float, str) else None
    except (ValueError, OverflowError):
        return None
    return number if number is not None and math.isfinite(number) else None


def _boxes(annotation: dict) -> Iterator[Box]:
    for source in _list(annotation.get("sources")):
        source = _dict(source)
        match = re.fullmatch(r"page-([1-9])\.jpg", _text(source.get("filename")) or "")
        if not match or int(match[1]) > MAX_PAGES:
            continue
        for key in ("bbox_norm", "region_norm"):
            coords = _list(source.get(key))
            if len(coords) != 4:
                continue
            points = [max(0, min(1, n)) for v in coords if (n := _number(v)) is not None]
            if len(points) == 4:
                x1, y1, x2, y2 = points
                if x1 <= x2 and y1 <= y2:
                    yield Box(page=int(match[1]), x1=x1, y1=y1, x2=x2, y2=y2, wide=key == "region_norm")
                    break


def _box(annotation: dict) -> Box | None:
    return min(_boxes(annotation), key=lambda b: b.wide, default=None)


def _row_box(annotations: dict) -> Box | None:
    boxes = sorted((b for field in annotations.values() for b in _boxes(_dict(field))), key=lambda b: b.wide)
    if not boxes:
        return None
    page, wide = boxes[0].page, boxes[0].wide
    same_page = [b for b in boxes if (b.page, b.wide) == (page, wide)]
    return Box(
        page=page,
        wide=wide,
        x1=min(b.x1 for b in same_page),
        y1=min(b.y1 for b in same_page),
        x2=max(b.x2 for b in same_page),
        y2=max(b.y2 for b in same_page),
    )


class Fields:
    def __init__(self, values: object, annotations: object) -> None:
        self.values = _dict(values)
        self.annotations = _dict(annotations)

    def read(self, key: str, parse: Callable[[str], str | date | int | None] = _name) -> Read:
        raw = self.values.get(key)
        if parse is _name and not isinstance(raw, str):
            return Read()
        if key in ("uan", "member_id") and (type(raw) is float or (type(raw) is int and raw < 0)):
            return Read()
        text = _text(raw)
        value = parse(text) if text else None
        annotation = _dict(self.annotations.get(key))
        score = _number(annotation.get("confidence")) or 0
        return Read(
            value=value,
            raw=text and text[:200],
            confidence=score if value is not None and 0 <= score <= 1 else 0,
            box=_box(annotation),
        )


def to_payslip(raw: dict, paper_id: str) -> Payslip:
    fields = Fields(_dict(raw).get("result"), _dict(raw).get("annotations"))
    return Payslip(
        id=paper_id,
        employee_name=fields.read("employee_name"),
        employer_name=fields.read("employer_name"),
        uan=fields.read("uan", _uan),
        member_id=fields.read("member_id", _member_id),
        wage_month=fields.read("wage_month", month_in),
        pf_cut=fields.read("pf_cut", money),
        vpf_cut=fields.read("vpf_cut", money),
    )


def _kind(transaction: str, particulars: str) -> RowKind:
    detail = particulars.lower()
    if re.search(r"\b(?:total|closing\s+balance)\b", detail):
        return "total"
    if re.search(r"\b(?:transfer\w*|vdr)\b", detail):
        return "transfer"
    if transaction.upper() == "DR" or re.search(r"\b(?:claim|withdrawal)\b", detail):
        return "withdrawal"
    if re.search(r"\b(?:ob|opening balance)\b", detail):
        return "opening"
    if re.search(r"\b(?:int|interest)\b", detail):
        return "interest"
    if re.search(r"\b(?:cont|contributions?)\b", detail):
        return "contribution"
    return "other"


def _due_month(text: str) -> str | None:
    label = DUE_LABEL.search(text)
    if not label:
        return None
    match = re.match(
        r"\s*[:-]?\s*([0-9]{2}[-/]?[0-9]{4}|[0-9]{4}-[0-9]{2}|[a-z]+[- ][0-9]{2,4})(?![\w/-])",
        text[label.end() :],
        re.IGNORECASE,
    )
    if match:
        return month_in(match[1])
    return None


def _row(fields: Fields) -> PassbookRow:
    return PassbookRow(
        kind=_kind(_text(fields.values.get("type")) or "", _text(fields.values.get("particulars")) or ""),
        wage_month=fields.read("wage_month", month_in),
        due_month=fields.read("particulars", _due_month),
        credited_on=fields.read("credited_on", _date),
        employee_share=fields.read("employee_share", money),
        employer_share=fields.read("employer_share", money),
        pension_share=fields.read("pension_share", money),
        box=_row_box(fields.annotations),
    )


def _yearly_total(field: Read[int], rows: list[PassbookRow]) -> Read[int]:
    total = sum(row.employee_share.value or 0 for row in rows if row.kind == "contribution")
    readings = [field]
    for row in rows:
        detail = row.due_month.raw or ""
        if row.kind == "total" and re.search(r"\btotal\s+contributions?\s+for\s+the\s+year\b", detail, re.I):
            readings.append(row.employee_share)
    # Keep evidence of a skipped line even if one reading matches the table.
    return max(readings, key=lambda r: (r.value is not None, r.value != total, r.clear, r.confidence))


def to_passbook(raw: dict, paper_id: str, pages: int) -> Passbook:
    fields = Fields(_dict(raw).get("result"), _dict(raw).get("annotations"))
    values = _list(fields.values.get("rows"))
    annotations = _list(fields.annotations.get("rows"))
    # A truncated table could turn a real deposit into a missing one.
    if len(values) > 60:
        values = []
    rows = [_row(Fields(row, annotations[i] if i < len(annotations) else None)) for i, row in enumerate(values)]
    return Passbook(
        id=paper_id,
        pages=pages if type(pages) is int and 1 <= pages <= MAX_PAGES else 1,
        member_name=fields.read("member_name"),
        establishment_name=fields.read("establishment_name"),
        uan=fields.read("uan", _uan),
        member_id=fields.read("member_id", _member_id),
        financial_year=fields.read("financial_year", _year),
        printed_on=fields.read("printed_on", _date),
        total_employee_share=_yearly_total(fields.read("total_employee_share", money), rows),
        rows=rows,
    )
