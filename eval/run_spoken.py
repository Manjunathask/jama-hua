"""Are amounts, months and dates spoken the way they are written?

Speaks sentences of First Salary, listens to them again, and compares the numbers.

    python -m eval.run_spoken --yes [en-IN|hi-IN|kn-IN]    asks Bulbul and Saaras, for about a rupee
"""

import argparse
import asyncio
import re
import sys

from app import config, first
from app.hearing import spoken_numbers
from app.sarvam_api import Sarvam
from app.words_first import LANGUAGES, sentence, words

VALUES = {
    "answer.left": {"left": "₹22,000", "comes_in": "₹50,000", "out": "₹28,000"},
    "step.safety": {"target": "₹84,000"},
    "step.free": {"amount": "₹96,000"},
    "step.safety.why": {"months": "3", "have": "₹1,20,500", "short": "₹63,500"},
    "step.card.why": {"rate": "3.75", "cost": "₹1,312"},
    "answer.afford.yes": {"free": "₹96,000", "after": "₹56,000"},
    "spend.answer.total": {"amount": "₹10,140", "what": "Swiggy", "when": ""},
    "tax.say": {"tax": "₹1,02,400"},
    "card.savings_account.text": {"savings_rate": "2.5", "price_rise": "6.17"},
    "card.deposit_insurance.text": {"insured": "₹5,00,000"},
    "answer.distress": {},
    "answer.scheme": {},
}


def amounts(text: str) -> set[float]:
    """Numbers, with "1.5 lakh" and "50 thousand" written out."""
    found = set()
    for number in spoken_numbers(text):
        after = re.search(rf"{re.escape(f'{number:g}')}\\s*(lakh|लाख|ಲಕ್ಷ|thousand|hazaar|हजार|हज़ार|ಸಾವಿರ)", text)
        found.add(number * ({"l": 1e5, "ल": 1e5, "ಲ": 1e5}.get(after[1][0], 1e3) if after else 1))
    return found


async def main(languages: list[str]) -> None:
    sarvam = Sarvam(api_key=config.load().api_key)
    at_once = asyncio.Semaphore(4)

    async def one(lang: str, key: str) -> tuple[str, str, str]:
        text = sentence(key, VALUES[key], lang)
        async with at_once:
            sound = await sarvam.speak(text, lang, first.VOICE[lang])
            heard = await sarvam.client.speech_to_text.transcribe(
                file=("v.mp3", sound, "audio/mpeg"), language_code=lang, model="saaras:v4", mode="transcribe"
            )
        return lang, text, heard.transcript

    replies = await asyncio.gather(*(one(lang, key) for lang in languages for key in VALUES))
    right = 0
    for lang, text, heard in replies:
        missing = amounts(text) - amounts(heard)
        right += not missing
        if missing:
            print(f"  {lang} {missing}\n      written: {text}\n      heard:   {heard}")
    print(f"{right} of {len(replies)} sentences come back with every number")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true", required=True)
    parser.add_argument("lang", nargs="?", choices=LANGUAGES)
    options = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    written = [lang for lang in LANGUAGES if lang == "en-IN" or words(lang) != words("en-IN")]
    asyncio.run(main([options.lang] if options.lang else written))
