"""First Salary's part of the server: what was said, what it means, and what may be spoken."""

import json

import pytest
from fastapi.testclient import TestClient

from app import first, hearing, main, topics
from app.guard import DAY, HOUR, Limiter
from app.payslips import to_slip
from app.words_first import card_text, sentence, spoken, words


def told(*amounts, **rest):
    entries = [{"what": what, "field": field, "rupees": rupees} for what, field, rupees in amounts]
    return hearing.Told(amounts=entries, **{"depends": "not said", "cover": "not said", "income": "not said"} | rest)


# Numbers in words


@pytest.mark.parametrize(
    ("said", "plain"),
    [
        ("sava do lakh", "2.25 lakh"),
        ("sava lakh", "1.25 lakh"),
        ("dedh lakh aur dhai hazaar", "1.5 lakh aur 2.5 hazaar"),
        ("saadhe teen lakh", "3.5 lakh"),
        ("साढ़े चार हजार", "4.5 हजार"),
        ("ಒಂದೂವರೆ ಲಕ್ಷ", "1.5 ಲಕ್ಷ"),
        ("ಎರಡೂವರೆ ಲಕ್ಷ", "2.5 ಲಕ್ಷ"),
        ("do lakh, not sava", "do lakh, not sava"),
        ("dedhuha", "dedhuha"),
    ],
)
def test_number_words_become_digits(said, plain):
    assert hearing.with_digits(said) == plain


def test_percentages_and_indian_digits():
    assert [n.number for n in hearing.spoken_numbers("५०,००० salary, 1.8 lakh, up 6.5%")] == [50000, 1.8]


@pytest.mark.parametrize(
    ("said", "rupees"),
    [
        ("recharge 500 rupees", 500),
        ("₹500", 500),
        ("Rs. 800 for metro", 800),
        ("50k", 50000),
        ("22", 22000),
        ("1.8 lakh", 180000),
        ("45 हजार", 45000),
        ("9 ಸಾವಿರ", 9000),
        ("₹22 thousand", 22000),
        ("12,400", 12400),
    ],
)
def test_what_a_number_most_likely_means(said, rupees):
    assert hearing.spoken_numbers(said)[0].rupees[0] == rupees


# Holding the amounts against what was said


def test_one_amount_for_two_things_counts_once():
    said = "ತಿಂಗಳಿಗೆ 50,000 ಬರುತ್ತೆ, ಬಾಡಿಗೆ ಮತ್ತು ಊಟಕ್ಕೆ 25,000"
    read = hearing.merge_doubles(told(("rent", "cost", 25000), ("food", "cost", 25000)), said)
    assert [(a.what, a.rupees) for a in read.amounts] == [("rent + food", 25000)]


def test_two_equal_amounts_stay_two():
    read = hearing.merge_doubles(told(("rent", "cost", 10000), ("food", "cost", 10000)), "rent 10k, food 10k")
    assert len(read.amounts) == 2


def test_an_amount_nobody_said_is_not_sure():
    amounts, left = hearing.compare(told(("salary", "comes_in", 52500)), "salary 42 thousand")
    assert [a.sure for a in amounts] == [False]
    assert left == [42]


def test_short_forms_are_understood():
    read = told(("salary", "comes_in", 50000), ("bank", "in_savings", 180000), ("card", "card", 0))
    amounts, left = hearing.compare(read, "I get 50, and 1.8 lakh is in the bank. No card dues.")
    assert all(a.sure for a in amounts)
    assert left == []


def test_five_hundred_rupees_are_not_five_lakh():
    amounts, _ = hearing.compare(told(("recharge", "cost", 500000)), "recharge 500 rupees")
    assert not amounts[0].sure
    amounts, _ = hearing.compare(told(("recharge", "cost", 500)), "recharge 500 rupees")
    assert amounts[0].sure


def test_an_unusual_scale_is_to_be_checked():
    amounts, left = hearing.compare(told(("bank", "in_savings", 200000)), "2 is in the bank")
    assert not amounts[0].sure
    assert left == []


@pytest.mark.parametrize(
    "said",
    [
        "I get 20 to 60 thousand",
        "20k to 60k aata hai",
        "20,000 se 60,000 aata hai",
        "between 20,000 and 60,000",
        "20-60k",
    ],
)
def test_the_lower_end_of_a_range_counts(said):
    read, rest = hearing.lower_of_ranges(told(("pay", "comes_in", 20000), ("pay", "comes_in", 60000)), said)
    assert [a.rupees for a in read.amounts] == [20000]
    assert hearing.compare(read, rest)[1] == []


