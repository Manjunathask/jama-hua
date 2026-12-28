import json
from datetime import date
from pathlib import Path

import pytest

from app import words
from app.engine import check
from app.schemas import LANGS, CheckResult, Credit, MonthResult, Question, Target, Totals
from app.signing import Signer, secret_from
from app.words import amount, date_name, lines_for, month_list, month_name, say, signed_lines
from tests.build import ask, book, row, slip


@pytest.mark.parametrize(
    "value,expected",
    [(0, "₹0"), (42, "₹42"), (500, "₹500"), (1800, "₹1,800"), (123456, "₹1,23,456"), (123456789, "₹12,34,56,789")],
)
def test_amount(value: int, expected: str):
    assert amount(value) == expected


def test_names_and_lists():
    assert date_name("en-IN", date(2026, 10, 12)) == "12 October"
    assert month_name("en-IN", "2026-08") == "August"
    assert month_name("en-IN", "2026-08", True) == "August 2026"
    assert month_list("en-IN", []) == ""
    assert month_list("en-IN", ["2026-07", "2026-08", "2026-09"]) == "July, August and September"
    assert month_list("en-IN", ["2026-12", "2027-01"]) == "December 2026 and January 2027"


def test_missing_file_missing_key_and_local_list_format(monkeypatch: pytest.MonkeyPatch):
    reads = []
    read = Path.read_text

    def translation(path: Path, encoding: str) -> str:
        reads.append(path.name)
        if path.stem == "kn-IN":
            raise FileNotFoundError
        if path.stem == "hi-IN":
            return json.dumps({"list_two": "{first} और {last}", "list_comma": " / "})
        return read(path, encoding=encoding)

    words._strings.cache_clear()
    monkeypatch.setattr(Path, "read_text", translation)
    try:
        assert say("kn-IN", "checked_one") == say("hi-IN", "checked_one") == "I checked one month."
        assert say("kn-IN", "checked_many", count=3) == "I checked 3 months."
        assert month_list("hi-IN", ["2026-07", "2026-08", "2026-09"]) == "July / August और September"
        assert sorted(reads) == ["en-IN.json", "hi-IN.json", "kn-IN.json"]
    finally:
        words._strings.cache_clear()


def test_mixed_result_in_spoken_order():
    result = CheckResult(
        verdict="missing",
        totals=Totals(months_checked=5, gap=3500),
        months=[
            MonthResult(month="2026-02", state="not_covered"),
            MonthResult(month="2026-03", state="no_cut"),
            MonthResult(month="2026-04", state="missing", cut=1200, gap=1200),
            MonthResult(month="2026-05", state="excess", arrived=3000),
            MonthResult(month="2026-06", state="short", cut=1800, arrived=1300, gap=500, proof="your_date"),
            MonthResult(month="2026-07", state="arrived"),
            MonthResult(
                month="2026-08",
                state="arrived_late",
                credits=[
                    Credit(row=2, amount=900, credited_on=date(2026, 10, 12)),
                    Credit(row=1, amount=900, credited_on=date(2026, 9, 9)),
                ],
            ),
            MonthResult(month="2026-09", state="missing", cut=1800, gap=1800),
            MonthResult(month="2026-11", state="waiting", show_by=date(2026, 12, 30)),
        ],
    )
    lines = lines_for(result)
    assert [key for key, _ in lines] == [
        "checked_many",
        "arrived",
        "late_one",
        "missing",
        "missing_amount_many",
        "short",
        "waiting",
        "excess",
        "not_covered",
        "no_cut",
        "get_fresh_passbook",
        "offer_letter",
    ]
    text = dict(lines)
    assert text["checked_many"] == "I checked 5 months."
    assert text["late_one"] == "The money for August came late, on 12 October."
    assert "April and September" in text["missing"]
    assert "₹3,000" in text["missing_amount_many"]
    assert "₹500" in text["short"]
    assert "30 December" in text["waiting"]
    signer = Signer(secret_from(None))
    spoken = signed_lines(lines, result.lang, signer)
    assert [(line.id, line.text) for line in spoken] == lines
    assert all(line.lang == result.lang and signer.check_line(line.text, line.lang, line.sig) for line in spoken)


def test_years_apply_across_groups():
    result = CheckResult(
        verdict="missing",
        totals=Totals(months_checked=2),
        months=[MonthResult(month="2026-12", state="arrived"), MonthResult(month="2027-01", state="missing", cut=800)],
    )
    lines = dict(lines_for(result))
    assert "December 2026" in lines["arrived"]
    assert "January 2027" in lines["missing"]
    assert "₹800" in lines["missing_amount_one"]
    assert "may_be_delay" in lines


def test_one_short_month():
    result = CheckResult(
        verdict="short",
        totals=Totals(months_checked=1),
        months=[MonthResult(month="2026-10", state="short", cut=1000, arrived=800, gap=200)],
    )
    assert list(dict(lines_for(result))) == ["checked_one", "short", "may_be_delay", "offer_letter"]


def test_good_news_before_late_months():
    result = CheckResult(
        verdict="all_arrived",
        months=[MonthResult(month="2026-07", state="arrived_late"), MonthResult(month="2026-08", state="arrived_late")],
    )
    assert lines_for(result) == [
        ("all_arrived", "Good news. All of it has arrived."),
        ("late_many", "The money for July and August came late."),
    ]


