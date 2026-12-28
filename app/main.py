"""The web server. It passes papers to Sarvam, runs the check, and keeps nothing."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import re
import time
import unicodedata
from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from app import ask as asking
from app import config, first
from app.engine import check
from app.guard import DAY, HOUR, Limiter, visitor
from app.letters import NothingToWrite, letter
from app.readers import to_passbook, to_payslip
from app.sarvam_api import Sarvam, SarvamProblem
from app.schemas import (
    MAX_PAGES,
    AskReply,
    CheckReply,
    CheckRequest,
    CheckResult,
    Intent,
    Lang,
    LetterReply,
    LetterRequest,
    Line,
    NoteReply,
    PaperReply,
    Passbook,
    Payslip,
    SpeechRequest,
)
from app.signing import BadSignature, Expired, Signer, secret_from
from app.words import lines_for
from app.words_first import FOLDER

MAX_BODY = 4_200_000
MAX_SOUND = 2_000_000
PAPER_LIFE = HOUR
RESULT_LIFE = 12 * HOUR

STATUS = {
    "bad_request": 400,
    "bad_signature": 403,
    "expired": 410,
    "too_big": 413,
    "wrong_type": 415,
    "could_not_read": 422,
    "could_not_hear": 422,
    "limit_reached": 429,
    "upstream": 502,
    "no_credit": 503,
    "not_configured": 503,
}

log = logging.getLogger("jama-hua")
logging.getLogger("httpx").setLevel(logging.WARNING)  # it would log the job number of every paper
settings = config.load()
signer = Signer(secret_from(settings.api_key))
sarvam = Sarvam(api_key=settings.api_key) if settings.api_key else None
reads_by_visitor = Limiter(settings.reads_per_hour, HOUR)
reads_by_all = Limiter(settings.reads_per_day_for_everyone, DAY)
small_calls = Limiter(60, HOUR)
small_calls_first = Limiter(200, HOUR)
small_calls_by_all = Limiter(8000, DAY)
looks = Limiter(600, HOUR)

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


class Refused(Exception):
    def __init__(self, code: str):
        self.code = code


def error(code: str) -> JSONResponse:
    return JSONResponse({"error": code}, status_code=STATUS.get(code, 502))


@app.middleware("http")
async def limits_and_headers(request: Request, call_next):
    size = request.headers.get("content-length", "0")
    if size.isdigit() and int(size) > MAX_BODY:
        response: Response = error("too_big")
    else:
        try:
            response = await call_next(request)
        except Exception as problem:
            log.error("unexpected %s on %s", type(problem).__name__, request.scope.get("route") and request.method)
            response = error("upstream")
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(Refused)
async def on_refused(_: Request, problem: Refused):
    return error(problem.code)


@app.exception_handler(SarvamProblem)
async def on_sarvam_problem(_: Request, problem: SarvamProblem):
    return error(problem.code)


@app.exception_handler(BadSignature)
async def on_bad_signature(_: Request, __: BadSignature):
    return error("bad_signature")


@app.exception_handler(Expired)
async def on_expired(_: Request, __: Expired):
    return error("expired")


@app.exception_handler(RequestValidationError)
async def on_bad_request(_: Request, __: RequestValidationError):
    """The usual reply repeats what was sent, which may be someone's payslip."""
    return error("bad_request")


def service() -> Sarvam:
    if sarvam is None:
        raise Refused("not_configured")
    return sarvam


def spend(limiter: Limiter, who: str) -> None:
    if not limiter.allow(who):
        raise Refused("limit_reached")


def signed(lines: list[tuple[str, str]], lang: Lang) -> list[Line]:
    return [Line(id=key, text=text, lang=lang, sig=signer.sign_line(text, lang)) for key, text in lines]


def open_result(token: str) -> CheckResult:
    return CheckResult.model_validate(signer.unpack("result", token, int(time.time())))


def is_picture(data: bytes) -> bool:
    return data.startswith(b"\xff\xd8\xff") or data.startswith(b"\x89PNG\r\n\x1a\n")


@app.get("/api/health")
async def health():
    return {"ok": True, "live": settings.live}


@app.post("/api/papers", status_code=202)
async def read_paper(
    request: Request,
    kind: Annotated[Literal["payslip", "passbook"], Form()],
    file: Annotated[list[UploadFile], File()],
):
    if not settings.live:
        raise Refused("not_configured")
    if len(file) > (1 if kind == "payslip" else MAX_PAGES):
        raise Refused("bad_request")
    pictures = [await f.read() for f in file]
    if not all(is_picture(p) for p in pictures):
        raise Refused("wrong_type")
    spend(reads_by_visitor, visitor(request))
    spend(reads_by_all, "everyone")
    job = await service().start_reading(kind, pictures)
    ticket = {"job": job, "kind": kind, "pages": len(pictures)}
    return {"paper_id": signer.pack("paper", ticket, PAPER_LIFE, int(time.time()))}


def nothing_was_read(paper: Payslip | Passbook) -> bool:
    if isinstance(paper, Payslip):
        return paper.wage_month.value is None and paper.pf_cut.value is None
    return not paper.rows and paper.member_name.value is None


