"""Authenticate spoken lines and time-limited JSON data."""

import base64
import hashlib
import hmac
import json


class BadSignature(ValueError):
    """The signature does not match the token and its purpose."""


class Expired(ValueError):
    """The signature is valid but the token has expired."""


def secret_from(api_key: str | None) -> bytes:
    if not api_key:
        return hashlib.sha256(b"jama-hua/development").digest()
    return hmac.digest(api_key.encode(), b"jama-hua/signing/v1", "sha256")


def _encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _json(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


class Signer:
    def __init__(self, secret: bytes) -> None:
        self._secret = secret

    def _sign(self, kind: str, purpose: str, value: str) -> str:
        message = _json([kind, purpose, value])
        return _encode(hmac.digest(self._secret, message, "sha256"))

    def sign_line(self, text: str, lang: str) -> str:
        return self._sign("line", lang, text)

    def check_line(self, text: str, lang: str, sig: str) -> bool:
        return sig.isascii() and hmac.compare_digest(self.sign_line(text, lang), sig)

    def pack(self, purpose: str, data: dict, seconds: int, now: int) -> str:
        payload = _encode(_json([now + seconds, data]))
        return payload + "." + self._sign("token", purpose, payload)

    def unpack(self, purpose: str, token: str, now: int) -> dict:
        payload, _, sig = token.partition(".")
        if not token.isascii() or not hmac.compare_digest(self._sign("token", purpose, payload), sig):
            raise BadSignature

        # Only decode data produced by pack, after authenticating the exact URL text.
        expires, data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if now >= expires:
            raise Expired
        return data
