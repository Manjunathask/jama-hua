"""Draw fictional payroll records and record the ink bounds as we print."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from functools import cache
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from app.schemas import Box, Passbook, PassbookRow, Payslip, Read

NOTICE = "SAMPLE - MADE UP - NOT A REAL DOCUMENT"
INK = "#212e3b"
BLUE = "#194967"
RULE = "#9aabb5"
PALE = "#eaf1f5"


@dataclass(frozen=True)
class Worker:
    id: str
    name: str
    company: str
    job: str
    wages: int
    number: int

    # Made-up numbers with the mix of digits a real one has. No PF office is called XX.
    @property
    def uan(self) -> str:
        return f"99{self.number * 7654321987 % 10**10:010}"

    @property
    def member(self) -> str:
        return f"XXBNG{self.number * 48271 % 10**7:07}000{self.number * 1373 % 10**7:07}"

    @property
    def shares(self) -> tuple[int, int, int]:
        pf = self.wages * 12 // 100
        pension = (min(self.wages, 15000) * 833 + 5000) // 10000
        return pf, pf - pension, pension


@dataclass(frozen=True)
class Slip:
    worker: Worker
    month: int
    year: int = 2026
    vpf: int = 0


@dataclass(frozen=True)
class Book:
    worker: Worker
    credits: dict[int, date]
    printed: date = date(2026, 12, 20)
    adjustments: dict[int, int] | None = None


@dataclass(frozen=True)
class Layout:
    total: bool = True
    printed: bool = True
    wage: bool = True
    pages: int = 1
    smudge: int | None = None


@cache
def font(face: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        return ImageFont.truetype(f"C:/Windows/Fonts/{face}", size)
    except OSError:
        return ImageFont.load_default(size=size)


class Page:
    def __init__(self, height: int, number: int = 1, mono: bool = False) -> None:
        self.image = Image.new("RGB", (1240, height), "white")
        self.draw = ImageDraw.Draw(self.image)
        self.number = number
        self.mono = mono
        self.text(620, 37, NOTICE, 23, "m", True, "#913d36")
        self.text(620, height - 57, NOTICE, 39, "m", True, "#d6dade")

    def box(self, left: int, top: int, right: int, bottom: int) -> Box:
        h = self.image.height
        return Box(page=self.number, x1=left / 1240, y1=top / h, x2=right / 1240, y2=bottom / h)

    def text(
        self, x: int, y: int, s: str, size: int = 24, align: str = "l", bold: bool = False, color: str = INK
    ) -> Box:
        face = ("cour" if self.mono else "arial") + ("bd" if bold else "") + ".ttf"
        f = font("Nirmala.ttc" if not s.isascii() else face, size)
        anchor = align + "m"
        self.draw.text((x, y), s, font=f, anchor=anchor, fill=color)
        return self.box(*self.draw.textbbox((x, y), s, font=f, anchor=anchor))

    def value(
        self,
        x: int,
        y: int,
        value: str | int | date,
        raw: str | None = None,
        size: int = 24,
        align: str = "l",
        bold: bool = False,
        color: str = INK,
    ) -> Read:
        raw = raw or str(value)
        return Read(value=value, raw=raw, confidence=0.97, box=self.text(x, y, raw, size, align, bold, color))


def draw_payslip(facts: Slip, layout: str) -> tuple[Image.Image, Payslip]:
    w = facts.worker
    month = date(facts.year, facts.month, 1)
    key = month.strftime("%Y-%m")
    pf, employer, _ = w.shares
    mono = layout == "c"
    form = layout == "b"
    ytd = layout == "d"
    p = Page(932, mono=mono)
    slip = Payslip(id=f"{w.id}-{key}")
    if form:
        p.draw.rectangle((48, 74, 1192, 202), BLUE)
    color = "white" if form else INK
    center = layout == "a"
    slip.employer_name = p.value(
        620 if center else 70, 114, w.company, size=36, align="m" if center else "l", bold=True, color=color
    )
    p.text(70, 171, "SALARY SLIP" if not mono else "PAY STATEMENT", 25, bold=True, color=color)
    fmt = {"a": "%b-%Y", "b": "%B %Y", "c": "%m/%Y", "d": "%B %Y"}[layout]
    slip.wage_month = p.value(1168, 171, key, month.strftime(fmt), 27, "r", True, color)

    def line(y: int) -> None:
        if mono:
            p.text(62, y, "." * 93, 20)
        else:
            p.draw.line((50, y, 1190, y), RULE, 2)

    line(205)
    x = 680 if form else 70
    p.text(x, 253, "Employee", 21)
    slip.employee_name = p.value(x + 150, 253, w.name, bold=True)
    p.text(x, 305, "Designation", 21)
    p.text(x + 150, 305, w.job)
    x = 70 if form else 620
    p.text(x, 253, "UAN", 21)
    slip.uan = p.value(x + 141, 253, w.uan)
    p.text(x, 305, "Member ID", 21)
    slip.member_id = p.value(x + 141, 305, w.member, size=23)
    if not mono:
        p.draw.rectangle((50, 355, 1190, 412), PALE)
        p.draw.line((600, 355, 600, 715), RULE)
    else:
        line(345)
        line(413)
    amount = 986 if ytd else 1164
    for left, right, label in [(70, 570, "Earnings"), (625, amount, "Deductions")]:
        p.text(left, 383, label, bold=True)
        p.text(right, 383, "Rs.", 22, "r", True)
    if ytd:
        p.text(1164, 383, "YTD (Rs.)", 21, "r", True)
    for i, (label, value) in enumerate([("Basic + DA", w.wages), ("House rent allowance", 2400), ("Conveyance", 800)]):
        p.text(70, 453 + i * 52, label, 22)
        p.text(570, 453 + i * 52, f"{value:,.2f}", 22, "r")
    deductions = [
        (dict(a="PF", b="EPF", c="Provident Fund", d="Employee PF")[layout], pf),
        ("ESI", ((w.wages + 3200) * 75 + 9999) // 10000),
        ("Professional tax", 0),
    ]
    if facts.vpf:
        deductions.append(("Voluntary PF", facts.vpf))
    ytd_total = 0
    for i, (label, value) in enumerate(deductions):
        y = 453 + i * (41 if ytd else 52)
        p.text(625, y, label, 22)
        reading = p.value(amount, y, value, f"{value:,.2f}", 22, "r")
        if i == 0:
            slip.pf_cut = reading
        if i == 3:
            slip.vpf_cut = reading
        if ytd:
            # The voluntary deduction starts this month.
            cumulative = value if i == 3 else value * (facts.month - 3)
            ytd_total += cumulative
            p.text(1164, y, f"{cumulative:,.2f}", 22, "r")
    gross = w.wages + 3200
    total = sum(v for _, v in deductions)
    if ytd:
        p.text(625, 618, "Employer PF (info only)", 19, color=BLUE)
        p.text(amount, 618, f"{employer:,.2f}", 21, "r", color=BLUE)
        p.text(1164, 618, f"{employer * (facts.month - 3):,.2f}", 21, "r", color=BLUE)
    line(654)
    for left, right, label, value in [(70, 570, "Gross pay", gross), (625, amount, "Total", total)]:
        p.text(left, 685, label, 23, bold=True)
        p.text(right, 685, f"{value:,.2f}", 23, "r", True)
    line(715)
    if ytd:
        p.text(1164, 685, f"{ytd_total:,.2f}", 23, "r", True)
    p.text(1164, 758, f"Net pay     Rs. {gross - total:,.2f}", 27, "r", True)
    p.text(70, 814, "Payroll Department    /    Computer generated slip. No signature required.", 18)
    return p.image, slip


HEADINGS = [
    ("Wage", "Month", "वेतन माह"),
    ("Transaction", "Date", "तारीख"),
    ("Type", "", "मद"),
    ("Particulars", "", "जानकारी"),
    ("EPF", "Wages", "ईपीएफ वेतन"),
    ("EPS", "Wages", "ईपीएस वेतन"),
    ("Employee", "Share", "सदस्य अंश"),
    ("Employer", "Share", "कंपनी अंश"),
    ("Pension", "Contribution", "पेंशन अंश"),
]


def book_header(p: Page, w: Worker, b: Passbook, layout: Layout) -> None:
    p.draw.rectangle((40, 82, 1200, 167), BLUE)
    p.text(62, 124, "Member Passbook   /   पासबुक", 31, bold=True, color="white")
    p.text(928, 124, "Financial Year", 23, "r", color="white")
    year = p.value(1170, 124, "2026-2027", size=29, align="r", bold=True, color="white")
    p.text(55, 218, "Establishment ID", 21)
    p.text(293, 218, w.member[:15])
    p.text(55, 269, "Establishment Name", 21)
    company = p.value(293, 269, w.company, bold=True)
    p.text(55, 320, "Member ID", 21)
    member = p.value(293, 320, w.member)
    p.text(55, 371, "Member Name", 21)
    name = p.value(293, 371, w.name, bold=True)
    p.text(818, 371, "UAN", 21)
    uan = p.value(1176, 371, w.uan, align="r")
    if p.number == 1:
        b.financial_year, b.establishment_name, b.member_id, b.member_name, b.uan = year, company, member, name, uan
    p.text(42, 440, "Contribution details", 22, bold=True, color=BLUE)
    p.text(1196, 440, "Amounts in rupees", 19, "r")
    p.draw.rectangle((40, 470, 1200, 586), PALE)
    for i, (first, second, hindi) in enumerate(HEADINGS):
        if not i and not layout.wage:
            continue
        x = (EDGES[i] + EDGES[i + 1]) // 2
        if i == 1 and not layout.wage:
            x -= 50
        p.text(x, 500, first, 17, "m", True)
        p.text(x, 524, second, 17, "m", True)
        p.text(x, 558, hindi, 16, "m")


EDGES = [40, 140, 266, 325, 612, 714, 816, 941, 1060, 1200]


def draw_passbook(facts: Book, layout: Layout = Layout()) -> tuple[list[Image.Image], Passbook]:
    w = facts.worker
    b = Passbook(id=w.id + "-book", pages=layout.pages)
    pages = []
    totals = [0, 0, 0]
    opening = [12000, 3670, 8330]
    credits = sorted(facts.credits.items(), key=lambda item: item[1])
    for n in range(layout.pages):
        p = Page(1754, n + 1)
        pages.append(p.image)
        book_header(p, w, b, layout)
        y = 586
        entries = credits[len(credits) * n // layout.pages : len(credits) * (n + 1) // layout.pages]
        if n == 0:
            entries.insert(0, (0, None))
        if n == layout.pages - 1:
            if layout.total:
                entries.append((-1, None))
            entries.append((-2, None))
        for month, credited in entries:
            mid = y + 37
            row = PassbookRow(box=p.box(41, y + 1, 1199, y + 73))
            if credited:
                row.kind = "contribution"
                if layout.wage:
                    label = date(2026, month, 1).strftime("%b-%Y")
                    row.wage_month = p.value(90, mid, f"2026-{month:02}", label, 19, "m")
                row.credited_on = p.value(
                    203 if layout.wage else 153, mid, credited, credited.strftime("%d-%m-%Y"), 19, "m"
                )
                p.text(295, mid, "CR", 18, "m")
                raw = f"Cont. For Due-Month {month + 1:02}2026"
                row.due_month = p.value(468, mid, f"2026-{month + 1:02}", raw, 19, "m")
                for x in (703, 805):
                    p.text(x, mid, f"{w.wages:,}", 20, "r")
                shares = list(w.shares)
                shares[0] += (facts.adjustments or {}).get(month, 0)
                totals = [a + b for a, b in zip(totals, shares, strict=True)]
            else:
                p.draw.rectangle((40, y, 1200, y + 74), PALE)
                label = {0: "Opening Balance", -1: "Total Contributions for the year [2026]", -2: "Closing Balance"}[
                    month
                ]
                p.text(60, mid, label, 21, bold=True)
                row.kind = "opening" if month == 0 else "total"
                if month == 0:
                    shares = opening
                elif month == -1:
                    shares = totals
                else:
                    shares = [a + b for a, b in zip(opening, totals, strict=True)]
            row.employee_share, row.employer_share, row.pension_share = [
                p.value(x - 14, mid, v, f"{v:,}", 21, "r", month <= 0) for x, v in zip(EDGES[-3:], shares, strict=True)
            ]
            if month == -1:
                b.total_employee_share = row.employee_share
            if month == layout.smudge:
                area = (42, y + 2, 1198, y + 72)
                p.image.paste(p.image.crop(area).filter(ImageFilter.GaussianBlur(12)), area)
            else:
                b.rows.append(row)
            for x in EDGES:
                if (month > 0 or x == 40 or x >= 816) and (layout.wage or x != 140):
                    p.draw.line((x, y, x, y + 74), RULE)
            y += 74
        for x in EDGES:
            if layout.wage or x != 140:
                p.draw.line((x, 470, x, 586), RULE)
        for height in [470, *range(586, y + 1, 74)]:
            p.draw.line((40, height, 1200, height), RULE)
        p.draw.line((40, 1560, 1200, 1560), RULE)
        if layout.printed and n == layout.pages - 1:
            p.text(43, 1600, "Printed On :", 21)
            b.printed_on = p.value(171, 1600, facts.printed, facts.printed.strftime("%d-%m-%Y"), 21)
            p.text(290, 1600, "11:42:10", 21)
        p.text(1196, 1600, f"Page {n + 1} of {layout.pages}", 20, "r")
    return pages, b


def jpeg(image: Image.Image) -> bytes:
    for quality in (92, 85, 76, 65, 50):
        data = BytesIO()
        image.save(data, "JPEG", quality=quality, optimize=True, comment=NOTICE.encode())
        if data.tell() < 350000:
            return data.getvalue()
    raise ValueError("Sample too large")


def as_photo(image: Image.Image, seed: int, strength: float = 1) -> tuple[Image.Image, Callable[[Box], Box]]:
    rng = np.random.default_rng(seed)
    w, h = image.size
    angle = rng.choice([-1, 1]) * rng.uniform(0.012, 0.032) * strength
    scale = 1 - 0.09 * strength
    a, b = scale * np.cos(angle), scale * np.sin(angle)
    u, v = rng.uniform(-0.02, 0.02, 2) * strength
    matrix = np.array([[a, -b, 0.05 * strength * w], [b, a, 0.045 * strength * h], [u / w, v / h, 1]])
    inverse = np.linalg.inv(matrix)
    photo = image.transform(
        image.size,
        Image.Transform.PERSPECTIVE,
        (inverse / inverse[2, 2]).flatten()[:8],
        Image.Resampling.BICUBIC,
        fillcolor="#8a8176",
    )
    y, x = np.ogrid[:h, :w]
    shade = 0.04 + 0.09 * y / h + 0.19 * np.exp(-((x / w + 0.32 * y / h - 0.22) ** 2) / 0.033)
    noise = rng.normal(0, 3, (h, w))
    pixels = np.asarray(photo) * (1 - strength * shade[:, :, None]) + strength * noise[:, :, None]
    photo = Image.fromarray(pixels.clip(0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.62 * strength))

    def transform(box: Box) -> Box:
        corners = np.array([[x * w, y * h, 1] for x in (box.x1, box.x2) for y in (box.y1, box.y2)])
        projected = corners @ matrix.T
        xy = projected[:, :2] / projected[:, 2:] / [w, h]
        return Box(page=box.page, x1=xy[:, 0].min(), x2=xy[:, 0].max(), y1=xy[:, 1].min(), y2=xy[:, 1].max())

    return Image.open(BytesIO(jpeg(photo))).convert("RGB"), transform
