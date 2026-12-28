import json
from datetime import date
from pathlib import Path

import pytest

from app.engine import check
from app.readers import instructions_for, schema_for, to_passbook, to_payslip
from app.schemas import Box, Passbook, Payslip, Read
from tests.build import ask


def _load(name: str) -> dict:
    return json.loads((Path(__file__).parent / "raw" / f"{name}.json").read_text(encoding="utf8"))


def _reading(field: str, value: object) -> dict:
    return {"result": {field: value}, "annotations": {field: {"confidence": 0.95}}}


def test_extract_fields() -> None:
    slip = schema_for("payslip")["properties"]
    book = schema_for("passbook")["properties"]
    assert set(slip) == set(Payslip.model_fields) - {"id"}
    assert set(book) == set(Passbook.model_fields) - {"id", "pages"}
    assert slip["pf_cut"]["type"] == slip["vpf_cut"]["type"] == "number"
    assert book["total_employee_share"]["type"] == "number"
    assert book["rows"]["type"] == "array"
    columns = book["rows"]["items"]["properties"]
    assert set(columns) == set(_load("passbook")["result"]["rows"][0])
    for name in ("employee_share", "employer_share", "pension_share"):
        assert columns[name]["type"] == "number"
    for kind in ("payslip", "passbook"):
        assert "null" in instructions_for(kind)


def test_clean_slip() -> None:
    slip = to_payslip(_load("payslip"), "slip")
    assert slip.id == "slip"
    assert slip.employee_name.value == "Meera Nivara"
    assert slip.employer_name.value == "Cloudfern Courtyard Services Pvt Ltd"
    assert slip.member_id.value == "XXZZZ00000010000000002"
    assert slip.uan.value == "000000001234"
    assert slip.wage_month.value == "2026-08"
    assert slip.pf_cut == Read[int](
        value=1800, raw="1800", confidence=0.98, box=Box(page=1, x1=0.79, y1=0.51, x2=0.9, y2=0.533)
    )
    assert slip.vpf_cut == Read[int]()


def test_voluntary_amount_stays_separate() -> None:
    slip = to_payslip(_load("payslip_vpf"), "slip")
    assert slip.pf_cut.value == 1500
    assert slip.vpf_cut.value == 300
    assert slip.vpf_cut.clear


def test_book() -> None:
    book = to_passbook(_load("passbook"), "book", 1)
    assert book.id == "book"
    assert book.member_name.value == "Meera Nivara"
    assert book.establishment_name.value == "Cloudfern Courtyard Services Pvt Ltd"
    assert book.printed_on.value == date(2027, 5, 2)
    assert book.financial_year.value == "2026-2027"
    assert book.total_employee_share.value == 3600
    assert [r.kind for r in book.rows] == ["opening", "contribution", "contribution", "interest", "total"]
    row = book.rows[1]
    assert row.wage_month.value == "2026-08"
    assert row.due_month.value == "2026-09"
    assert row.credited_on.value == date(2026, 9, 12)
    assert row.employee_share.value == 1800
    assert row.employer_share.value == 550
    assert row.pension_share.value == 1250
    assert row.box == Box(page=1, x1=0.02, y1=0.464, x2=0.975, y2=0.487)


def test_two_pictures() -> None:
    book = to_passbook(_load("passbook_two_pages"), "book", 2)
    assert book.pages == 2
    assert [r.kind for r in book.rows] == [
        "opening",
        "contribution",
        "withdrawal",
        "contribution",
        "transfer",
        "interest",
        "total",
    ]
    assert [r.box.page for r in book.rows] == [1, 1, 1, 2, 2, 2, 2]
    assert book.rows[3].employee_share.box.page == 2
    assert book.printed_on.box.page == 2
    assert book.total_employee_share.box.page == 2


def test_messy_book() -> None:
    book = to_passbook(_load("messy"), "book", 1)
    assert book.establishment_name.value and not book.establishment_name.clear
    assert book.establishment_name.box is None
    assert book.uan == Read[str]()
    assert book.member_id.value == "XXZZZ00000010000000002"
    assert book.printed_on == Read[date]()
    assert book.total_employee_share == Read[int]()
    assert book.financial_year.value == "2026-2027"
    first, second = book.rows
    assert first.wage_month.value is None
    assert first.due_month.value == "2026-09"
    assert first.due_month.confidence == 0.91
    assert first.credited_on.value == date(2026, 9, 12)
    assert first.credited_on.confidence == 0
    assert first.employee_share.raw == "1,800.00"
    assert first.employee_share.value == 1800
    assert first.employee_share.confidence == 0.76
    assert first.employee_share.box == Box(page=1, x1=0.665, y1=0.4, x2=0.755, y2=0.423, wide=True)
    assert second.wage_month.value == "2026-09"
    assert second.employee_share.value == 1800
    assert second.employee_share.confidence == 0


