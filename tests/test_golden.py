"""The expected answer for each situation in docs/pf/CONTRACT.md.

These were written before the engine. If one fails, the engine is wrong, not the case.
"""

import pytest

from app.engine import check
from app.schemas import Box, CheckRequest, CheckResult
from tests.build import (
    AUG,
    AUG_LATE,
    JUL,
    OCT,
    SEP,
    ask,
    book,
    row,
    slip,
    slips,
)

FOUR = ("07", "08", "09", "10")


def states(result):
    return [m.state for m in result.months]


def codes(result):
    return [q.code for q in result.questions]


def confirm_cut(request: CheckRequest, index: int) -> CheckResult:
    first = check(request)
    assert first.verdict == "needs_answer"
    assert first.totals.gap == 0
    assert codes(first) == ["confirm_value"]
    target = first.questions[0].target
    assert (target.paper_id, target.field) == (request.payslips[index].id, "pf_cut")
    request.payslips[index].pf_cut.confirmed = True
    return check(request)


# --- The story: one late, one missing ------------------------------------------------


def test_one_month_late_and_one_missing():
    r = check(ask(slips(*FOUR), book([JUL, AUG_LATE, OCT])))
    assert r.verdict == "missing"
    assert states(r) == ["arrived", "arrived_late", "missing", "arrived"]
    sep = r.months[2]
    assert (sep.cut, sep.arrived, sep.gap, sep.proof) == (1800, 0, 1800, "between_deposits")
    assert (sep.row_before, sep.row_after) == (1, 2)
    assert r.totals.gap == 1800
    assert (r.totals.months_checked, r.totals.months_on_time) == (4, 2)
    assert (r.totals.months_late, r.totals.months_missing) == (1, 1)
    assert str(r.months[1].credits[0].credited_on) == "2026-10-12"


def test_everything_arrived():
    r = check(ask(slips(*FOUR), book([JUL, AUG, SEP, OCT])))
    assert r.verdict == "all_arrived"
    assert states(r) == ["arrived"] * 4
    assert r.totals.gap == 0


def test_a_late_month_still_counts_as_arrived():
    r = check(ask(slips("07", "08"), book([JUL, AUG_LATE])))
    assert r.verdict == "all_arrived"
    assert states(r) == ["arrived", "arrived_late"]


def test_employer_stopped_paying():
    r = check(ask(slips(*FOUR), book([JUL])))
    assert r.verdict == "missing"
    assert states(r) == ["arrived", "missing", "missing", "missing"]
    assert [m.proof for m in r.months[1:]] == ["printed_date"] * 3
    assert r.totals.gap == 5400


# --- Was a row skipped while reading? --------------------------------------------------


def test_rows_that_do_not_add_up_stop_the_check():
    r = check(ask(slips(*FOUR), book([JUL, AUG_LATE, OCT], total=7200)))
    assert r.verdict == "cannot_tell"
    assert r.reasons == ["rows_do_not_add_up"]
    assert r.totals.gap == 0


def test_without_a_printed_total_the_person_must_look():
    r = check(ask(slips(*FOUR), book([JUL, AUG_LATE, OCT], total=None)))
    assert r.verdict == "needs_answer"
    assert codes(r) == ["look_for_row"]
    assert r.questions[0].month == "2026-09"
    assert r.months[2].state == "unsure"
    assert (r.months[2].row_before, r.months[2].row_after) == (1, 2)


def test_the_person_looked_and_saw_no_line():
    r = check(ask(slips(*FOUR), book([JUL, AUG_LATE, OCT], total=None), looked={"2026-09": "no_line"}))
    assert r.verdict == "missing"


def test_the_person_looked_and_saw_a_line():
    r = check(ask(slips(*FOUR), book([JUL, AUG_LATE, OCT], total=None), looked={"2026-09": "line"}))
    assert r.verdict == "cannot_tell"
    assert r.reasons == ["row_not_read"]


def test_everything_arrived_needs_no_total():
    r = check(ask(slips(*FOUR), book([JUL, AUG, SEP, OCT], total=None)))
    assert r.verdict == "all_arrived"