@app.get("/api/papers/{paper_id}")
async def paper_status(paper_id: str) -> PaperReply:
    ticket = signer.unpack("paper", paper_id, int(time.time()))
    kind = ticket["kind"]
    try:
        raw = await service().get_reading(ticket["job"])
    except SarvamProblem as problem:
        if problem.code != "could_not_read":
            raise
        return PaperReply(status="failed", kind=kind, error=problem.code)
    if raw is None:
        return PaperReply(status="reading", kind=kind)
    short_id = hashlib.sha256(ticket["job"].encode()).hexdigest()[:12]
    paper = to_payslip(raw, short_id) if kind == "payslip" else to_passbook(raw, short_id, ticket["pages"])
    if nothing_was_read(paper):
        return PaperReply(status="failed", kind=kind, error="could_not_read")
    return PaperReply(status="ready", kind=kind, **{kind: paper})


@app.post("/api/check")
async def run_check(request: CheckRequest) -> CheckReply:
    result = check(request)
    token = signer.pack("result", result.model_dump(mode="json"), RESULT_LIFE, int(time.time()))
    return CheckReply(result=result, lines=signed(lines_for(result, request), request.lang), token=token)


@app.post("/api/speech")
async def speech(request: Request, wanted: SpeechRequest):
    if not signer.check_line(wanted.text, wanted.lang, wanted.sig):
        raise Refused("bad_signature")
    spend(small_calls, visitor(request))
    return Response(await service().speak(wanted.text, wanted.lang), media_type="audio/mpeg")


async def sound_of(audio: UploadFile) -> tuple[bytes, str]:
    data = await audio.read()
    if len(data) > MAX_SOUND:
        raise Refused("too_big")
    if not data:
        raise Refused("could_not_hear")
    return data, (audio.content_type or "audio/webm").split(";")[0]


@app.post("/api/ask")
async def ask(
    request: Request,
    token: Annotated[str, Form()],
    lang: Annotated[Lang, Form()],
    audio: Annotated[UploadFile | None, File()] = None,
    intent: Annotated[Intent | None, Form()] = None,
) -> AskReply:
    result = open_result(token)
    heard, sure, month = "", 1.0, None
    if intent is None:
        if audio is None:
            raise Refused("bad_request")
        spend(small_calls, visitor(request))
        heard = await service().hear(*await sound_of(audio), lang)
        intent, sure, month = asking.understand(await service().decide(heard, asking.questions(result)))
    lines, open_letter = asking.answer(intent, result, lang, month)
    return AskReply(heard=heard, intent=intent, confidence=sure, lines=signed(lines, lang), open_letter=open_letter)


@app.post("/api/note")
async def note(request: Request, audio: Annotated[UploadFile, File()], lang: Annotated[Lang, Form()]) -> NoteReply:
    spend(small_calls, visitor(request))
    sound = await sound_of(audio)
    if lang == "en-IN":
        heard = await service().hear(*sound, lang)
        return NoteReply(heard=heard, english=heard, sig=signer.sign_line(heard, "note"))
    heard, english = await asyncio.gather(service().hear(*sound, lang), service().hear(*sound, lang, english=True))
    return NoteReply(heard=heard, english=english, sig=signer.sign_line(english, "note"))


def count_small(request: Request) -> None:
    spend(small_calls_first, visitor(request))
    spend(small_calls_by_all, "everyone")


def count_reading(request: Request) -> None:
    if not settings.live:
        raise Refused("not_configured")
    spend(reads_by_visitor, visitor(request))
    spend(reads_by_all, "everyone")


app.include_router(
    first.routes(
        service=service,
        count=count_small,
        refuse=Refused,
        sign=signer.sign_line,
        sound_of=sound_of,
        ticket=lambda job: signer.pack("slip", {"job": job}, PAPER_LIFE, int(time.time())),
        job_of=lambda paper_id: signer.unpack("slip", paper_id, int(time.time()))["job"],
        count_reading=count_reading,
        count_look=lambda request: spend(looks, visitor(request)),
        is_picture=is_picture,
    )
)


def numbers_in(text: str) -> list[str]:
    """Every number in a text, with Indian digits turned into 0 to 9 and commas removed."""
    plain = "".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in text)
    return sorted(n.replace(",", "") for n in re.findall(r"\d[\d,]*", plain))


async def in_language(paragraph: str, lang: Lang) -> str:
    """Translate, and refuse a translation that changed a number."""
    for _ in range(2):
        text = await service().translate(paragraph, lang)
        if numbers_in(text) == numbers_in(paragraph):
            return text
    raise SarvamProblem("upstream")


@app.post("/api/letter")
async def write_letter(request: Request, wanted: LetterRequest) -> LetterReply:
    result = open_result(wanted.token)
    if wanted.note and not signer.check_line(wanted.note, "note", wanted.note_sig):
        raise Refused("bad_signature")
    try:
        subject, paragraphs = letter(result, wanted.to, wanted.note)
    except NothingToWrite:
        raise Refused("bad_request") from None
    native: list[Line] = []
    if wanted.lang != "en-IN" and sarvam is not None:
        spend(small_calls, visitor(request))
        texts = await asyncio.gather(*(in_language(p, wanted.lang) for p in paragraphs), return_exceptions=True)
        if all(isinstance(t, str) for t in texts):
            native = signed([(f"letter_{i}", t) for i, t in enumerate(texts)], wanted.lang)
    return LetterReply(subject=subject, body="\n\n".join(paragraphs), native=native)


# The screens and the voice share these files. Vercel copies a mounted folder to its CDN.
app.mount("/first/words", StaticFiles(directory=FOLDER), name="words")
if not os.environ.get("VERCEL") and (config.ROOT / "public").is_dir():
    app.mount("/", StaticFiles(directory=config.ROOT / "public", html=True), name="public")
