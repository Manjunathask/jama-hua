"""Compare payslip deductions with employee contributions in a PF passbook."""

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from itertools import combinations, groupby
from math import isclose
from typing import get_args

from app import months, names
from app.schemas import (
    Answers,
    Box,
    CheckRequest,
    CheckResult,
    Credit,
    Month,
    MonthResult,
    Passbook,
    PassbookRow,
    Payslip,
    Question,
    QuestionCode,
    Read,
    Target,
    Totals,
    Verdict,
    Who,
)

__all__ = ["check"]

_TOLERANCE = 2
_QUESTION_ORDER = get_args(QuestionCode)


def _clear[T](reading: Read[T]) -> T | None:
    return reading.value if reading.clear else None


def _confirm(result: CheckResult, paper: Payslip | Passbook, field: str, row: int | None = None) -> None:
    target = Target(
        paper="payslip" if isinstance(paper, Payslip) else "passbook",
        paper_id=paper.id,
        field=field,
        row=row,
    )
    result.questions.append(Question(code="confirm_value", target=target))


# Rule 1. Keep the original row numbers even when the credits are out of order.
def _wage_month(row: PassbookRow) -> Month | None:
    wage, due = row.wage_month.value, row.due_month.value
    if due is None and months.DUE_LABEL.search(row.due_month.raw or ""):
        return None
    if not (row.wage_month.clear or row.due_month.clear):
        return None
    credited = row.credited_on.value
    if due is not None:
        if not months.valid(due):
            return None
        previous = months.shift(due, -1)
        if wage is not None and wage != previous:
            return None
        if wage is None and credited and credited < date.fromisoformat(due + "-01"):
            return None
        wage = previous
    if not months.valid(wage) or (credited and credited < date.fromisoformat(wage + "-01")):
        return None
    return wage


def _same_line(a: Box, b: Box) -> bool:
    if a.page != b.page:
        return False
    overlap = min(a.y2, b.y2) - max(a.y1, b.y1)
    half = min(a.y2 - a.y1, b.y2 - b.y1) / 2
    return overlap > half and not isclose(overlap, half, rel_tol=0, abs_tol=1e-15)


def _repeated(rows: list[PassbookRow]) -> bool:
    seen = set()
    boxes = []
    for row in rows:
        if row.kind != "contribution":
            continue
        # A wide box holds the whole table, so it says nothing about one line.
        if row.box and not row.box.wide:
            if any(_same_line(row.box, box) for box in boxes):
                return True
            boxes.append(row.box)
        month = _wage_month(row)
        if month and row.employee_share.value is not None:
            entry = (month, row.employee_share.value, row.credited_on.value)
            if entry in seen:
                return True
            seen.add(entry)
    return False


@dataclass
class _Deposits:
    edges: tuple[Month, Month] | None
    rows: dict[Month, list[int]] = field(default_factory=dict)
    doubtful: set[Month] = field(default_factory=set)
    total: int = 0
    latest: date | None = None

    def neighbours(self, month: Month) -> tuple[int | None, int | None]:
        eligible = [m for m in self.rows if not self.edges or self.edges[0] <= m <= self.edges[1]]
        before = max((m for m in eligible if m < month), default=None)
        after = min((m for m in eligible if m > month), default=None)
        return self.rows[before][-1] if before else None, self.rows[after][0] if after else None


def _year_edges(book: Passbook) -> tuple[Month, Month] | None:
    edges = months.year_edges(book.financial_year.value)
    if not edges or book.financial_year.clear:
        return edges
    # A doubtful year counts if every deposit falls inside it, because a passbook is for one year.
    paid = [_wage_month(row) for row in book.rows if row.kind == "contribution"]
    return edges if paid and all(month and edges[0] < month < edges[1] for month in paid) else None