# --- Is the passbook the right one, and new enough? --------------------------------------


def test_passbook_of_another_year():
    old = [row("2025-08", 1800, "2025-09-12"), row("2025-09", 1800, "2025-10-13")]
    r = check(ask(slips("08", "09", "10"), book(old, year="2025-2026")))
    assert r.verdict == "cannot_tell"
    assert r.reasons == ["wrong_year"]
    assert states(r) == ["not_covered"] * 3


def test_a_doubtful_year_counts_only_if_every_deposit_agrees():
    passbook = book([JUL])
    passbook.financial_year.confidence = 0.79
    r = check(ask(slips("07", "08"), passbook))
    assert (states(r), r.months[1].proof) == (["arrived", "missing"], "printed_date")
    passbook.financial_year.value = "2025-2026"
    assert states(check(ask(slips("07", "08"), passbook))) == ["arrived", "not_covered"]


def test_no_year_printed_and_nothing_after_the_month():
    r = check(ask(slips("07", "08"), book([JUL], year=None)))
    assert states(r) == ["arrived", "not_covered"]
    assert r.verdict == "partly_checked"


def test_march_is_on_the_edge_of_the_year():
    april = row("2026-04", 1800, "2026-05-12")
    r = check(ask([slip("2026-03", 1800), slip("2026-04", 1800)], book([april])))
    assert states(r) == ["not_covered", "arrived"]


def test_no_printed_date_asks_when_it_was_downloaded():
    r = check(ask(slips(*FOUR), book([JUL], printed=None)))
    assert r.verdict == "needs_answer"
    assert codes(r) == ["passbook_date"]
    assert states(r) == ["arrived", "unsure", "unsure", "unsure"]


def test_the_date_the_person_gave_is_used():
    r = check(ask(slips(*FOUR), book([JUL], printed=None), passbook_date="2026-12-20"))
    assert r.verdict == "missing"
    assert (r.as_of_source, r.months[1].proof) == ("user", "your_date")


def test_a_later_deposit_is_enough_without_a_date():
    dec = row("2026-11", 1800, "2026-12-14")
    r = check(ask(slips("08", "09", "10"), book([AUG, OCT, dec], printed=None)))
    assert states(r) == ["arrived", "missing", "arrived"]
    assert r.verdict == "missing"


# --- Too soon ----------------------------------------------------------------------------


def test_last_month_is_too_soon():
    r = check(ask(slips("10", "11"), book([OCT])))
    assert states(r) == ["arrived", "waiting"]
    assert r.verdict == "waiting"
    assert str(r.months[1].show_by) == "2026-12-30"


def test_part_payment_before_the_show_by_date_is_not_short():
    half = row("2026-11", 900, "2026-12-14")
    r = check(ask(slips("10", "11"), book([OCT, half])))
    assert states(r) == ["arrived", "waiting"]
    assert r.totals.gap == 0


@pytest.mark.parametrize("printed, state", [("2026-09-30", "waiting"), ("2026-10-01", "missing")])
def test_the_show_by_date_itself_is_still_too_soon(printed, state):
    r = check(ask(slips("07", "08"), book([JUL], printed=printed)))
    assert r.months[1].state == state


@pytest.mark.parametrize("printed, state", [("2026-11-15", "waiting"), ("2026-11-16", "missing")])
def test_september_2026_had_a_later_deadline(printed, state):
    r = check(ask(slips("08", "09"), book([AUG], printed=printed)))
    assert str(r.months[1].deadline) == "2026-10-31"
    assert r.months[1].state == state


# --- Month labels --------------------------------------------------------------------------


def test_due_month_is_one_month_after_the_wage_month():
    rows = [
        row(None, 1800, "2026-08-12", due="2026-08"),
        row(None, 1800, "2026-09-11", due="2026-09"),
        row(None, 1800, "2026-10-28", due="2026-10"),
    ]
    r = check(ask(slips("07", "08", "09"), book(rows)))
    assert r.verdict == "all_arrived"


