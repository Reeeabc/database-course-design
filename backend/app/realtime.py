import asyncio
import json
import logging

from fastapi import HTTPException
import psycopg
from sqlalchemy.engine import make_url


logger = logging.getLogger(__name__)

CHANNEL_NAME = "research_changes"
VALID_TOPICS = frozenset({"departments", "researchers", "projects", "closures", "all"})
MAX_SSE_SUBSCRIBERS = 200
SUBSCRIBER_QUEUE_SIZE = 32


def psycopg_dsn(database_url: str) -> str:
    return make_url(database_url).set(drivername="postgresql").render_as_string(
        hide_password=False
    )


def parse_notify_payload(raw_payload: str) -> dict[str, str]:
    try:
        data = json.loads(raw_payload)
    except (TypeError, ValueError):
        return {"topic": "all"}
    topic = data.get("topic") if isinstance(data, dict) else None
    if isinstance(topic, str) and topic in VALID_TOPICS:
        return {"topic": topic}
    return {"topic": "all"}


class RealtimeBroker:
    """Single PostgreSQL LISTEN connection fanning out change events to SSE queues."""

    def __init__(self, database_url: str, max_subscribers: int = MAX_SSE_SUBSCRIBERS) -> None:
        self._dsn = psycopg_dsn(database_url)
        self._max_subscribers = max_subscribers
        self._subscribers: set[asyncio.Queue[dict[str, str] | None]] = set()
        self._stopped = asyncio.Event()
        self._listener_task: asyncio.Task[None] | None = None

    @property
    def is_stopped(self) -> bool:
        return self._stopped.is_set()

    async def start(self) -> None:
        if self._listener_task is not None and not self._listener_task.done():
            return
        self._stopped.clear()
        self._listener_task = asyncio.create_task(self._listen_loop(), name="pg-notify-listener")

    async def stop(self) -> None:
        self._stopped.set()
        for queue in list(self._subscribers):
            self._enqueue_sentinel(queue)
        task = self._listener_task
        self._listener_task = None
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    def subscribe(self) -> asyncio.Queue[dict[str, str] | None]:
        if len(self._subscribers) >= self._max_subscribers:
            raise HTTPException(status_code=503, detail="实时订阅连接数已达上限，请稍后重试")
        queue: asyncio.Queue[dict[str, str] | None] = asyncio.Queue(maxsize=SUBSCRIBER_QUEUE_SIZE)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, str] | None]) -> None:
        self._subscribers.discard(queue)

    def publish(self, event: dict[str, str]) -> None:
        for queue in list(self._subscribers):
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
                try:
                    queue.put_nowait({"topic": "all"})
                except asyncio.QueueFull:
                    pass

    @staticmethod
    def _enqueue_sentinel(queue: asyncio.Queue[dict[str, str] | None]) -> None:
        try:
            queue.put_nowait(None)
        except asyncio.QueueFull:
            try:
                queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
            try:
                queue.put_nowait(None)
            except asyncio.QueueFull:
                pass

    async def _listen_loop(self) -> None:
        backoff = 1.0
        had_disconnect = False
        while not self._stopped.is_set():
            try:
                async with await psycopg.AsyncConnection.connect(
                    self._dsn,
                    autocommit=True,
                    connect_timeout=5,
                    keepalives=1,
                    keepalives_idle=30,
                    keepalives_interval=10,
                    keepalives_count=3,
                ) as conn:
                    await conn.execute(f"LISTEN {CHANNEL_NAME}")
                    backoff = 1.0
                    if had_disconnect:
                        self.publish({"topic": "all"})
                        had_disconnect = False
                    idle_cycles = 0
                    while not self._stopped.is_set():
                        received = False
                        async for notify in conn.notifies(timeout=15.0):
                            received = True
                            idle_cycles = 0
                            self.publish(parse_notify_payload(notify.payload))
                        if not received and not self._stopped.is_set():
                            idle_cycles += 1
                            if idle_cycles >= 2:
                                await conn.execute("SELECT 1")
                                idle_cycles = 0
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.warning("PostgreSQL LISTEN connection failed; retrying in %.1fs", backoff)
                had_disconnect = True
                try:
                    await asyncio.wait_for(self._stopped.wait(), timeout=backoff)
                except TimeoutError:
                    pass
                backoff = min(backoff * 2.0, 10.0)