def _deposits(request: CheckRequest, result: CheckResult) -> _Deposits:
    book = request.passbook
    wanted = {p.wage_month.value for p in request.payslips}
    deposits = _Deposits(_year_edges(book))
    if _repeated(book.rows):
        result.reasons.append("rows_do_not_add_up")
    if any(r.kind == "other" and (r.employee_share.value or 0) > 0 for r in book.rows):
        result.reasons.append("row_not_read")
    for index, row in enumerate(book.rows):
        if row.kind != "contribution":
            continue
        month = _wage_month(row)
        if month is None:
            if "month_label_unclear" not in result.reasons:
                result.reasons.append("month_label_unclear")
            for label, reading in (("wage_month", row.wage_month), ("due_month", row.due_month)):
                if reading.value is not None and not reading.clear:
                    _confirm(result, book, label, index)
            continue
        deposits.rows.setdefault(month, []).append(index)
        amount = _clear(row.employee_share)
        if amount is None:
            deposits.doubtful.add(month)
            if month in wanted or book.total_employee_share.clear:
                _confirm(result, book, "employee_share", index)
        else:
            deposits.total += amount
        credited = _clear(row.credited_on)
        if credited and (deposits.latest is None or credited > deposits.latest):
            deposits.latest = credited
    if not deposits.rows and not result.reasons:
        result.reasons.append("passbook_empty")
    return deposits


# Rule 2. Check all the papers, including slips with no clear counterpart in the book. A doubtful
# name or number still counts here: if it contradicts another paper, going on would be a guess.
@dataclass
class _Identity:
    employee: str | None
    employer: str | None
    member_id: str | None
    uan: str | None
    uan_clear: bool

    def different_person(self, other: "_Identity") -> bool:
        if self.uan and self.uan == other.uan:
            return False  # twelve digits do not match by accident
        if self.uan and other.uan and self.uan_clear and other.uan_clear:
            return True
        return bool(self.employee and other.employee and not names.same_person(self.employee, other.employee))

    def same_account(self, other: "_Identity") -> bool | None:
        if not (self.member_id and other.member_id):
            return None
        if self.member_id == other.member_id:
            return True
        # Long runs of zeros are easily miscounted, so a difference only there proves nothing.
        zeros = [re.sub("0+", "0", member_id) for member_id in (self.member_id, other.member_id)]
        return None if zeros[0] == zeros[1] else False

    def different_company(self, other: "_Identity") -> bool:
        return bool(self.employer and other.employer and not names.same_company(self.employer, other.employer))


def _check_identity(request: CheckRequest, result: CheckResult) -> None:
    book = request.passbook
    slips = [
        _Identity(p.employee_name.value, p.employer_name.value, p.member_id.value, p.uan.value, p.uan.clear)
        for p in request.payslips
    ]
    account = _Identity(
        book.member_name.value, book.establishment_name.value, book.member_id.value, book.uan.value, book.uan.clear
    )
    result.passbook_employer = account.employer
    papers = [*slips, account]
    uan = next((p.uan for p in papers if p.uan), "")
    result.who = Who(
        employee=next((p.employee for p in papers if p.employee), None),
        employer=next((p.employer for p in papers if p.employer), None),
        member_id=next((p.member_id for p in papers if p.member_id), None),
        uan_last4=uan[-4:] or None,
    )

    if any(a.different_person(b) for a, b in combinations(papers, 2)):
        result.reasons.append("different_person")
    elif any(a.same_account(b) is False or a.different_company(b) for a, b in combinations(slips, 2)):
        result.reasons.append("two_jobs")
    elif any(p.same_account(account) is False for p in slips):
        result.reasons.append("different_account")
    elif any(p.same_account(account) is None and p.different_company(account) for p in slips):
        if request.answers.same_employer is False:
            result.reasons.append("different_employer")
        elif request.answers.same_employer is None:
            result.questions.append(Question(code="same_employer"))


# Rule 3. Applying the rounding tolerance again here could hide a skipped small credit.
def _check_total(request: CheckRequest, deposits: _Deposits, result: CheckResult) -> None:
    total = _clear(request.passbook.total_employee_share)
    if total is None:
        if "line" in request.answers.looked.values() and "row_not_read" not in result.reasons:
            result.reasons.append("row_not_read")
        return
    if deposits.doubtful or not deposits.rows or "month_label_unclear" in result.reasons:
        return
    if deposits.total != total and "rows_do_not_add_up" not in result.reasons:
        result.reasons.append("rows_do_not_add_up")


