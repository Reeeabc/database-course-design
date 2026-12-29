import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event, Lock
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from fastapi import HTTPException, Response
from fastapi.exceptions import RequestValidationError

from app.auth_limits import IpLimit, LoginGuard
from app.security import hash_password, verify_password

with patch.dict("os.environ", {
    "DATABASE_URL": "postgresql+psycopg://localhost/test_unused",
    "SESSION_SECRET": "0" * 32,
}):
    from app import main


class LimitTests(TestCase):
    @patch("app.auth_limits.monotonic")
    def test_ip_sliding_window(self, clock):
        limit = IpLimit(2)
        clock.return_value = 0
        limit.check("a")
        clock.return_value = 10
        limit.check("a")
        limit.check("b")
        with self.assertRaises(HTTPException) as caught:
            limit.check("a")
        self.assertEqual(caught.exception.status_code, 429)
        self.assertEqual(caught.exception.headers["Retry-After"], "50")
        clock.return_value = 60
        limit.check("a")
        with self.assertRaises(HTTPException):
            limit.check("a")

    @patch("app.auth_limits.monotonic")
    def test_login_backoff_and_success(self, clock):
        guard = LoginGuard()
        clock.return_value = 0
        for _ in range(4):
            with self.assertRaises(HTTPException):
                with guard.attempt("user"):
                    raise HTTPException(401)
        for seconds in (30, 60, 120, 240, 300, 300):
            with self.assertRaises(HTTPException) as failure:
                with guard.attempt("user"):
                    raise HTTPException(401)
            self.assertEqual(failure.exception.status_code, 401)
            with self.assertRaises(HTTPException) as blocked:
                with guard.attempt("user"):
                    self.fail("should be locked")
            self.assertEqual(blocked.exception.headers["Retry-After"], str(seconds))
            with guard.attempt("another"):
                pass
            clock.return_value += seconds
        with guard.attempt("user"):
            pass
        with self.assertRaises(HTTPException):
            with guard.attempt("user"):
                raise HTTPException(401)
        with guard.attempt("user"):
            pass

    @patch("app.auth_limits.monotonic")
    def test_expiry_and_parallel_attempts(self, clock):
        guard = LoginGuard()
        clock.return_value = 0
        for _ in range(5):
            with self.assertRaises(HTTPException):
                with guard.attempt("test"):
                    raise HTTPException(401)
        clock.return_value = 901
        with self.assertRaises(HTTPException):
            with guard.attempt("test"):
                raise HTTPException(401)
        with guard.attempt("test"):
            with self.assertRaises(HTTPException) as concurrent:
                with guard.attempt("test"):
                    self.fail("already checking")
            self.assertEqual(concurrent.exception.status_code, 429)

    def test_hash_and_verify_share_two_slots(self):
        encoded = hash_password("test value")
        entered = Event()
        release = Event()
        lock = Lock()
        calls = 0

        def slow_digest(*args, **kwargs):
            nonlocal calls
            with lock:
                calls += 1
                if calls == 2:
                    entered.set()
            release.wait(3)
            return bytes(32)

        with patch("app.security.hashlib.scrypt", side_effect=slow_digest):
            with ThreadPoolExecutor(3) as pool:
                first = pool.submit(hash_password, "test value")
                second = pool.submit(verify_password, "test value", encoded)
                self.assertTrue(entered.wait(2))
                third = pool.submit(hash_password, "test value")
                try:
                    with self.assertRaises(TimeoutError):
                        third.result(timeout=0.1)
                    self.assertEqual(calls, 2)
                finally:
                    release.set()
                first.result()
                second.result()
                third.result()
        self.assertEqual(calls, 3)


class RegistrationTests(TestCase):
    def setUp(self):
        self.request = SimpleNamespace(client=SimpleNamespace(host="test"), session={})
        self.payload = main.RegisterInput(
            username="test-account", password="test value", name="示例",
            title="讲师", department_id=1,
        )
        self.enterContext(patch.object(main, "_register_limit", IpLimit(15)))
        self.enterContext(patch.object(main.engine, "connect"))
        self.invite = self.enterContext(patch.object(main, "invite_hash", return_value=None))

    @patch.object(main, "REGISTER_INVITE_CODE", "测试邀请")
    @patch.object(main, "hash_password")
    def test_invite_rejected_before_hash(self, digest):
        response = Response()
        self.assertEqual(main.registration_config(response), {"invite_required": True})
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        for invalid in ("", "other"):
            self.payload.invite_code = invalid
            with self.assertRaises(HTTPException) as caught:
                main.register(self.request, self.payload)
            self.assertEqual(caught.exception.status_code, 403)
        digest.assert_not_called()

    @patch.object(main, "MAX_RESEARCHER_ACCOUNTS", 1)
    @patch.object(main, "hash_password", return_value="unused")
    @patch.object(main.engine, "begin")
    def test_invite_optional_and_quota_checked_under_transaction_lock(self, begin, digest):
        connection = begin.return_value.__enter__.return_value
        connection.execute.return_value.scalar_one.return_value = 1
        for code in ("", "测试邀请"):
            with patch.object(main, "REGISTER_INVITE_CODE", code):
                self.assertEqual(main.registration_config(Response()), {"invite_required": bool(code)})
                self.payload.invite_code = code
                with self.assertRaises(HTTPException) as caught:
                    main.register(self.request, self.payload)
                self.assertEqual(caught.exception.status_code, 403)
                self.assertIn("名额", caught.exception.detail)
        queries = [str(call.args[0]) for call in connection.execute.call_args_list]
        self.assertEqual(len(queries), 4)
        self.assertIn("pg_advisory_xact_lock", queries[0])
        self.assertIn("role = 'researcher'", queries[1])

    def test_auth_validation_does_not_echo_inputs(self):
        error = RequestValidationError([{
            "type": "missing", "loc": ("body", "name"), "msg": "Field required",
            "input": {"password": "sensitive", "invite_code": "sensitive"},
        }])
        self.request.url = SimpleNamespace(path="/api/auth/register")
        response = asyncio.run(main.validation_error(self.request, error))
        self.assertEqual(response.status_code, 422)
        self.assertNotIn(b"sensitive", response.body)
