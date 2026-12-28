"""Async access to Sarvam. Only public error codes leave this module."""

import asyncio
import base64
import json
import re
from collections.abc import Awaitable, Callable, Iterator
from typing import Any
from uuid import uuid4

import httpx
from sarvamai import AsyncSarvamAI
from sarvamai.core import ApiError

from app.readers import PaperKind, instructions_for, schema_for
from app.schemas import Lang

_VOICES = {
    "en-IN": "shubh_en_narration_gentle",
    "hi-IN": "ritu_hi_customer_warm",
    "kn-IN": "chaitra_kn_narration",
    "ta-IN": "gokul_ta_narration",
    "te-IN": "kavitha_te_conversation",
    "ml-IN": "sreejith_ml_customer",
    "mr-IN": "neha_mr_narration",
    "bn-IN": "arnab_bn_conversation",
    "gu-IN": "pooja_gu_customer",
    "pa-IN": "anand_pa_customer",
    "od-IN": "ipsita_or_customer",
}
_ERRORS = {401: "not_configured", 402: "no_credit", 403: "not_configured", 413: "too_big", 429: "limit_reached"}


class SarvamProblem(Exception):
    def __init__(self, code: str) -> None:
        self.code = code
        super().__init__(code)


async def _call[T](method: Callable[..., Awaitable[T]], **kwargs: Any) -> T:
    """For reads, stateless model calls and submissions with an idempotency key."""
    for attempt in range(2):
        try:
            # Disable the SDK's own retries so that each request gets at most two attempts.
            return await method(**kwargs, request_options={"max_retries": 0, "timeout_in_seconds": 25})
        except Exception as error:
            status = getattr(error, "status_code", None)
            retry = status in (429, 500, 502, 503) or isinstance(error, (httpx.ConnectError, ConnectionError))
            if attempt or not retry:
                raise SarvamProblem(_ERRORS.get(status, "upstream")) from None
        await asyncio.sleep(0.5)


def _chunks(text: str) -> Iterator[str]:
    limit = 1900
    text = text.strip()
    while len(text) > limit:
        ends = [m.end() for m in re.finditer(r"[.!?](?=\s)", text[: limit + 1])]
        cut = ends[-1] if ends else text.rfind(" ", 0, limit + 1)
        if cut <= 0:
            cut = limit
        yield text[:cut].rstrip()
        text = text[cut:].lstrip()
    if text:
        yield text


class Sarvam:
    def __init__(self, client: AsyncSarvamAI | None = None) -> None:
        try:
            self.client = client if client is not None else AsyncSarvamAI(timeout=25)
        except ApiError:
            raise SarvamProblem("not_configured") from None

    async def start_reading(self, kind: PaperKind, pictures: list[bytes], lang: Lang) -> str:
        # The paper's language is independent of the language chosen for the answer.
        files = [(f"page-{i}.jpg", picture, "image/jpeg") for i, picture in enumerate(pictures, 1)]
        job = await _call(
            self.client.doc_ai.extract,
            idempotency_key=str(uuid4()),
            file=files,
            language="en-IN" if kind == "payslip" else "hi-IN",
            mode="basic",
            output_format="json",
            auto_orient=False,
            schema=json.dumps(schema_for(kind)),
            instructions=instructions_for(kind),
        )
        return job.job_id

    async def get_reading(self, job_id: str) -> dict | None:
        job = await _call(self.client.doc_ai.get_status, job_id=job_id)
        if job.status in ("failed", "rejected"):
            raise SarvamProblem("could_not_read")
        if job.status not in ("completed", "partially_completed"):
            return None
        result = await _call(self.client.doc_ai.get_results, job_id=job_id)
        return result if isinstance(result, dict) else result.model_dump(exclude_unset=True)

    async def hear(self, audio: bytes, mime: str, lang: Lang, english: bool = False) -> str:
        media = mime.partition(";")[0].strip().lower()
        suffix = media.partition("/")[2]
        if suffix in ("wave", "x-wav"):
            suffix = "wav"
        if suffix not in ("webm", "mp4", "wav", "ogg"):
            raise SarvamProblem("wrong_type")
        response = await _call(
            self.client.speech_to_text.transcribe,
            file=(f"voice.{suffix}", audio, media),
            language_code=lang,
            model="saaras:v4",
            mode="translate" if english else "transcribe",
        )
        heard = (response.transcript or "").strip()
        if not heard:
            raise SarvamProblem("could_not_hear")
        return heard

    async def choose(self, state: str | dict, instructions: str, options: dict[str, str]) -> tuple[str, float]:
        response = await _call(
            self.client.decisions.create,
            model="sarvam-prism",
            state=state,
            questions={"intent": {"type": "choice", "instructions": instructions, "criteria": options}},
        )
        try:
            answer = response.answers["intent"]
            choice = answer.choice
            probability = float(answer.probabilities[choice])
        except (AttributeError, KeyError, TypeError, ValueError):
            raise SarvamProblem("upstream") from None
        if choice not in options or not 0 <= probability <= 1:
            raise SarvamProblem("upstream")
        return choice, probability

    async def translate(self, text: str, target_lang: Lang) -> str:
        translated = []
        for chunk in _chunks(text):
            response = await _call(
                self.client.text.translate,
                input=chunk,
                model="sarvam-translate:v1",
                source_language_code="en-IN",
                target_language_code=target_lang,
            )
            translated.append(response.translated_text)
        return " ".join(translated)

    async def speak(self, text: str, lang: Lang) -> bytes:
        response = await _call(
            self.client.text_to_speech.convert,
            text=text,
            language_code=lang,
            model="bulbul:v4-flash",
            speaker=_VOICES[lang],
            pace=0.9,
            output_audio_codec="mp3",
        )
        try:
            audio = base64.b64decode(response.audios[0], validate=True)
        except (ValueError, IndexError, TypeError):
            raise SarvamProblem("upstream") from None
        if not audio:
            raise SarvamProblem("upstream")
        return audio