def test_two_different_amounts_are_no_range():
    read, _ = hearing.lower_of_ranges(
        told(("pay", "comes_in", 20000), ("bank", "in_savings", 60000)), "20,000 and 60,000"
    )
    assert len(read.amounts) == 2


def test_words_without_digits_cannot_be_checked():
    amounts, _ = hearing.compare(told(("salary", "comes_in", 50000)), "fifty thousand")
    assert amounts[0].sure


class Model:
    """Answers with the given replies, one after the other."""

    def __init__(self, *replies):
        self.replies = list(replies)
        self.efforts = []

    async def write_json(self, messages, shape, effort="low"):
        self.efforts.append(effort)
        return self.replies.pop(0)

    async def write(self, messages):
        return self.replies.pop(0)


def refuse(code):
    return ValueError(code)


async def understand(model, said):
    return await first.understand(model, first.Tell(said=said), refuse)


@pytest.mark.anyio
async def test_a_doubtful_reading_is_read_again():
    wrong, right = told(("rent", "cost", 25000)), told(("pay", "comes_in", 50000), ("rent", "cost", 25000))
    model = Model(wrong.model_dump_json(), right.model_dump_json())
    seen = await understand(model, "50,000 comes in, rent 25,000")
    assert model.efforts == ["medium", "low"]
    assert {a.field: a.rupees for a in seen.amounts} == {"comes_in": 50000, "cost": 25000}
    assert seen.unused == []


@pytest.mark.anyio
async def test_a_clear_reading_is_not_read_twice():
    model = Model(told(("pay", "comes_in", 50000)).model_dump_json())
    await understand(model, "50,000 comes in")
    assert model.efforts == ["medium"]


@pytest.mark.anyio
async def test_doubts_that_remain_are_told():
    wrong = told(("rent", "cost", 25000)).model_dump_json()
    seen = await understand(Model(wrong, wrong), "50,000 comes in, rent 25,000")
    assert seen.unused == [50000]


@pytest.mark.anyio
async def test_nonsense_twice_is_an_error():
    with pytest.raises(ValueError, match="upstream"):
        await understand(Model("{", None), "hello")


@pytest.mark.anyio
async def test_sending_money_home_does_not_say_that_someone_depends_on_it():
    reply = told(("Amma", "sent_home", 8000), depends="yes").model_dump_json()
    assert (await understand(Model(reply), "8000 Amma ko")).depends == "not said"
    assert (await understand(Model(reply), "8000 home, they depend on me")).depends == "yes"


@pytest.mark.anyio
async def test_no_loan_and_no_card_does_not_mean_no_insurance():
    reply = told(("EMI", "emi", 0), cover="none").model_dump_json()
    assert (await understand(Model(reply), "no EMI, no card dues")).cover == "not said"
    assert (await understand(Model(reply), "no EMI, no health insurance")).cover == "none"


# What kind of question


def odds(kind, card="none", distress=0.0):
    kinds = dict.fromkeys(topics.KINDS, 0.0) | kind
    cards = dict.fromkeys(topics.CARDS, 0.0) | {card: 1.0}
    return {"kind": kinds, "card": cards, "distress": {"yes": distress, "no": 1 - distress}}


def test_kinds():
    assert topics.understand(odds({"next": 0.9}))[:2] == ("next", None)
    assert topics.understand(odds({"idea": 0.9}, "ppf"))[:2] == ("idea", "ppf")
    assert topics.understand(odds({"next": 0.6}, "loans"))[:2] == ("idea", "loans")
    assert topics.understand(odds({"next": 0.95}, "loans"))[:2] == ("idea", "loans")
    assert topics.understand(odds({"page": 0.9}, "safety_money"))[:2] == ("page", "safety_money")
    assert topics.understand(odds({"next": 0.7}, "savings_account"))[0] == "next"
    assert topics.understand(odds({"idea": 0.9}))[:2] == ("other", None)
    assert topics.understand(odds({"scheme:loan": 0.5, "scheme:fast": 0.3}))[0] == "scheme_loan"
    assert topics.understand(odds({"scheme:loan": 0.2, "scheme:fast": 0.4}))[0] == "scheme"
    assert topics.understand(odds({"pick": 0.9}, "shares", distress=0.9))[0] == "distress"
    assert topics.understand(odds({"next": 0.2, "page": 0.2}))[0] == "other"


# Explanations


