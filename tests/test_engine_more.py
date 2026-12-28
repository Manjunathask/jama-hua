"""Safety and order checks on made-up papers."""

from datetime import date
from itertools import combinations
from random import Random

import pytest

from app.engine import check
from app.schemas import CheckRequest, CheckResult, PassbookRow
from tests.build import AUG, JUL, OCT, ask, book, row, slip, slips

_PROBLEMS = {"missing", "short"}


def _checked(request: CheckRequest) -> CheckResult:
    before = request.model_dump_json()
    result = check(request)
    assert request.model_dump_json() == before

    problems = [m for m in result.months if m.state in _PROBLEMS]
    assert result.totals.gap == sum(m.gap for m in problems)
    for item in result.months:
        if item.state in _PROBLEMS:
            assert item.proof is not None
            assert item.cut is not None and item.gap == item.cut - item.arrived > 0
        else:
            assert item.gap == 0
    if result.verdict in _PROBLEMS:
        assert any(m.state == result.verdict for m in problems)
    if result.verdict == "all_arrived":
        paid = [m for m in result.months if m.cut]
        assert paid and all(m.state in {"arrived", "arrived_late"} for m in paid)
    return result


@pytest.mark.parametrize("printed_total", [True, False])
def test_skipping_any_subset_of_credits_never_creates_a_gap(printed_total: bool) -> None:
    rng = Random(721)  # noqa: S311 - repeatable test data
    papers = []
    rows = []
    total = 0
    for number in range(4, 9):
        month = f"2026-{number:02d}"
        cut = rng.randint(500, 3000)
        papers.append(slip(month, cut))
        total += cut
        first = rng.randint(10, cut - 10) if number % 2 == 0 else cut
        rows.append(row(month, first, f"2026-{number + 1:02d}-10"))
        if first < cut:
            rows.append(row(month, cut - first, f"2026-{number + 1:02d}-12"))
    rng.shuffle(rows)
    assert _checked(ask(papers, book(rows))).verdict == "all_arrived"
    for kept in range(len(rows)):
        for remaining in combinations(rows, kept):
            request = ask(papers, book(list(remaining), total=total if printed_total else None))
            result = _checked(request)
            assert result.verdict not in _PROBLEMS
            assert all(m.state not in _PROBLEMS for m in result.months)
            assert result.totals.gap == 0


def test_rounding_cannot_hide_a_skipped_one_rupee_credit() -> None:
    rows = [row("2026-07", 1797, None), row("2026-07", 1, None)]
    assert _checked(ask(slips("07"), book(rows, total=1798))).verdict == "all_arrived"
    result = _checked(ask(slips("07"), book(rows[:1], total=1798)))
    assert result.reasons == ["rows_do_not_add_up"]
    assert result.totals.gap == 0