def test_due_month_over_the_new_year():
    r = check(ask([slip("2026-12", 1800)], book([row(None, 1800, "2027-01-12", due="2027-01")], printed="2027-02-20")))
    assert r.verdict == "all_arrived"


@pytest.mark.parametrize(
    "bad",
    [
        row("2026-08", 1800, "2026-09-11", due="2026-08"),
        row(None, 1800, "2026-09-11"),
        row(None, 1800, "2026-08-12", due="2026-09"),
    ],
)
def test_labels_that_cannot_be_trusted(bad):
    r = check(ask(slips("07", "08"), book([JUL, bad])))
    assert r.verdict == "cannot_tell"
    assert r.reasons == ["month_label_unclear"]


# --- Same person, same job ---------------------------------------------------------------------


def test_another_persons_passbook():
    r = check(ask(slips("07"), book([JUL], uan="999888777666")))
    assert r.verdict == "cannot_tell"
    assert "different_person" in r.reasons


def test_doubtful_papers_of_two_people_still_stop():
    """Sarvam is less sure of names and numbers on a passbook of two pages."""
    passbook = book([JUL], name="Imran S", uan="999888777666", member="XXBNG05792520000016476")
    for reading in (passbook.member_name, passbook.uan, passbook.member_id):
        reading.confidence = 0.79
    r = check(ask(slips("07", "08"), passbook))
    assert (r.verdict, r.reasons) == ("cannot_tell", ["different_person"])


def test_one_doubtful_digit_does_not_split_a_person():
    passbook = book([JUL], uan="100200300401")
    passbook.uan.confidence = 0.79
    assert check(ask(slips("07"), passbook)).verdict == "all_arrived"


def test_a_doubtful_account_number_still_stops():
    passbook = book([JUL], member="BGBNG00123450000099999")
    passbook.member_id.confidence = 0.79
    assert check(ask(slips("07", "08"), passbook)).reasons == ["different_account"]


def test_another_name_when_no_uan_is_printed():
    r = check(ask([slip("2026-07", 1800, uan=None)], book([JUL], name="Mohammed Imran", uan=None)))
    assert "different_person" in r.reasons


@pytest.mark.parametrize("name", ["SAVITHA R", "R. Savitha", "Savitha Ramesh", "savitha"])
def test_the_same_name_written_differently(name):
    r = check(ask([slip("2026-07", 1800, uan=None)], book([JUL], name=name, uan=None)))
    assert r.verdict == "all_arrived"


def test_the_same_uan_settles_who_it_is():
    r = check(ask(slips("07"), book([JUL], name="S. Ravikumar")))
    assert r.verdict == "all_arrived"


@pytest.mark.parametrize(
    "payslip, passbook",
    [("Savitha R", "SAVITA R"), ("Lakshmi N", "Laxmi N"), ("Manjunath K", "MANJUNATHA K"), ("Geetha", "Gita")],
)
def test_one_name_spelled_two_ways(payslip, passbook):
    r = check(ask([slip("2026-07", 1800, name=payslip, uan=None)], book([JUL], name=passbook, uan=None)))
    assert r.verdict == "all_arrived"


@pytest.mark.parametrize("passbook", ["Kavitha R", "Sunitha R", "Savitha M"])
def test_names_that_only_look_alike(passbook):
    r = check(ask([slip("2026-07", 1800, name="Savitha R", uan=None)], book([JUL], name=passbook, uan=None)))
    assert r.reasons == ["different_person"]


def test_another_account_with_the_same_company_cannot_be_overridden():
    papers = slips("07", "08"), book([JUL], member="BGBNG00123450000099999")
    for answers in ({}, {"same_employer": True}):
        r = check(ask(*papers, **answers))
        assert r.verdict == "cannot_tell"
        assert r.reasons == ["different_account"]


