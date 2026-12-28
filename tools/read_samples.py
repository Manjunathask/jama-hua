"""Read the example papers with Sarvam and keep what it read, so the examples show real readings.

python -m tools.read_samples        shows how many pages are new and the cost
python -m tools.read_samples --yes  reads them
"""

import argparse
import asyncio
import json
from pathlib import Path

from app import config
from app.readers import to_passbook, to_payslip
from app.sarvam_api import Sarvam
from eval.run_eval import cached, read_new

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "public" / "samples"
CACHE = ROOT / "eval" / "out" / "samples"


async def main(yes: bool) -> None:
    index = json.loads((SAMPLES / "index.json").read_text(encoding="utf8"))
    jobs = {}
    for sample in index:
        for kind, files in (("payslip", sample["payslips"]), ("passbook", sample["passbook"])):
            for file in files:
                pictures = [(SAMPLES / file).read_bytes()]
                jobs[Path(file).stem] = (kind, pictures, cached(CACHE, Path(file).stem, pictures))
    await read_new(jobs, yes, lambda: Sarvam(api_key=config.load().api_key))
    for sample in index:
        raw = {
            name: json.loads(jobs[name][2].read_text(encoding="utf8"))
            for name in (Path(file).stem for file in sample["payslips"] + sample["passbook"])
        }
        *slips, book = raw
        readings = {
            "payslips": [to_payslip(raw[name], name).model_dump(mode="json") for name in slips],
            "passbook": to_passbook(raw[book], book, 1).model_dump(mode="json"),
        }
        path = SAMPLES / sample["readings"]
        path.write_text(json.dumps(readings, ensure_ascii=False, indent=2) + "\n", encoding="utf8", newline="\n")
        print("Kept", path.relative_to(ROOT))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true")
    asyncio.run(main(parser.parse_args().yes))
