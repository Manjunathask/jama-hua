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


def _odds(question: dict, answer: Any) -> dict[str, float]:
    if question["type"] == "noul":
        odds = {"yes": float(answer.noul), "no": 1 - float(answer.noul)}
    else:
        odds = {option: float(answer.probabilities[option]) for option in question["criteria"]}
    if not all(0 <= chance <= 1 for chance in odds.values()):
        raise ValueError
    return odds


class Sarvam:
    def __init__(self, api_key: str | None = None, client: AsyncSarvamAI | None = None) -> None:
        self.client = client or AsyncSarvamAI(api_subscription_key=api_key or "", timeout=25)

    async def start_reading(self, kind: PaperKind, pictures: list[bytes]) -> str:
        return await self.extract(pictures, schema_for(kind), instructions_for(kind))

    async def extract(self, pictures: list[bytes], schema: dict, instructions: str) -> str:
        """Starts reading the pages and returns the job's number."""
        # Everything we need is printed in English on both papers, whatever language the answer is in.
        files = [(f"page-{i}.jpg", picture, "image/jpeg") for i, picture in enumerate(pictures, 1)]
        job = await _call(
            self.client.doc_ai.extract,
            idempotency_key=str(uuid4()),
            file=files,
            language="en-IN",
            mode="basic",
            output_format="json",
            auto_orient=False,
            schema=json.dumps(schema),
            instructions=instructions,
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
        return (await self._transcribe(audio, mime, lang, english))[0]

    async def hear_any(self, audio: bytes, mime: str) -> tuple[str, str | None]:
        """The words in whatever language they were spoken, and which one it was."""
        return await self._transcribe(audio, mime, "unknown")

    async def _transcribe(self, audio: bytes, mime: str, lang: str, english: bool = False) -> tuple[str, str | None]:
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
        return heard, getattr(response, "language_code", None)

    async def decide(self, state: str, questions: dict[str, dict]) -> dict[str, dict[str, float]]:
        """How likely Prism finds each option of each question."""
        response = await _call(self.client.decisions.create, model="sarvam-prism", state=state, questions=questions)
        try:
            return {name: _odds(question, response.answers[name]) for name, question in questions.items()}
        except (AttributeError, KeyError, TypeError, ValueError):
            raise SarvamProblem("upstream") from None

    async def write_json(
        self, messages: list[dict[str, str]], shape: dict[str, Any], effort: str = "low"
    ) -> str | None:
        """What the language model fills into the given JSON shape."""
        reply = await _call(
            self.client.chat.completions,
            model="sarvam-105b-conversations",
            messages=messages,
            response_format=shape,
            temperature=0,
            max_tokens=2500,
            reasoning_effort=effort,
        )
        return reply.choices[0].message.content if reply.choices else None

    async def write(self, messages: list[dict[str, str]]) -> str:
        """A short reply in plain words."""
        reply = await _call(
            self.client.chat.completions,
            model="sarvam-105b-conversations",
            messages=messages,
            temperature=0.2,
            max_tokens=700,
            reasoning_effort="low",
        )
        text = (reply.choices[0].message.content or "").strip() if reply.choices else ""
        if not text:
            raise SarvamProblem("upstream")
        return text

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

    async def speak(self, text: str, lang: Lang, voice: str | None = None) -> bytes:
        response = await _call(
            self.client.text_to_speech.convert,
            text=text,
            language_code=lang,
            model="bulbul:v4-flash",
            speaker=voice or _VOICES[lang],
            pace=0.9 if voice is None else 1.0,
            output_audio_codec="mp3",
        )
        try:
            audio = base64.b64decode(response.audios[0], validate=True)
        except (ValueError, IndexError, TypeError):
            raise SarvamProblem("upstream") from None
        if not audio:
            raise SarvamProblem("upstream")
        return audio