def test_a_miscounted_zero_is_not_another_account():
    """Sarvam once read a run of ten zeros as eleven."""
    fewer = "BGBNG0012345000012345"
    assert check(ask(slips("07", "08"), book([JUL, AUG], member=fewer))).verdict == "all_arrived"
    mixed = [slip("2026-07", 1800), slip("2026-08", 1800, member=fewer)]
    assert check(ask(mixed, book([JUL, AUG]))).verdict == "all_arrived"
    # The numbers no longer prove it is one job, so the company names must.
    papers = slips("07"), book([JUL], company="Example Garments", member=fewer)
    assert codes(check(ask(*papers))) == ["same_employer"]


def test_another_company_is_asked_about():
    papers = [slip("2026-07", 1800, member=None)], book([JUL], company="Example Garments", member=None)
    assert codes(check(ask(*papers))) == ["same_employer"]
    assert check(ask(*papers, same_employer=True)).verdict == "all_arrived"
    assert check(ask(*papers, same_employer=False)).reasons == ["different_employer"]


@pytest.mark.parametrize(
    "company",
    [
        "M/S NAMOONA FACILITY SERVICES PRIVATE LIMITED",
        "Namoona Facility Services Pvt. Ltd.",
        "NAMOONA FACILITY SERVICES",
    ],
)
def test_the_same_company_written_differently(company):
    r = check(ask([slip("2026-07", 1800, member=None)], book([JUL], company=company, member=None)))
    assert r.verdict == "all_arrived"


# --- Amounts ---------------------------------------------------------------------------------------


def test_voluntary_pf_that_arrived_in_full():
    r = check(ask([slip("2026-07", 1800, 1000)], book([row("2026-07", 2800, "2026-08-12")])))
    assert r.verdict == "all_arrived"
    assert r.months[0].cut == 2800


def test_voluntary_pf_must_not_hide_a_shortfall():
    papers = [slip("2026-07", 1800, 1000, id="jul")], book([row("2026-07", 1800, "2026-08-12")])
    r = check(ask(*papers))
    assert codes(r) == ["vpf_inside"]
    assert r.months[0].state == "unclear"
    assert check(ask(*papers, vpf_inside={"jul": True})).verdict == "all_arrived"
    request = ask(*papers, vpf_inside={"jul": False})
    assert confirm_cut(request, 0).questions[0].target.field == "vpf_cut"
    request.payslips[0].vpf_cut.confirmed = True
    assert check(request).totals.gap == 1000


def test_voluntary_pf_is_asked_when_it_matters():
    papers = [slip("2026-07", 1800), slip("2026-08", 2800, 1000, id="aug")], book([JUL])
    r = check(ask(*papers))
    assert r.verdict == "needs_answer"
    assert codes(r) == ["vpf_inside"]
    assert check(ask(*papers, vpf_inside={"aug": True})).totals.gap == 2800
    assert check(ask(*papers, vpf_inside={"aug": False})).totals.gap == 3800


def test_less_arrived_than_was_cut():
    r = confirm_cut(ask(slips("07", "08", "10"), book([JUL, row("2026-08", 900, "2026-09-11"), OCT])), 1)
    assert r.verdict == "short"
    assert (r.months[1].state, r.months[1].gap) == ("short", 900)
    assert r.totals.gap == 900


def test_more_arrived_is_not_a_problem_and_hides_nothing():
    r = check(ask(slips("07", "08", "09", "10"), book([JUL, row("2026-08", 3600, "2026-09-11"), OCT])))
    assert states(r) == ["arrived", "excess", "missing", "arrived"]
    assert r.totals.gap == 1800


def test_only_an_excess_is_partly_checked():
    r = check(ask(slips("07"), book([row("2026-07", 18000, "2026-08-12")])))
    assert r.verdict == "partly_checked"


@pytest.mark.parametrize("arrived, state", [(1798, "arrived"), (1802, "arrived"), (1797, "short"), (1803, "excess")])
def test_two_rupees_of_rounding(arrived, state):
    request = ask(
        slips("06", "07", "08"),
        book([row("2026-06", 1800, "2026-07-10"), row("2026-07", arrived, "2026-08-12"), AUG]),
    )
    r = confirm_cut(request, 1) if state == "short" else check(request)
    assert r.months[1].state == state


