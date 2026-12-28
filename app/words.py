"""Turn a check into short sentences in the worker's language."""

import json
import re
from collections.abc import Iterable
from datetime import date
from functools import cache
from pathlib import Path

from app.schemas import LANGS, MONTH_PATTERN, CheckRequest, CheckResult, Lang, Line, MonthResult, Question, Target
from app.signing import Signer

_STRINGS = Path(__file__).with_name("strings")
type Sentence = tuple[str, str]
type Papers = CheckRequest | tuple[str, str] | None


def amount(rupees: int) -> str:
    digits = str(abs(rupees))
    groups = [digits[-3:]]
    for end in range(len(digits) - 3, 0, -2):
        groups.append(digits[max(0, end - 2) : end])
    return ("-₹" if rupees < 0 else "₹") + ",".join(reversed(groups))


@cache
def _strings(lang: str) -> dict:
    if lang not in LANGS:
        return {}
    try:
        return json.loads((_STRINGS / f"{lang}.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def _lookup(lang: str, key: str) -> str | list[str]:
    strings = _strings(lang)
    return strings[key] if key in strings else _strings("en-IN")[key]


def say(lang: str, key: str, **values: object) -> str:
    template = _lookup(lang, key)
    if not isinstance(template, str):
        raise TypeError("Expected a sentence")
    return template.format(**values)


def _line(lang: str, key: str, **values: object) -> Sentence:
    return key, say(lang, key, **values)


def signed_lines(lines: Iterable[Sentence], lang: Lang, signer: Signer) -> list[Line]:
    return [Line(id=key, text=text, lang=lang, sig=signer.sign_line(text, lang)) for key, text in lines]


def month_name(lang: str, month: str, with_year: bool = False) -> str:
    year, number = month.split("-")
    name = _lookup(lang, "months")[int(number) - 1]
    return say(lang, "month_year", month=name, year=year) if with_year else name


def date_name(lang: str, day: date, with_year: bool = False) -> str:
    month = month_name(lang, day.isoformat()[:7], with_year)
    return say(lang, "day_month", day=day.day, month=month)


def spans_years(months: Iterable[MonthResult]) -> bool:
    return len({m.month[:4] for m in months if m.month}) > 1


def month_list(lang: str, months: list[str], *, with_year: bool | None = None) -> str:
    if with_year is None:
        with_year = len({month[:4] for month in months}) > 1
    names = [month_name(lang, month, with_year) for month in months]
    if len(names) < 2:
        return "".join(names)
    first = say(lang, "list_comma").join(names[:-1])
    return say(lang, "list_two", first=first, last=names[-1])


def _reading(result: CheckResult, papers: Papers, target: Target) -> str | int | None:
    if isinstance(papers, CheckRequest):
        if target.paper == "payslip":
            slip = next((p for p in papers.payslips if p.id == target.paper_id), None)
            if slip and target.field in {"wage_month", "pf_cut", "vpf_cut"}:
                return getattr(slip, target.field).value
        elif target.field == "employee_share" and target.paper_id == papers.passbook.id:
            if target.row is not None and 0 <= target.row < len(papers.passbook.rows):
                return papers.passbook.rows[target.row].employee_share.value
        return None

    # A repeat request carries only the signed result.
    for m in result.months:
        if target.paper == "payslip" and target.paper_id == m.payslip_id:
            if target.field == "wage_month":
                return m.month
            if target.field == "pf_cut":
                return m.cut
        if target.paper == "passbook" and target.field == "employee_share":
            for credit in m.credits:
                if credit.row == target.row:
                    return credit.amount
    return None


def _confirm(result: CheckResult, question: Question, papers: Papers) -> Sentence:
    target = question.target
    if not target:
        return _line(result.lang, "ask_read_amount")
    value = _reading(result, papers, target)
    if target.field in {"wage_month", "due_month"}:
        month = value or question.month
        if target.paper == "payslip" and isinstance(month, str) and re.fullmatch(MONTH_PATTERN, month):
            return _line(
                result.lang, "ask_confirm_month", month=month_name(result.lang, month, spans_years(result.months))
            )
        return _line(result.lang, "ask_read_month")
    if value == 0 and target.field == "pf_cut":
        return _line(result.lang, "ask_zero_cut")
    if isinstance(value, int):
        return _line(result.lang, "ask_confirm_amount", amount=amount(value))
    if target.paper == "passbook":
        return _line(result.lang, "ask_read_deposit")
    return _line(result.lang, "ask_read_vpf" if target.field == "vpf_cut" else "ask_read_amount")


def _question(result: CheckResult, question: Question, papers: Papers) -> Sentence:
    lang = result.lang
    key = f"ask_{question.code}"
    if question.code == "confirm_value":
        return _confirm(result, question, papers)
    if question.code in {"passbook_date", "all_pages"}:
        return _line(lang, key)
    if question.code == "look_for_row":
        if not question.month or not re.fullmatch(MONTH_PATTERN, question.month):
            return _line(lang, "ask_check_row")
        if any(m.month == question.month and m.arrived for m in result.months):
            key = "ask_another_row"
        return _line(lang, key, month=month_name(lang, question.month, spans_years(result.months)))
    if question.code == "same_employer":
        company, book = result.who.employer, result.passbook_employer
        if isinstance(papers, tuple):
            company, book = papers
        elif isinstance(papers, CheckRequest):
            company = company or papers.payslips[0].employer_name.value
            book = book or papers.passbook.establishment_name.value
        if company and company.strip() and book and book.strip():
            return _line(lang, key, payslip_company=company.strip(), passbook_company=book.strip())
        return _line(lang, "ask_same_company")
    if question.code == "vpf_inside" and isinstance(papers, CheckRequest):
        for slip in papers.payslips:
            if slip.id == question.payslip_id and slip.pf_cut.value is not None and slip.vpf_cut.value:
                return _line(lang, key, pf=amount(slip.pf_cut.value), vpf=amount(slip.vpf_cut.value))
    return _line(lang, "ask_vpf_again")


def late_line(lang: Lang, late: list[MonthResult], with_year: bool) -> Sentence:
    names = month_list(lang, [m.month for m in late if m.month], with_year=with_year)
    if len(late) == 1:
        last = max((c.credited_on for c in late[0].credits if c.credited_on), default=None)
        if last:
            return _line(lang, "late_one", month=names, date=date_name(lang, last, with_year))
    return _line(lang, "late_many", months=names)


def _differences(lang: Lang, groups: dict[str, list[MonthResult]], names: dict[str, str]) -> list[Sentence]:
    lines = []
    if missing := groups.get("missing"):
        lines.append(_line(lang, "missing", months=names["missing"]))
        cuts = [m.cut for m in missing if m.cut and m.cut > 0]
        if len(cuts) == len(missing):
            key = "missing_amount_one" if len(missing) == 1 else "missing_amount_many"
            lines.append(_line(lang, key, amount=amount(sum(cuts))))
    if short := groups.get("short"):
        gap = sum(m.gap or (m.cut or 0) - m.arrived for m in short)
        if gap > 0:
            lines.append(_line(lang, "short", months=names["short"], amount=amount(gap)))
    return lines


def _month_lines(result: CheckResult) -> list[Sentence]:
    lang = result.lang
    with_year = spans_years(result.months)
    groups: dict[str, list[MonthResult]] = {}
    waiting: dict[date, list[str]] = {}
    for m in result.months:
        if m.month:
            groups.setdefault(m.state, []).append(m)
            if m.state == "waiting" and m.show_by:
                waiting.setdefault(m.show_by, []).append(m.month)

    names = {
        state: month_list(lang, [m.month for m in group if m.month], with_year=with_year)
        for state, group in groups.items()
    }
    lines = []
    if result.verdict == "all_arrived":
        lines.append(_line(lang, "all_arrived"))
    elif "arrived" in groups:
        lines.append(_line(lang, "arrived", months=names["arrived"]))
    if "arrived_late" in groups:
        lines.append(late_line(lang, groups["arrived_late"], with_year))
    if result.verdict == "all_arrived":
        return lines

    lines.extend(_differences(lang, groups, names))
    for day, months in waiting.items():
        lines.append(
            _line(
                lang,
                "waiting",
                months=month_list(lang, months, with_year=with_year),
                date=date_name(lang, day, with_year),
            )
        )
    for key in ("excess", "not_covered", "no_cut"):
        if key in groups:
            lines.append(_line(lang, key, months=names[key]))
    conflicts = dict.fromkeys(m.month for m in groups.get("unclear", []) if m.month and m.cut is not None)
    for month in conflicts:
        lines.append(_line(lang, "conflicting_slips", month=month_name(lang, month, with_year)))
    return lines


def lines_for(result: CheckResult, papers: Papers = None) -> list[Sentence]:
    """Pass the original request for questions about individual readings."""
    lang = result.lang
    if result.verdict == "cannot_tell":
        lines = [_line(lang, key) for key in ["cannot_tell", *result.reasons]]
        if result.reasons == ["month_label_unclear"] and result.questions:
            target = result.questions[0].target
            if target and target.paper == "passbook" and target.field in {"wage_month", "due_month"}:
                lines.append(_question(result, result.questions[0], papers))
        return lines
    if result.questions:
        return [_question(result, result.questions[0], papers)]
    if result.verdict == "nothing_to_check":
        return [_line(lang, "nothing_to_check")]
    if result.verdict not in {"missing", "short"}:
        return _month_lines(result)

    lines = []
    count = result.totals.months_checked
    if count:
        lines.append(_line(lang, "checked_one" if count == 1 else "checked_many", count=count))
    lines.extend(_month_lines(result))
    adverse = [m for m in result.months if m.month and m.state in {"missing", "short"}]
    if adverse:
        fresh = any(m.proof == "your_date" for m in adverse)
        lines.append(_line(lang, "get_fresh_passbook" if fresh else "may_be_delay"))
        lines.append(_line(lang, "offer_letter"))
    return lines
