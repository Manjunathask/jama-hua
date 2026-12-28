"""The shapes every part of Jama Hua? agrees on. The rules are in docs/pf/CONTRACT.md."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

CLEAR_AT = 0.80
MAX_PAYSLIPS = 6
MAX_PAGES = 3
MAX_NAME = 120
MAX_CODE = 64
MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"

LANGS = (
    "en-IN",
    "hi-IN",
    "kn-IN",
    "ta-IN",
    "te-IN",
    "ml-IN",
    "mr-IN",
    "bn-IN",
    "gu-IN",
    "pa-IN",
    "od-IN",
)
Lang = Literal[
    "en-IN",
    "hi-IN",
    "kn-IN",
    "ta-IN",
    "te-IN",
    "ml-IN",
    "mr-IN",
    "bn-IN",
    "gu-IN",
    "pa-IN",
    "od-IN",
]
Month = Annotated[str, StringConstraints(max_length=7)]  # "YYYY-MM"
Name = Annotated[str, StringConstraints(max_length=MAX_NAME)]
Code = Annotated[str, StringConstraints(max_length=MAX_CODE)]

T = TypeVar("T")


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- What was read from the papers -------------------------------------------------


class Box(Model):
    """A place on a page. Fractions of the upright picture, measured from its top left.

    A wide box is only the area that holds the value, such as a whole table.
    """

    page: int = Field(default=1, ge=1)
    x1: float = Field(ge=0, le=1)
    y1: float = Field(ge=0, le=1)
    x2: float = Field(ge=0, le=1)
    y2: float = Field(ge=0, le=1)
    wide: bool = False


class Read(Model, Generic[T]):
    """One value read from a paper."""

    value: T | None = None
    raw: Annotated[str, StringConstraints(max_length=200)] | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    confirmed: bool = False
    box: Box | None = None

    @property
    def clear(self) -> bool:
        return self.value is not None and (self.confirmed or self.confidence >= CLEAR_AT)


class Payslip(Model):
    id: Code
    employee_name: Read[Name] = Field(default_factory=Read)
    employer_name: Read[Name] = Field(default_factory=Read)
    uan: Read[Code] = Field(default_factory=Read)
    member_id: Read[Code] = Field(default_factory=Read)
    wage_month: Read[Month] = Field(default_factory=Read)
    pf_cut: Read[int] = Field(default_factory=Read)
    vpf_cut: Read[int] = Field(default_factory=Read)


RowKind = Literal["contribution", "interest", "withdrawal", "transfer", "opening", "total", "other"]


class PassbookRow(Model):
    kind: RowKind = "other"
    wage_month: Read[Month] = Field(default_factory=Read)
    due_month: Read[Month] = Field(default_factory=Read)
    credited_on: Read[date] = Field(default_factory=Read)
    employee_share: Read[int] = Field(default_factory=Read)
    employer_share: Read[int] = Field(default_factory=Read)
    pension_share: Read[int] = Field(default_factory=Read)
    box: Box | None = None


class Passbook(Model):
    id: Code
    pages: int = Field(default=1, ge=1, le=MAX_PAGES)
    member_name: Read[Name] = Field(default_factory=Read)
    establishment_name: Read[Name] = Field(default_factory=Read)
    uan: Read[Code] = Field(default_factory=Read)
    member_id: Read[Code] = Field(default_factory=Read)
    financial_year: Read[Code] = Field(default_factory=Read)  # "2026-2027"
    printed_on: Read[date] = Field(default_factory=Read)
    total_employee_share: Read[int] = Field(default_factory=Read)
    rows: list[PassbookRow] = Field(default_factory=list, max_length=60)


class PaperReply(Model):
    status: Literal["reading", "ready", "failed"]
    kind: Literal["payslip", "passbook"]
    payslip: Payslip | None = None
    passbook: Passbook | None = None
    error: str | None = None


# --- The check ---------------------------------------------------------------------


class Answers(Model):
    """What the person told us when the papers alone were not enough."""

    passbook_id: Code | None = None
    passbook_date: date | None = None
    date_unknown: bool = False
    all_pages: bool | None = None
    same_employer: bool | None = None
    vpf_inside: dict[str, bool] = Field(default_factory=dict)  # payslip id -> already inside PF
    looked: dict[Month, Literal["no_line", "line"]] = Field(default_factory=dict)


class CheckRequest(Model):
    payslips: list[Payslip] = Field(min_length=1, max_length=MAX_PAYSLIPS)
    passbook: Passbook
    answers: Answers = Field(default_factory=Answers)
    lang: Lang = "en-IN"


State = Literal[
    "arrived",
    "arrived_late",
    "excess",
    "short",
    "missing",
    "waiting",
    "not_covered",
    "unsure",
    "unclear",
    "no_cut",
]
Verdict = Literal[
    "cannot_tell",
    "needs_answer",
    "missing",
    "short",
    "waiting",
    "partly_checked",
    "nothing_to_check",
    "all_arrived",
]
Reason = Literal[
    "different_person",
    "two_jobs",
    "different_account",
    "different_employer",
    "month_label_unclear",
    "passbook_empty",
    "rows_do_not_add_up",
    "row_not_read",
    "pages_missing",
    "date_unknown",
    "wrong_year",
]
QuestionCode = Literal["confirm_value", "vpf_inside", "same_employer", "passbook_date", "all_pages", "look_for_row"]
Proof = Literal["between_deposits", "printed_date", "your_date"]


class Target(Model):
    """The value a question is about. The browser edits it in its own copy and checks again."""

    paper: Literal["payslip", "passbook"]
    paper_id: str
    row: int | None = None
    field: str


class Question(Model):
    code: QuestionCode
    target: Target | None = None
    payslip_id: str | None = None
    month: Month | None = None


class Credit(Model):
    row: int
    amount: int
    credited_on: date | None = None


class MonthResult(Model):
    month: Month | None
    state: State
    late: bool | None = None
    cut: int | None = None
    arrived: int = 0
    gap: int = 0
    credits: list[Credit] = Field(default_factory=list)
    payslip_id: str | None = None
    deadline: date | None = None
    show_by: date | None = None
    proof: Proof | None = None
    row_before: int | None = None
    row_after: int | None = None


class Totals(Model):
    months_checked: int = 0
    months_on_time: int = 0
    months_late: int = 0
    months_missing: int = 0
    months_short: int = 0
    gap: int = 0


class Who(Model):
    employee: str | None = None
    employer: str | None = None
    member_id: str | None = None
    uan_last4: str | None = None


class Line(Model):
    """One sentence to show and speak. `sig` lets the speech route trust it."""

    id: str
    text: str
    lang: Lang
    sig: str = ""


class CheckResult(Model):
    verdict: Verdict
    reasons: list[Reason] = Field(default_factory=list)
    questions: list[Question] = Field(default_factory=list)
    months: list[MonthResult] = Field(default_factory=list)
    totals: Totals = Field(default_factory=Totals)
    as_of: date | None = None
    as_of_source: Literal["passbook", "user", "none"] = "none"
    gaps_without_payslip: list[Month] = Field(default_factory=list)
    who: Who = Field(default_factory=Who)
    passbook_employer: str | None = None
    lang: Lang = "en-IN"


class CheckReply(Model):
    result: CheckResult
    lines: list[Line] = Field(default_factory=list)
    token: str


# --- Asking and writing ------------------------------------------------------------

Intent = Literal[
    "which_months",
    "how_much",
    "what_now",
    "why_missing",
    "are_you_sure",
    "came_late",
    "what_is_pf",
    "employer_share",
    "who_to_call",
    "get_passbook",
    "write_letter",
    "repeat",
    "other",
]


class AskReply(Model):
    heard: str
    intent: Intent
    confidence: float
    lines: list[Line]
    open_letter: bool = False


class NoteReply(Model):
    heard: str
    english: str
    sig: str


class LetterRequest(Model):
    token: str
    note: str = Field(default="", max_length=1200)
    note_sig: str = ""
    to: Literal["employer", "epfo"] = "employer"
    lang: Lang = "en-IN"


class LetterReply(Model):
    subject: str
    body: str
    native: list[Line] = Field(default_factory=list)


class SpeechRequest(Model):
    text: str = Field(min_length=1, max_length=600)
    lang: Lang
    sig: str