# Rules 6 to 8. Resolve each cut before comparing duplicate slips.
def _cut(slip: Payslip, arrived: int, answers: Answers, result: CheckResult) -> int | None:
    wage = _clear(slip.wage_month)
    pf = _clear(slip.pf_cut)
    if not months.valid(wage):
        _confirm(result, slip, "wage_month")
    if pf is None:
        _confirm(result, slip, "pf_cut")
    if (slip.vpf_cut.value is not None or slip.vpf_cut.raw) and not slip.vpf_cut.clear:
        _confirm(result, slip, "vpf_cut")
        return None
    if pf is None or not months.valid(wage):
        return None
    vpf = _clear(slip.vpf_cut)
    if not vpf:
        return pf
    if abs(pf + vpf - arrived) <= _TOLERANCE:
        return pf + vpf
    inside = answers.vpf_inside.get(slip.id)
    if inside is None:
        result.questions.append(Question(code="vpf_inside", payslip_id=slip.id, month=wage))
        return None
    return pf if inside else pf + vpf


def _read_slip(slip: Payslip, request: CheckRequest, deposits: _Deposits, result: CheckResult) -> MonthResult:
    month = slip.wage_month.value
    item = MonthResult(month=month, payslip_id=slip.id, state="unclear")
    if month and months.valid(month):
        item.deadline = months.deadline(month)
        item.show_by = months.show_by(month)
        item.row_before, item.row_after = deposits.neighbours(month)
        for index in deposits.rows.get(month, []):
            row = request.passbook.rows[index]
            amount = _clear(row.employee_share)
            if amount is not None:
                item.credits.append(Credit(row=index, amount=amount, credited_on=_clear(row.credited_on)))
                item.arrived += amount
        if item.arrived:
            if any(c.credited_on and c.credited_on > item.show_by for c in item.credits):
                item.late = True
            elif all(c.credited_on for c in item.credits):
                item.late = False
    item.cut = _cut(slip, item.arrived, request.answers, result)
    return item


# Rule 9. Only assess a month once its slips agree on the cut.
def _check_slips(request: CheckRequest, deposits: _Deposits, result: CheckResult) -> None:
    def by_month(slip: Payslip) -> str:
        return slip.wage_month.value or ""

    for _, group in groupby(sorted(request.payslips, key=by_month), key=by_month):
        slips = list(group)
        items = [_read_slip(p, request, deposits, result) for p in slips]
        cuts = {item.cut for item in items}
        if len(cuts) == 1 and None not in cuts:
            _assess(items[0], slips[0], request, deposits, result)
            result.months.append(items[0])
            continue
        if None not in cuts:
            for slip, item in zip(slips[1:], items[1:], strict=True):
                if item.cut != items[0].cut and not slip.wage_month.confirmed:
                    _confirm(result, slip, "wage_month")
        result.months.extend(items)


# Rules 3 to 6. Only a covered month with both date and row evidence can have a gap.
def _confirm_short(item: MonthResult, slip: Payslip, book: Passbook, result: CheckResult) -> bool:
    if not slip.pf_cut.confirmed:
        _confirm(result, slip, "pf_cut")
        return False
    if item.cut != slip.pf_cut.value and not slip.vpf_cut.confirmed:
        _confirm(result, slip, "vpf_cut")
        return False
    if not book.total_employee_share.clear:
        for credit in item.credits:
            if not book.rows[credit.row].employee_share.confirmed:
                _confirm(result, book, "employee_share", credit.row)
                return False
    return True


def _ask_once(result: CheckResult, code: QuestionCode) -> None:
    question = Question(code=code)
    if question not in result.questions:
        result.questions.append(question)


def _rows_checked(item: MonthResult, slip: Payslip, request: CheckRequest, result: CheckResult) -> bool:
    book = request.passbook
    needs_pages = not book.total_employee_share.clear and (item.row_before is None or item.row_after is None)
    if needs_pages and request.answers.all_pages is False:
        result.reasons.append("pages_missing")
        return False
    if item.arrived and not _confirm_short(item, slip, book, result):
        return False
    if book.total_employee_share.clear:
        return True
    if needs_pages and request.answers.all_pages is None:
        _ask_once(result, "all_pages")
        return False
    if request.answers.looked.get(item.month) != "no_line":
        result.questions.append(Question(code="look_for_row", month=item.month))
        return False
    return True


