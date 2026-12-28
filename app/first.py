"""What First Salary asks of the server: hear, understand, explain and speak. Nothing is kept."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, File, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app import hearing, topics
from app.payslips import INSTRUCTIONS, SCHEMA, Slip, to_slip
from app.sarvam_api import Sarvam, SarvamProblem
from app.words_first import card_text, sentence, spoken, words

FirstLang = Literal["en-IN", "hi-IN", "kn-IN"]
NAME = {"en-IN": "simple Indian English", "hi-IN": "everyday spoken Hindi", "kn-IN": "everyday spoken Kannada"}
VOICE = {
    "en-IN": "aparna_en_companion",
    "hi-IN": "ritu_hi_conversation",
    "kn-IN": "chaitra_kn_conversation",
}
# The same words for every reader. The model may not rephrase anything about securities.
WORD_FOR_WORD = {"mutual_funds", "sip", "shares", "gold", "nps", "adviser", "mixed_policies"}
ANSWER = (Path(__file__).with_name("prompts") / "answer.txt").read_text(encoding="utf-8").strip()
LONGEST_ANSWER = 520


class Tell(BaseModel):
    said: str = Field(min_length=1, max_length=600)
    asked: str | None = Field(default=None, max_length=20)


class Understood(BaseModel):
    amounts: list[hearing.Heard]
    unused: list[float]
    depends: str
    cover: str
    income: str


class Ask(BaseModel):
    said: str = Field(min_length=1, max_length=400)
    lang: FirstLang
    today: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    statement: bool = False


class Ticket(BaseModel):
    paper_id: str = Field(max_length=2000)


class Speak(BaseModel):
    lang: FirstLang
    key: str = Field(max_length=60)
    values: dict[str, str] = Field(default_factory=dict)


class Answer(BaseModel):
    kind: str
    card: str | None = None
    text: str | None = None
    sig: str | None = None
    query: hearing.Query | None = None
    price: hearing.Price | None = None


def numbers(text: str) -> set[str]:
    plain = "".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in text)
    return {n.replace(",", "").rstrip(".") for n in re.findall(r"\d[\d,]*(?:\.\d+)?", plain)}


def trustworthy(text: str, notes: str, question: str) -> bool:
    """Every number must come from our own notes or from the question."""
    return 0 < len(text) <= LONGEST_ANSWER and numbers(text) <= numbers(notes) | numbers(question)


GOES_TOO_FAR = {
    "advises": {
        "type": "noul",
        "instructions": "Does the reply tell the person to buy, sell or invest, or name a company or bank?",
    },
    "invents": {
        "type": "noul",
        "instructions": "Does the reply promise a gain or claim something that the notes don't say?",
    },
}
DOUBT = 0.35


async def goes_too_far(sarvam: Sarvam, text: str, notes: str) -> bool:
    """A second model reads every written answer before anyone sees it."""
    odds = await sarvam.decide(f"Notes: {notes}\n\nReply: {text}", GOES_TOO_FAR)
    return max(answer["yes"] for answer in odds.values()) > DOUBT


async def explain(sarvam: Sarvam, asked: Ask, card: str) -> str:
    notes = card_text(card, asked.lang)
    if card in WORD_FOR_WORD:
        return notes
    title = words(asked.lang)[f"card.{card}.title"]
    system = ANSWER.replace("{language}", NAME[asked.lang]).replace("{title}", title).replace("{notes}", notes)
    try:
        text = await sarvam.write([{"role": "system", "content": system}, {"role": "user", "content": asked.said}])
        if trustworthy(text, notes, asked.said) and not await goes_too_far(sarvam, text, notes):
            return text
    except SarvamProblem:
        pass
    return notes


async def understand(sarvam: Sarvam, told: Tell, refuse: Callable[[str], Exception]) -> Understood:
    """Reads the amounts, and reads them once more if they don't match the numbers that were said."""
    best: tuple[int, Understood] | None = None
    told = told.model_copy(update={"said": hearing.with_digits(told.said)})
    cover_said = hearing.INSURANCE.search(told.said)
    # Sending money home does not say that someone lives on it. That is asked for later.
    depends_said = hearing.SUPPORTED.search(told.said)
    for effort in ("medium", "low"):
        reply = await sarvam.write_json(hearing.tell_messages(told.said, told.asked), hearing.TOLD_SHAPE, effort)
        read = hearing.parse(reply, hearing.Told)
        if read is None:
            continue
        read, said = hearing.lower_of_ranges(hearing.merge_doubles(read, told.said), told.said)
        amounts, left = hearing.compare(read, said)
        doubts = len(left) + sum(not amount.sure for amount in amounts)
        if best is None or doubts < best[0]:
            cover = read.cover if cover_said else "not said"
            seen = Understood(
                amounts=amounts,
                unused=left,
                depends=read.depends if depends_said else "not said",
                cover=cover,
                income=read.income,
            )
            best = (doubts, seen)
        if not doubts:
            break
    if best is None:
        raise refuse("upstream")
    return best[1]


