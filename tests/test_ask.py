from typing import get_args

import pytest

from app.ask import INSTRUCTIONS, OPTIONS, UNSURE_BELOW, answer
from app.engine import check
from app.schemas import CheckResult, Intent, MonthResult, Question, Target, Totals, Verdict
from app.words import lines_for, say
from tests.build import ask, book, row, slips


def problem() -> CheckResult:
    return CheckResult(
        verdict="missing",
        totals=Totals(months_checked=3, gap=2400),
        months=[
            MonthResult(month="2026-08", state="arrived_late", late=True),
            MonthResult(month="2026-09", state="missing", cut=1800, gap=1800),
            MonthResult(month="2026-10", state="short", cut=1800, arrived=1200, gap=600),
            MonthResult(month="2026-11", state="waiting"),
        ],
    )


def test_all_intents_have_an_option_and_an_answer():
    assert set(OPTIONS) == set(get_args(Intent))
    assert INSTRUCTIONS and all(OPTIONS.values())
    assert UNSURE_BELOW == 0.60
    for intent in OPTIONS:
        lines, opened = answer(intent, problem(), "en-IN")
        assert lines and all(text and "{" not in text for _, text in lines)
        assert opened == (intent == "write_letter")


def test_repeat_and_details_use_original_sentences():
    result = problem()
    lines = lines_for(result)
    assert answer("repeat", result, "en-IN") == (lines, False)
    for intent, keys in [
        ("which_months", ["missing", "short"]),
        ("how_much", ["missing_amount_one", "short"]),
        ("came_late", ["late_many"]),
    ]:
        assert answer(intent, result, "en-IN") == ([(key, dict(lines)[key]) for key in keys], False)


def test_what_now_only_names_affected_months():
    assert answer("what_now", problem(), "en-IN") == (
        [("answer_what_now", say("en-IN", "answer_what_now", months="September and October"))],
        False,
    )


def test_answer_language_does_not_change_result():
    result = problem()
    result.lang = "kn-IN"
    assert answer("repeat", result, "en-IN")[0] == lines_for(problem())
    assert result.lang == "kn-IN"


def test_repeat_confirm_amount_from_result_without_original_papers():
    target = Target(paper="payslip", paper_id="sep", field="pf_cut")
    result = CheckResult(
        verdict="needs_answer",
        questions=[Question(code="confirm_value", target=target)],
        months=[MonthResult(month="2026-09", state="unclear", cut=1700, payslip_id="sep")],
    )
    assert answer("repeat", result, "en-IN") == ([("ask_confirm_amount", "I read ₹1,700. Is that right?")], False)


def test_unknown_amount_never_means_nothing_is_missing():
    result = CheckResult(verdict="missing", months=[MonthResult(month="2026-09", state="missing")])
    lines, opened = answer("how_much", result, "en-IN")
    assert lines == [("answer_do_not_know", say("en-IN", "answer_do_not_know"))]
    assert not opened


@pytest.mark.parametrize("verdict", ["needs_answer", "cannot_tell"])
def test_unsettled_check_does_not_suggest_a_complaint(verdict: Verdict):
    result = CheckResult(verdict=verdict)
    assert answer("what_now", result, "en-IN")[0][0][0] == "answer_what_now_unclear"
    assert not answer("write_letter", result, "en-IN")[1]


def test_no_problem_and_unrelated_questions():
    result = CheckResult(verdict="all_arrived")
    for intent, key in [
        ("which_months", "answer_which_months_none"),
        ("how_much", "answer_how_much_none"),
        ("what_now", "answer_what_now_fine"),
        ("came_late", "answer_came_late_none"),
        ("write_letter", "answer_write_letter_none"),
        ("other", "answer_do_not_know"),
    ]:
        assert answer(intent, result, "en-IN") == ([(key, say("en-IN", key))], False)


def test_short_alone_can_open_a_letter():
    result = CheckResult(verdict="short", months=[problem().months[2]])
    assert answer("write_letter", result, "en-IN")[1]
    assert "October" in answer("what_now", result, "en-IN")[0][0][1]


@pytest.mark.parametrize(
    ("first", "second", "late", "key"),
    [
        ("2026-09-11", "2026-09-30", False, "answer_came_late_none"),
        ("2026-09-11", None, None, "answer_dates_unknown"),
        (None, "2026-10-01", True, "late_one"),
    ],
)
def test_lateness_depends_on_dates_even_for_a_short_month(
    first: str | None, second: str | None, late: bool | None, key: str
) -> None:
    papers = slips("08", "09")
    papers[0].pf_cut.confirmed = True
    result = check(ask(papers, book([row("2026-08", 400, first), row("2026-08", 500, second)])))
    august, september = result.months
    assert august.state == "short" and august.late is late
    assert september.state == "missing" and september.late is None
    [(actual, text)], opened = answer("came_late", result, "en-IN")
    assert actual == key and not opened
    if late:
        assert "August" in text and "1 October" in text


def test_the_answer_names_all_late_months_even_if_one_was_short() -> None:
    result = problem()
    result.months[2].late = True
    assert "August and October" in answer("came_late", result, "en-IN")[0][0][1]
