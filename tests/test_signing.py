import re

import pytest

from app.signing import BadSignature, Expired, Signer, secret_from


def test_secret_is_stable_and_separate_for_each_input():
    assert secret_from(None) == secret_from("")
    assert secret_from("one") == secret_from("one")
    assert len({secret_from(None), secret_from("one"), secret_from("two")}) == 3


def test_line_binds_exact_text_language_and_signer():
    signer = Signer(secret_from(None))
    text = "PF ₹1,800"
    sig = signer.sign_line(text, "en-IN")
    assert signer.check_line(text, "en-IN", sig)
    assert not signer.check_line(text + " ", "en-IN", sig)
    assert not signer.check_line(text, "hi-IN", sig)
    assert not signer.check_line(text, "en-IN", "₹")
    assert not Signer(secret_from("another")).check_line(text, "en-IN", sig)


def test_url_safe_round_trip_between_instances_and_exact_expiry():
    data = {"amount": "₹1,23,456", "months": [{"month": "2026-09", "credit": None}]}
    token = Signer(secret_from(None)).pack("check", data, seconds=60, now=100)
    assert re.fullmatch(r"[A-Za-z0-9._-]+", token)
    reader = Signer(secret_from(None))
    assert reader.unpack("check", token, now=159) == data
    with pytest.raises(Expired):
        reader.unpack("check", token, now=160)


def test_tokens_and_speech_are_separate_even_for_the_same_purpose():
    signer = Signer(secret_from(None))
    token = signer.pack("en-IN", {}, 30, 100)
    payload, sig = token.split(".")
    assert not signer.check_line(payload, "en-IN", sig)
    with pytest.raises(BadSignature):
        signer.unpack("en-IN", payload + "." + signer.sign_line(payload, "en-IN"), 101)
    with pytest.raises(BadSignature):
        signer.unpack("paper", token, 101)
    with pytest.raises(BadSignature):
        Signer(secret_from("different")).unpack("en-IN", token, 101)


def test_rejects_malformed_and_changed_tokens_before_checking_expiry():
    signer = Signer(secret_from(None))
    token = signer.pack("check", {"x": 7}, 30, 100)
    for invalid in ("", ".", "₹", "invalid", token + ".", token[:-1], "x" + token, token + "₹"):
        with pytest.raises(BadSignature):
            signer.unpack("check", invalid, 200)
