"""Keeps one visitor, or a busy day, from using up the credits."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import Request

HOUR = 3600
DAY = 24 * HOUR
SWEEP = 600


class Limiter:
    """Counts uses in a moving window.

    The counts live in this process. Vercel may run several, and each counts alone,
    so this slows a flood down but is not an exact cap. LIVE_READING=off is the hard stop.
    """

    def __init__(self, most: int, seconds: int, clock: Callable[[], float] = time.monotonic):
        self.most = most
        self.seconds = seconds
        self.clock = clock
        self.uses: dict[str, deque[float]] = defaultdict(deque)
        self.swept = clock()

    def allow(self, who: str) -> bool:
        now = self.clock()
        uses = self.uses[who]
        while uses and now - uses[0] >= self.seconds:
            uses.popleft()
        if len(uses) >= self.most:
            return False
        uses.append(now)
        if now - self.swept >= SWEEP or len(self.uses) > 5000:
            self._forget_idle(now)
        return True

    def _forget_idle(self, now: float) -> None:
        self.swept = now
        idle = [who for who, uses in self.uses.items() if not uses or now - uses[-1] >= self.seconds]
        for who in idle:
            del self.uses[who]


def visitor(request: Request) -> str:
    """Vercel puts the caller's address first in this header."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else "unknown")