class Writer(Model):
    """Writes the given reply. The second model finds it as doubtful as told."""

    def __init__(self, reply, doubt=0.05):
        super().__init__(reply)
        self.doubt = doubt

    async def decide(self, state, questions):
        return {name: {"yes": self.doubt, "no": 1 - self.doubt} for name in questions}


async def explained(reply, card="fixed_deposit", said="What is an FD?", doubt=0.05):
    return await first.explain(Writer(reply, doubt), first.Ask(said=said, lang="en-IN", today="2026-12-28"), card)


@pytest.mark.anyio
async def test_an_explanation_may_use_our_numbers_only():
    notes = card_text("fixed_deposit", "en-IN")
    fine = "You leave money with the bank and it pays 6.25 to 6.6% for a year."
    assert await explained(fine) == fine
    assert await explained("It pays 9% a year.") == notes
    assert await explained("x" * 900) == notes
    assert await explained("For 50,000 I can't say.", said="And for 50,000?") == "For 50,000 I can't say."


@pytest.mark.anyio
async def test_a_reply_that_the_second_model_doubts_is_not_shown():
    notes = card_text("fixed_deposit", "en-IN")
    assert await explained("Buy Example Bank shares. Guaranteed.", doubt=0.9) == notes


@pytest.mark.anyio
@pytest.mark.parametrize("card", sorted(first.WORD_FOR_WORD))
async def test_securities_are_never_rephrased(card):
    assert await explained("Buy this one.", card) == card_text(card, "en-IN")


def test_every_card_has_a_text_and_every_kind_an_answer():
    texts = words("en-IN")
    for card in topics.CARDS.keys() - {"none"}:
        assert f"card.{card}.title" in texts
        assert f"card.{card}.text" in texts
    for kind in ("scheme", "scheme_loan", "hide", "other", "who", "distress", "pick", "tax", "spending"):
        assert f"answer.{kind}" in texts


# What may be spoken


def test_only_our_own_sentences_are_spoken():
    assert sentence("step.safety", {"target": "₹90,000"}, "en-IN") == "Fill up your safety money to ₹90,000"
    assert sentence("no.such.text", {}, "en-IN") is None
    assert sentence("step.safety", {"target": "x" * 41}, "en-IN") is None
    assert sentence("step.safety", {"target": "₹1", "more": "text"}, "en-IN") is None
    assert sentence("step.safety", {"target": "a\nb"}, "en-IN") is None


def test_helplines_are_spoken_digit_by_digit():
    assert spoken("Call 1930, or 14416.") == "Call 1 9 3 0, or 1 4 4 1 6."
    assert spoken("ಇವತ್ತೇ 1930ಕ್ಕೆ ಕರೆ ಮಾಡಿ") == "ಇವತ್ತೇ 1 9 3 0ಕ್ಕೆ ಕರೆ ಮಾಡಿ"
    assert spoken("₹1,930 and ₹112.50 and 31930") == "₹1,930 and ₹112.50 and 31930"


# Payslips


def slip(**amounts):
    return to_slip({"result": amounts, "annotations": {name: {"confidence": 0.9} for name in amounts}})


def test_a_payslip_that_adds_up():
    read = slip(
        wage_month="Nov-2026", gross=52000, basic=26000, hra=13000, pf_cut=1800, tds=0, all_cuts=2000, net=50000
    )
    assert read.fits
    assert (read.month, read.other, read.net) == ("2026-11", 200, 50000)


def test_a_payslip_that_does_not_add_up():
    assert not slip(gross=52000, pf_cut=1800, all_cuts=2000, net=48000).fits
    assert not slip(gross=52000, pf_cut=3000, all_cuts=2000, net=50000).fits
    assert not slip(net=50000).fits


def test_without_a_printed_total_of_cuts_nothing_is_proven():
    read = slip(gross=52000, pf_cut=1800, net=50000)
    assert (read.other, read.fits) == (None, False)


# The endpoints


