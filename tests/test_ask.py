from typing import get_args

import pytest

from app.ask import INSTRUCTIONS, OPTIONS, UNSURE_BELOW, answer
from app.schemas import CheckResult, Intent, MonthResult, Question, Target, Totals, Verdict
from app.words import lines_for, say


def problem() -> CheckResult:
    return CheckResult(
        verdict="missing",
        totals=Totals(months_checked=3, gap=2400),
        months=[
            MonthResult(month="2026-08", state="arrived_late"),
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