def routes(
    service: Callable[[], Sarvam],
    count: Callable[[Request], None],
    refuse: Callable[[str], Exception],
    sign: Callable[[str, str], str],
    sound_of: Callable,
    ticket: Callable[[str], str],
    job_of: Callable[[str], str],
    count_reading: Callable[[Request], None],
    count_look: Callable[[Request], None],
    is_picture: Callable[[bytes], bool],
) -> APIRouter:
    router = APIRouter(prefix="/api/first")

    @router.post("/hear")
    async def hear(request: Request, audio: Annotated[UploadFile, File()]):
        count(request)
        said, lang = await service().hear_any(*await sound_of(audio))
        return {"said": said, "lang": lang}

    @router.post("/tell")
    async def tell(request: Request, told: Tell) -> Understood:
        if told.asked is not None and told.asked not in hearing.ASKED:
            raise refuse("bad_request")
        count(request)
        return await understand(service(), told, refuse)

    @router.post("/ask")
    async def ask(request: Request, asked: Ask) -> Answer:
        count(request)
        kind, card, _ = topics.understand(await service().decide(asked.said, topics.questions()))
        answer = Answer(kind=kind, card=card)
        if kind == "spending" and asked.statement:
            reply = await service().write_json(hearing.query_messages(asked.said, asked.today), hearing.QUERY_SHAPE)
            answer.query = hearing.parse(reply, hearing.Query)
        elif kind == "afford":
            reply = await service().write_json(hearing.price_messages(asked.said), hearing.PRICE_SHAPE)
            answer.price = hearing.parse(reply, hearing.Price)
        elif kind == "idea" and card:
            answer.text = await explain(service(), asked, card)
            answer.sig = sign(answer.text, asked.lang)
        return answer

    @router.post("/speak")
    async def speak(request: Request, wanted: Speak):
        text = sentence(wanted.key, wanted.values, wanted.lang)
        if text is None:
            raise refuse("bad_request")
        count(request)
        sound = await service().speak(spoken(text), wanted.lang, VOICE[wanted.lang])
        return Response(sound, media_type="audio/mpeg")

    @router.post("/payslip", status_code=202)
    async def read_payslip(request: Request, file: Annotated[UploadFile, File()]):
        picture = await file.read()
        if not is_picture(picture):
            raise refuse("wrong_type")
        count_reading(request)
        return {"paper_id": ticket(await service().extract([picture], SCHEMA, INSTRUCTIONS))}

    # The ticket opens the reading, so it must not stand in an address, where logs would keep it.
    @router.post("/payslip/result")
    async def payslip(request: Request, ticket_: Ticket) -> dict[str, Slip | str | None]:
        count_look(request)
        raw = await service().get_reading(job_of(ticket_.paper_id))
        return {"status": "reading"} if raw is None else {"status": "ready", "slip": to_slip(raw)}

    return router
