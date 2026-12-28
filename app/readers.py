"""Describe the two papers to Extract and turn the readings into contract values."""

import math
import re
from collections.abc import Callable, Iterator
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.months import DUE_LABEL
from app.schemas import MAX_CODE, MAX_NAME, MAX_PAGES, Box, Passbook, PassbookRow, Payslip, Read, RowKind

PaperKind = Literal["payslip", "passbook"]


def _field(description: str, kind: str = "string") -> dict:
    return {"type": kind, "description": description}


def schema_for(kind: PaperKind) -> dict:
    account = {
        "uan": _field("Universal Account Number (UAN), including leading zeros"),
        "member_id": _field("PF account number or member ID, including letters and zeros"),
    }
    if kind == "payslip":
        fields = {
            "employee_name": _field("Name of the employee receiving pay"),
            "employer_name": _field("Company or contractor issuing the payslip"),
            **account,
            "wage_month": _field("Month the salary is for, as YYYY-MM, excluding payment date"),
            "pf_cut": _field("Employee PF or EPF deducted this month in rupees", "number"),
            "vpf_cut": _field("Voluntary PF (VPF) deducted this month, only if listed separately", "number"),
        }
    else:
        columns = {
            "wage_month": _field("Printed wage month as YYYY-MM, null if absent"),
            "credited_on": _field("Transaction date as YYYY-MM-DD"),
            "type": _field("Transaction type CR or DR"),
            "particulars": _field("Particulars exactly as printed, including any due month"),
            "employee_share": _field("Employee share in rupees", "number"),
            "employer_share": _field("Employer share in rupees", "number"),
            "pension_share": _field("Pension share in rupees", "number"),
        }
        fields = {
            "member_name": _field("Name of the PF member"),
            "establishment_name": _field("Name of the registered establishment"),
            **account,
            "financial_year": _field("Financial year of this statement as YYYY-YYYY"),
            "printed_on": _field("Print date at the end of the passbook as YYYY-MM-DD"),
            "total_employee_share": _field(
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
        "Use null for missing or unreadable values. Never guess or calculate. "
        "Use 0 only for a printed zero. Keep paise in amounts. "
    )
    if kind == "payslip":
        return common + (
            "Use only current month deductions. Exclude employer PF, year-to-date amounts, ESI and professional tax. "
            "Copy PF and separate voluntary PF independently."
        )
    return common + (
        "Read numeric dates day first and return YYYY-MM-DD. Keep every row, including opening balances, "
        "interest, transfers, withdrawals and totals. Never infer wage month from particulars or transaction date. "
        "Use null for the yearly total unless 'Total Contributions for the year' is printed."
    )


def _month(text: str) -> str | None:
    if re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", text) and not text.startswith("0000"):
        return text
    if match := re.fullmatch(r"(0[1-9]|1[0-2])[-/]?([0-9]{4})", text):
        if match[2] != "0000":
            return f"{match[2]}-{match[1]}"
    if match := re.fullmatch(r"([a-zA-Z]{3,9})[- ]([0-9]{2}|[0-9]{4})", text):
        year = match[2] if len(match[2]) == 4 else "20" + match[2]
        for fmt in ("%b-%Y", "%B-%Y"):
            try:
                parsed = datetime.strptime(f"{match[1]}-{year}", fmt)
                return parsed.date().isoformat()[:7]
            except ValueError:
                continue
    return None


def _date(text: str) -> date | None:
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _year(text: str) -> str | None:
    if match := re.fullmatch(r"([0-9]{4})\s*[-–/]\s*([0-9]{2}|[0-9]{4})", text):
        start = int(match[1])
        if 0 < start < 9999 and f"{start + 1:04}".endswith(match[2]):
            return f"{start:04}-{start + 1:04}"
    return None


def _money(text: str) -> int | None:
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
                    yield Box(page=int(match[1]), x1=x1, y1=y1, x2=x2, y2=y2)
                    break


def _row_box(annotations: dict) -> Box | None:
    boxes = [box for field in annotations.values() for box in _boxes(_dict(field))]
    if not boxes:
        return None
    page = boxes[0].page
    same_page = [box for box in boxes if box.page == page]
    return Box(
        page=page,
        x1=min(b.x1 for b in same_page),
        y1=min(b.y1 for b in same_page),
        x2=max(b.x2 for b in same_page),
        y2=max(b.y2 for b in same_page),
    )


class _Fields:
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
            box=next(_boxes(annotation), None),
        )


def to_payslip(raw: dict, paper_id: str) -> Payslip:
    fields = _Fields(_dict(raw).get("result"), _dict(raw).get("annotations"))
    return Payslip(
        id=paper_id,
        employee_name=fields.read("employee_name"),
        employer_name=fields.read("employer_name"),
        uan=fields.read("uan", _uan),
        member_id=fields.read("member_id", _member_id),
        wage_month=fields.read("wage_month", _month),
        pf_cut=fields.read("pf_cut", _money),
        vpf_cut=fields.read("vpf_cut", _money),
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
        return _month(match[1])
    return None


def _row(fields: _Fields) -> PassbookRow:
    return PassbookRow(
        kind=_kind(_text(fields.values.get("type")) or "", _text(fields.values.get("particulars")) or ""),
        wage_month=fields.read("wage_month", _month),
        due_month=fields.read("particulars", _due_month),
        credited_on=fields.read("credited_on", _date),
        employee_share=fields.read("employee_share", _money),
        employer_share=fields.read("employer_share", _money),
        pension_share=fields.read("pension_share", _money),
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
    fields = _Fields(_dict(raw).get("result"), _dict(raw).get("annotations"))
    values = _list(fields.values.get("rows"))
    annotations = _list(fields.annotations.get("rows"))
    # A truncated table could turn a real deposit into a missing one.
    if len(values) > 60:
        values = []
    rows = [_row(_Fields(row, annotations[i] if i < len(annotations) else None)) for i, row in enumerate(values)]
    return Passbook(
        id=paper_id,
        pages=pages if type(pages) is int and 1 <= pages <= MAX_PAGES else 1,
        member_name=fields.read("member_name"),
        establishment_name=fields.read("establishment_name"),
        uan=fields.read("uan", _uan),
        member_id=fields.read("member_id", _member_id),
        financial_year=fields.read("financial_year", _year),
        printed_on=fields.read("printed_on", _date),
        total_employee_share=_yearly_total(fields.read("total_employee_share", _money), rows),
        rows=rows,
    )