def test_two_deposits_for_one_month_are_added():
    r = check(ask(slips("07"), book([row("2026-07", 900, "2026-08-12"), row("2026-07", 900, "2026-08-20")])))
    assert r.verdict == "all_arrived"
    assert len(r.months[0].credits) == 2


def test_other_kinds_of_rows_are_ignored():
    rows = [
        row(None, 85000, "2026-04-01", kind="opening"),
        JUL,
        row("2026-08", 1800, "2026-09-11", kind="transfer"),
        row(None, 6200, "2027-03-31", kind="interest"),
        OCT,
    ]
    r = check(ask(slips("07", "08", "10"), book(rows)))
    assert states(r) == ["arrived", "missing", "arrived"]


# --- Doubtful readings, and nothing to check -----------------------------------------------------------


def test_a_doubtful_amount_is_asked():
    r = check(ask([slip("2026-07", 1800, cut_confidence=0.5)], book([JUL])))
    assert r.verdict == "needs_answer"
    q = r.questions[0]
    assert (q.code, q.target.paper, q.target.field) == ("confirm_value", "payslip", "pf_cut")
    assert r.months[0].state == "unclear"


def test_a_doubtful_month_is_asked():
    r = check(ask([slip("2026-07", 1800, month_confidence=0.4)], book([JUL])))
    assert r.questions[0].target.field == "wage_month"


def test_a_doubtful_deposit_is_asked():
    r = check(ask(slips("07"), book([row("2026-07", 1300, "2026-08-12", confidence=0.4)], total=None)))
    q = r.questions[0]
    assert (q.code, q.target.paper, q.target.row, q.target.field) == ("confirm_value", "passbook", 0, "employee_share")


def test_no_pf_cut():
    r = check(ask(slips("07", cut=0), book([JUL])))
    assert r.verdict == "nothing_to_check"


def test_empty_passbook():
    r = check(ask(slips("07"), book([])))
    assert r.verdict == "cannot_tell"
    assert r.reasons == ["passbook_empty"]


def test_the_same_payslip_twice_counts_once():
    r = check(ask([slip("2026-07", 1800, id="a"), slip("2026-07", 1800, id="b"), slip("2026-08", 1800)], book([JUL])))
    assert [m.month for m in r.months] == ["2026-07", "2026-08"]
    assert r.totals.gap == 1800


def test_two_different_payslips_for_one_month():
    r = check(ask([slip("2026-07", 1800, id="a"), slip("2026-07", 2100, id="b")], book([JUL])))
    assert r.verdict == "needs_answer"
    assert (r.questions[0].code, r.questions[0].target.paper_id) == ("confirm_value", "b")


def test_a_gap_we_have_no_payslip_for_is_only_mentioned():
    r = check(ask(slips("07", "08", "10"), book([JUL, AUG, OCT])))
    assert r.verdict == "all_arrived"
    assert r.gaps_without_payslip == ["2026-09"]


def test_questions_come_in_the_agreed_order():
    papers = [slip("2026-07", 1800, member=None, cut_confidence=0.5), slip("2026-08", 1800, member=None)]
    r = check(ask(papers, book([JUL], company="Example Garments", member=None, printed=None, total=None)))
    order = ["confirm_value", "vpf_inside", "same_employer", "passbook_date", "all_pages", "look_for_row"]
    asked = codes(r)
    assert asked == sorted(asked, key=order.index)
    assert asked[0] == "confirm_value"


def test_months_come_oldest_first():
    r = check(ask(list(reversed(slips(*FOUR))), book([JUL, AUG, SEP, OCT])))
    assert [m.month for m in r.months] == ["2026-07", "2026-08", "2026-09", "2026-10"]


def test_who_is_masked():
    r = check(ask(slips("07"), book([JUL])))
    assert r.who.uan_last4 == "0400"
    assert "100200300400" not in r.model_dump_json()