@pytest.mark.parametrize("label", ["2026-08", "Aug-2026", "AUG 2026", "August-26", "08/2026", "08-2026", "082026"])
def test_month(label: str) -> None:
    read = to_payslip(_reading("wage_month", label), "slip").wage_month
    assert read == Read[str](value="2026-08", raw=label, confidence=0.95)


@pytest.mark.parametrize(
    ("label", "month"),
    [
        ("SEPTEMBER, 2026", "2026-09"),
        ("Sept 2026", "2026-09"),
        ("Sep'26", "2026-09"),
        ("1-Sep-2026", "2026-09"),
        ("Sep 30, 2026", "2026-09"),
        ("Month : 09 / 2026", None),
        ("For the month of September 2026", "2026-09"),
        ("01-09-2026 to 30-09-2026", "2026-09"),
        ("01/09/2026 - 30/09/2026", "2026-09"),
        ("26-08-2026 to 25-09-2026", None),
        ("Paid 05-10-2026 for Sep-2026", None),
        ("2026-2027", None),
        ("Septober 2026", None),
        ("12026", None),
    ],
)
def test_printed_month(label: str, month: str | None) -> None:
    """A label that names two months names none. Then we ask."""
    assert to_payslip(_reading("wage_month", label), "slip").wage_month.value == month


@pytest.mark.parametrize(
    "label", ["2026-08-12", "12-08-2026", "12/08/2026", "12.08.2026", "12-Aug-2026", "12-08-2026 11:42:10"]
)
def test_day_first(label: str) -> None:
    read = to_passbook(_reading("printed_on", label), "book", 1).printed_on
    assert read == Read[date](value=date(2026, 8, 12), raw=label, confidence=0.95)


@pytest.mark.parametrize(
    ("amount", "expected"),
    [
        ("1,800.00", 1800),
        (1800, 1800),
        ("₹1,800", 1800),
        ("1 800", 1800),
        ("1,23,456.50", 123457),
        (18.5, 19),
        ("₹ 18.49", 18),
        (0, 0),
        ("0.00", 0),
        (-1, None),
        ("₹-1,800", None),
        ("1,8", None),
        ("", None),
        ("unknown", None),
        (False, None),
        ("NaN", None),
        (None, None),
    ],
)
def test_money(amount: object, expected: int | None) -> None:
    read = to_payslip(_reading("pf_cut", amount), "slip").pf_cut
    assert read.value == expected
    assert read.confidence == (0.95 if expected is not None else 0)


@pytest.mark.parametrize(
    ("field", "label"),
    [
        ("wage_month", "2026-13"),
        ("wage_month", "08/09"),
        ("wage_month", "202608"),
        ("uan", "0000 0000"),
        ("uan", "0000 0000 00000"),
        ("member_id", "---"),
        ("printed_on", "30/02/2026"),
        ("printed_on", "12/31/2026"),
        ("printed_on", "11/12/26"),
        ("financial_year", "2026-28"),
        ("financial_year", "2026-2026"),
        ("financial_year", "2026"),
    ],
)
def test_unreadable(field: str, label: str) -> None:
    raw = _reading(field, label)
    paper = to_payslip(raw, "slip") if field in Payslip.model_fields else to_passbook(raw, "book", 1)
    read = getattr(paper, field)
    assert read.value is None and read.confidence == 0
    assert read.raw == label


def test_account_numbers() -> None:
    slip = to_payslip(_reading("uan", "0000 0000-1234"), "slip")
    assert slip.uan.value == "000000001234" and slip.uan.confidence == 0.95
    book = to_passbook(_reading("member_id", "xx/z 001"), "book", 1)
    assert book.member_id.value == "XXZ001" and book.member_id.confidence == 0.95


@pytest.mark.parametrize(
    ("detail", "transaction", "kind"),
    [
        ("Cont. For Due-Month 092025", "CR", "contribution"),
        ("Int. Updated", "CR", "interest"),
        ("OB", "CR", "opening"),
        ("Opening Balance", None, "opening"),
        ("Claim settled", "CR", "withdrawal"),
        ("Withdrawal", None, "withdrawal"),
        ("Adjustment", "DR", "withdrawal"),
        ("Transfer out", "DR", "transfer"),
        ("VDR", None, "transfer"),
        ("Total Contributions for the year", "CR", "total"),
        ("Closing Balance", None, "total"),
        ("Contribution For Due-Month 09-2025", "CR", "contribution"),
        ("Contributions For Due-Month 09-2025", "CR", "contribution"),
        ("Correction", "CR", "other"),
    ],
)
def test_row_labels(detail: str, transaction: str | None, kind: str) -> None:
    raw = {"result": {"rows": [{"particulars": detail, "type": transaction}]}}
    row = to_passbook(raw, "book", 1).rows[0]
    assert row.kind == kind
    assert row.due_month.value == ("2025-09" if kind == "contribution" else None)