def _random_request(rng: Random) -> CheckRequest:
    papers = []
    rows: list[PassbookRow] = []
    for number in rng.sample(range(3, 12), rng.randint(1, 6)):
        month = f"2026-{number:02d}"
        due = f"2026-{number + 1:02d}"
        cut = rng.choice([0, 600, 1300, 1800, 2300])
        papers.append(slip(month, cut))
        amount = rng.choice([0, cut, cut, cut // 2, cut + 20])
        if amount:
            credited = rng.choice([None, due + "-12", "2026-12-16"])
            if rng.choice([True, False]):
                rows.append(row(None, amount // 2, due + "-10", due=due))
                amount -= amount // 2
            rows.append(row(month, amount, credited))
    if len(papers) < 6 and rng.random() < 0.25:
        papers.append(slip(papers[0].wage_month.value, rng.choice([papers[0].pf_cut.value, 999]), id="extra"))
    rows.append(row(None, 3500, "2026-12-31", kind="interest"))
    passbook = book(
        rows,
        year=rng.choice(["2026-2027", "2026-2027", None]),
        printed=rng.choice(["2026-12-20", "2027-01-10", None]),
        total=rng.choice(["auto", "auto", None]),
    )
    return ask(papers, passbook)


def _assert_same_outcome(original: CheckResult, shuffled: CheckResult) -> None:
    assert shuffled.verdict == original.verdict
    assert shuffled.totals == original.totals
    assert [(m.month, m.state, m.late) for m in shuffled.months] == [
        (m.month, m.state, m.late) for m in original.months
    ]
    assert shuffled.gaps_without_payslip == original.gaps_without_payslip


def test_order_totals_proof_and_unchanged_inputs() -> None:
    rng = Random(9127)  # noqa: S311 - repeatable test data
    verdicts = set()
    for trial in range(500):
        request = _random_request(rng)
        if trial >= 250:
            for paper in request.payslips:
                paper.pf_cut.confirmed = True
        original = _checked(request)
        verdicts.add(original.verdict)
        rng.shuffle(request.payslips)
        _assert_same_outcome(original, _checked(request))
        rng.shuffle(request.passbook.rows)
        _assert_same_outcome(original, _checked(request))
    assert {"missing", "short", "all_arrived", "needs_answer", "cannot_tell"} <= verdicts


def test_unreadable_credit_date_proves_neither_lateness_nor_book_date() -> None:
    deposit = row("2026-08", 1800, "2026-12-12")
    deposit.credited_on.confidence = 0.3
    result = _checked(ask(slips("07", "08"), book([deposit], printed=None)))
    assert [m.state for m in result.months] == ["unsure", "arrived"]
    assert result.months[1].credits[0].credited_on is None
    assert result.months[1].late is None
    assert [q.code for q in result.questions] == ["passbook_date"]
    assert result.as_of is None


def test_one_row_with_a_gap_on_each_side() -> None:
    result = _checked(ask(slips("06", "07", "08"), book([JUL])))
    assert [(m.row_before, m.row_after) for m in result.months] == [(None, 0), (None, None), (0, None)]
    assert [m.state for m in result.months] == ["missing", "arrived", "missing"]
    assert [m.proof for m in result.months] == ["printed_date", None, "printed_date"]


def test_neighbours_are_original_indices_in_wage_month_order() -> None:
    rows = [OCT, row(None, 90, None, kind="interest"), JUL, AUG]
    result = _checked(ask(slips("06", "09", "11"), book(rows, total=None)))
    assert [(m.row_before, m.row_after) for m in result.months] == [(None, 2), (3, 0), (0, None)]


def test_slips_from_two_financial_years_and_march_coverage() -> None:
    feb = row("2026-02", 1800, "2026-03-12")
    april = row("2026-04", 1800, "2026-05-12")
    papers = slips("02", "03", "04")
    result = _checked(ask(papers, book([feb], year="2025-2026")))
    assert [m.state for m in result.months] == ["arrived", "not_covered", "not_covered"]
    result = _checked(ask(papers, book([feb, april], year=None)))
    assert result.months[1].proof == "between_deposits"
    assert result.months[1].state == "missing"


def test_partial_payment_waits_through_moved_show_by_date() -> None:
    partial = row("2026-09", 400, "2026-10-28")
    for printed in ("2026-11-14", "2026-11-15"):
        result = _checked(ask(slips("09"), book([partial], printed=printed, total=None)))
        assert result.verdict == "waiting"
        assert result.months[0].show_by == date(2026, 11, 15)
        assert not result.questions
    request = ask(slips("09"), book([partial], printed="2026-11-16"))
    assert _checked(request).questions[0].target.field == "pf_cut"
    request.payslips[0].pf_cut.confirmed = True
    assert _checked(request).verdict == "short"


def test_later_credit_can_prove_an_earlier_month_without_setting_as_of() -> None:
    result = _checked(ask(slips("07", "08", "09"), book([AUG], printed=None)))
    assert (result.as_of, result.as_of_source) == (None, "none")
    assert [m.state for m in result.months] == ["missing", "arrived", "unsure"]
    assert result.months[0].proof == "printed_date"


def test_doubtful_row_is_confirmed_before_trusting_the_total() -> None:
    deposit = row("2026-07", 800, None, confidence=0.79)
    request = ask(slips("07", "08"), book([deposit], total=1800))
    result = _checked(request)
    assert result.verdict == "needs_answer"
    assert result.totals.gap == 0
    assert result.questions[0].target.field == "employee_share"
    deposit.employee_share.value = 1800
    deposit.employee_share.confirmed = True
    assert _checked(request).verdict == "missing"


def test_doubtful_due_month_can_be_corrected() -> None:
    deposit = row(None, 1800, None, due="2026-08")
    deposit.due_month.confidence = 0.5
    request = ask(slips("07"), book([deposit]))
    result = _checked(request)
    assert result.reasons == ["month_label_unclear"]
    assert result.questions[0].target.field == "due_month"
    deposit.due_month.confirmed = True
    assert _checked(request).verdict == "all_arrived"


def test_names_must_agree_beyond_a_shared_word() -> None:
    papers = [slip("2026-07", 1800, name="Savitha Ramesh", member=None, uan=None)]
    assert "different_person" in _checked(ask(papers, book([JUL], name="Savitha Devi"))).reasons
    result = _checked(ask(papers, book([JUL], company="Nilara Facility Services Pvt Ltd")))
    assert [q.code for q in result.questions] == ["same_employer"]
    same = book([JUL], name="R. Savitha", company="M/s Suvarna Facility-Services Ltd.")
    assert _checked(ask(papers, same)).verdict == "all_arrived"


def test_initials_and_word_order_do_not_hide_a_conflicting_initial() -> None:
    papers = [slip("2026-07", 1800, name="Savitha R", company="T. Nilara Works", member=None, uan=None)]
    same = book([JUL], name="Savitha Ramesh", company="Nilara Works T. Pvt Ltd")
    assert _checked(ask(papers, same)).verdict == "all_arrived"
    other_person = book([JUL], name="K. Savitha", company="T Nilara Works")
    assert _checked(ask(papers, other_person)).reasons == ["different_person"]
    other_company = book([JUL], company="Nilara Works")
    assert [q.code for q in _checked(ask(papers, other_company)).questions] == ["same_employer"]


@pytest.mark.parametrize(
    ("month", "show_by"),
    [("2026-01", date(2026, 3, 2)), ("2028-01", date(2028, 3, 1)), ("2026-12", date(2027, 1, 30))],
)
def test_show_by_counts_calendar_days(month: str, show_by: date) -> None:
    result = _checked(ask([slip(month, 1800)], book([row(month, 1800, None)])))
    assert result.months[0].show_by == show_by


def test_repeating_any_row_cannot_hide_a_dropped_deposit() -> None:
    rng = Random(271)  # noqa: S311 - repeatable test data
    for _ in range(12):
        amount = rng.randint(500, 3000)
        months = sorted(rng.sample(range(4, 11), 5))
        papers = slips(*(f"{m:02}" for m in months), cut=amount)
        rows = [row(f"2026-{m:02}", amount, f"2026-{m + 1:02}-12") for m in months]
        rng.shuffle(rows)
        for i, repeated in enumerate(rows):
            for j in range(len(rows)):
                damaged = rows.copy()
                if i == j:
                    damaged.append(repeated)
                else:
                    damaged[j] = repeated
                request = ask(papers, book(damaged, total=len(rows) * amount if i != j else None))
                result = _checked(request)
                assert result.reasons == ["rows_do_not_add_up"]
                assert all(m.state not in _PROBLEMS for m in result.months)


def test_only_the_first_of_two_pages_cannot_prove_a_gap() -> None:
    rng = Random(722)  # noqa: S311 - repeatable test data
    for _ in range(20):
        papers = slips("04", "05", "06", "07", "08", "09")
        rows = []
        for m, paper in enumerate(papers, start=4):
            paper.pf_cut.confirmed = True
            first = rng.randint(100, 1700)
            for day, amount in [(10, first), (12, 1800 - first)]:
                deposit = row(paper.wage_month.value, amount, f"2026-{m + 1:02}-{day}")
                deposit.employee_share.confirmed = True
                rows.append(deposit)
        assert _checked(ask(papers, book(rows))).verdict == "all_arrived"
        for split in range(1, len(rows)):
            first_page = book(rows[:split], total=None)
            request = ask(papers, first_page, looked={p.wage_month.value: "no_line" for p in papers})
            assert [q.code for q in _checked(request).questions] == ["all_pages"]
            request.answers.all_pages = False
            result = _checked(request)
            assert result.reasons == ["pages_missing"]
            assert all(m.state not in _PROBLEMS for m in result.months)
