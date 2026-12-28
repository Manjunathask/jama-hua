"""Small builders for made-up payslips and passbooks used in tests."""

from __future__ import annotations

from datetime import date
from typing import Any

from app.schemas import Answers, CheckRequest, Passbook, PassbookRow, Payslip, Read

NAME = "Savitha R"
COMPANY = "Suvarna Facility Services Pvt Ltd"
UAN = "100200300400"
MEMBER = "BGBNG00123450000012345"


def read(value: Any, confidence: float = 0.95, confirmed: bool = False) -> Read:
    if value is None:
        return Read()
    return Read(value=value, raw=str(value), confidence=confidence, confirmed=confirmed)


def slip(
    month: str | None,
    cut: int | None,
    vpf: int | None = None,
    *,
    id: str | None = None,
    name: str | None = NAME,
    company: str | None = COMPANY,
    uan: str | None = UAN,
    member: str | None = MEMBER,
    cut_confidence: float = 0.95,
    month_confidence: float = 0.95,
) -> Payslip:
    return Payslip(
        id=id or f"slip-{month}",
        employee_name=read(name),
        employer_name=read(company),
        uan=read(uan),
        member_id=read(member),
        wage_month=read(month, month_confidence),
        pf_cut=read(cut, cut_confidence),
        vpf_cut=read(vpf),
    )


def row(
    month: str | None,
    amount: int | None,
    credited: str | None,
    *,
    due: str | None = None,
    kind: str = "contribution",
    confidence: float = 0.95,
) -> PassbookRow:
    return PassbookRow(
        kind=kind,
        wage_month=read(month),
        due_month=read(due),
        credited_on=read(date.fromisoformat(credited) if credited else None),
        employee_share=read(amount, confidence),
        employer_share=read(550 if amount else None),
        pension_share=read(1250 if amount else None),
    )


def book(
    rows: list[PassbookRow],
    *,
    year: str | None = "2026-2027",
    printed: str | None = "2026-12-20",
    total: int | str | None = "auto",
    name: str | None = NAME,
    company: str | None = COMPANY,
    uan: str | None = UAN,
    member: str | None = MEMBER,
) -> Passbook:
    if total == "auto":
        total = sum(r.employee_share.value or 0 for r in rows if r.kind == "contribution")
    return Passbook(
        id="book",
        member_name=read(name),
        establishment_name=read(company),
        uan=read(uan),
        member_id=read(member),
        financial_year=read(year),
        printed_on=read(date.fromisoformat(printed) if printed else None),
        total_employee_share=read(total),
        rows=rows,
    )


def ask(payslips: list[Payslip], passbook: Passbook, **answers: Any) -> CheckRequest:
    if isinstance(answers.get("passbook_date"), str):
        answers["passbook_date"] = date.fromisoformat(answers["passbook_date"])
    return CheckRequest(payslips=payslips, passbook=passbook, answers=Answers(**answers))


JUL = row("2026-07", 1800, "2026-08-12")
AUG = row("2026-08", 1800, "2026-09-11")
AUG_LATE = row("2026-08", 1800, "2026-10-12")
SEP = row("2026-09", 1800, "2026-10-28")
OCT = row("2026-10", 1800, "2026-11-12")


def slips(*months: str, cut: int = 1800) -> list[Payslip]:
    return [slip(f"2026-{m}", cut) for m in months]
