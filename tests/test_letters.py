from datetime import date

import pytest

from app.letters import NothingToWrite, letter
from app.schemas import CheckResult, MonthResult, Who


def check_result() -> CheckResult:
    return CheckResult(
        verdict="missing",
        lang="kn-IN",
        who=Who(employee="Mira Q", employer="Moon Fig Services", member_id="DEMO-MEMBER", uan_last4="0400"),
        as_of=date(2026, 12, 20),
        months=[
            MonthResult(month="2026-07", state="arrived", cut=700),
            MonthResult(month="2026-08", state="arrived_late", cut=800),
            MonthResult(month="2026-09", state="missing", cut=1800),
            MonthResult(month="2026-10", state="short", cut=1500, arrived=500),
            MonthResult(month="2026-11", state="waiting", cut=1100),
        ],
    )


def test_employer_gets_only_affected_months_and_member_id():
    subject, paragraphs = letter(check_result(), "employer", "")
    assert "PF" in subject
    body = "\n".join(paragraphs)
    for fact in (
        "Mira Q",
        "Moon Fig Services",
        "DEMO-MEMBER",
        "20 December 2026",
        "please check",
        "challan",
        "ECR entry",
        "when will it be paid",
        "Thank you",
    ):
        assert fact in body
    assert all(word not in body for word in ("July", "August", "November", "UAN", "None"))
    assert any("September 2026" in p and "₹1,800" in p and "I could not find" in p for p in paragraphs)
    assert any("October 2026" in p and "₹1,500" in p and "₹500" in p for p in paragraphs)


def test_epfo_checks_with_employer_and_uses_last_four():
    result = check_result()
    result.who.member_id = None
    _, paragraphs = letter(result, "epfo")
    body = "\n".join(paragraphs)
    assert "EPFO" in body and "please check with my employer" in body
    assert "UAN ending 0400" in body
    assert "September 2026" in body and "₹500" in body


def test_unknown_details_and_no_date():
    result = check_result()
    result.who = Who()
    result.as_of = None
    _, paragraphs = letter(result, "employer")
    body = "\n".join(paragraphs)
    assert "[your name]" in body
    assert all(word not in body for word in ("UAN", "member ID", "None", "as of", "December"))


def test_date_from_worker_describes_when_they_got_the_passbook():
    result = check_result()
    result.as_of_source = "user"
    _, paragraphs = letter(result, "employer")
    assert "I got this copy of my passbook on 20 December 2026." in paragraphs


def test_note_is_isolated_and_cleaned():
    result = check_result()
    note = "I asked\x00 yesterday.\r\nSee HTTPS://test.invalid/a www.test.invalid test.invalid/b \u202ealso."
    subject, paragraphs = letter(result, "employer", note)
    paragraphs.remove("In my own words: I asked yesterday. See also.")
    assert (subject, paragraphs) == letter(result, "employer")
    assert letter(result, "employer", "\x00 https://test.invalid") == (subject, paragraphs)


def test_no_letter_without_a_missing_or_short_month():
    result = CheckResult(verdict="waiting", months=[MonthResult(month="2026-11", state="waiting")])
    with pytest.raises(NothingToWrite):
        letter(result, "employer", "Please check.")
