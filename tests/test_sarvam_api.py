import json
from collections.abc import AsyncIterator
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from sarvamai import AsyncSarvamAI

from app.readers import instructions_for, schema_for
from app.sarvam_api import Sarvam, SarvamProblem
from app.schemas import LANGS


class Replies:
    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.queue: list[httpx.Response | Exception] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        reply = self.queue.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    def send(self, data: dict, status: int = 200) -> None:
        self.queue.append(httpx.Response(status, json=data))


@pytest.fixture
def replies() -> Replies:
    return Replies()


@pytest.fixture
async def api(replies: Replies, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[Sarvam]:
    monkeypatch.setattr("app.sarvam_api.asyncio.sleep", AsyncMock())
    async with httpx.AsyncClient(transport=httpx.MockTransport(replies)) as client:
        yield Sarvam(client=AsyncSarvamAI(api_subscription_key="unused", httpx_client=client))


@pytest.mark.parametrize("kind", ["passbook", "payslip"])
async def test_submit_one_job(api: Sarvam, replies: Replies, kind: str) -> None:
    replies.send({"message": "busy"}, 503)
    started = {"job_id": "paper", "run_id": "first", "status": "queued"}
    replies.send(started)
    replies.send(started)
    pictures = [b"first picture", b"next picture"] if kind == "passbook" else [b"first picture"]
    assert await api.start_reading(kind, pictures) == "paper"
    await api.start_reading(kind, pictures)
    first, retry, second = replies.requests
    assert first.url.path.endswith("/job/extract")
    assert first.headers["Idempotency-Key"]
    assert first.headers["Idempotency-Key"] == retry.headers["Idempotency-Key"]
    assert second.headers["Idempotency-Key"] != first.headers["Idempotency-Key"]
    for request in [first, retry]:
        body = request.content
        assert body.count(b'name="file"') == len(pictures)
        for i, picture in enumerate(pictures, 1):
            assert f'filename="page-{i}.jpg"'.encode() in body
            assert picture in body
        assert json.dumps(schema_for(kind)).encode() in body
        assert instructions_for(kind).encode() in body
        for value in ("en-IN", "basic", "json", "false"):
            assert f"\r\n\r\n{value}\r\n".encode() in body


@pytest.mark.parametrize("status", ["queued", "running", "failed", "rejected", "completed", "partially_completed"])
async def test_poll(api: Sarvam, replies: Replies, status: str) -> None:
    raw = json.loads((Path(__file__).parent / "raw" / "passbook_two_pages.json").read_text(encoding="utf8"))
    raw["status"] = status
    replies.send(
        {
            "job_id": raw["job_id"],
            "status": status,
            "usage": raw["usage"],
            "created_at": "2027-05-02T07:00:00Z",
            "updated_at": "2027-05-02T07:00:01Z",
        }
    )
    if status in ("completed", "partially_completed"):
        replies.send(raw)
        assert await api.get_reading(raw["job_id"]) == raw
        assert len(replies.requests) == 2
        assert replies.requests[1].url.path.endswith("/results")
    elif status in ("failed", "rejected"):
        with pytest.raises(SarvamProblem, match="^could_not_read$"):
            await api.get_reading(raw["job_id"])
        assert len(replies.requests) == 1
    else:
        assert await api.get_reading(raw["job_id"]) is None
        assert len(replies.requests) == 1


@pytest.mark.parametrize("suffix", ["webm", "wav", "mp4", "ogg"])
@pytest.mark.parametrize("english", [False, True])
async def test_hear(api: Sarvam, replies: Replies, suffix: str, english: bool) -> None:
    replies.send({"transcript": "  My question  "})
    mime = f"audio/{suffix}" + (";codecs=opus" if suffix == "webm" else "")
    assert await api.hear(b"sound", mime, "kn-IN", english) == "My question"
    body = replies.requests[0].content
    assert f'filename="voice.{suffix}"'.encode() in body
    assert b"kn-IN" in body and b"saaras:v4" in body and b"sound" in body
    assert (b"translate" if english else b"transcribe") in body


async def test_silence(api: Sarvam, replies: Replies) -> None:
    replies.send({"transcript": "  "})
    with pytest.raises(SarvamProblem, match="^could_not_hear$"):
        await api.hear(b"quiet", "audio/webm", "en-IN")


async def test_decide_gives_the_odds_of_every_option(api: Sarvam, replies: Replies) -> None:
    asked = {
        "intent": {
            "type": "choice",
            "instructions": "Which request?",
            "criteria": {"repeat": "Say it", "other": "Else"},
        },
        "names_month": {"type": "noul", "instructions": "A month?"},
    }
    choice = {"type": "choice", "choice": "repeat", "confidence": 0.5, "probabilities": {"repeat": 0.75, "other": 0.25}}
    answers = {"intent": choice, "names_month": {"type": "noul", "noul": 0.25}}
    usage = {"input_tokens": 40, "output_tokens": 0}
    replies.send({"model": "sarvam-prism", "answers": answers, "usage": usage})
    assert await api.decide("Again please", asked) == {
        "intent": {"repeat": 0.75, "other": 0.25},
        "names_month": {"yes": 0.25, "no": 0.75},
    }
    sent = json.loads(replies.requests[0].content)
    assert sent == {"model": "sarvam-prism", "state": "Again please", "questions": asked}


async def test_an_answer_with_a_missing_question_is_refused(api: Sarvam, replies: Replies) -> None:
    replies.send({"model": "sarvam-prism", "answers": {}, "usage": {"input_tokens": 40, "output_tokens": 0}})
    with pytest.raises(SarvamProblem, match="^upstream$"):
        await api.decide("Again", {"names_month": {"type": "noul", "instructions": "A month?"}})


async def test_translate_by_sentence(api: Sarvam, replies: Replies) -> None:
    sentences = ["One. " * 300, "Two? " * 220, "Three! " * 200]
    for word in ["A", "B", "C"]:
        replies.send({"source_language_code": "en-IN", "translated_text": word})
    assert await api.translate("".join(sentences), "hi-IN") == "A B C"
    chunks = [json.loads(req.content) for req in replies.requests]
    assert len(chunks) == 3
    for chunk in chunks:
        assert chunk["model"] == "sarvam-translate:v1"
        assert chunk["source_language_code"] == "en-IN"
        assert chunk["target_language_code"] == "hi-IN"
        assert len(chunk["input"]) <= 1900
        assert chunk["input"].endswith((".", "?", "!"))
    assert " ".join(chunk["input"] for chunk in chunks) == "".join(sentences).strip()


async def test_translate_long_unbroken_text(api: Sarvam, replies: Replies) -> None:
    for word in ["A", "B"]:
        replies.send({"source_language_code": "en-IN", "translated_text": word})
    await api.translate("x" * 1901, "kn-IN")
    assert [len(json.loads(r.content)["input"]) for r in replies.requests] == [1900, 1]


@pytest.mark.parametrize("lang", LANGS)
async def test_speak(api: Sarvam, replies: Replies, lang: str) -> None:
    replies.send({"audios": ["SUQz"]})
    assert await api.speak("A sentence", lang) == b"ID3"
    data = json.loads(replies.requests[0].content)
    assert data["model"] == "bulbul:v4-flash"
    assert data["pace"] == 0.9
    assert data["output_audio_codec"] == "mp3"
    assert data["language_code"] == lang
    tag = "or" if lang == "od-IN" else lang[:2]
    assert f"_{tag}_" in data["speaker"]


@pytest.mark.parametrize("audios", [[], [""], ["!"]])
async def test_bad_audio(api: Sarvam, replies: Replies, audios: list[str]) -> None:
    replies.send({"audios": audios})
    with pytest.raises(SarvamProblem, match="^upstream$"):
        await api.speak("A sentence", "kn-IN")


@pytest.mark.parametrize(
    ("status", "code", "calls"),
    [
        (401, "not_configured", 1),
        (402, "no_credit", 1),
        (403, "not_configured", 1),
        (413, "too_big", 1),
        (429, "limit_reached", 2),
        (500, "upstream", 2),
        (502, "upstream", 2),
        (503, "upstream", 2),
        (504, "upstream", 1),
        (422, "upstream", 1),
    ],
)
async def test_error_and_retry_limit(api: Sarvam, replies: Replies, status: int, code: str, calls: int) -> None:
    for _ in range(3):
        replies.send({"message": "private details"}, status)
    with pytest.raises(SarvamProblem) as problem:
        await api.get_reading("paper")
    assert str(problem.value) == problem.value.code == code
    assert problem.value.__suppress_context__
    assert len(replies.requests) == calls


async def test_connection_error(api: Sarvam, replies: Replies) -> None:
    replies.queue.append(httpx.ConnectError("offline"))
    replies.send({"transcript": "Hello"})
    assert await api.hear(b"voice", "audio/wav", "en-IN") == "Hello"
    assert len(replies.requests) == 2


async def test_timeout(api: Sarvam, replies: Replies) -> None:
    replies.queue.append(httpx.ReadTimeout("private details"))
    with pytest.raises(SarvamProblem, match="^upstream$"):
        await api.speak("A sentence", "hi-IN")
    assert len(replies.requests) == 1
