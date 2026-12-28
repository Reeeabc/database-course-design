"""Bounded, process-local authentication limits for a single API worker."""

from collections import OrderedDict, deque
from contextlib import contextmanager
from dataclasses import dataclass
from math import ceil
from threading import Lock
from time import monotonic

from fastapi import HTTPException


_MAX_KEYS = 8192
_BACKOFF_SECONDS = (0, 0, 0, 0, 30, 60, 120, 240, 300)


def _reject(message: str, seconds: float) -> None:
    wait = max(1, ceil(seconds))
    raise HTTPException(
        status_code=429, detail=f"{message}，请在 {wait} 秒后重试",
        headers={"Retry-After": str(wait)},
    )


class IpLimit:
    def __init__(self, per_minute: int):
        self._limit = per_minute
        self._attempts: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = Lock()

    def check(self, address: str) -> None:
        with self._lock:
            now = monotonic()
            while self._attempts and next(iter(self._attempts.values()))[-1] <= now - 60:
                self._attempts.popitem(last=False)
            bucket = self._attempts.setdefault(address, deque())
            while bucket and bucket[0] <= now - 60:
                bucket.popleft()
            if len(bucket) >= self._limit:
                _reject("请求过于频繁", bucket[0] + 60 - now)
            bucket.append(now)
            self._attempts.move_to_end(address)
            if len(self._attempts) > _MAX_KEYS:
                self._attempts.popitem(last=False)


@dataclass
class _Failures:
    count: int
    last: float
    locked_until: float


class LoginGuard:
    """Reserve a username during verification so parallel attempts cannot skip a lock."""

    def __init__(self):
        self._failures: OrderedDict[str, _Failures] = OrderedDict()
        self._checking: set[str] = set()
        self._lock = Lock()

    @contextmanager
    def attempt(self, username: str):
        with self._lock:
            now = monotonic()
            while self._failures and next(iter(self._failures.values())).last <= now - 900:
                self._failures.popitem(last=False)
            previous = self._failures.get(username)
            if previous and previous.locked_until > now:
                _reject("登录失败次数过多", previous.locked_until - now)
            if username in self._checking:
                _reject("正在验证登录信息", 1)
            self._checking.add(username)
        try:
            yield
        except HTTPException as error:
            if error.status_code == 401:
                with self._lock:
                    now = monotonic()
                    count = min(previous.count + 1, len(_BACKOFF_SECONDS)) if previous else 1
                    delay = _BACKOFF_SECONDS[count - 1]
                    self._failures[username] = _Failures(count, now, now + delay)
                    self._failures.move_to_end(username)
                    if len(self._failures) > _MAX_KEYS:
                        self._failures.popitem(last=False)
            raise
        else:
            with self._lock:
                self._failures.pop(username, None)
        finally:
            with self._lock:
                self._checking.remove(username)
