"""Eight Indian languages that the pages don't have: can someone still talk to the app in them?

Each language gets the same sentence about money, typed and spoken by a synthetic voice, and two
questions.

python -m eval.run_languages --yes [--app http://localhost:8000]    needs the server to be running
"""

import argparse
import asyncio
import base64
import sys

import httpx

from app import config
from app.sarvam_api import Sarvam

# 50,000 comes in, 25,000 goes out for rent and food, 1.5 lakh is lying in the bank.
RIGHT = {"comes_in": 50_000, "costs": 25_000, "in_savings": 150_000}
SAID = {
    "ta-IN": (
        "எனக்கு மாசம் ஐம்பதாயிரம் வருது. வாடகைக்கும் சாப்பாட்டுக்கும் இருபத்தஞ்சாயிரம் போகுது. "
        "பேங்க்ல ஒன்றரை லட்சம் சும்மா கிடக்குது.",
        "நாற்பதாயிரத்துக்கு போன் வாங்கலாமா?", "FD-ன்னா என்ன?",
    ),
    "te-IN": (
        "నాకు నెలకి యాభై వేలు వస్తాయి. అద్దెకి, తిండికి ఇరవై ఐదు వేలు పోతాయి. బ్యాంకులో లక్షన్నర ఊరికే పడి ఉంది.",
        "నలభై వేలకి ఫోన్ కొనవచ్చా?", "FD అంటే ఏంటి?",
    ),
    "ml-IN": (
        "എനിക്ക് മാസം അമ്പതിനായിരം കിട്ടും. വാടകയ്ക്കും ഭക്ഷണത്തിനും ഇരുപത്തയ്യായിരം പോകും. "
        "ബാങ്കിൽ ഒന്നര ലക്ഷം വെറുതെ കിടക്കുന്നു.",
        "നാല്പതിനായിരത്തിന് ഫോൺ വാങ്ങാമോ?", "എന്താണ് FD?",
    ),
    "mr-IN": (
        "मला महिन्याला पन्नास हजार मिळतात. भाडं आणि जेवणाला पंचवीस हजार जातात. बँकेत दीड लाख नुसते पडून आहेत.",
        "चाळीस हजारांचा फोन घेऊ शकतो का?", "FD म्हणजे काय?",
    ),
    "bn-IN": (
        "আমি মাসে পঞ্চাশ হাজার পাই। ভাড়া আর খাওয়ায় পঁচিশ হাজার যায়। ব্যাংকে দেড় লাখ এমনিই পড়ে আছে।",
        "চল্লিশ হাজার টাকার ফোন কিনতে পারি?", "FD মানে কী?",
    ),
    "gu-IN": (
        "મને મહિને પચાસ હજાર મળે છે. ભાડા અને ખાવામાં પચીસ હજાર જાય છે. બેંકમાં દોઢ લાખ એમ જ પડ્યા છે.",
        "ચાલીસ હજારનો ફોન ખરીદી શકું?", "FD એટલે શું?",
    ),
    "pa-IN": (
        "ਮੈਨੂੰ ਮਹੀਨੇ ਦੇ ਪੰਜਾਹ ਹਜ਼ਾਰ ਮਿਲਦੇ ਹਨ। ਕਿਰਾਏ ਤੇ ਖਾਣੇ ਵਿੱਚ ਪੱਚੀ ਹਜ਼ਾਰ ਚਲੇ ਜਾਂਦੇ ਹਨ। ਬੈਂਕ ਵਿੱਚ ਡੇਢ ਲੱਖ ਐਵੇਂ ਪਿਆ ਹੈ।",
        "ਕੀ ਮੈਂ ਚਾਲੀ ਹਜ਼ਾਰ ਦਾ ਫ਼ੋਨ ਲੈ ਸਕਦਾ ਹਾਂ?", "FD ਕੀ ਹੁੰਦੀ ਹੈ?",
    ),
    "od-IN": (
        "ମତେ ମାସକୁ ପଚାଶ ହଜାର ମିଳେ। ଭଡ଼ା ଓ ଖାଇବାରେ ପଚିଶ ହଜାର ଯାଏ। ବ୍ୟାଙ୍କରେ ଦେଢ଼ ଲକ୍ଷ ଏମିତି ପଡ଼ିଛି।",
        "ମୁଁ ଚାଳିଶ ହଜାରର ଫୋନ କିଣିପାରିବି କି?", "FD କଣ?",
    ),
}
SCRIPT = {
    "ta-IN": "\u0b80\u0bff", "te-IN": "\u0c00\u0c7f", "ml-IN": "\u0d00\u0d7f", "mr-IN": "\u0900\u097f",
    "bn-IN": "\u0980\u09ff", "gu-IN": "\u0a80\u0aff", "pa-IN": "\u0a00\u0a7f", "od-IN": "\u0b00\u0b7f",
}


def amounts_right(found: list[dict]) -> int:
    sums = {"comes_in": 0, "costs": 0, "in_savings": 0}
    for one in found:
        field = "costs" if one["field"] in ("cost", "all_costs") else one["field"]
        sums[field] = sums.get(field, 0) + one["rupees"]
    return sum(sums[field] == rupees for field, rupees in RIGHT.items())


async def voice(sarvam: Sarvam, text: str, lang: str) -> bytes:
    # The app's microphone route takes what browsers record, so this has to be wav.
    reply = await sarvam.client.text_to_speech.convert(
        text=text,
        language_code=lang,
        model="bulbul:v4-flash",
        speaker="chetan_kn_conversation",
        output_audio_codec="wav",
    )
    return base64.b64decode(reply.audios[0])


async def main(base: str) -> None:
    sarvam = Sarvam(api_key=config.load().api_key)
    few = asyncio.Semaphore(4)

    async with httpx.AsyncClient(base_url=base, headers={"origin": base}, timeout=60) as app:

        async def one(lang: str) -> tuple[int, int]:
            sentence, buy, idea = SAID[lang]
            async with few:
                typed = (await app.post("/api/first/tell", json={"said": sentence})).json()
                audio = ("say.wav", await voice(sarvam, sentence, lang), "audio/wav")
                heard = (await app.post("/api/first/hear", files={"audio": audio})).json()
                spoken = (await app.post("/api/first/tell", json={"said": heard["said"]})).json()
                ask = {"lang": "en-IN", "today": "2026-12-29"}
                first = (await app.post("/api/first/ask", json={"said": buy, **ask})).json()
                second = (await app.post("/api/first/ask", json={"said": idea, **ask})).json()
            low, high = SCRIPT[lang]
            right = amounts_right(typed["amounts"]), amounts_right(spoken["amounts"])
            questions = [
                first["kind"] == "afford" and (first["price"] or {}).get("rupees") == 40_000,
                second["card"] == "fixed_deposit" and any(low <= c <= high for c in second["text"] or ""),
            ]
            print(f"{lang}  typed {right[0]} of 3, spoken {right[1]} of 3, questions {sum(questions)} of 2")
            return sum(right), sum(questions)

        done = await asyncio.gather(*(one(lang) for lang in SAID))
    amounts, questions = (sum(column) for column in zip(*done, strict=True))
    print(f"amounts {amounts} of {6 * len(SAID)}, questions {questions} of {2 * len(SAID)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true", required=True)
    parser.add_argument("--app", default="http://localhost:8000")
    sys.stdout.reconfigure(encoding="utf-8")
    asyncio.run(main(parser.parse_args().app))