def test_cannot_tell_only_gives_reasons():
    result = CheckResult(
        verdict="cannot_tell",
        reasons=["different_account", "different_person"],
        months=[MonthResult(month="2026-07", state="missing", cut=1800)],
    )
    assert list(dict(lines_for(result))) == ["cannot_tell", "different_account", "different_person"]


def test_only_first_question_with_values_from_its_paper():
    papers = ask(
        [slip("2026-06", 600, company="Moon Fig"), slip("2026-07", 1800, 500, id="jul", company="Moon Fig")],
        book([row("2026-07", 900, None)], company="Cloud Fig"),
    )
    for question, key, facts in [
        (Question(code="vpf_inside", payslip_id="jul"), "ask_vpf_inside", ["₹1,800", "₹500"]),
        (Question(code="look_for_row", month="2026-07"), "ask_look_for_row", ["July"]),
        (Question(code="passbook_date"), "ask_passbook_date", []),
        (Question(code="same_employer"), "ask_same_employer", ["Cloud Fig", "Moon Fig"]),
        (
            Question(code="confirm_value", target=Target(paper="payslip", paper_id="jul", field="wage_month")),
            "ask_confirm_month",
            ["July"],
        ),
        (
            Question(code="confirm_value", target=Target(paper="payslip", paper_id="jul", field="pf_cut")),
            "ask_confirm_amount",
            ["₹1,800"],
        ),
        (
            Question(
                code="confirm_value", target=Target(paper="passbook", paper_id="book", row=0, field="employee_share")
            ),
            "ask_confirm_amount",
            ["₹900"],
        ),
    ]:
        result = CheckResult(verdict="needs_answer", questions=[question, Question(code="passbook_date")])
        [(actual, text)] = lines_for(result, papers)
        assert actual == key
        assert all(fact in text for fact in facts)


def test_a_zero_cut_gets_its_own_question():
    result = CheckResult(
        verdict="partly_checked",
        months=[MonthResult(month=None, state="no_cut"), MonthResult(month="2026-12", state="waiting")],
    )
    assert lines_for(result) == []
    target = Target(paper="payslip", paper_id="jul", field="pf_cut")
    result = CheckResult(verdict="needs_answer", questions=[Question(code="confirm_value", target=target)])
    assert lines_for(result, ask([slip("2026-07", 0, id="jul")], book([]))) == [
        ("ask_zero_cut", "Your payslip seems to show no PF cut. Is that right?")
    ]
    assert lines_for(CheckResult(verdict="nothing_to_check")) == [
        ("nothing_to_check", say("en-IN", "nothing_to_check"))
    ]


@pytest.mark.parametrize(
    ("paper", "deposit", "key"),
    [
        (slip("2026-07", None), 1800, "ask_read_amount"),
        (slip(None, 1800), 1800, "ask_read_month"),
        (slip("2026-07", 1800), None, "ask_read_deposit"),
        (slip("2026-07", 0, cut_confidence=0.5), 1800, "ask_zero_cut"),
    ],
)
def test_unreadable_values_always_have_a_spoken_question(paper, deposit, key) -> None:
    request = ask([paper], book([row("2026-07", deposit, None)], total=1800))
    result = check(request)
    assert result.verdict == "needs_answer"
    for lang in LANGS:
        result.lang = lang
        assert lines_for(result, request) == [(key, say(lang, key))]
        assert lines_for(result)


def test_the_download_date_and_all_pages_come_before_another_line() -> None:
    paper = slip("2026-07", 1800)
    deposit = row("2026-07", 900, None)
    paper.pf_cut.confirmed = deposit.employee_share.confirmed = True
    request = ask([paper], book([deposit], printed=None, total=None))
    assert lines_for(check(request))[0][1] == "When was this passbook downloaded from EPFO?"
    request.answers.passbook_date = date(2026, 12, 20)
    assert lines_for(check(request))[0][1] == "Did you show me every page of this passbook?"
    request.answers.all_pages = True
    assert lines_for(check(request))[0][1] == "Is there another line for July?"


def test_a_month_left_out_is_explained_once() -> None:
    second = slip("2026-07", 2000, id="second")
    second.wage_month.confirmed = True
    request = ask([slip("2026-07", 1800), second], book([row("2026-07", 1800, None)]))
    [(key, text)] = lines_for(check(request))
    assert key == "conflicting_slips" and "July" in text


def test_a_repeat_can_ask_about_voluntary_pf_without_the_papers() -> None:
    request = ask([slip("2026-07", 1800, 300)], book([row("2026-07", 1800, None)]))
    assert lines_for(check(request))[0][0] == "ask_vpf_again"


def test_a_doubtful_due_month_gets_a_prompt_alongside_the_reason() -> None:
    deposit = row(None, 1800, None, due="2026-09")
    deposit.due_month.confidence = 0.6
    request = ask([slip("2026-08", 1800)], book([deposit]))
    assert [key for key, _ in lines_for(check(request), request)] == [
        "cannot_tell",
        "month_label_unclear",
        "ask_read_month",
    ]
