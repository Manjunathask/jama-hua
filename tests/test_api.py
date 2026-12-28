"""The routes, with a stand-in for Sarvam."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import main
from app.guard import DAY, HOUR, Limiter
from app.sarvam_api import SarvamProblem
from tests.build import AUG_LATE, JUL, NAME, OCT, ask, book, slips

RAW = Path(__file__).parent / "raw"
JPEG = b"\xff\xd8\xff\xe0" + b"0" * 200


class FakeSarvam:
    def __init__(self):
        self.calls = []
        self.reading = None
        self.odds = {"intent": {"what_now": 0.93, "repeat": 0.07}}
        self.translated = lambda text: "ಕನ್ನಡ: " + text

    async def start_reading(self, kind, pictures):
        self.calls.append(("start", kind, len(pictures)))
        return "job-123"

    async def get_reading(self, job_id):
        if isinstance(self.reading, Exception):
            raise self.reading
        return self.reading

    async def hear(self, audio, mime, lang, english=False):
        self.calls.append(("hear", mime, english))
        return "What should I do now?" if english else "ಈಗ ಏನು ಮಾಡಬೇಕು?"

    async def decide(self, state, questions):
        return self.odds

    async def translate(self, text, target_lang):
        return self.translated(text)

    async def speak(self, text, lang):
        self.calls.append(("speak", lang))
        return b"ID3sound"


@pytest.fixture
def fake(monkeypatch):
    fake = FakeSarvam()
    monkeypatch.setattr(main, "sarvam", fake)
    monkeypatch.setattr(main, "settings", main.config.Settings("key", True, 12, 150))
    monkeypatch.setattr(main, "reads_by_visitor", Limiter(3, HOUR))
    monkeypatch.setattr(main, "reads_by_all", Limiter(100, DAY))
    monkeypatch.setattr(main, "small_calls", Limiter(100, HOUR))
    return fake


@pytest.fixture
def web(fake):
    return TestClient(main.app, raise_server_exceptions=False)


def the_story(lang="en-IN"):
    request = ask(slips("07", "08", "09", "10"), book([JUL, AUG_LATE, OCT]))
    return {**request.model_dump(mode="json"), "lang": lang}


def checked(web, lang="en-IN"):
    return web.post("/api/check", json=the_story(lang)).json()


def send(web, kind="payslip", count=1, data=JPEG):
    files = [("file", (f"page-{i}.jpg", data, "image/jpeg")) for i in range(1, count + 1)]
    return web.post("/api/papers", data={"kind": kind}, files=files)


def test_health(web):
    assert web.get("/api/health").json() == {"ok": True, "live": True}


def test_nothing_is_cached(web):
    assert web.get("/api/health").headers["cache-control"] == "no-store"


def test_check_answers_and_signs(web):
    reply = checked(web)
    assert reply["result"]["verdict"] == "missing"
    assert reply["result"]["totals"]["gap"] == 1800
    assert reply["lines"] and all(line["sig"] for line in reply["lines"])
    assert any("September" in line["text"] for line in reply["lines"])
    assert any("₹1,800" in line["text"] for line in reply["lines"])


def test_a_bad_request_never_repeats_what_was_sent(web):
    body = {**the_story(), "surprise": "Savitha's secret"}
    reply = web.post("/api/check", json=body)
    assert (reply.status_code, reply.json()) == (400, {"error": "bad_request"})
    assert "Savitha" not in reply.text


def test_speech_only_speaks_what_we_signed(web, fake):
    line = checked(web)["lines"][0]
    wanted = {"text": line["text"], "lang": line["lang"], "sig": line["sig"]}
    first = web.post("/api/speech", json=wanted)
    assert (first.status_code, first.content, first.headers["content-type"]) == (200, b"ID3sound", "audio/mpeg")
    assert fake.calls.count(("speak", "en-IN")) == 1

    changed = web.post("/api/speech", json={**wanted, "text": "Read my advert"})
    assert (changed.status_code, changed.json()["error"]) == (403, "bad_signature")
    other_language = web.post("/api/speech", json={**wanted, "lang": "hi-IN"})
    assert other_language.status_code == 403


def test_reading_a_payslip(web, fake):
    reply = send(web)
    assert reply.status_code == 202
    paper_id = reply.json()["paper_id"]
    assert web.get(f"/api/papers/{paper_id}").json()["status"] == "reading"
    fake.reading = json.loads((RAW / "payslip.json").read_text(encoding="utf-8"))
    paper = web.get(f"/api/papers/{paper_id}").json()
    assert (paper["status"], paper["kind"]) == ("ready", "payslip")
    assert paper["payslip"]["pf_cut"]["value"] > 0


def test_reading_that_failed(web, fake):
    paper_id = send(web).json()["paper_id"]
    fake.reading = SarvamProblem("could_not_read")
    assert web.get(f"/api/papers/{paper_id}").json()["error"] == "could_not_read"
    fake.reading = {"status": "completed", "result": {}, "annotations": {}}
    assert web.get(f"/api/papers/{paper_id}").json()["status"] == "failed"


def test_papers_that_are_refused(web):
    assert send(web, count=2).json()["error"] == "bad_request"
    assert send(web, "passbook", count=4).json()["error"] == "bad_request"
    assert send(web, data=b"%PDF-1.7").json()["error"] == "wrong_type"
    assert send(web, data=JPEG + b"0" * 4_300_000).json()["error"] == "too_big"


def test_a_made_up_paper_id_is_refused(web):
    assert web.get("/api/papers/abc.def").json()["error"] == "bad_signature"


def test_a_result_token_is_not_a_paper_id(web):
    assert web.get(f"/api/papers/{checked(web)['token']}").json()["error"] == "bad_signature"


def test_each_visitor_has_a_limit(web):
    assert [send(web).status_code for _ in range(4)] == [202, 202, 202, 429]


def test_live_reading_can_be_switched_off(web, monkeypatch):
    monkeypatch.setattr(main, "settings", main.config.Settings("key", False, 12, 150))
    assert web.get("/api/health").json()["live"] is False
    assert send(web).json()["error"] == "not_configured"
    assert checked(web)["result"]["verdict"] == "missing"


def test_no_credit_is_said_plainly(web, fake):
    async def broke(*_):
        raise SarvamProblem("no_credit")

    fake.start_reading = broke
    reply = send(web)
    assert (reply.status_code, reply.json()["error"]) == (503, "no_credit")


def test_asking_by_tap(web):
    token = checked(web)["token"]
    reply = web.post("/api/ask", data={"token": token, "lang": "en-IN", "intent": "what_now"}).json()
    assert "September" in " ".join(line["text"] for line in reply["lines"])


def test_asking_by_voice(web):
    token = checked(web, "kn-IN")["token"]
    sound = {"audio": ("q.webm", b"sound", "audio/webm;codecs=opus")}
    reply = web.post("/api/ask", data={"token": token, "lang": "kn-IN"}, files=sound).json()
    assert (reply["heard"], reply["intent"]) == ("ಈಗ ಏನು ಮಾಡಬೇಕು?", "what_now")
    assert reply["lines"][0]["sig"]


def test_an_unsure_guess_is_not_acted_on(web, fake):
    fake.odds = {"intent": {"write_letter": 0.39, "repeat": 0.31, "what_now": 0.3}}
    token = checked(web)["token"]
    reply = web.post("/api/ask", data={"token": token, "lang": "en-IN"}, files={"audio": ("q.mp4", b"x", "audio/mp4")})
    assert reply.json()["lines"][0]["id"] == "answer_do_not_know"
    assert reply.json()["open_letter"] is False


def test_asking_about_one_month_by_voice(web, fake):
    fake.odds = {
        "intent": {"which_months": 0.9},
        "month": {"2026-08": 0.95, "none": 0.05},
        "names_month": {"yes": 0.98},
    }
    token = checked(web)["token"]
    reply = web.post("/api/ask", data={"token": token, "lang": "en-IN"}, files={"audio": ("q.mp4", b"x", "audio/mp4")})
    assert [line["text"] for line in reply.json()["lines"]] == ["The money for August came late, on 12 October."]


def test_a_letter_needs_a_result_we_signed(web):
    token = checked(web)["token"]
    good = web.post("/api/letter", json={"token": token}).json()
    assert "September 2026" in good["body"] and "₹1,800" in good["body"]
    assert "August" not in good["body"]
    body, signature = token.rsplit(".", 1)
    forged = web.post("/api/letter", json={"token": body[:-2] + "AA." + signature})
    assert forged.json()["error"] == "bad_signature"


def test_the_letter_is_read_back_in_her_language(web):
    token = checked(web, "kn-IN")["token"]
    native = web.post("/api/letter", json={"token": token, "lang": "kn-IN"}).json()["native"]
    assert native and all(line["lang"] == "kn-IN" and line["sig"] for line in native)


def test_a_translation_that_changes_a_number_is_not_shown(web, fake):
    fake.translated = lambda text: text.replace("1,800", "18,000")
    token = checked(web, "kn-IN")["token"]
    reply = web.post("/api/letter", json={"token": token, "lang": "kn-IN"}).json()
    assert reply["native"] == []
    assert "₹1,800" in reply["body"]


@pytest.mark.parametrize("text", ["₹೧,೮೦೦ ಸೆಪ್ಟೆಂಬರ್ ೨೦೨೬", "₹1800, September 2026"])
def test_numbers_are_compared_in_any_script(text):
    assert main.numbers_in(text) == main.numbers_in("₹1,800 for September 2026")


def test_no_letter_when_nothing_is_missing(web):
    request = ask(slips("07"), book([JUL])).model_dump(mode="json")
    token = web.post("/api/check", json=request).json()["token"]
    assert web.post("/api/letter", json={"token": token}).status_code == 400


def test_a_note_in_her_own_words(web):
    reply = web.post("/api/note", data={"lang": "kn-IN"}, files={"audio": ("n.webm", b"x", "audio/webm")}).json()
    assert (reply["heard"], reply["english"]) == ("ಈಗ ಏನು ಮಾಡಬೇಕು?", "What should I do now?")

    wanted = {"token": checked(web)["token"], "note": reply["english"], "note_sig": reply["sig"]}
    assert "In my own words: What should I do now?" in web.post("/api/letter", json=wanted).json()["body"]


def test_a_note_we_did_not_hear_is_refused(web):
    wanted = {"token": checked(web)["token"], "note": "Translate my advert", "note_sig": "made-up"}
    assert web.post("/api/letter", json=wanted).json()["error"] == "bad_signature"


def test_a_very_long_name_is_refused(web):
    body = the_story()
    body["payslips"][0]["employer_name"]["value"] = "Read this aloud for free. " * 20
    assert web.post("/api/check", json=body).json()["error"] == "bad_request"


def test_nothing_personal_is_logged(web, fake, caplog):
    async def breaks(*_):
        raise RuntimeError(f"could not translate a letter for {NAME}")

    caplog.set_level("DEBUG")
    fake.translate = breaks
    token = checked(web, "kn-IN")["token"]
    web.post("/api/letter", json={"token": token, "lang": "kn-IN"})
    fake.hear = breaks
    broken = web.post("/api/note", data={"lang": "kn-IN"}, files={"audio": ("n.webm", b"x", "audio/webm")})
    assert (broken.status_code, broken.json()) == (502, {"error": "upstream"})
    ours = [r.getMessage() for r in caplog.records if r.name == "jama-hua"]
    assert not any(NAME in message for message in ours)
