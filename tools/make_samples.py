import json
from datetime import date
from pathlib import Path

from tools.papers import Book, Slip, Worker, draw_passbook, draw_payslip, jpeg

SAVITHA = Worker("savitha", "Savitha R", "Suvarna Facility Services Pvt Ltd", "Office cleaner", 15000, 11)
IMRAN = Worker("imran", "Imran S", "Neelkamal Security Services", "Security guard", 13000, 12)
LAKSHMI = Worker("lakshmi", "Lakshmi N", "Kaveri Stitching Unit", "Tailor", 14000, 13)
ON_TIME = {m: date(2026, m + 1, d) for m, d in enumerate([12, 10, 13, 11, 14, 28, 12, 14], 4)}
SAMPLES = [
    (Book(SAVITHA, {m: d if m != 8 else date(2026, 10, 12) for m, d in ON_TIME.items() if m != 9}), 7, "a"),
    (Book(IMRAN, {m: d for m, d in ON_TIME.items() if m <= 7}), 7, "b"),
    (Book(LAKSHMI, ON_TIME), 8, "d"),
]


def main() -> None:
    root = Path("public/samples")
    index = []
    for facts, start, layout in SAMPLES:
        worker = facts.worker
        folder = root / worker.id
        folder.mkdir(parents=True, exist_ok=True)
        pages, book = draw_passbook(facts)
        (folder / f"{book.id}.jpg").write_bytes(jpeg(pages[0]))
        slips = []
        for month in range(start, 11):
            image, slip = draw_payslip(Slip(worker, month), layout)
            (folder / f"{slip.id}.jpg").write_bytes(jpeg(image))
            slips.append(slip.model_dump(mode="json"))
        readings = {"payslips": slips, "passbook": book.model_dump(mode="json")}
        (folder / "readings.json").write_text(json.dumps(readings, indent=2), encoding="utf8")
        index.append(
            dict(
                id=worker.id,
                payslips=[f"{worker.id}/{s['id']}.jpg" for s in slips],
                passbook=[f"{worker.id}/{book.id}.jpg"],
                readings=f"{worker.id}/readings.json",
            )
        )
    (root / "index.json").write_text(json.dumps(index, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
