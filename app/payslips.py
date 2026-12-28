"""Reads the few amounts of a payslip that First Salary explains. No names or numbers of the person."""

from __future__ import annotations

from pydantic import BaseModel

from app.readers import Fields, described, money, month_in

SURE = 0.6

FIELDS = {
    "wage_month": described(
        "Month the salary is for, copied exactly as printed, such as Sep-2026. Not the payment date"
    ),
    "gross": described("Total earnings (gross) of this month in rupees", "number"),
    "basic": described("Basic salary of this month", "number"),
    "hra": described("House rent allowance (HRA) of this month", "number"),
    "pf_cut": described("Employee PF or EPF deducted this month", "number"),
    "tds": described("Income tax or TDS deducted this month", "number"),
    "all_cuts": described("Total deductions of this month", "number"),
    "net": described("Net pay or take-home of this month", "number"),
}
SCHEMA = {"type": "object", "properties": FIELDS}
INSTRUCTIONS = (
    "Use null for missing or unreadable values. Never guess or calculate. Copy amounts exactly as printed. "
    "Use only the current month, never year-to-date columns. Use 0 only for a printed zero."
)


class Slip(BaseModel):
    month: str | None
    gross: int | None
    basic: int | None
    hra: int | None
    pf: int | None
    tds: int | None
    other: int | None
    net: int | None
    fits: bool


def to_slip(raw: dict) -> Slip:
    fields = Fields(raw.get("result"), raw.get("annotations"))

    def amount(name: str) -> int | None:
        read = fields.read(name, money)
        return read.value if read.confidence >= SURE else None

    gross, cuts, net = amount("gross"), amount("all_cuts"), amount("net")
    pf, tds = amount("pf_cut"), amount("tds")
    if cuts is None and gross is not None and net is not None:
        cuts = gross - net
    other = None if cuts is None else cuts - (pf or 0) - (tds or 0)
    fits = None not in (gross, cuts, net) and abs(gross - cuts - net) <= 1 and other >= 0
    month = fields.read("wage_month", month_in).value
    return Slip(
        month=month,
        gross=gross,
        basic=amount("basic"),
        hra=amount("hra"),
        pf=pf,
        tds=tds,
        other=other,
        net=net,
        fits=fits,
    )
