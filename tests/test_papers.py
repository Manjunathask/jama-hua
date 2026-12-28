import json
from pathlib import Path

import pytest
from PIL import Image

from app.engine import check
from app.schemas import Box, CheckRequest
from eval import run_eval
from tools.papers import NOTICE

ROOT = Path("public/samples")


def sample(worker: str) -> CheckRequest:
    return CheckRequest.model_validate_json((ROOT / worker / "readings.json").read_bytes())


@pytest.mark.parametrize(
    ("worker", "verdict", "states"),
    [
        ("savitha", "missing", ["arrived", "arrived_late", "missing", "arrived"]),
        ("imran", "missing", ["arrived", "missing", "missing", "missing"]),
        ("lakshmi", "all_arrived", ["arrived"] * 3),
    ],
)
def test_worker(worker: str, verdict: str, states: list[str]) -> None:
    request = sample(worker)
    result = check(request)
    assert result.verdict == verdict
    assert [(m.month, m.state) for m in result.months] == [
        (f"2026-{n:02}", s) for n, s in enumerate(states, 11 - len(states))
    ]
    for paper in [*request.payslips, request.passbook]:
        path = ROOT / worker / f"{paper.id}.jpg"
        assert path.stat().st_size < 350000
        with Image.open(path) as im:
            assert im.info["comment"] == NOTICE.encode()
            gray = im.convert("L")
            assert gray.crop((320, 20, 920, 55)).getextrema()[0] < 120
            assert gray.crop((100, im.height - 80, 1140, im.height - 30)).getextrema()[0] < 235
            data = paper.model_dump()
            for fields in [data, *data.get("rows", [])]:
                for item in [fields, *fields.values()]:
                    if not isinstance(item, dict):
                        continue
                    if item.get("value") is not None:
                        assert item["confidence"] == 0.97 and item["box"]
                    if item.get("box"):
                        b = Box(**item["box"])
                        assert b.page == 1 and b.x1 < b.x2 and b.y1 < b.y2
                        crop = gray.crop((b.x1 * im.width, b.y1 * im.height, b.x2 * im.width, b.y2 * im.height))
                        low, high = crop.getextrema()
                        assert high - low > 100


def reply(data: dict) -> dict:
    values = {k: v["raw"] for k, v in data.items() if isinstance(v, dict) and "raw" in v}
    if "kind" in data:
        values["particulars"] = values.pop("due_month") or ("Opening Balance" if data["kind"] == "opening" else "Total")
    annotations = {k: {"confidence": 0.97} for k in values}
    if "rows" in data:
        rows = [reply(row) for row in data["rows"]]
        values["rows"] = [r["result"] for r in rows]
        annotations["rows"] = [r["annotations"] for r in rows]
    return dict(result=values, annotations=annotations)


@pytest.mark.parametrize("drop", [False, True])
async def test_runner(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, drop: bool) -> None:
    request = sample("savitha")
    slips = request.payslips
    book = request.passbook
    case = dict(
        name="mix",
        passbook=book.id,
        payslips=[s.id for s in slips],
        verdict="missing",
        months={"2026-07": "arrived", "2026-08": "arrived_late", "2026-09": "missing", "2026-10": "arrived"},
    )
    truth = {"payslips": {}, "passbooks": {}, "cases": [case]}
    replies = {}
    for paper in [*slips, book]:
        data = paper.model_dump(mode="json")
        group = "passbooks" if paper == book else "payslips"
        truth[group][paper.id] = dict(files=[paper.id + ".jpg"], reading=data)
        (tmp_path / (paper.id + ".jpg")).write_bytes(paper.id.encode())
        replies[paper.id] = reply(data)
    if drop:
        for part in replies[book.id].values():
            part["rows"].pop(5)
    (tmp_path / "truth.json").write_text(json.dumps(truth), encoding="utf8")

    class Fake:
        def __init__(self, api_key: str) -> None:
            self.calls = 0

        async def start_reading(self, kind: str, pictures: list[bytes], lang: str) -> str:
            self.calls += 1
            return pictures[0].decode()

        async def get_reading(self, job_id: str) -> dict:
            return replies[job_id]

    monkeypatch.setattr(run_eval, "Sarvam", Fake)
    monkeypatch.setenv("SARVAM_API_KEY", "offline")
    report = await run_eval.run(tmp_path, "cases", None, True)
    assert report["pages"] == 5
    assert report["right_verdicts"] == int(not drop)
    assert report["declined"] == report["missed_missing"] == int(drop)
    assert report["false_missing_or_short"] == 0
    assert report["fields"]["row.employee_share"] == dict(right=10 - int(drop), wrong=0, not_found=int(drop))
    assert all(c["wrong"] == 0 for c in report["fields"].values())
    monkeypatch.delenv("SARVAM_API_KEY")
    assert await run_eval.run(tmp_path, "cases", None, False) == report
    case["months"]["2026-09"] = "arrived"
    readings = {p.id: p for p in [*slips, book]}
    assert run_eval.score_cases([case], readings)["false_missing_or_short"] == 1
