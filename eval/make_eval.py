"""Build a deterministic set. Expected decisions are independent of the engine."""

import argparse
import json
from datetime import date
from pathlib import Path

from PIL import Image

from app.schemas import Box, Passbook, Payslip
from tools.make_samples import IMRAN, LAKSHMI, ON_TIME, SAMPLES, SAVITHA
from tools.papers import Book, Layout, Slip, as_photo, draw_passbook, draw_payslip, jpeg

BOOKS = [
    ("complete", Book(SAVITHA, ON_TIME), Layout(printed=False, pages=2)),
    ("mixed", SAMPLES[0][0], Layout(wage=False)),
    ("stopped", SAMPLES[1][0], Layout()),
    ("short", Book(LAKSHMI, ON_TIME, adjustments={9: -400}), Layout(wage=False)),
    ("early", Book(SAVITHA, {m: d for m, d in ON_TIME.items() if m <= 10}, date(2026, 12, 13)), Layout()),
    ("voluntary", Book(IMRAN, ON_TIME, adjustments={11: 300}), Layout(printed=False, wage=False)),
    ("no-total", Book(LAKSHMI, {m: d for m, d in ON_TIME.items() if m != 9}), Layout(total=False)),
    ("smudged", Book(SAVITHA, ON_TIME), Layout(smudge=8)),
]


def cases() -> list[dict]:
    result = []

    def add(name: str, book: str, worker: str, verdict: str, states: dict[int, str], year: int = 2026) -> None:
        months = {f"{year}-{m:02}": s for m, s in states.items()}
        result.append(
            dict(name=name, passbook=book, payslips=[f"{worker}-{m}" for m in months], verdict=verdict, months=months)
        )

    add("everything arrived", "complete", "savitha", "all_arrived", dict.fromkeys(range(4, 10), "arrived"))
    add("one late", "mixed", "savitha", "all_arrived", {7: "arrived", 8: "arrived_late"})
    add("one missing", "mixed", "savitha", "missing", {9: "missing", 10: "arrived"})
    add("stopped", "stopped", "imran", "missing", {7: "arrived", 8: "missing", 9: "missing", 10: "missing"})
    # Before it says less arrived, the app asks the person to confirm the amount on the payslip.
    add("short", "short", "lakshmi", "needs_answer", {8: "arrived", 9: "unsure", 10: "arrived"})
    add("too soon", "early", "savitha", "waiting", {10: "arrived", 11: "waiting"})
    add("wrong year", "complete", "savitha", "cannot_tell", {8: "not_covered"}, 2025)
    add("another person", "complete", "imran", "cannot_tell", {7: "unsure"})
    add("voluntary PF", "voluntary", "imran", "all_arrived", {4: "arrived", 5: "arrived", 6: "arrived", 11: "arrived"})
    add(
        "no total printed",
        "no-total",
        "lakshmi",
        "needs_answer",
        {4: "arrived", 5: "arrived", 6: "arrived", 7: "arrived", 9: "unsure"},
    )
    add("unreadable row", "smudged", "savitha", "cannot_tell", {8: "unsure"})
    add("mix", "mixed", "savitha", "missing", {7: "arrived", 8: "arrived_late", 9: "missing", 10: "arrived"})
    return result


def save(out: Path, pages: list[Image.Image], paper: Payslip | Passbook, seed: int | None) -> dict:
    data = paper.model_dump(mode="json")
    files = []
    for i, page in enumerate(pages, 1):
        if seed is not None:
            page, move = as_photo(page, seed + i)
            for fields in [data, *data.get("rows", [])]:
                for item in [fields, *fields.values()]:
                    if isinstance(item, dict) and item.get("box") and item["box"]["page"] == i:
                        item["box"] = move(Box(**item["box"])).model_dump()
        filename = f"{paper.id}-{i}.jpg"
        (out / filename).write_bytes(jpeg(page))
        files.append(filename)
    return dict(files=files, photo=seed is not None, reading=data)


def generate(out: Path, seed: int) -> None:
    out.mkdir(parents=True, exist_ok=True)
    slips = {}
    books = {}
    specs = [
        Slip(w, m, vpf=300 if w == IMRAN and m == 11 else 0)
        for w in (SAVITHA, IMRAN, LAKSHMI)
        for m in range(4, 11 if w == LAKSHMI else 12)
    ]
    specs.append(Slip(SAVITHA, 8, 2025))
    for i, spec in enumerate(specs):
        layout = "abcd"[i % 4]
        page, slip = draw_payslip(spec, layout)
        slips[slip.id] = save(out, [page], slip, seed + i if i % 8 >= 4 else None)
        slips[slip.id]["layout"] = layout
    for i, (name, facts, layout) in enumerate(BOOKS):
        pages, book = draw_passbook(facts, layout)
        book.id = name
        books[name] = save(out, pages, book, seed + 30 + i if i % 2 else None)
    truth = dict(payslips=slips, passbooks=books, cases=cases())
    (out / "truth.json").write_text(json.dumps(truth, indent=2), encoding="utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path("eval/out"))
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()
    generate(args.out, args.seed)
