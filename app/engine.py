"""Compare payslip deductions with employee contributions in a PF passbook."""

from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from itertools import combinations, groupby

from app import months, names
from app.schemas import (
    Answers,
    CheckRequest,
    CheckResult,
    Credit,
    Month,
    MonthResult,
    Passbook,
    PassbookRow,
    Payslip,
    Question,
    Read,
    Target,
    Totals,
    Verdict,
    Who,
)

__all__ = ["check"]

_TOLERANCE = 2
_QUESTION_ORDER = ("confirm_value", "vpf_inside", "same_employer", "passbook_date", "look_for_row")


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
    if not (row.wage_month.clear or row.due_month.clear):
        return None
    if due is not None:
        if not months.valid(due):
            return None
        previous = months.shift(due, -1)
        if wage is not None and wage != previous:
            return None
        credited = _clear(row.credited_on)
        if wage is None and credited and credited < date.fromisoformat(due + "-01"):
            return None
        wage = previous
    return wage if months.valid(wage) else None


@dataclass
class _Deposits:
    rows: dict[Month, list[int]] = field(default_factory=dict)
    doubtful: set[Month] = field(default_factory=set)
    total: int = 0
    latest: date | None = None

    def neighbours(self, month: Month) -> tuple[int | None, int | None]:
        before = max((m for m in self.rows if m < month), default=None)
        after = min((m for m in self.rows if m > month), default=None)
        return self.rows[before][-1] if before else None, self.rows[after][0] if after else None


def _deposits(request: CheckRequest, result: CheckResult) -> _Deposits:
    book = request.passbook
    wanted = {p.wage_month.value for p in request.payslips}
    deposits = _Deposits()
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


# Rule 2. Check all the papers, including slips with no clear counterpart in the book.
@dataclass
class _Identity:
    employee: str | None
    employer: str | None
    member_id: str | None
    uan: str | None


def _check_identity(request: CheckRequest, result: CheckResult) -> None:
    book = request.passbook
    papers = [
        _Identity(_clear(p.employee_name), _clear(p.employer_name), _clear(p.member_id), _clear(p.uan))
        for p in request.payslips
    ]
    result.passbook_employer = _clear(book.establishment_name)
    papers.append(
        _Identity(_clear(book.member_name), result.passbook_employer, _clear(book.member_id), _clear(book.uan))
    )
    uan = next((p.uan for p in papers if p.uan), "")
    result.who = Who(
        employee=next((p.employee for p in papers if p.employee), None),
        employer=next((p.employer for p in papers if p.employer), None),
        member_id=next((p.member_id for p in papers if p.member_id), None),
        uan_last4=uan[-4:] or None,
    )

    different_person = len({p.uan for p in papers if p.uan}) > 1
    different_company = False
    for a, b in combinations(papers, 2):
        same_uan = a.uan and a.uan == b.uan
        if not same_uan and a.employee and b.employee and not names.same_person(a.employee, b.employee):
            different_person = True
        if not (a.member_id and b.member_id) and a.employer and b.employer:
            if not names.same_company(a.employer, b.employer):
                different_company = True
    if different_person:
        result.reasons.append("different_person")
    if len({p.member_id for p in papers if p.member_id}) > 1:
        result.reasons.append("different_account")
    elif different_company:
        if request.answers.same_employer is False:
            result.reasons.append("different_employer")
        elif request.answers.same_employer is None:
            result.questions.append(Question(code="same_employer"))


# Rule 3. Applying the rounding tolerance again here could hide a skipped small credit.
def _check_total(request: CheckRequest, deposits: _Deposits, result: CheckResult) -> None:
    total = _clear(request.passbook.total_employee_share)
    if total is None:
        if "line" in request.answers.looked.values():
            result.reasons.append("row_not_read")
        return
    if deposits.doubtful or not deposits.rows or "month_label_unclear" in result.reasons:
        return
    if deposits.total != total:
        result.reasons.append("rows_do_not_add_up")


# Rules 6 to 8. Resolve each cut before comparing duplicate slips.
def _cut(slip: Payslip, arrived: int, answers: Answers, result: CheckResult) -> int | None:
    wage = _clear(slip.wage_month)
    pf = _clear(slip.pf_cut)
    if not months.valid(wage):
        _confirm(result, slip, "wage_month")
    if pf is None:
        _confirm(result, slip, "pf_cut")
    if slip.vpf_cut.value is not None and not slip.vpf_cut.clear:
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
            _assess(items[0], request, deposits, result)
            result.months.append(items[0])
            continue
        if len(cuts - {None}) > 1:
            for slip in slips[1:]:
                _confirm(result, slip, "wage_month")
        result.months.extend(items)


# Rules 3 to 6. Only a covered month with both date and row evidence can have a gap.
def _assess(item: MonthResult, request: CheckRequest, deposits: _Deposits, result: CheckResult) -> None:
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
        late = any(c.credited_on and c.credited_on > item.show_by for c in item.credits)
        item.state = "arrived_late" if late else "arrived"
        return
    if difference < 0:
        item.state = "excess"
        return

    between = item.row_before is not None and item.row_after is not None
    if not between and not months.covers(_clear(request.passbook.financial_year), item.month):
        item.state = "not_covered"
        return
    if result.as_of and result.as_of <= item.show_by:
        item.state = "waiting"
        return
    if not result.as_of and (not deposits.latest or deposits.latest <= item.show_by):
        if Question(code="passbook_date") not in result.questions:
            result.questions.append(Question(code="passbook_date"))
        return
    if request.passbook.total_employee_share.clear:
        if deposits.doubtful:
            return
    elif request.answers.looked.get(item.month) != "no_line":
        result.questions.append(Question(code="look_for_row", month=item.month))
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
    result = CheckResult(verdict="cannot_tell", lang=request.lang)
    deposits = _deposits(request, result)
    _check_identity(request, result)
    _check_total(request, deposits, result)
    if request.passbook.printed_on.clear:
        result.as_of, result.as_of_source = request.passbook.printed_on.value, "passbook"
    elif request.answers.passbook_date:
        result.as_of, result.as_of_source = request.answers.passbook_date, "user"

    _check_slips(request, deposits, result)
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