def _assess(item: MonthResult, slip: Payslip, request: CheckRequest, deposits: _Deposits, result: CheckResult) -> None:
    if item.cut is None or item.month is None or item.show_by is None:
        return
    if item.cut == 0:
        item.state = "no_cut"
        return
    item.state = "unsure"
    if result.reasons or item.month in deposits.doubtful:
        return
    difference = item.cut - item.arrived
    if abs(difference) <= _TOLERANCE:
        item.state = "arrived_late" if item.late else "arrived"
        return
    if difference < 0:
        item.state = "excess"
        return

    between = item.row_before is not None and item.row_after is not None
    edges = deposits.edges
    if not between and not (edges and edges[0] < item.month < edges[1]):
        item.state = "not_covered"
        return
    if result.as_of and result.as_of <= item.show_by:
        item.state = "waiting"
        return
    if not result.as_of and (not deposits.latest or deposits.latest <= item.show_by):
        if request.answers.date_unknown:
            result.reasons.append("date_unknown")
        else:
            _ask_once(result, "passbook_date")
        return
    if request.passbook.total_employee_share.clear and deposits.doubtful:
        return
    if not _rows_checked(item, slip, request, result):
        return
    if any(q.code == "same_employer" for q in result.questions):
        return

    item.state = "missing" if item.arrived == 0 else "short"
    item.gap = difference
    if between:
        item.proof = "between_deposits"
    elif result.as_of_source == "user":
        item.proof = "your_date"
    else:
        # The printed date may be that of a later credit (rule 5).
        item.proof = "printed_date"


def _verdict(result: CheckResult) -> Verdict:
    states = {item.state for item in result.months if item.state != "no_cut"}
    if states == {"not_covered"}:
        result.reasons.append("wrong_year")
    if result.reasons:
        return "cannot_tell"
    if result.questions:
        return "needs_answer"
    if "missing" in states:
        return "missing"
    if "short" in states:
        return "short"
    if not states:
        return "nothing_to_check"
    remaining = states - {"arrived", "arrived_late"}
    if not remaining:
        return "all_arrived"
    if remaining == {"waiting"}:
        return "waiting"
    return "partly_checked"


def _totals(items: list[MonthResult]) -> Totals:
    counts = Counter(item.state for item in items)
    return Totals(
        months_checked=sum(counts[state] for state in ("arrived", "arrived_late", "missing", "short")),
        months_on_time=counts["arrived"],
        months_late=counts["arrived_late"],
        months_missing=counts["missing"],
        months_short=counts["short"],
        gap=sum(item.gap for item in items),
    )


def check(request: CheckRequest) -> CheckResult:
    """Check the papers using only their contents and the person's answers."""
    if request.answers.passbook_id is not None and request.answers.passbook_id != request.passbook.id:
        request = request.model_copy(update={"answers": Answers(vpf_inside=request.answers.vpf_inside)})
    result = CheckResult(verdict="cannot_tell", lang=request.lang)
    deposits = _deposits(request, result)
    _check_identity(request, result)
    _check_total(request, deposits, result)
    if request.passbook.printed_on.clear:
        result.as_of, result.as_of_source = request.passbook.printed_on.value, "passbook"
    elif request.answers.passbook_date and not request.answers.date_unknown:
        result.as_of, result.as_of_source = request.answers.passbook_date, "user"

    _check_slips(request, deposits, result)
    if result.reasons:
        for item in result.months:
            if item.state in {"missing", "short"}:
                item.state, item.proof, item.gap = "unsure", None, 0
    result.verdict = _verdict(result)
    result.totals = _totals(result.months)
    result.questions.sort(key=lambda q: _QUESTION_ORDER.index(q.code))
    if deposits.rows:
        paid_months = {item.month for item in result.months}
        result.gaps_without_payslip = [
            m
            for m in months.between(min(deposits.rows), max(deposits.rows))
            if m not in deposits.rows and m not in paid_months
        ]
    return result
