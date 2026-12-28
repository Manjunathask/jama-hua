"""Score cached or explicitly authorised readings."""

import argparse
import asyncio
import hashlib
import json
import os
from pathlib import Path

from app.engine import check
from app.readers import to_passbook, to_payslip
from app.sarvam_api import Sarvam
from app.schemas import CheckRequest, Passbook, Payslip


def select(truth: dict, what: str, limit: int | None) -> tuple[dict, list]:
    papers = {}
    cases = truth["cases"][:limit] if what == "cases" else []
    for group in ("payslips", "passbooks"):
        ids = list(truth[group])[:limit] if what == group else []
        for case in cases:
            ids.extend(case["payslips"] if group == "payslips" else [case["passbook"]])
        for key in ids:
            papers[key] = (group[:-1], truth[group][key])
    return papers, cases


async def read(service: Sarvam, kind: str, pictures: list[bytes]) -> dict:
    try:
        job = await service.start_reading(kind, pictures, "en-IN")
        async with asyncio.timeout(180):
            while (reply := await service.get_reading(job)) is None:
                await asyncio.sleep(2)
        return reply
    except Exception:
        raise SystemExit("Could not read the paper. Completed replies are cached.") from None


def count(fields: dict, key: str, expected: object, actual: object) -> None:
    if expected is None and actual is None:
        return
    counts = fields.setdefault(key, dict(right=0, wrong=0, not_found=0))
    counts["not_found" if actual is None else "right" if actual == expected else "wrong"] += 1


def compare(fields: dict, prefix: str, expected: dict, actual: dict) -> None:
    for key in expected.keys() | actual.keys():
        if key == "kind":
            count(fields, prefix + key, expected.get(key), actual.get(key))
        elif key != "box" and isinstance(expected.get(key, actual.get(key)), dict):
            count(fields, prefix + key, expected.get(key, {}).get("value"), actual.get(key, {}).get("value"))


def score_paper(fields: dict, kind: str, expected: dict, paper: Payslip | Passbook) -> None:
    actual = paper.model_dump(mode="json")
    compare(fields, kind + ".", expected, actual)
    remaining = actual.get("rows", [])
    # Align by any surviving date so a skipped line does not shift later rows.
    for row in expected.get("rows", []):

        def rank(candidate: dict, ref: dict = row) -> int:
            dates = sum(
                bool(ref[k]["value"] and ref[k]["value"] == candidate[k]["value"])
                for k in ("wage_month", "due_month", "credited_on")
            )
            if ref["kind"] == "contribution":
                return dates
            return int(candidate["kind"] == ref["kind"]) * (
                1 + int(ref["employee_share"]["value"] == candidate["employee_share"]["value"])
            )

        match = max(remaining, key=rank, default=None)
        if match and rank(match):
            remaining.remove(match)
        else:
            match = {}
        compare(fields, "row.", row, match)
    for extra in remaining:
        compare(fields, "row.", {}, extra)


def score_cases(cases: list, papers: dict) -> dict:
    scores = dict(cases=len(cases), right_verdicts=0, declined=0, missed_missing=0, false_missing_or_short=0)
    states = {}
    for case in cases:
        request = CheckRequest(payslips=[papers[k] for k in case["payslips"]], passbook=papers[case["passbook"]])
        result = check(request)
        scores["right_verdicts"] += result.verdict == case["verdict"]
        scores["declined"] += result.verdict in ("cannot_tell", "needs_answer")
        actual = {m.month: m.state for m in result.months}
        for month, state in case["months"].items():
            count(states, "months", state, actual.get(month))
            scores["missed_missing"] += state == "missing" and actual.get(month) != "missing"
        problems = ("missing", "short")
        scores["false_missing_or_short"] += sum(
            m.state in problems and case["months"].get(m.month) not in problems for m in result.months
        )
    return scores | states


def display(report: dict) -> None:
    print("Pages read (including cached)", report["pages"])
    print(f"{'Field':34} {'Right':>6} {'Wrong':>6} {'Not found':>10}")
    for name, c in sorted(report["fields"].items()):
        print(f"{name:34} {c['right']:6} {c['wrong']:6} {c['not_found']:10}")
    if report["cases"]:
        print(f"Right verdicts {report['right_verdicts']} of {report['cases']}")
        print("Month states", report["months"])
        print("Declined", report["declined"])
        print("Missing months missed", report["missed_missing"])
        print("Said money was missing or short when it was not", report["false_missing_or_short"])


async def run(folder: Path, what: str, limit: int | None, yes: bool) -> dict:
    truth = json.loads((folder / "truth.json").read_text(encoding="utf8"))
    papers, cases = select(truth, what, limit)
    cache = folder / "raw"
    jobs = {}
    cost = pages = 0
    for key, (_, item) in papers.items():
        pictures = [(folder / f).read_bytes() for f in item["files"]]
        digest = hashlib.sha256(b"".join(pictures)).hexdigest()[:20]
        path = cache / f"{key}-{digest}.json"
        jobs[key] = (pictures, path)
        pages += len(pictures)
        if not path.exists():
            cost += len(pictures)
    print(f"{cost} new pages at Rs. 1 per page. Cost Rs. {cost}.", flush=True)
    if cost:
        if not yes:
            raise SystemExit("Pass --yes to authorise live reading.")
        key_value = os.environ.get("SARVAM_API_KEY")
        if not key_value:
            raise SystemExit("SARVAM_API_KEY is not set.")
        service = Sarvam(api_key=key_value)
        cache.mkdir(exist_ok=True)
    fields = {}
    readings = {}
    for key, (kind, item) in papers.items():
        pictures, path = jobs[key]
        if path.exists():
            raw = json.loads(path.read_text(encoding="utf8"))
        else:
            raw = await read(service, kind, pictures)
            path.write_text(json.dumps(raw), encoding="utf8")
        paper = to_payslip(raw, key) if kind == "payslip" else to_passbook(raw, key, len(pictures))
        score_paper(fields, kind, item["reading"], paper)
        readings[key] = paper
    report = dict(pages=pages, fields=fields) | score_cases(cases, readings)
    (folder / "report.json").write_text(json.dumps(report, indent=2, sort_keys=True), encoding="utf8")
    display(report)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--set", type=Path, default=Path("eval/out"))
    parser.add_argument("--limit", type=int)
    parser.add_argument("--what", choices=("payslips", "passbooks", "cases"), default="cases")
    parser.add_argument("--yes", action="store_true")
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")
    asyncio.run(run(args.set, args.what, args.limit, args.yes))