def test_replacing_a_deposit_with_another_one_can_fool_the_total() -> None:
    r = check(ask(slips("07", "08"), book([JUL, JUL], total=3600)))
    assert r.reasons == ["rows_do_not_add_up"]
    assert r.verdict == "cannot_tell"
    assert r.totals.gap == 0


@pytest.mark.parametrize(("page", "top", "repeated"), [(1, 0.24, True), (1, 0.25, False), (2, 0.2, False)])
def test_lines_must_overlap_by_more_than_half_the_smaller_height_on_one_page(
    page: int, top: float, repeated: bool
) -> None:
    first = row("2026-07", 900, "2026-08-12")
    second = row("2026-07", 900, "2026-08-14")
    first.box = Box(page=1, x1=0, x2=1, y1=0.1, y2=0.3)
    second.box = Box(page=page, x1=0, x2=1, y1=top, y2=top + 0.1)
    r = check(ask(slips("07"), book([first, second])))
    if repeated:
        assert r.reasons == ["rows_do_not_add_up"]
    else:
        assert r.verdict == "all_arrived"


def test_one_box_around_the_whole_table_is_not_a_repeated_line() -> None:
    table = Box(page=1, x1=0, x2=1, y1=0.2, y2=0.8, wide=True)
    rows = [r.model_copy(update={"box": table}) for r in (JUL, AUG, OCT)]
    result = check(ask(slips(*FOUR), book(rows)))
    assert result.reasons == []
    assert states(result) == ["arrived", "arrived", "missing", "arrived"]


@pytest.mark.parametrize("change", [{"member": "OTHERJOB"}, {"company": "Lilac Looms"}])
def test_two_jobs_cannot_be_joined_by_saying_yes(change: dict[str, str]) -> None:
    papers = [slip("2026-07", 1800), slip("2026-08", 1800, **change)]
    for answer in (None, True, False):
        r = check(ask(papers, book([JUL]), same_employer=answer))
        assert r.reasons == ["two_jobs"]
        assert not r.questions and not r.totals.gap


def test_two_people_take_priority_over_two_jobs() -> None:
    papers = [slip("2026-07", 1800), slip("2026-08", 1800, uan=None, name="Rina P", member="OTHERJOB")]
    assert check(ask(papers, book([JUL]))).reasons == ["different_person"]


def test_check_all_pages_once_before_looking_for_each_line() -> None:
    request = ask(slips("08", "09"), book([JUL], total=None))
    assert codes(check(request)) == ["all_pages"]
    request.answers.all_pages = True
    assert codes(check(request)) == ["look_for_row", "look_for_row"]
    request.answers.looked = {"2026-08": "no_line", "2026-09": "no_line"}
    assert states(check(request)) == ["missing", "missing"]
    request.answers.all_pages = False
    result = check(request)
    assert result.reasons == ["pages_missing"]
    assert result.totals.gap == 0


def test_a_late_deposit_for_an_old_year_cannot_cover_january_or_march() -> None:
    old = row("2025-12", 1800, "2026-04-15")
    april = row("2026-04", 1800, "2026-05-12")
    request = ask(slips("01", "03", "04"), book([old, april]))
    r = check(request)
    assert states(r) == ["not_covered", "not_covered", "arrived"]
    assert all(m.row_before is None for m in r.months)
    request.passbook.financial_year.confidence = 0.3
    assert states(check(request)) == ["missing", "missing", "arrived"]


def test_a_deposit_beyond_next_march_is_not_a_neighbour() -> None:
    april = row("2027-04", 1800, "2027-05-10")
    r = check(ask([slip("2027-03", 1800)], book([JUL, april], printed="2027-06-01")))
    assert r.reasons == ["wrong_year"]
    assert r.months[0].row_after is None


def test_a_credit_cannot_come_before_its_wage_month() -> None:
    bad = row("2026-08", 1800, "2026-07-31")
    assert check(ask(slips("08"), book([bad]))).reasons == ["month_label_unclear"]