class Service(Model):
    def __init__(self, *replies, kind="next"):
        super().__init__(*replies)
        self.kind = kind
        self.spoken = []

    async def hear_any(self, audio, mime):
        return "ನಮಸ್ಕಾರ", "kn-IN"

    async def decide(self, state, questions):
        if "kind" not in questions:
            return {name: {"yes": 0.02, "no": 0.98} for name in questions}
        return odds({self.kind: 0.95}, "fixed_deposit" if self.kind == "idea" else "none")

    async def speak(self, text, lang, voice=None):
        self.spoken.append((text, lang, voice))
        return b"mp3"

    async def extract(self, pictures, schema, instructions):
        return "job-1"

    async def get_reading(self, job):
        return {"result": {"net": 50000}, "annotations": {"net": {"confidence": 0.9}}}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(main, "settings", main.config.Settings("key", True, 12, 150))
    monkeypatch.setattr(main, "reads_by_visitor", Limiter(3, HOUR))
    monkeypatch.setattr(main, "reads_by_all", Limiter(100, DAY))
    monkeypatch.setattr(main, "small_calls_first", Limiter(6, HOUR))
    return TestClient(main.app, raise_server_exceptions=False)


def use(monkeypatch, client, service):
    monkeypatch.setattr(main, "sarvam", service)
    return service


def test_hear_says_which_language(client, monkeypatch):
    use(monkeypatch, client, Service())
    reply = client.post("/api/first/hear", files={"audio": ("v.webm", b"sound", "audio/webm")})
    assert reply.json() == {"said": "ನಮಸ್ಕಾರ", "lang": "kn-IN"}


def ask(client, said="?", **rest):
    return client.post("/api/first/ask", json={"said": said, "lang": "en-IN", "today": "2026-12-28", **rest})


def test_spending_needs_a_statement_before_anything_is_searched(client, monkeypatch):
    query = {
        "op": "total",
        "category": "snacks",
        "words": "",
        "direction": "out",
        "period": "last_month",
        "month": "",
        "days": 0,
    }
    use(monkeypatch, client, Service(json.dumps(query), kind="spending"))
    assert ask(client).json()["query"] is None
    assert ask(client, statement=True).json()["query"] == query


def test_afford_reads_the_price(client, monkeypatch):
    use(monkeypatch, client, Service(json.dumps({"thing": "phone", "rupees": 40000, "monthly": False}), kind="afford"))
    assert ask(client).json()["price"] == {"thing": "phone", "rupees": 40000, "monthly": False}


def test_an_explanation_comes_signed_so_that_it_can_be_spoken(client, monkeypatch):
    use(monkeypatch, client, Service("You leave money with the bank.", kind="idea"))
    reply = ask(client).json()
    assert (reply["card"], reply["text"]) == ("fixed_deposit", "You leave money with the bank.")
    spoken = client.post("/api/speech", json={"text": reply["text"], "lang": "en-IN", "sig": reply["sig"]})
    assert spoken.status_code == 200


def test_speak(client, monkeypatch):
    service = use(monkeypatch, client, Service())
    good = {"lang": "kn-IN", "key": "step.safety", "values": {"target": "₹90,000"}}
    assert client.post("/api/first/speak", json=good).content == b"mp3"
    text, lang, voice = service.spoken[0]
    assert "₹90,000" in text
    assert (lang, voice) == ("kn-IN", first.VOICE["kn-IN"])
    assert client.post("/api/first/speak", json=good | {"key": "free text"}).status_code == 400


def test_payslip(client, monkeypatch):
    use(monkeypatch, client, Service())
    picture = {"file": ("p.jpg", b"\xff\xd8\xff rest", "image/jpeg")}
    ticket = client.post("/api/first/payslip", files=picture).json()["paper_id"]
    assert client.post("/api/first/payslip/result", json={"paper_id": ticket}).json()["slip"]["net"] == 50000
    assert client.post("/api/first/payslip/result", json={"paper_id": "forged"}).status_code == 403
    assert client.get(f"/api/first/payslip/{ticket}").status_code in (404, 405)
    assert client.post("/api/first/payslip", files={"file": ("p.txt", b"text", "text/plain")}).status_code == 415


def test_one_visitor_cannot_use_up_everything(client, monkeypatch):
    use(monkeypatch, client, Service())
    codes = [ask(client).status_code for _ in range(8)]
    assert codes == [200] * 6 + [429] * 2


def test_too_long_or_unknown_questions_are_refused_without_repeating_them(client, monkeypatch):
    use(monkeypatch, client, Service())
    reply = ask(client, said="secret " * 100)
    assert reply.status_code == 400
    assert "secret" not in reply.text
    assert client.post("/api/first/tell", json={"said": "50", "asked": "password"}).status_code == 400


def test_nobody_is_remembered_longer_than_the_window():
    now = [0.0]
    limiter = Limiter(5, HOUR, clock=lambda: now[0])
    limiter.allow("someone")
    now[0] = HOUR + 1.0
    limiter.allow("someone else")
    assert list(limiter.uses) == ["someone else"]
