"""Score cached or explicitly authorised readings."""

import argparse
import asyncio
import hashlib
import json
from collections.abc import Callable
from pathlib import Path

from app import config
from app.engine import check
from app.readers import to_passbook, to_payslip
from app.sarvam_api import Sarvam, SarvamProblem
from app.schemas import CheckRequest, CheckResult, Passbook, Payslip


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


def cached(folder: Path, name: str, pictures: list[bytes]) -> Path:
    """Where the reply for exactly these pictures is kept."""
    return folder / f"{name}-{hashlib.sha256(b''.join(pictures)).hexdigest()[:20]}.json"


async def read_new(jobs: dict[str, tuple[str, list[bytes], Path]], yes: bool, connect: Callable[[], Sarvam]) -> None:
    """Read the papers that have no cached reply yet, a few at a time."""
    new = [job for job in jobs.values() if not job[2].exists()]
    cost = sum(len(pictures) for _, pictures, _ in new)
    print(f"{cost} new pages at Rs. 1 per page. Cost Rs. {cost}.", flush=True)
    if not new:
        return
    if not yes:
        raise SystemExit("Pass --yes to authorise live reading.")
    service = connect()
    at_once = asyncio.Semaphore(6)

    async def read(kind: str, pictures: list[bytes], path: Path) -> bool:
        try:
            async with at_once, asyncio.timeout(180):
                job = await service.start_reading(kind, pictures)
                while (reply := await service.get_reading(job)) is None:
                    await asyncio.sleep(2)
        except (SarvamProblem, TimeoutError):
            return False
        # The reply also names private download links, which must not be kept.
        kept = {key: reply.get(key) for key in ("result", "annotations")}
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(kept, ensure_ascii=False, indent=1), encoding="utf8")
        return True

    failed = (await asyncio.gather(*(read(*job) for job in new))).count(False)
    if failed:
        raise SystemExit(f"Could not read {failed} papers. The other replies are cached.")


def count(fields: dict, key: str, expected: object, actual: object) -> None:
    if expected is None and actual is None:
        return
    counts = fields.setdefault(key, dict(right=0, wrong=0, not_found=0))
    counts["not_found" if actual is None else "right" if actual == expected else "wrong"] += 1


def compare(fields: dict, prefix: str, expected: dict, actual: dict) -> None:
    for key in expected.keys() | actual.keys():
        if key != "box" and isinstance(expected.get(key, actual.get(key)), dict):
            count(fields, prefix + key, expected.get(key, {}).get("value"), actual.get(key, {}).get("value"))


def score_paper(fields: dict, kind: str, expected: dict, paper: Payslip | Passbook) -> None:
    actual = paper.model_dump(mode="json")
    compare(fields, kind + ".", expected, actual)

    def deposits(reading: dict) -> list[dict]:
        return [row for row in reading.get("rows", []) if row["kind"] == "contribution"]

    # Align by any surviving date so a skipped line does not shift later rows.
    dates = ("wage_month", "due_month", "credited_on")
    remaining = deposits(actual)
    for row in deposits(expected):
        same = [sum(bool(row[k]["value"]) and row[k]["value"] == read[k]["value"] for k in dates) for read in remaining]
        match = remaining.pop(same.index(max(same))) if any(same) else {}
        compare(fields, "row.", row, match)
    for extra in remaining:
        compare(fields, "row.", {}, extra)


def ask_the_person(request: CheckRequest, printed: dict) -> tuple[CheckResult, int]:
    """Answer "is this right?" like someone with the payslip in hand: confirm the value, or correct it."""
    request = request.model_copy(deep=True)
    slips = {slip.id: slip for slip in request.payslips}
    taps = 0
    while True:
        result = check(request)
        target = next((q.target for q in result.questions if q.code == "confirm_value"), None)
        if not target or target.paper_id not in slips or taps == 10:
            return result, taps
        taps += 1
        value = printed[target.paper_id]["reading"][target.field]["value"]
        reading = getattr(slips[target.paper_id], target.field)
        reading.value, reading.confirmed = value, True


def score_cases(cases: list, papers: dict, printed: dict) -> dict:
    scores = dict(cases=len(cases), right_verdicts=0, confirmed_values=0)
    scores |= dict(declined=0, missed_missing=0, false_missing_or_short=0)
    states = {}
    for case in cases:
        request = CheckRequest(payslips=[papers[k] for k in case["payslips"]], passbook=papers[case["passbook"]])
        result, taps = ask_the_person(request, printed)
        scores["confirmed_values"] += taps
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
        print("Values the person was asked to confirm", report["confirmed_values"])
        print("Month states", report["months"])
        print("Declined", report["declined"])
        print("Missing months missed", report["missed_missing"])
        print("Said money was missing or short when it was not", report["false_missing_or_short"])


async def run(folder: Path, what: str, limit: int | None, yes: bool) -> dict:
    truth = json.loads((folder / "truth.json").read_text(encoding="utf8"))
    papers, cases = select(truth, what, limit)
    jobs = {}
    for key, (kind, item) in papers.items():
        pictures = [(folder / f).read_bytes() for f in item["files"]]
        jobs[key] = (kind, pictures, cached(folder / "raw", key, pictures))
    pages = sum(len(pictures) for _, pictures, _ in jobs.values())
    await read_new(jobs, yes, lambda: Sarvam(api_key=config.load().api_key))
    fields = {}
    readings = {}
    for key, (kind, item) in papers.items():
        _, pictures, path = jobs[key]
        raw = json.loads(path.read_text(encoding="utf8"))
        paper = to_payslip(raw, key) if kind == "payslip" else to_passbook(raw, key, len(pictures))
        score_paper(fields, kind, item["reading"], paper)
        readings[key] = paper
    report = dict(pages=pages, fields=fields) | score_cases(cases, readings, truth["payslips"])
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