def test_each_amount_is_checked_before_a_partial_payment_counts_as_short() -> None:
    rows = [JUL, row("2026-08", 400, "2026-09-11"), row("2026-08", 500, "2026-09-12"), OCT]
    request = ask(slips("08"), book(rows, total=None))
    r = confirm_cut(request, 0)
    for index in (1, 2):
        assert codes(r) == ["confirm_value"]
        target = r.questions[0].target
        assert (target.paper, target.field, target.row) == ("passbook", "employee_share", index)
        assert r.totals.gap == 0
        rows[index].employee_share.confirmed = True
        r = check(request)
    assert codes(r) == ["look_for_row"]
    request.answers.looked["2026-08"] = "no_line"
    assert check(request).totals.gap == 900


def test_an_unrecognised_positive_row_stops_the_check_even_with_a_total() -> None:
    unknown = row(None, 1800, None, kind="other", confidence=0.4)
    r = check(ask(slips("08"), book([JUL, unknown])))
    assert r.reasons == ["row_not_read"]
    assert states(r) == ["unsure"]


def test_a_new_passbook_needs_its_own_answers() -> None:
    paper = slip("2026-08", 1800, 500, member=None)
    request = ask(
        [paper],
        book([JUL], total=None, printed=None, company="Lilac Looms"),
        passbook_id="old",
        same_employer=True,
        vpf_inside={paper.id: True},
        date_unknown=True,
        passbook_date="2026-12-20",
        all_pages=True,
        looked={"2026-08": "no_line"},
    )
    r = check(request)
    assert codes(r) == ["same_employer", "passbook_date"]
    assert r.as_of is None and r.months[0].cut == 1800
    request.passbook.printed_on = book([]).printed_on
    assert codes(check(request)) == ["same_employer", "all_pages"]
    request.passbook.rows.append(OCT)
    assert codes(check(request)) == ["same_employer", "look_for_row"]
    request.answers.passbook_id = request.passbook.id
    assert check(request).verdict == "missing"


def test_an_unknown_download_date_matters_only_if_needed() -> None:
    request = ask(slips("08"), book([JUL], printed=None), date_unknown=True)
    assert check(request).reasons == ["date_unknown"]
    request.passbook = book([JUL, OCT], printed=None)
    assert check(request).verdict == "missing"


def test_a_printed_but_unreadable_voluntary_cut_is_asked_about() -> None:
    paper = slip("2026-08", 1800)
    paper.vpf_cut.raw = "5O0"
    r = check(ask([paper], book([AUG])))
    assert codes(r) == ["confirm_value"]
    assert r.questions[0].target.field == "vpf_cut"


def test_confirming_the_same_month_leaves_it_out_and_checks_the_rest() -> None:
    papers = [slip("2026-07", 1800), slip("2026-07", 2100, id="second"), slip("2026-08", 1800)]
    request = ask(papers, book([JUL, AUG]))
    assert check(request).questions[0].target.paper_id == "second"
    papers[1].wage_month.confirmed = True
    r = check(request)
    assert r.verdict == "partly_checked" and not r.questions
    assert states(r) == ["unclear", "unclear", "arrived"]
    assert r.totals.months_checked == 1


def test_all_six_questions_come_in_order_when_months_need_different_answers() -> None:
    papers = [
        slip("2026-05", 1800, cut_confidence=0.5),
        *slips("06", "08", "09"),
        slip("2026-10", 1800, 500),
    ]
    account = book([JUL, OCT], printed=None, total=None, member=None, company="Lilac Looms")
    assert codes(check(ask(papers, account))) == [
        "confirm_value",
        "vpf_inside",
        "same_employer",
        "passbook_date",
        "all_pages",
        "look_for_row",
    ]


def test_an_unknown_date_cancels_a_previous_date_and_blocks_any_gap() -> None:
    request = ask(slips("07", "09"), book([AUG], printed=None), passbook_date="2026-12-20", date_unknown=True)
    result = check(request)
    assert result.as_of is None
    assert result.reasons == ["date_unknown"]
    assert states(result) == ["unsure", "unsure"]
    assert result.totals.gap == 0
    assert all(item.proof is None for item in result.months)