def test_row_box_uses_exact_sources_on_one_page() -> None:
    raw = _load("passbook_two_pages")
    before = to_passbook(raw, "book", 2).rows[3].box
    sources = raw["annotations"]["rows"][3]["particulars"]["sources"]
    sources.extend(
        [
            {"filename": "page-1.jpg", "bbox_norm": [0, 0, 1, 1]},
            {"filename": "page-2.jpg", "region_norm": [-0.1, 0.1, 1.2, 0.2]},
            {"filename": "page-2.jpg", "bbox_norm": [-0.1, before.y1, 0.5, before.y2]},
        ]
    )
    row = to_passbook(raw, "book", 2).rows[3]
    assert row.box == Box(page=2, x1=0, y1=before.y1, x2=before.x2, y2=before.y2)


def test_what_sarvam_really_sends() -> None:
    """A real reply gives every row the box of the whole table. That once looked like one line read many times."""
    book = to_passbook(_load("live_passbook"), "book", 1)
    slip = to_payslip(_load("live_payslip"), "slip")
    assert len(book.rows) == 7
    assert len({row.box.model_dump_json() for row in book.rows}) == 1 and book.rows[0].box.wide
    assert slip.pf_cut.box and not slip.pf_cut.box.wide
    assert (slip.wage_month.value, slip.wage_month.raw) == ("2026-09", "Sep-2026")
    assert book.printed_on.value == date(2026, 12, 20)
    result = check(ask([slip], book))
    assert (result.verdict, result.reasons, result.questions) == ("missing", [], [])
    assert (result.months[0].row_before, result.months[0].row_after) == (4, 5)


@pytest.mark.parametrize("bad", [None, False, [], {"detail": "unknown"}, float("nan"), "??"])
def test_malformed_input(bad: object) -> None:
    raw = {
        "result": {"rows": [bad, {"employee_share": bad}], "pf_cut": bad},
        "annotations": {"rows": [bad, {"employee_share": {"sources": [bad], "confidence": bad}}], "pf_cut": bad},
    }
    assert to_payslip(raw, "slip").pf_cut.value is None
    book = to_passbook(raw, "book", 1)
    assert len(book.rows) == 2
    assert all(row.box is None and row.employee_share.value is None for row in book.rows)
    assert to_passbook({"result": bad, "annotations": bad}, "book", 1).rows == []


def test_no_partial_table_at_row_limit() -> None:
    row = {"particulars": "Cont.", "employee_share": 1500}
    assert len(to_passbook({"result": {"rows": [row] * 60}}, "book", 1).rows) == 60
    assert not to_passbook({"result": {"rows": [row] * 61}}, "book", 1).rows


@pytest.mark.parametrize("bad", [1.25, float("nan"), float("inf"), -1, "\ud800", "\0"])
def test_bad_identity_values(bad: object) -> None:
    for key in ("employee_name", "employer_name", "uan", "member_id"):
        field = getattr(to_payslip(_reading(key, bad), "slip"), key)
        assert (field.value, field.confidence, field.box) == (None, 0, None)


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("Due-Month 092025 (Supplementary)", "2025-09"),
        ("Due Month: Aug-2026.", "2026-08"),
        ("Due-Month 2026-08-12", None),
        ("Due-Month 139999", None),
    ],
)
def test_due_month_in_particulars(label: str, expected: str | None) -> None:
    raw = {"result": {"rows": [{"particulars": f"Cont. For {label}"}]}}
    row = to_passbook(raw, "book", 1).rows[0]
    assert row.due_month.value == expected


@pytest.mark.parametrize(("field", "line"), [(3600, 3800), (3800, 3600), (None, 3800)])
def test_a_second_reading_cannot_hide_a_wrong_total(field: int | None, line: int) -> None:
    raw = _load("passbook")
    raw["result"]["total_employee_share"] = field
    raw["result"]["rows"][-1]["employee_share"] = line
    book = to_passbook(raw, "book", 1)
    assert book.total_employee_share.value == 3800
    paper = to_payslip(_load("payslip"), "slip")
    assert check(ask([paper], book)).reasons == ["rows_do_not_add_up"]


def test_a_closing_balance_is_not_a_contribution_total() -> None:
    raw = _load("passbook")
    raw["result"]["total_employee_share"] = None
    raw["result"]["rows"][-1]["particulars"] = "Closing Balance"
    book = to_passbook(raw, "book", 1)
    assert book.rows[-1].kind == "total"
    assert book.total_employee_share.value is None


def test_an_unreadable_due_month_cannot_be_ignored_even_with_a_wage_month() -> None:
    raw = _load("passbook")
    raw["result"]["rows"][1]["particulars"] = "Cont. For Due-Month 0?-2026"
    book = to_passbook(raw, "book", 1)
    assert book.rows[1].wage_month.clear
    paper = to_payslip(_load("payslip"), "slip")
    assert check(ask([paper], book)).reasons == ["month_label_unclear"]
