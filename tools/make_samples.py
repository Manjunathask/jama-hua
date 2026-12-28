"""Draw the papers of the three made-up workers. tools.read_samples then reads them with Sarvam."""

import json
from collections.abc import Iterator
from datetime import date
from pathlib import Path

from PIL import Image

from app.schemas import Passbook, Payslip
from tools.papers import Book, Slip, Worker, draw_passbook, draw_payslip, jpeg

ROOT = Path(__file__).resolve().parent.parent / "public" / "samples"
SAVITHA = Worker("savitha", "Savitha R", "Suvarna Facility Services Pvt Ltd", "Office cleaner", 15000, 11)
IMRAN = Worker("imran", "Imran S", "Neelkamal Security Services", "Security guard", 13000, 12)
LAKSHMI = Worker("lakshmi", "Lakshmi N", "Kaveri Stitching Unit", "Tailor", 14000, 13)
ON_TIME = {m: date(2026, m + 1, d) for m, d in enumerate([12, 10, 13, 11, 14, 28, 12, 14], 4)}
SAMPLES = [
    (Book(SAVITHA, {m: d if m != 8 else date(2026, 10, 12) for m, d in ON_TIME.items() if m != 9}), 7, "a"),
    (Book(IMRAN, {m: d for m, d in ON_TIME.items() if m <= 7}), 7, "b"),
    (Book(LAKSHMI, ON_TIME), 8, "d"),
]


def papers() -> Iterator[tuple[str, list[tuple[Image.Image, Payslip | Passbook]]]]:
    """Each worker's payslips and then the passbook, with what is printed on them."""
    for facts, start, layout in SAMPLES:
        pages, book = draw_passbook(facts)
        slips = [draw_payslip(Slip(facts.worker, month), layout) for month in range(start, 11)]
        yield facts.worker.id, [*slips, (pages[0], book)]


def main() -> None:
    index = []
    for worker, drawn in papers():
        (ROOT / worker).mkdir(parents=True, exist_ok=True)
        for image, paper in drawn:
            (ROOT / worker / f"{paper.id}.jpg").write_bytes(jpeg(image))
        *slips, book = [f"{worker}/{paper.id}.jpg" for _, paper in drawn]
        index.append(dict(id=worker, payslips=slips, passbook=[book], readings=f"{worker}/readings.json"))
    (ROOT / "index.json").write_text(json.dumps(index, indent=2), encoding="utf8", newline="\n")


if __name__ == "__main__":
    main()
